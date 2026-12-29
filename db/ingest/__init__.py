"""Ingestion des valeurs depuis les API publiques : python -m db ingest.

Pour chaque route de db/ingest/routes.py : appel du fournisseur, lecture (sources.py), planification des
vintages (plan.py), écriture idempotente (store.py), journal dans obs.ingest_run. Chaque série est traitée dans
sa propre transaction : l'échec d'un fournisseur n'empêche pas les autres. Les groupes actifs de
routes.RELEASE_GROUPS passent par releases.py (publications complètes).
Documentation : docs/database/ingestion.md.
"""

import datetime as dt
import time
import urllib.error
import urllib.parse
import urllib.request

from . import plan, releases, routes, sources, store

USER_AGENT = "macroadvisor-ingest/1.0"
SECRET_PARAMS = {"api_key"}


def redact(url, params):
    """URL sans clé d'API, pour le journal et la base."""
    safe = {k: ("***" if k in SECRET_PARAMS else v) for k, v in params.items()}
    return url + ("?" + urllib.parse.urlencode(safe) if safe else "")


def http_get(url, params, headers, attempts=3, timeout=90):
    """GET avec reprises sur 429 et 5xx. Retourne (statut, type de contenu, corps)."""
    full = url + ("?" + urllib.parse.urlencode(params) if params else "")
    request = urllib.request.Request(full, headers={"User-Agent": USER_AGENT, **headers})
    for attempt in range(1, attempts + 1):
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                return response.status, response.headers.get("Content-Type"), response.read()
        except urllib.error.HTTPError as exc:
            retry = exc.code == 429 or exc.code >= 500
            if not retry or attempt == attempts:
                detail = exc.read()[:300].decode("utf-8", "replace")
                raise RuntimeError(f"HTTP {exc.code} sur {redact(url, params)} : {detail}") from None
            time.sleep(int(exc.headers.get("Retry-After") or 5 * attempt))
        except urllib.error.URLError as exc:
            if attempt == attempts:
                raise RuntimeError(f"Réseau : {exc.reason} sur {redact(url, params)}") from None
            time.sleep(5 * attempt)
    raise AssertionError("inaccessible")


def due(route, last_success_at, now, force):
    if force or last_success_at is None:
        return True
    return now - last_success_at >= dt.timedelta(hours=route.get("min_interval_hours", 0))


def ingest_route(conn, route, fetch=http_get, now=None, force=False, log=print):
    """Traite une route. Retourne (statut, vintages ajoutés, observations ajoutées, message)."""
    now = now or dt.datetime.now(dt.timezone.utc)
    with conn.transaction(), conn.cursor() as cur:
        catalog = store.catalog_entry(cur, route["code"])
        if catalog is None:
            return "skipped", 0, 0, "Série absente du catalogue : chargez le classeur (python -m db load)."
        supplier = store.supplier_id(cur, route["supplier"])
        if supplier is None:
            return "skipped", 0, 0, f"Fournisseur « {route['supplier']} » absent de ref.supplier."
        sid = catalog["series_id"]
        store.sync_route(cur, sid, supplier, route, routes.source_url(route))
        last_success_at, last_period = store.route_state(cur, sid)
        if not due(route, last_success_at, now, force):
            store.finish(cur, sid, "skipped", 0, 0, None, "Pas encore dû (min_interval_hours).")
            return "skipped", 0, 0, "pas encore dû"
    request, parse = sources.ADAPTERS[route["adapter"]]
    payload_id = None
    try:
        since = plan.incremental_start(route, last_period) if route["method"] == "per_period" else None
        calls = request(route, since)
        responses = [(url, params, *fetch(url, params, headers))
                     for url, params, headers in (calls if isinstance(calls, list) else [calls])]
        points = [point for *_, body in responses for point in parse(body, route)]
        with conn.transaction(), conn.cursor() as cur:
            for url, params, status, content_type, body in responses:
                payload_id = store.record_payload(cur, supplier, sid, redact(url, params), status, content_type, body)
            if route["method"] == "alfred":
                rows = plan.alfred_rows(points, route, catalog, now)
            else:
                rows = plan.per_period_rows(points, route, catalog, now, store.latest_values(cur, sid))
            vintages, observations = store.write_rows(cur, sid, supplier, payload_id, route, rows)
            message = f"{len(points)} points lus, {vintages} vintages et {observations} observations ajoutés"
            store.finish(cur, sid, "ok", vintages, observations, payload_id, message)
        return "ok", vintages, observations, message
    except Exception as exc:  # noqa: BLE001 — l'erreur est journalisée, la série suivante continue
        message = f"{type(exc).__name__} : {exc}"
        with conn.transaction(), conn.cursor() as cur:
            store.finish(cur, sid, "error", 0, 0, payload_id, message[:2000])
        return "error", 0, 0, message


def run(conn, codes=None, force=False, fetch=http_get, log=print):
    """Ingère toutes les routes (ou celles de codes). Retourne le nombre de séries en erreur."""
    selected = [r for r in routes.ROUTES if not codes or r["code"] in codes]
    unknown = set(codes or ()) - {r["code"] for r in selected}
    if unknown:
        raise SystemExit(f"Aucune route pour : {', '.join(sorted(unknown))}")
    errors = 0
    for name in dict.fromkeys(filter(None, (routes.active_group(r["code"]) for r in selected))):
        status, _, message = releases.ingest_group(conn, name, routes.RELEASE_GROUPS[name], fetch)
        errors += status == "error"
        log(f"{name:7} {status:8} {message}")
    for route in selected:
        if routes.active_group(route["code"]):
            continue
        status, vintages, observations, message = ingest_route(conn, route, fetch=fetch, force=force, log=log)
        errors += status == "error"
        log(f"{route['code']:7} {status:8} {message}")
    return errors
