"""Route d'ingestion de chaque série du catalogue.

Une seule route par série : mélanger deux fournisseurs dans les mêmes périodes fausserait les vintages.
Les choix viennent de data/sources/api_sources.json (accès testés le 14/12/2026), avec deux écarts :
- les indices CPI passent par ALFRED plutôt que par l'API BLS v1, pour avoir les vintages et éviter la limite de 25 requêtes par jour ;
- l'écart BTP-Bund (D-1017) passe par Bonds API, qui le donne au jour le jour (la BCE ne le donne que par mois).

Champs :
- adapter : adaptateur de db/ingest/sources.py ;
- method : « alfred » (un vintage par date de publication ALFRED) ou « per_period » (un vintage par période) ;
- first_stage / revision_stage : stade du vintage qui publie une nouvelle période / qui ne fait que réviser ;
- timing : pour per_period, quand la valeur d'une période devient publique (jours après la fin de période,
  heure locale, fuseau). Sans timing, on prend le calendrier du catalogue (catalog.series) ;
- min_interval_hours : intervalle minimal entre deux appels (fichiers lourds, quotas).
"""

FRED = "FRED / ALFRED (Fed de St. Louis)"
EUROSTAT = "Eurostat (communiqué « euro indicators », base de données)"
ECB = "BCE (site, ECB Data Portal)"
BUNDESBANK = "Bundesbank (API statistique SDMX)"
NYFED = "Fed de New York (fichier Excel à télécharger)"
BONDS = "Bonds API (bonds-api.com)"

MONTHLY_START = "2000-01-01"
DAILY_START = "2015-01-01"

H15 = {"lag_days": 1, "time": "16:30", "tz": "America/New_York"}

DGS10_SUBSTITUTE = dict(
    adapter="fred", source_key="DGS10", supplier=FRED, unit="pct_yield", quote_type="published_value",
    method="per_period", history_start=DAILY_START, frequency="daily", first_stage="final", timing=H15,
    licence="Domaine public, citation demandée (tag FRED de DGS10).",
)

ROUTES = [
    dict(code="D-1001", adapter="fred_alfred", source_key="CPIAUCSL", supplier=FRED, unit="index_1982_84",  # US-BLS-CPI-HEA-SA
         quote_type="published_value", method="alfred", history_start=MONTHLY_START, frequency="monthly",
         first_stage="p1", revision_stage="seasonal_revision", licence="Domaine public, citer le BLS (via ALFRED)."),
    dict(code="D-1002", adapter="fred_alfred", source_key="CPIAUCNS", supplier=FRED, unit="index_1982_84",  # US-BLS-CPI-HEA-NSA
         quote_type="published_value", method="alfred", history_start=MONTHLY_START, frequency="monthly",
         first_stage="final", revision_stage="unspecified", licence="Domaine public, citer le BLS (via ALFRED)."),
    dict(code="D-1003", adapter="fred_alfred", source_key="CPILFESL", supplier=FRED, unit="index_1982_84",  # US-BLS-CPI-COR-SA
         quote_type="published_value", method="alfred", history_start=MONTHLY_START, frequency="monthly",
         first_stage="p1", revision_stage="seasonal_revision", licence="Domaine public, citer le BLS (via ALFRED)."),
    dict(code="D-1004", adapter="fred_alfred", source_key="CPILFENS", supplier=FRED, unit="index_1982_84",  # US-BLS-CPI-COR-NSA
         quote_type="published_value", method="alfred", history_start=MONTHLY_START, frequency="monthly",
         first_stage="final", revision_stage="unspecified", licence="Domaine public, citer le BLS (via ALFRED)."),
    dict(code="D-1005", adapter="eurostat", source_key="prc_hicp_fpd FLS RCH_A", supplier=EUROSTAT, unit="pct_yoy",  # EZ-ESTAT-HICP-FLASH
         quote_type="published_value", method="per_period", history_start=MONTHLY_START, first_stage="flash",
         dataset="prc_hicp_fpd", params={"geo": "EA", "coicop18": "TOTAL", "release": "FLS", "unit": "RCH_A"},
         licence="Licence ouverte avec attribution, citer Eurostat.",
         remark="Table des premières publications : chaque valeur est le flash tel que publié la première fois."),
    dict(code="D-1006", adapter="eurostat", source_key="prc_hicp_fpd FIN I25", supplier=EUROSTAT, unit="index_2025",  # EZ-ESTAT-HICP-FINAL
         quote_type="published_value", method="per_period", history_start=MONTHLY_START, first_stage="final",
         dataset="prc_hicp_fpd", params={"geo": "EA", "coicop18": "TOTAL", "release": "FIN", "unit": "I25"},
         licence="Licence ouverte avec attribution, citer Eurostat.",
         remark="Chiffre définitif tel que publié la première fois."),
    dict(code="D-1007", adapter="fred_alfred", source_key="PAYEMS", supplier=FRED, unit="thousand_jobs",  # US-BLS-NFP-P1
         quote_type="published_value", method="alfred", history_start=MONTHLY_START, frequency="monthly",
         first_stage="p1", revision_stage="benchmark", licence="Domaine public, citer le BLS (via ALFRED).",
         remark="Niveau de l'emploi. La variation P1 se calcule dans un même vintage : L_t(v_t) − L_{t−1}(v_t)."),
    dict(code="D-1008", adapter="fred_alfred", source_key="GACDFSA066MSFRBPHI", supplier=FRED, unit="points",  # US-ISM-PMIMFG
         quote_type="published_value", method="alfred", history_start=MONTHLY_START, frequency="monthly",
         first_stage="p1", revision_stage="seasonal_revision", access_status="substitut",
         substitute_label="indice d'activité générale de l'enquête manufacturière de la Fed de Philadelphie (solde CVS), pas l'ISM manufacturier",
         licence="Protégé par le droit d'auteur, citation obligatoire (tag FRED « copyrighted: citation required »)."),
    dict(code="D-1009", adapter="fred", source_key="DFEDTARU", supplier=FRED, unit="pct_per_year",  # US-FED-FFR
         quote_type="published_value", method="per_period", history_start="2008-12-16", frequency="daily",
         first_stage="final", licence="Domaine public, citer le Board.",
         remark="Borne haute de la fourchette cible ; la borne basse (DFEDTARL) est 0,25 point plus bas."),
    dict(code="D-1010", adapter="ecb", source_key="FM/D.U2.EUR.4F.KR.DFR.LEV", supplier=ECB, unit="pct_per_year",  # EZ-ECB-DFR
         quote_type="published_value", method="per_period", history_start=DAILY_START, first_stage="final",
         licence="Réutilisation libre, citer la BCE."),
    dict(code="D-1011", adapter="ecb", source_key="EST/B.EU000A2X2A25.WT", supplier=ECB, unit="pct",  # EZ-ECB-ESTR
         quote_type="published_value", method="per_period", history_start="2019-10-01", first_stage="final",
         licence="Réutilisation libre, citer la BCE.",
         remark="Une republication le jour même crée un vintage de correction."),
    dict(code="D-1012", adapter="bundesbank", source_key="BBSIS/D.I.ZAR.ZI.EUR.S1311.B.A604.R10XX.R.A.A._Z._Z.A",  # DE-EUREX-FGBL
         supplier=BUNDESBANK, unit="pct_yield", quote_type="computed", method="per_period", history_start=DAILY_START,
         first_stage="final", timing={"lag_days": 1, "time": "12:00", "tz": "Europe/Berlin"}, access_status="substitut",
         substitute_label="rendement à 10 ans des titres fédéraux allemands dérivé de la courbe Bundesbank, pas le prix du future Bund",
         licence="Réutilisation gratuite en citant la Bundesbank, sans modifier les données ; stockage et usage par une IA non mentionnés."),
    dict(DGS10_SUBSTITUTE, code="D-1013", access_status="substitut",  # US-OTC-UST10Y
         substitute_label="rendement à maturité constante 10 ans du Trésor US (H.15, DGS10), pas le rendement on-the-run OTC"),
    dict(DGS10_SUBSTITUTE, code="D-1014", access_status="substitut",  # US-CBOE-TNX
         substitute_label="rendement à maturité constante 10 ans du Trésor US (H.15, DGS10), pas l'indice TNX du Cboe (stockage interdit par le Cboe)"),
    dict(DGS10_SUBSTITUTE, code="D-1015"),  # US-UST-PAR10Y
    dict(DGS10_SUBSTITUTE, code="D-1016", access_status="substitut",  # US-CBOT-ZN
         substitute_label="rendement à maturité constante 10 ans du Trésor US (H.15, DGS10), pas le prix du future T-Note"),
    dict(code="D-1017", adapter="bonds_spread", source_key="IT-DE 10Y", supplier=BONDS, unit="bp",  # IT-CALC-BTPBUND10Y
         quote_type="computed", method="per_period", history_start=DAILY_START, first_stage="market_close",
         country="IT", benchmark="DE", maturity="10Y", min_interval_hours=20,
         timing={"lag_days": 0, "time": "23:00", "tz": "Europe/Rome"},
         licence="Conditions de Bonds API non publiées ; sources amont tradingeconomics (IT, DE 10 ans) à vérifier.",
         remark="Écart de clôture 10 ans Italie − Allemagne en points de base ; jours où les deux jambes n'ont pas la même date ignorés."),
    dict(code="D-1018", adapter="nyfed_acm", source_key="ACMTP10", supplier=NYFED, unit="pct", quote_type="computed",  # US-NYFED-ACMTP10Y
         method="per_period", history_start=DAILY_START, first_stage="final", min_interval_hours=20,
         timing={"lag_days": 7, "time": "23:59", "tz": "America/New_York"},
         licence="Réutilisation libre, mêmes conditions en cas de redistribution.",
         remark="Fichier complet remplacé à chaque mise à jour : une valeur modifiée crée un vintage de correction. Délai de publication estimé à 7 jours."),
    dict(code="D-1019", adapter="fred_alfred", source_key="GDPNOW", supplier=FRED, unit="pct_qoq_saar", quote_type="computed",  # US-ATLFED-GDPNOW
         method="alfred", history_start="2011-07-01", frequency="quarterly", first_stage="nowcast_update",
         revision_stage="nowcast_update",
         licence="Usage personnel et éducatif sans profit commercial, citer la Fed d'Atlanta (tag FRED « copyrighted: citation required »).",
         remark="Une valeur par mise à jour du modèle. Les vintages antérieurs à mai 2016 ont été chargés en bloc par ALFRED (reconstitués)."),
    dict(code="D-1020", adapter="fred", source_key="DCOILBRENTEU", supplier=FRED, unit="usd_per_bbl", quote_type="published_value",  # GLOBAL-ICE-BRENT
         method="per_period", history_start=DAILY_START, frequency="daily", first_stage="final",
         timing={"lag_days": 7, "time": "12:00", "tz": "America/New_York"}, access_status="substitut",
         substitute_label="prix spot du Brent Europe FOB publié par l'EIA, pas le future ICE Brent",
         licence="Domaine public, citation demandée (source EIA)."),
    dict(code="D-1021", adapter="fred", source_key="DCOILBRENTEU", supplier=FRED, unit="usd_per_bbl", quote_type="published_value",  # GLOBAL-NYMEX-BRENT
         method="per_period", history_start=DAILY_START, frequency="daily", first_stage="final",
         timing={"lag_days": 7, "time": "12:00", "tz": "America/New_York"}, access_status="substitut",
         substitute_label="prix spot du Brent Europe FOB publié par l'EIA, pas le future NYMEX Brent",
         licence="Domaine public, citation demandée (source EIA)."),
    dict(code="D-1022", adapter="eurostat", source_key="ei_bssi_m_r2 DE BS-ESI-I SA", supplier=EUROSTAT, unit="points",  # DE-ZEW-SENTIMENT
         quote_type="published_value", method="per_period", history_start=MONTHLY_START, first_stage="final",
         dataset="ei_bssi_m_r2", params={"geo": "DE", "indic": "BS-ESI-I", "s_adj": "SA"},
         timing={"lag_days": 0, "time": "11:00", "tz": "Europe/Brussels"}, access_status="substitut",
         substitute_label="indicateur du sentiment économique (ESI) de la Commission pour l'Allemagne, pas le ZEW",
         licence="Licence ouverte avec attribution, citer Eurostat et la Commission."),
]

# Séries publiées ensemble et stockées par publications complètes (db/ingest/releases.py).
# - active : False = la série garde sa route ci-dessus. Passer à True est une décision de l'équipe ;
# - numbered : la 1re, 2e et 3e estimation ont un sens (emploi seulement) ;
# - history_start : premier mois exigé ; first_release : la dernière publication avant ce jour est l'historique de départ ;
# - gaps : mois jamais publiés, {"AAAA-MM-01": "raison"}, approuvés par une personne. Sans cela, la collecte s'arrête.
RELEASE_GROUPS = {
    "us_jobs": dict(codes=["D-1007"], active=False, numbered=True,                                 # US-BLS-NFP-P1
                    history_start=MONTHLY_START, first_release="2016-01-01", gaps={}),
    "us_cpi": dict(codes=["D-1001",  # US-BLS-CPI-HEA-SA
                          "D-1002",  # US-BLS-CPI-HEA-NSA
                          "D-1003",  # US-BLS-CPI-COR-SA
                          "D-1004"],  # US-BLS-CPI-COR-NSA
                   active=False, numbered=False,
                   history_start=MONTHLY_START, first_release="2016-01-01", gaps={}),
}

SOURCE_URLS = {
    "fred_alfred": "https://api.stlouisfed.org/fred/series/observations?series_id={source_key}&realtime_start=…&realtime_end=9999-12-31",
    "fred": "https://api.stlouisfed.org/fred/series/observations?series_id={source_key}",
    "eurostat": "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/{dataset}",
    "ecb": "https://data-api.ecb.europa.eu/service/data/{source_key}?format=csvdata",
    "bundesbank": "https://api.statistiken.bundesbank.de/rest/data/{source_key}?format=csv",
    "nyfed_acm": "https://www.newyorkfed.org/medialibrary/media/research/data_indicators/ACMTermPremium.xls",
    "bonds_spread": "https://bonds-api.com/api/v1/spread?country={country}&benchmark={benchmark}&maturity={maturity}",
}


def source_url(route):
    """URL documentaire de la route, sans clé d'API."""
    return SOURCE_URLS[route["adapter"]].format(**route)


def active_group(code):
    """Nom du groupe actif d'une série, ou None si elle garde sa route simple."""
    return next((name for name, group in RELEASE_GROUPS.items() if group["active"] and code in group["codes"]), None)


def by_code():
    return {route["code"]: route for route in ROUTES}
