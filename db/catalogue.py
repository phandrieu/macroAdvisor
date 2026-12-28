"""Contrôle du catalogue actif, sans base de données : python -m db catalogue.

1. Le fichier est-il bien la version déclarée dans catalogue_active.toml (empreinte SHA-256) ?
2. Chaque ligne respecte-t-elle la nomenclature et les valeurs autorisées ?
3. Le projet (routes d'ingestion, api_sources.json, entrées du moteur) parle-t-il des mêmes données ?

Le contrôle lit seulement ; il ne corrige rien. La comparaison des valeurs chargées dans PostgreSQL
avec le classeur reste le rôle de « python -m db verify ».
"""

import json
import re
import tomllib

from . import mappings as m
from .connection import ROOT
from .load import SOURCES, read_workbook, sha256_file
from .verify import ENUM_BY_COLUMN

ACTIVE = ROOT / "db" / "catalogue_active.toml"
API_SOURCES = ROOT / "data" / "sources" / "api_sources.json"

CODE = re.compile(r"D-\d{4}")
# Fichiers où un programme utilise les codes : l'identifiant est écrit à côté (docs/database/loading.md).
PAIRED_FILES = ("engine/rules.toml", "engine/backtest.py", "db/ingest/routes.py", "frontend/dashboard/layout.ts")
# GÉO-PRODUCTEUR-SÉRIE, puis si besoin des suffixes (feuille Variables, n° 2 ; docs/database/loading.md).
IDENTIFIER = re.compile(r"([A-Z]+)-([A-Z0-9]+)-([A-Z0-9]+)((?:-[A-Z0-9]+)*)")
QUALIFIER = re.compile(r"HEA|COR|SA|NSA|FLASH|FINAL|P\d|CHAIR")
# Board et FOMC, puis les 12 Fed régionales. Aucune autre abréviation en « FED » n'est admise.
FED_TOKENS = {"FED", "NYFED", "ATLFED", "BOSFED", "PHIFED", "CLEFED", "RICFED", "CHIFED", "STLFED", "MINFED", "KCFED",
              "DALFED", "SFFED"}


def active_catalogue(path=ACTIVE):
    """Version déclarée du catalogue : file, sha256, approved."""
    return tomllib.loads(path.read_text(encoding="utf-8"))


def check_rows(rows, producers, suppliers):
    """Écarts de nomenclature et de valeurs dans la feuille Données. Une liste de phrases, vide si tout est bon."""
    errors = []
    seen = {}
    token_of, producer_of = {}, {}
    missing = [label for label in m.DATA_COLUMNS if rows and label not in rows[0]]
    if missing:
        return [f"Données : colonnes absentes {missing}"]
    for row in rows:
        code, identifier = m.text(row["Code court"]), m.text(row["Identifiant"])
        where = f"{code or 'ligne sans code'} ({identifier or 'sans identifiant'})"
        if not CODE.fullmatch(code or ""):
            errors.append(f"{where} : code court hors format D-XXXX")
        for value in (code, identifier):
            if value and value in seen:
                errors.append(f"{where} : {value} existe déjà ligne {seen[value]}")
            elif value:
                seen[value] = row["_row"]

        producer, supplier = m.text(row["Producteur"]), m.text(row["Fournisseur"])
        if producer not in producers:
            errors.append(f"{where} : producteur absent de la feuille Producteurs : {producer!r}")
        if supplier not in suppliers:
            errors.append(f"{where} : fournisseur absent de la feuille Fournisseurs : {supplier!r}")

        match = IDENTIFIER.fullmatch(identifier or "")
        if not match:
            errors.append(f"{where} : identifiant hors format GÉO-PRODUCTEUR-SÉRIE")
        else:
            zone, token, _series, rest = match.groups()
            if zone != m.text(row["Périmètre géographique"]):
                errors.append(f"{where} : zone {zone} différente du périmètre {row['Périmètre géographique']}")
            for qualifier in filter(None, rest.split("-")):
                if not QUALIFIER.fullmatch(qualifier):
                    errors.append(f"{where} : suffixe {qualifier} non prévu par la nomenclature")
            if token.endswith("FED") and token not in FED_TOKENS:
                errors.append(f"{where} : abréviation de Fed inconnue : {token}")
            # Un producteur garde toujours la même abréviation, et une abréviation désigne un seul producteur.
            if token_of.setdefault(producer, token) != token:
                errors.append(f"{where} : {producer} est aussi abrégé {token_of[producer]}")
            if producer_of.setdefault(token, producer) != producer:
                errors.append(f"{where} : l'abréviation {token} désigne aussi {producer_of[token]}")

        for label, allowed in ENUM_BY_COLUMN.items():
            try:
                m.to_enum(allowed, row[label], label)
            except m.MappingError:
                errors.append(f"{where} : {label} = {m.text(row[label])!r} n'est pas une valeur autorisée")
        pending = sum(1 for label in m.DATA_COLUMNS
                      if label != "Cellules à vérifier" and m.contains_to_verify(row[label]))
        if pending == 0 and m.text(row["Statut"]) == "Partiel":
            errors.append(f"{where} : Statut « Partiel » alors qu'aucune cellule n'est à vérifier")
        if pending and m.text(row["Statut"]) == "Rempli":
            errors.append(f"{where} : Statut « Rempli » alors que {pending} cellule(s) restent à vérifier")
    return errors


def check_project(rows, api_series, routes, engine_inputs):
    """Écarts entre le catalogue et ce que le projet récupère réellement."""
    errors = []
    catalogue = {m.text(row["Code court"]): row for row in rows}
    documented = {entry["code"]: entry["identifiant"] for entry in api_series}
    for code, identifier in documented.items():
        if code not in catalogue:
            errors.append(f"api_sources.json : {code} absent du catalogue")
        elif identifier != m.text(catalogue[code]["Identifiant"]):
            errors.append(f"{code} : identifiant {identifier} dans api_sources.json, "
                          f"{catalogue[code]['Identifiant']} dans le catalogue")
    for route in routes:
        row = catalogue.get(route["code"])
        if row is None:
            errors.append(f"db/ingest/routes.py : {route['code']} absent du catalogue")
            continue
        where = f"{route['code']} ({m.text(row['Identifiant'])})"
        if route.get("access_status") == "substitut":
            errors.append(f"{where} : la base stocke une autre donnée : {route['substitute_label']}")
        if route["supplier"] != m.text(row["Fournisseur"]):
            errors.append(f"{where} : récupéré chez {route['supplier']!r}, "
                          f"le catalogue indique {m.text(row['Fournisseur'])!r}")
    for spec in engine_inputs:
        errors.append(f"engine/inputs.py : {spec['code']} ({spec['label']}) utilisé par le moteur, absent du catalogue")
    return errors


def check_pairs(name, content, identifiers):
    """Écarts entre un code et l'identifiant écrit en commentaire sur la même ligne (« D-1015 … # US-UST-PAR10Y »)."""
    errors = []
    for number, line in enumerate(content.splitlines(), start=1):
        code_part, *comment = re.split(r"\s(?:#|//)\s", line, maxsplit=1)
        codes = [] if code_part.lstrip().startswith(("#", "//", "-", "*")) else CODE.findall(code_part)
        codes = list(dict.fromkeys(codes))
        errors += [f"{name}:{number} : {code} absent du catalogue" for code in codes if code not in identifiers]
        expected = [identifiers[code] for code in codes if code in identifiers]
        written = re.findall(r"[A-Z0-9]+(?:-[A-Z0-9]+)+", comment[0] if comment else "")
        if [identifier for identifier in dict.fromkeys(written) if identifier in expected] != expected:
            errors.append(f"{name}:{number} : {', '.join(codes)} doit être accompagné de {', '.join(expected)}, dans cet ordre")
    return errors


def unit_notes(rows, routes):
    """Séries dont la valeur stockée n'a pas l'unité du catalogue. Normal pour un substitut, à lire sinon."""
    catalogue = {m.text(row["Code court"]): row for row in rows}
    notes = []
    for route in routes:
        row = catalogue.get(route["code"])
        if row is None:
            continue
        expected = m.parse_unit(row["Unité"])
        if expected != route["unit"]:
            notes.append(f"{route['code']} : {expected} dans le catalogue, {route['unit']} stocké"
                         f" ({route.get('access_status', 'direct')})")
    return notes


def run(log=print):
    """Lance tous les contrôles et renvoie le nombre d'écarts."""
    from engine.inputs import INPUTS

    from .ingest.routes import ROUTES

    active = active_catalogue()
    path = SOURCES / active["file"]
    if not path.exists():
        log(f"Catalogue actif absent : placez « {active['file']} » dans data/local/sources/.")
        return 1
    actual = sha256_file(path)
    if actual != active["sha256"]:
        log(f"Version non approuvée : l'empreinte de « {active['file']} » est {actual[:12]}…, "
            f"attendue {active['sha256'][:12]}…. Contrôle arrêté.")
        return 1
    log(f"Catalogue actif : {active['file']} (empreinte conforme)")

    sheets = read_workbook(path, translate=False)  # tel quel : un ancien code doit se voir
    rows = sheets["Données"]
    producers = {m.text(r["Producteur"]) for r in sheets["Producteurs"]}
    suppliers = {m.text(r["Fournisseur"]) for r in sheets["Fournisseurs"]}
    api_series = json.loads(API_SOURCES.read_text(encoding="utf-8"))["series"]
    identifiers = {m.text(row["Code court"]): m.text(row["Identifiant"]) for row in rows}
    pairs = [error for name in PAIRED_FILES
             for error in check_pairs(name, (ROOT / name).read_text(encoding="utf-8"), identifiers)]
    sections = (("Nomenclature et valeurs", check_rows(rows, producers, suppliers)),
                ("Catalogue ↔ projet", check_project(rows, api_series, ROUTES, INPUTS)),
                ("Codes et identifiants dans le code", pairs))
    log(f"{len(rows)} lignes contrôlées")
    for title, errors in sections:
        log(f"\n{title} : {'OK' if not errors else f'{len(errors)} écart(s)'}")
        for error in errors:
            log(f"  ÉCART  {error}")
    notes = unit_notes(rows, ROUTES)
    log(f"\nUnités différentes (information) : {len(notes)}")
    for note in notes:
        log(f"  {note}")
    return sum(len(errors) for _, errors in sections)
