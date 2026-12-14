"""Entrées publiques du moteur hors catalogue : python -m engine ingest.

Les grandeurs qui demandent un modèle (taux neutre, croissance potentielle) sont lues chez leur
producteur public plutôt que fixées à la main (décision du 14/12/2026). S'y ajoutent la population
active (seuil d'emplois neutre) et le point mort 10 ans (chaîne 2).

La lecture réutilise les adaptateurs et la planification des vintages de db/ingest (FRED, ALFRED) ;
le fichier de la Fed de New York (HLW) a son propre lecteur, parse_hlw_rows, testable sans openpyxl.
Les valeurs vont dans engine.input_observation, datées de leur disponibilité.
"""

from __future__ import annotations

import datetime as dt
import io
from decimal import Decimal

from db.ingest import http_get, plan, redact, sources

FRED_LICENCE = "Domaine public (données de la Réserve fédérale ou du BLS via FRED), citer la source."
HLW_URL = ("https://www.newyorkfed.org/medialibrary/media/research/economists/williams/data/"
           "Holston_Laubach_Williams_current_estimates.xlsx")
HLW_LICENCE = "Réutilisation libre en citant la Fed de New York (Holston, Laubach et Williams, 2023)."
SEP_TIMING = {"lag_days": 0, "time": "14:00", "tz": "America/New_York"}   # projections publiées à 14 h
HLW_TIMING = {"lag_days": 75, "time": "14:00", "tz": "America/New_York"}  # trimestre publié 2 à 2,5 mois après sa fin

INPUTS = [
    dict(code="T10YIE", adapter="fred", source_key="T10YIE", zone="US", unit="pct",
         label="Point mort d'inflation à 10 ans (Treasury nominal − TIPS)", producer="Federal Reserve Board (H.15) via FRED",
         model_based=False, purpose="Chaîne 2 : désancrage des anticipations (niveau et variation en percentile)",
         history_start="2005-01-01", frequency="daily", timing={"lag_days": 1, "time": "16:30", "tz": "America/New_York"},
         licence=FRED_LICENCE),
    dict(code="CLF16OV", adapter="fred_alfred", source_key="CLF16OV", zone="US", unit="thousand_persons",
         label="Population active civile (enquête ménages, CVS)", producer="BLS via FRED/ALFRED", model_based=False,
         purpose="Seuil d'emplois neutre : croissance de la population active sur 12 mois, ramenée au mois (chaîne 6)",
         history_start="2005-01-01", frequency="monthly", catalog={"release_time": dt.time(8, 30), "release_timezone": "America/New_York"},
         first_stage="p1", revision_stage="seasonal_revision", licence=FRED_LICENCE),
    dict(code="GDPC1MDLR", adapter="fred", source_key="GDPC1MDLR", zone="US", unit="pct",
         label="Croissance du PIB réel de longue période, médiane des projections du FOMC (SEP)", producer="FOMC via FRED",
         model_based=True, purpose="Croissance potentielle US : seuil de GDPNow", history_start="2009-01-01",
         frequency="daily", timing=SEP_TIMING, licence=FRED_LICENCE),
    dict(code="FEDTARMDLR", adapter="fred", source_key="FEDTARMDLR", zone="US", unit="pct",
         label="Taux des fed funds de longue période, médiane des projections du FOMC (SEP)", producer="FOMC via FRED",
         model_based=True, purpose="Taux neutre réel implicite du FOMC (avec PCECTPIMDLR)", history_start="2012-01-01",
         frequency="daily", timing=SEP_TIMING, licence=FRED_LICENCE),
    dict(code="PCECTPIMDLR", adapter="fred", source_key="PCECTPIMDLR", zone="US", unit="pct",
         label="Inflation PCE de longue période, médiane des projections du FOMC (SEP)", producer="FOMC via FRED",
         model_based=True, purpose="Taux neutre réel implicite du FOMC (avec FEDTARMDLR)", history_start="2009-01-01",
         frequency="daily", timing=SEP_TIMING, licence=FRED_LICENCE),
    dict(code="HLW_RSTAR_US", adapter="hlw", column=("Natural Rate (r*)", "US"), zone="US", unit="pct",
         label="Taux d'intérêt naturel réel r* des États-Unis (modèle HLW, estimation unilatérale)",
         producer="Fed de New York", model_based=True, purpose="Taux neutre réel US (zone neutre)",
         history_start="2000-01-01", timing=HLW_TIMING, licence=HLW_LICENCE, min_interval_hours=20),
    dict(code="HLW_RSTAR_EA", adapter="hlw", column=("Natural Rate (r*)", "Euro Area"), zone="EZ", unit="pct",
         label="Taux d'intérêt naturel réel r* de la zone euro (modèle HLW, estimation unilatérale)",
         producer="Fed de New York", model_based=True, purpose="Taux neutre réel de la zone euro (zone neutre)",
         history_start="2000-01-01", timing=HLW_TIMING, licence=HLW_LICENCE, min_interval_hours=20),
]


def by_code():
    return {spec["code"]: spec for spec in INPUTS}


def source_url(spec):
    if spec["adapter"] == "hlw":
        return HLW_URL
    return f"https://fred.stlouisfed.org/series/{spec['source_key']}"


# ---------- Fichier HLW (Fed de New York) --------------------------------------------------------

def quarter_end(start: dt.date) -> dt.date:
    month = start.month + 2
    nxt = dt.date(start.year + (month // 12), month % 12 + 1, 1)
    return nxt - dt.timedelta(days=1)


def parse_hlw_rows(rows, column):
    """Lignes de la feuille « HLW Estimates » → Points trimestriels de la colonne (groupe, pays).

    Une ligne d'en-tête porte les groupes (« Natural Rate (r*) »), la suivante les pays (« US », « Euro Area »)
    et commence par « Date ». Les valeurs « NA » sont ignorées.
    """
    group, country = column
    rows = [list(r) for r in rows]
    header = next((i for i, r in enumerate(rows) if r and str(r[0]).strip() == "Date"), None)
    if header is None or header == 0:
        raise sources.ParseError("En-tête « Date » introuvable dans la feuille HLW Estimates")
    groups, countries = rows[header - 1], rows[header]
    current, position = None, None
    for i, name in enumerate(countries):
        if i < len(groups) and groups[i]:
            current = str(groups[i]).strip()
        if current == group and name and str(name).strip() == country:
            position = i
            break
    if position is None:
        raise sources.ParseError(f"Colonne {group} / {country} introuvable dans la feuille HLW Estimates")
    points = []
    for r in rows[header + 1:]:
        if not r or r[0] is None:
            continue
        day = r[0].date() if isinstance(r[0], dt.datetime) else r[0]
        if not isinstance(day, dt.date):
            continue
        value = r[position] if position < len(r) else None
        if value in (None, "", "NA"):
            continue
        points.append(sources.Point(day, quarter_end(day), Decimal(str(value))))
    return points


def hlw_parse(body, spec):
    import openpyxl  # dépendance du chargeur (db/requirements.txt)

    workbook = openpyxl.load_workbook(io.BytesIO(body), read_only=True, data_only=True)
    if "HLW Estimates" not in workbook.sheetnames:
        raise sources.ParseError("Feuille « HLW Estimates » absente du fichier de la Fed de New York")
    rows = list(workbook["HLW Estimates"].iter_rows(values_only=True))
    first = dt.date.fromisoformat(spec["history_start"])
    return [p for p in parse_hlw_rows(rows, spec["column"]) if p.period_start >= first]


def fetch_points(spec, since, fetch=http_get):
    """Appelle le producteur et renvoie (points, [(url sans clé, statut, corps)])."""
    if spec["adapter"] == "hlw":
        status, _, body = fetch(HLW_URL, {}, {})
        return hlw_parse(body, spec), [(HLW_URL, status, body)]
    request, parse = sources.ADAPTERS[spec["adapter"]]
    url, params, headers = request(spec, since)
    status, _, body = fetch(url, params, headers)
    return parse(body, spec), [(redact(url, params), status, body)]


# ---------- Écriture ------------------------------------------------------------------------------

def sync_spec(cur, spec):
    cur.execute(
        """
        INSERT INTO engine.input_series (input_code, label, zone, unit, producer, source_url, licence, model_based, purpose)
        VALUES (%(code)s, %(label)s, %(zone)s, %(unit)s, %(producer)s, %(url)s, %(licence)s, %(model)s, %(purpose)s)
        ON CONFLICT (input_code) DO UPDATE SET label = EXCLUDED.label, zone = EXCLUDED.zone, unit = EXCLUDED.unit,
          producer = EXCLUDED.producer, source_url = EXCLUDED.source_url, licence = EXCLUDED.licence,
          model_based = EXCLUDED.model_based, purpose = EXCLUDED.purpose
        """,
        {"code": spec["code"], "label": spec["label"], "zone": spec["zone"], "unit": spec["unit"],
         "producer": spec["producer"], "url": source_url(spec), "licence": spec["licence"],
         "model": spec["model_based"], "purpose": spec["purpose"]},
    )


def latest_values(cur, code):
    cur.execute("SELECT period_start, value FROM engine.input_as_of(%s, 'infinity')", (code,))
    return dict(cur.fetchall())


def write_rows(cur, code, rows):
    """Lignes planifiées (db.ingest.plan.Row) → engine.input_observation. Idempotent ; renvoie le nombre ajouté."""
    added = 0
    for r in rows:
        if r.value is None:
            continue  # « . » chez FRED : pas de valeur, rien à stocker
        cur.execute(
            """
            INSERT INTO engine.input_observation (input_code, period_start, period_end, value, available_at,
                                                  publication_type, is_reconstructed, note)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT DO NOTHING
            """,
            (code, r.period_start, r.period_end, r.value, r.available_at, r.publication_type, r.is_reconstructed, r.note),
        )
        added += cur.rowcount
    return added


def plan_rows(spec, points, now, latest):
    if spec["adapter"] == "fred_alfred":
        return plan.alfred_rows(points, spec, spec["catalog"], now)
    route = dict(spec, first_stage="final")
    return plan.per_period_rows(points, route, {}, now, latest)


def ingest_one(conn, spec, fetch=http_get, now=None, force=False):
    """Une entrée : (statut, lignes ajoutées, message). L'échec d'une entrée n'arrête pas les autres."""
    now = now or dt.datetime.now(dt.timezone.utc)
    with conn.transaction(), conn.cursor() as cur:
        sync_spec(cur, spec)
        cur.execute("SELECT last_success_at FROM engine.input_series WHERE input_code = %s", (spec["code"],))
        last_success = cur.fetchone()[0]
    if not force and last_success and now - last_success < dt.timedelta(hours=spec.get("min_interval_hours", 0)):
        return "skipped", 0, "pas encore dû"
    try:
        with conn.cursor() as cur:
            latest = latest_values(cur, spec["code"])
        since = None if spec["adapter"] in ("fred_alfred", "hlw") or not latest else plan.incremental_start(spec, max(latest))
        points, _responses = fetch_points(spec, since, fetch)
        with conn.transaction(), conn.cursor() as cur:
            added = write_rows(cur, spec["code"], plan_rows(spec, points, now, latest))
            cur.execute("UPDATE engine.input_series SET last_run_at = now(), last_success_at = now(), last_error = NULL "
                        "WHERE input_code = %s", (spec["code"],))
        return "ok", added, f"{len(points)} points lus, {added} valeurs ajoutées"
    except Exception as exc:  # noqa: BLE001 — journalisé, l'entrée suivante continue
        message = f"{type(exc).__name__} : {exc}"
        with conn.transaction(), conn.cursor() as cur:
            cur.execute("UPDATE engine.input_series SET last_run_at = now(), last_error = %s WHERE input_code = %s",
                        (message[:2000], spec["code"]))
        return "error", 0, message


def ingest(conn, codes=None, force=False, fetch=http_get, log=print):
    """Ingère toutes les entrées (ou celles de codes). Renvoie le nombre d'entrées en erreur."""
    selected = [s for s in INPUTS if not codes or s["code"] in codes]
    errors = 0
    for spec in selected:
        status, added, message = ingest_one(conn, spec, fetch=fetch, force=force)
        errors += status == "error"
        log(f"{spec['code']:12} {status:8} {message}")
    return errors
