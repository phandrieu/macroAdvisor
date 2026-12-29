"""Collecte par publications complètes : tous les mois d'un groupe de séries, tels que publiés à une même date.

Une partie pure (plan_releases, testée par test/test_db_releases.py) reconstitue chaque publication à partir des
dates de validité d'ALFRED. L'autre partie (ingest_group) charge les nouvelles par obs.load_release, puis les
relit avec un second téléchargement (obs.verify_release). Tout est accepté ou annulé en bloc.
Groupes : RELEASE_GROUPS dans db/ingest/routes.py. Documentation : docs/database/ingestion.md.
"""

from __future__ import annotations

import datetime as dt
import gzip
import json
from dataclasses import dataclass
from zoneinfo import ZoneInfo

from . import routes, sources, store

TIME_ZONE = "America/New_York"


class ReleaseError(Exception):
    """La collecte s'arrête : une personne doit regarder."""


@dataclass(frozen=True)
class Release:
    """Une publication du groupe : jour, type, et toutes les valeurs de chaque série."""

    day: dt.date
    kind: str            # baseline, regular ou interim (voir obs.release.kind)
    new_months: int
    yearly: bool         # révision annuelle, déduite : voir is_yearly
    values: dict         # {code: {premier jour du mois: valeur ou None}}


def month_number(day):
    return day.year * 12 + day.month


def is_yearly(day, newest, before, after):
    """Révision annuelle déduite : publiée de janvier à mars, elle modifie des mois plus anciens que les trois
    derniers (les seuls qu'une publication ordinaire de l'emploi révise)."""
    return day.month <= 3 and any(
        month_number(month) < month_number(newest) - 2 and value != before.get(code, {}).get(month, value)
        for code, months in after.items() for month, value in months.items())


def plan_releases(points_by_code, first_release):
    """Publications complètes, de la dernière avant first_release (l'historique de départ) à la plus récente."""
    days = sorted({p.realtime_start for points in points_by_code.values() for p in points})
    earlier = [d for d in days if d < first_release]
    if not earlier:
        raise ReleaseError(f"aucune publication avant le {first_release} : historique de départ introuvable")
    releases, before = [], None
    for day in [earlier[-1], *(d for d in days if d >= first_release)]:
        values = {code: {p.period_start: p.value for p in points if p.realtime_start <= day <= p.realtime_end}
                  for code, points in points_by_code.items()}
        if values == before:
            continue
        newest = max((m for months in values.values() for m in months), default=None)
        if newest is None:
            raise ReleaseError(f"aucune valeur le {day}")
        if before is None:
            releases.append(Release(day, "baseline", 1, False, values))
        else:
            added = month_number(newest) - month_number(previous)
            releases.append(Release(day, "regular" if added else "interim", added or 1,
                                    is_yearly(day, newest, before, values), values))
        before, previous = values, newest
    return releases


def published_text(day, now):
    """(date à écrire, vue en direct ?). Le jour même, la seule heure sûre est celle où nous voyons la publication.
    Ensuite, seul le jour est connu : elle devient visible à minuit suivant."""
    midnight = dt.datetime.combine(day + dt.timedelta(days=1), dt.time(0), ZoneInfo(TIME_ZONE))
    return (str(day), False) if midnight <= now else (now.isoformat(), True)


def as_data(release, units):
    """Valeurs au format attendu par obs.load_release."""
    def number(value):
        return None if value is None else int(value) if value == value.to_integral_value() else float(value)
    return json.dumps({code: {"unit": units[code], "values": {str(m): number(v) for m, v in sorted(months.items())}}
                       for code, months in release.values.items()})


def download(members, fetch):
    """Télécharge chaque série. Retourne ({code: points}, archive compressée des réponses brutes)."""
    points, raw = {}, {}
    for route in members:
        request, parse = sources.ADAPTERS[route["adapter"]]
        *_, body = fetch(*request(route, None))
        points[route["code"]] = parse(body, route)
        raw[route["code"]] = body.decode("utf-8")
    return points, gzip.compress(json.dumps(raw, sort_keys=True).encode("utf-8"), mtime=0)


def sync_rules(cur, name, group, series_ids):
    """Écrit la règle de chaque série et les mois jamais publiés déclarés dans RELEASE_GROUPS."""
    for sid in series_ids.values():
        cur.execute("INSERT INTO obs.release_rule VALUES (%s, %s, %s, %s) ON CONFLICT DO NOTHING",
                    (sid, name, group["numbered"], group["history_start"]))
        for month, reason in group["gaps"].items():
            cur.execute("INSERT INTO obs.approved_gap VALUES (%s, %s, %s) ON CONFLICT DO NOTHING", (sid, month, reason))


def pending(cur, name, planned):
    """Publications à charger. Refuse de continuer si la base et l'archive racontent deux histoires différentes."""
    cur.execute("SELECT published_on FROM obs.release r WHERE release_group = %s AND cancelled_at IS NOT NULL AND root_id IS NULL "
                "AND NOT EXISTS (SELECT 1 FROM obs.release x WHERE x.refiles_id = r.release_id)", (name,))
    cancelled = {row[0] for row in cur.fetchall()}
    if cancelled & {r.day for r in planned}:
        raise ReleaseError(f"publication annulée à recharger par une personne : {sorted(map(str, cancelled))}")
    cur.execute("SELECT DISTINCT published_on FROM obs.release WHERE release_group = %s AND cancelled_at IS NULL", (name,))
    loaded = {row[0] for row in cur.fetchall()}
    if not loaded:
        return planned
    expected = {r.day for r in planned if r.day <= max(loaded)}
    if expected != loaded:
        raise ReleaseError(f"publications différentes entre la base et l'archive : {sorted(map(str, expected ^ loaded))}")
    return [r for r in planned if r.day > max(loaded)]


def check(cur, release_id, published, release, units):
    """Compare une publication stockée avec la source ; la rend visible si tout est égal."""
    cur.execute("SELECT * FROM obs.verify_release(%s, %s, %s, %s, %s::jsonb)",
                (release_id, published, release.kind, release.yearly, as_data(release, units)))
    gaps = cur.fetchall()
    if gaps:  # sans les valeurs : ce message est lisible par l'agent
        raise ReleaseError(f"publication du {release.day} différente de la source ({len(gaps)} écart(s)), par exemple {gaps[0][0]} {gaps[0][1] or ''}")


def check_last(cur, name, planned, units):
    """La dernière publication déjà chargée est-elle toujours égale à l'archive ?"""
    cur.execute("SELECT release_id, published_on, to_char(available_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') || '+00' "
                "FROM obs.active_releases() WHERE release_group = %s ORDER BY available_at DESC LIMIT 1", (name,))
    row = cur.fetchone()
    if row:
        check(cur, row[0], row[2], next(r for r in planned if r.day == row[1]), units)


def ingest_group(conn, name, group, fetch, now=None):
    """Charge les nouvelles publications d'un groupe. Retourne (statut, publications ajoutées, message)."""
    members = [routes.by_code()[code] for code in group["codes"]]
    units = {r["code"]: r["unit"] for r in members}
    with conn.transaction(), conn.cursor() as cur:
        entries = {r["code"]: store.catalog_entry(cur, r["code"]) for r in members}
        supplier = store.supplier_id(cur, members[0]["supplier"])
        if supplier is None or None in entries.values():
            return "skipped", 0, "Série ou fournisseur absent du catalogue : chargez le classeur (python -m db load)."
        series_ids = {code: entry["series_id"] for code, entry in entries.items()}
        for route in members:
            store.sync_route(cur, series_ids[route["code"]], supplier, route, routes.source_url(route))
    try:
        first, archive = download(members, fetch)
        second, _ = download(members, fetch)
        now = now or dt.datetime.now(dt.timezone.utc)  # après les téléchargements : jamais avant de l'avoir vue
        first_day = dt.date.fromisoformat(group["first_release"])
        planned, control = plan_releases(first, first_day), {r.day: r for r in plan_releases(second, first_day)}
        with conn.transaction(), conn.cursor() as cur:
            sync_rules(cur, name, group, series_ids)
            new = pending(cur, name, planned)
            check_last(cur, name, planned, units)
            payload = store.record_payload(cur, supplier, None, f"ALFRED, groupe {name}", 200, "application/gzip", archive) if new else None
            for release in new:
                if release.day not in control:
                    raise ReleaseError(f"publication du {release.day} absente du second téléchargement")
                published, seen = published_text(release.day, now)
                cur.execute("SELECT obs.load_release(%s, %s, %s, %s, %s, %s, %s::jsonb, %s, %s, %s, p_first_seen => %s, p_time_zone => %s)",
                            (name, release.day, published, release.kind, release.yearly, supplier, as_data(release, units),
                             payload, not seen, release.new_months, seen, TIME_ZONE))
                check(cur, cur.fetchone()[0], published, control[release.day], units)
            message = f"groupe {name} : {len(new)} publication(s) complète(s) ajoutée(s) et vérifiée(s)"
            for code, sid in series_ids.items():
                store.finish(cur, sid, "ok", len(new), sum(len(r.values[code]) for r in new), payload, message)
        return "ok", len(new), message
    except Exception as exc:  # noqa: BLE001 — l'erreur est journalisée, le groupe suivant continue
        message = f"{type(exc).__name__} : {exc}"
        with conn.transaction(), conn.cursor() as cur:
            for sid in series_ids.values():
                store.finish(cur, sid, "error", 0, 0, None, message[:2000])
        return "error", 0, message
