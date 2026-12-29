"""Taux souverains de référence pour le panneau « Sovereign yields » du Desk : python -m db yields.

Un appel à Bonds API par maturité, pour les cinq pays à la fois, donc 5 appels par passe. On garde seulement les jours
terminés, et on n'écrit une valeur que si elle est nouvelle ou différente de la dernière reçue. Rien n'est complété :
un jour ou une maturité absents restent absents. Documentation : docs/database/ingestion.md.
"""

import datetime as dt
import json

from . import sources, store
from .routes import BONDS

COUNTRIES = ("US", "FR", "DE", "IT", "ES")
MATURITIES = (2, 5, 7, 10, 30)
HISTORY_DAYS = 365


def parse(body, maturity, today):
    """Réponse de /timeseries -> [(pays, maturité, jour, taux)]. Refuse une réponse ou un taux illisible."""
    data = json.loads(body, parse_float=str, parse_int=str)
    groups = (data.get("series") or data.get("timeseries")) if isinstance(data, dict) else None
    if not isinstance(groups, list) or data.get("success") is False:
        raise sources.ParseError("Bonds API : réponse sans série")
    rows = []
    for group in groups:
        country = group.get("country")
        if country not in COUNTRIES or group.get("maturity", f"{maturity}Y") != f"{maturity}Y":
            raise sources.ParseError(f"Bonds API : série inattendue ({country} {group.get('maturity')})")
        for point in group.get("timeseries", []):
            day = dt.date.fromisoformat(point["date"][:10])
            if point["yield"] is not None and day < today:   # la journée en cours n'est pas une clôture
                rows.append((country, maturity, day, sources.to_decimal(point["yield"])))
    return rows


def write(cur, rows):
    """Ajoute les valeurs nouvelles ou corrigées ; retourne leur nombre."""
    added = 0
    for row in rows:
        cur.execute(
            """INSERT INTO obs.sovereign_yield (country, maturity_years, day, yield_pct)
               SELECT %(c)s, %(m)s, %(d)s, %(y)s
               WHERE %(y)s IS DISTINCT FROM (SELECT yield_pct FROM agent.sovereign_yields
                                             WHERE country = %(c)s AND maturity_years = %(m)s AND day = %(d)s)""",
            dict(zip("cmdy", row)))
        added += cur.rowcount
    return added


def run(conn, fetch, today=None, log=print):
    """Collecte les cinq maturités, chacune dans sa transaction. Retourne le nombre de maturités en erreur."""
    today = today or dt.datetime.now(dt.timezone.utc).date()
    headers = {"X-API-Key": sources.key("BONDS_API_KEY")}
    url, errors = sources.BONDS_BASE + "timeseries", 0
    for maturity in MATURITIES:
        params = {"countries": ",".join(COUNTRIES), "maturity": f"{maturity}Y",
                  "start": (today - dt.timedelta(days=HISTORY_DAYS)).isoformat(), "end": today.isoformat()}
        try:
            status, content_type, body = fetch(url, params, headers)
            rows = parse(body, maturity, today)
            with conn.transaction(), conn.cursor() as cur:
                supplier = store.supplier_id(cur, BONDS)
                if supplier is not None:   # sinon le catalogue n'est pas chargé : pas de journal de la réponse
                    store.record_payload(cur, supplier, None, f"{url}?maturity={maturity}Y", status, content_type, body)
                added = write(cur, rows)
            missing = [c for c in COUNTRIES if c not in {row[0] for row in rows}]
            log(f"{maturity:>2}Y  ok     {len(rows)} taux lus, {added} ajoutés" + (f" ; absents : {', '.join(missing)}" if missing else ""))
        except Exception as exc:  # noqa: BLE001 — une maturité en échec n'empêche pas les autres
            errors += 1
            log(f"{maturity:>2}Y  error  {type(exc).__name__} : {exc}")
    return errors
