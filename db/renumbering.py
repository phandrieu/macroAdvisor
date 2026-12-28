"""Correspondance entre les anciens et les nouveaux codes du catalogue (décision du 28/12/2026).

Le classeur et la note de revue sont des documents historiques : ils gardent les anciens codes.
Le chargement les traduit à la lecture. La migration 0013 contient la même table pour les bases déjà
remplies (test/test_db_renumbering.py vérifie que les deux sont identiques).

Un code ne change plus et n'est jamais réutilisé. Prochain code libre : D-1025.
"""

import re

# Ancien code, nouveau code, identifiant actuel : dans l'ordre des lignes de la version 5 du catalogue.
CODES = (
    ("D-0001", "D-1001", "US-BLS-CPI-HEA-SA"),
    ("D-0002", "D-1002", "US-BLS-CPI-HEA-NSA"),
    ("D-0003", "D-1003", "US-BLS-CPI-COR-SA"),
    ("D-0004", "D-1004", "US-BLS-CPI-COR-NSA"),
    ("D-0016", "D-1005", "EZ-ESTAT-HICP-FLASH"),
    ("D-0017", "D-1006", "EZ-ESTAT-HICP-FINAL"),
    ("D-0154", "D-1007", "US-BLS-NFP-P1"),
    ("D-0093", "D-1008", "US-ISM-PMIMFG"),
    ("D-0253", "D-1009", "US-FED-FFR"),
    ("D-0263", "D-1010", "EZ-ECB-DFR"),
    ("D-0264", "D-1011", "EZ-ECB-ESTR"),
    ("D-0381", "D-1012", "DE-EUREX-FGBL"),
    ("D-0349", "D-1013", "US-OTC-UST10Y"),
    ("D-0396", "D-1014", "US-CBOE-TNX"),
    ("D-0397", "D-1015", "US-UST-PAR10Y"),
    ("D-0375", "D-1016", "US-CBOT-ZN"),
    ("D-0234", "D-1017", "IT-CALC-BTPBUND10Y"),
    ("D-0189", "D-1018", "US-NYFED-ACMTP10Y"),
    ("D-0152", "D-1019", "US-ATLFED-GDPNOW"),
    ("D-0075", "D-1020", "GLOBAL-ICE-BRENT"),
    ("D-0395", "D-1021", "GLOBAL-NYMEX-BRENT"),
    ("D-0133", "D-1022", "DE-ZEW-SENTIMENT"),
)

# Identifiants renommés : abréviation anglaise de la BCE.
IDENTIFIERS = (("EZ-BCE-DFR", "EZ-ECB-DFR"), ("EZ-BCE-ESTR", "EZ-ECB-ESTR"))

_CURRENT = {old: new for old, new, _ in CODES} | dict(IDENTIFIERS)
_OLD = re.compile(r"\b(?:" + "|".join(map(re.escape, _CURRENT)) + r")\b")


def current(value):
    """Remplace les anciens codes et identifiants dans un texte. Toute autre valeur est rendue telle quelle."""
    return _OLD.sub(lambda match: _CURRENT[match.group()], value) if isinstance(value, str) else value
