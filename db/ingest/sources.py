"""Adaptateurs des API publiques : construction de l'appel et lecture de la réponse.

Chaque adaptateur fournit deux fonctions pures :
- request(route, since) → (url, params, headers), ou une liste de ces triplets : les appels à faire, clé incluse ;
- parse(body) → liste de Point : périodes et valeurs lues dans la réponse.

Bibliothèque standard uniquement (xlrd est importé à la demande pour le fichier .xls de la Fed de New York),
pour que les tests unitaires tournent sans dépendance.
"""

from __future__ import annotations

import calendar
import csv
import datetime as dt
import io
import json
import os
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation

FRED_BASE = "https://api.stlouisfed.org/fred/series/observations"
EUROSTAT_BASE = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/"
ECB_BASE = "https://data-api.ecb.europa.eu/service/data/"
BUNDESBANK_BASE = "https://api.statistiken.bundesbank.de/rest/data/"
NYFED_ACM_URL = "https://www.newyorkfed.org/medialibrary/media/research/data_indicators/ACMTermPremium.xls"
BONDS_BASE = "https://bonds-api.com/api/v1/"
ALFRED_ORIGIN = "1776-07-04"


class MissingKey(Exception):
    """La clé d'API nécessaire n'est pas dans l'environnement."""


class ParseError(Exception):
    """La réponse du fournisseur n'a pas la forme attendue."""


@dataclass(frozen=True)
class Point:
    """Une valeur lue chez le fournisseur.

    realtime_start et realtime_end ne sont renseignés que par ALFRED : premier et dernier jours où cette valeur
    était la valeur publiée.
    value None signifie « pas de valeur » : missing_reason dit pourquoi.
    """

    period_start: dt.date
    period_end: dt.date
    value: Decimal | None
    realtime_start: dt.date | None = None
    missing_reason: str | None = None
    realtime_end: dt.date | None = None


def key(name):
    value = os.environ.get(name)
    if not value:
        raise MissingKey(f"{name} absente de l'environnement (.env ou secrets du déploiement)")
    return value


def to_decimal(text):
    if text is None:
        return None
    text = str(text).strip().replace(",", ".")
    if text in ("", ".", "NaN", "NA"):
        return None
    try:
        return Decimal(text)
    except InvalidOperation as exc:
        raise ParseError(f"Valeur illisible : {text!r}") from exc


def period_bounds(label):
    """« 2026-11-03 » → jour ; « 2026-11 » → mois ; « 2026-Q3 » → trimestre."""
    label = label.strip()
    if len(label) == 10:
        day = dt.date.fromisoformat(label)
        return day, day
    if len(label) == 7 and label[4] == "-" and label[5:].isdigit():
        year, month = int(label[:4]), int(label[5:])
        return dt.date(year, month, 1), dt.date(year, month, calendar.monthrange(year, month)[1])
    if len(label) == 7 and label[4:6] in ("-Q", "Q"):
        year, quarter = int(label[:4]), int(label[-1])
        start = dt.date(year, 3 * quarter - 2, 1)
        end_month = 3 * quarter
        return start, dt.date(year, end_month, calendar.monthrange(year, end_month)[1])
    raise ParseError(f"Période illisible : {label!r}")


def fred_period(date_text, frequency):
    """FRED date chaque période par son premier jour : on retrouve la fin selon la fréquence."""
    start = dt.date.fromisoformat(date_text)
    if frequency == "monthly":
        return start, start.replace(day=calendar.monthrange(start.year, start.month)[1])
    if frequency == "quarterly":
        end_month = start.month + 2
        return start, dt.date(start.year, end_month, calendar.monthrange(start.year, end_month)[1])
    return start, start


# --- FRED / ALFRED -------------------------------------------------------------------------------

def fred_alfred_request(route, since):
    params = {
        "series_id": route["source_key"], "file_type": "json", "api_key": key("FRED_API_KEY"),
        "observation_start": route["history_start"],
        # Toujours tout l'historique des vintages : quelques centaines de Ko, et le stade de chaque vintage
        # (nouvelle période ou simple révision) ne se calcule bien qu'avec l'historique complet.
        "realtime_start": ALFRED_ORIGIN, "realtime_end": "9999-12-31",
    }
    return FRED_BASE, params, {}


def fred_alfred_parse(body, route):
    data = json.loads(body)
    if "observations" not in data:
        raise ParseError(data.get("error_message", "Réponse FRED sans observations"))
    points = []
    for row in data["observations"]:
        start, end = fred_period(row["date"], route.get("frequency", "monthly"))
        value = to_decimal(row["value"])
        points.append(Point(start, end, value, dt.date.fromisoformat(row["realtime_start"]),
                            None if value is not None else "FRED : pas de valeur (« . ») dans ce vintage",
                            dt.date.fromisoformat(row["realtime_end"])))
    return points


def fred_request(route, since):
    params = {
        "series_id": route["source_key"], "file_type": "json", "api_key": key("FRED_API_KEY"),
        "observation_start": (since or dt.date.fromisoformat(route["history_start"])).isoformat(),
    }
    return FRED_BASE, params, {}


def fred_parse(body, route):
    data = json.loads(body)
    if "observations" not in data:
        raise ParseError(data.get("error_message", "Réponse FRED sans observations"))
    points = []
    for row in data["observations"]:
        value = to_decimal(row["value"])
        if value is None:
            continue  # jour férié ou marché fermé : FRED écrit « . », on ne stocke rien.
        start, end = fred_period(row["date"], route.get("frequency", "daily"))
        points.append(Point(start, end, value))
    return points


# --- Eurostat (JSON-stat 2.0) --------------------------------------------------------------------

def eurostat_request(route, since):
    params = dict(route["params"])
    params["sinceTimePeriod"] = (since or dt.date.fromisoformat(route["history_start"])).strftime("%Y-%m")
    return EUROSTAT_BASE + route["dataset"], params, {}


def eurostat_parse(body, route):
    data = json.loads(body)
    if "value" not in data or "id" not in data:
        raise ParseError(data.get("error", {}).get("label", "Réponse Eurostat sans valeurs") if isinstance(data.get("error"), dict) else "Réponse Eurostat sans valeurs")
    ids, sizes = data["id"], data["size"]
    for dim, size in zip(ids, sizes):
        if dim != "time" and size != 1:
            raise ParseError(f"Dimension {dim} non filtrée ({size} valeurs) : préciser les paramètres")
    time_index = data["dimension"]["time"]["category"]["index"]
    stride = 1
    for dim, size in reversed(list(zip(ids, sizes))):
        if dim == "time":
            break
        stride *= size
    points = []
    for label, position in sorted(time_index.items(), key=lambda item: item[1]):
        raw = data["value"].get(str(position * stride))
        if raw is None:
            continue
        start, end = period_bounds(label)
        points.append(Point(start, end, Decimal(str(raw))))
    return points


# --- BCE (SDMX, CSV) -----------------------------------------------------------------------------

def ecb_request(route, since):
    start = since or dt.date.fromisoformat(route["history_start"])
    return ECB_BASE + route["source_key"], {"format": "csvdata", "startPeriod": start.isoformat()}, {}


def ecb_parse(body, route):
    text = body.decode("utf-8-sig") if isinstance(body, bytes) else body
    rows = list(csv.DictReader(io.StringIO(text)))
    if rows and "OBS_VALUE" not in rows[0]:
        raise ParseError("CSV BCE sans colonne OBS_VALUE")
    area = route.get("ref_area")
    points = []
    for row in rows:
        if area and row.get("REF_AREA") != area:
            continue
        value = to_decimal(row["OBS_VALUE"])
        if value is None:
            continue
        start, end = period_bounds(row["TIME_PERIOD"])
        points.append(Point(start, end, value))
    return points


# --- Bundesbank (SDMX, CSV allemand) -------------------------------------------------------------

def bundesbank_request(route, since):
    start = since or dt.date.fromisoformat(route["history_start"])
    return BUNDESBANK_BASE + route["source_key"], {"format": "csv", "lang": "en", "startPeriod": start.isoformat()}, {}


def bundesbank_parse(body, route):
    text = body.decode("utf-8-sig") if isinstance(body, bytes) else body
    # lang=en : séparateur « , » et point décimal ; format allemand : « ; » et virgule décimale.
    separator = ";" if ";" in text.splitlines()[0] else ","
    points = []
    for line in text.splitlines():
        cells = line.split(separator)
        label = cells[0].strip().strip('"')
        if len(label) not in (7, 10) or not label[:4].isdigit() or label[4] != "-":
            continue  # en-têtes : titre, unité, date de mise à jour…
        value = to_decimal(cells[1] if len(cells) > 1 else None)
        if value is None:
            continue  # « . » : pas de valeur ce jour-là
        start, end = period_bounds(label)
        points.append(Point(start, end, value))
    if not points and "Dezimalstellen" not in text and "Decimals" not in text:
        raise ParseError("CSV Bundesbank illisible")
    return points


# --- Fed de New York : prime de terme ACM (fichier .xls) -----------------------------------------

def nyfed_acm_request(route, since):
    return NYFED_ACM_URL, {}, {}


def nyfed_acm_parse(body, route):
    import xlrd  # fichier Excel 97 : openpyxl ne le lit pas

    sheet = xlrd.open_workbook(file_contents=body).sheet_by_name("ACM Daily")
    header = [str(v).strip() for v in sheet.row_values(0)]
    if "DATE" not in header or route["source_key"] not in header:
        raise ParseError(f"Colonnes DATE / {route['source_key']} absentes de la feuille ACM Daily")
    date_col, value_col = header.index("DATE"), header.index(route["source_key"])
    first = dt.date.fromisoformat(route["history_start"])
    points = []
    for i in range(1, sheet.nrows):
        row = sheet.row_values(i)
        day = dt.datetime.strptime(str(row[date_col]).strip(), "%d-%b-%Y").date()
        value = to_decimal(row[value_col]) if row[value_col] != "" else None
        if day >= first and value is not None:
            points.append(Point(day, day, value))
    return points


# --- Bonds API : écart de rendement entre deux pays ----------------------------------------------

BONDS_MAX_DAYS = 366  # au-delà, l'API répond 504 (essai du 14/12/2026 sur 12 ans)


def bonds_spread_request(route, since):
    """Une requête par tranche d'un an au plus (sinon l'API répond 504), jusqu'à aujourd'hui."""
    start = since or dt.date.fromisoformat(route["history_start"])
    today = dt.date.today()
    calls = []
    while start <= today:
        end = min(start + dt.timedelta(days=BONDS_MAX_DAYS - 1), today)
        params = {"country": route["country"], "benchmark": route["benchmark"], "maturity": route["maturity"],
                  "start": start.isoformat(), "end": end.isoformat()}
        calls.append((BONDS_BASE + "spread", params, {"X-API-Key": key("BONDS_API_KEY")}))
        start = end + dt.timedelta(days=1)
    return calls


def bonds_spread_parse(body, route):
    data = json.loads(body)
    if not data.get("success"):
        error = data.get("error") or data
        raise ParseError(f"Bonds API : {error}")
    rows = data.get("spreads") or ([data["data"]] if isinstance(data.get("data"), dict) else [])
    points = []
    for row in rows:
        if row.get("unit", "basis_points") != "basis_points":
            raise ParseError(f"Unité inattendue : {row.get('unit')}")
        if row.get("country_date") != row.get("benchmark_date"):
            continue  # les deux jambes ne sont pas du même jour : pas d'écart publiable
        day = dt.date.fromisoformat(row["date"])
        points.append(Point(day, day, to_decimal(row["spread_bps"])))
    return points


ADAPTERS = {
    "fred_alfred": (fred_alfred_request, fred_alfred_parse),
    "fred": (fred_request, fred_parse),
    "eurostat": (eurostat_request, eurostat_parse),
    "ecb": (ecb_request, ecb_parse),
    "bundesbank": (bundesbank_request, bundesbank_parse),
    "nyfed_acm": (nyfed_acm_request, nyfed_acm_parse),
    "bonds_spread": (bonds_spread_request, bonds_spread_parse),
}
