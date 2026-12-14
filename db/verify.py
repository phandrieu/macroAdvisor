"""Contrôle aller-retour : la base reproduit-elle le classeur ?

1. Feuille Données : chaque cellule est comparée à catalog.v_series_sheet (les enums sont
   comparés après conversion de libellé en code, les liens par ensemble d'URL).
2. Feuilles de revue : le nombre de lignes de chaque feuille est comparé à sa table.
"""

import datetime as dt

from . import mappings as m
from .load import read_workbook

ENUM_BY_COLUMN = {
    "Nature": m.NATURE, "Exécutabilité": m.EXECUTABILITY, "Correction saisonnière": m.SEASONAL,
    "Fréquence de la donnée": m.FREQUENCY, "Mode de publication": m.PUBLICATION_MODE,
    "Stade de publication": m.PUBLICATION_STAGE, "Révisée": m.TRI_STATE, "Archives disponibles": m.TRI_STATE,
    "Historique disponible": m.TRI_STATE, "Mode de mesure": m.MEASUREMENT_MODE, "Priorité": m.PRIORITY,
    "Type de producteur": m.PRODUCER_TYPE, "Méthodologie publiée": m.METHODOLOGY,
    "Calendrier publié à l'avance": m.TRI_STATE, "API disponible": m.TRI_STATE,
    "Accès étudiants": m.STUDENT_ACCESS, "Type de licence": m.LICENCE_TYPE,
    "Stockage autorisé": m.PERMISSION, "Redistribution autorisée": m.PERMISSION,
    "Usage commercial autorisé": m.PERMISSION, "Usage par une IA autorisé": m.PERMISSION,
    "Coût": m.COST, "Statut": m.ROW_STATUS,
}
LINK_COLUMNS = {"Lien de la source", "Lien méthodologie", "Lien calendrier ou horaires"}

SHEET_TABLES = {
    "Executive Summary": "review.executive_summary",
    "Series Review": "review.series_review",
    "Cell-by-Cell Issues": "review.issue",
    "Cell Review Ledger": "review.cell_review",
    "Scientific Claims": "review.scientific_claim",
    "Supplier ID Review": "review.supplier_id_review",
    "Previous Conclusions": "review.previous_conclusion",
    "Recommendation Counterreview": "review.recommendation",
    "Mathematical Counterreview": "review.math_counterreview",
    "Previous Framework": "review.previous_framework",
    "Additional Data Rescoped": "review.additional_data",
    "Internal Evidence": "review.internal_evidence",
    "Validation Framework": "review.validation_protocol",
    "Open Questions": "review.open_question",
    "Evidence Registry": "review.source_document WHERE doc_code NOT IN ('XLSX_REVIEW', 'DOCX_NOTE')",
    "Review Validation": "review.review_validation",
    "Producteurs": "ref.producer",
    "Fournisseurs": "ref.supplier",
    "Données": "catalog.series",
    "Variables": "catalog.field_dictionary",
}


def same(label, original, stored, cells_to_verify):
    if label == "Cellules à vérifier":
        return stored == cells_to_verify
    if label in ENUM_BY_COLUMN:
        return m.to_enum(ENUM_BY_COLUMN[label], original, label) == stored
    if label in LINK_COLUMNS:
        return m.parse_url_list(original) == (stored.split("\n") if stored else [])
    if label == "Heure de publication" and isinstance(original, dt.time):
        return original.strftime("%H:%M:%S") == stored
    if label == "Délai de publication (jours)":
        return m.parse_int(original) == stored
    return m.text(original) == (m.text(stored) if stored is not None else None)


def verify(conn, xlsx_path, log=print):
    sheets = read_workbook(xlsx_path)
    errors = []
    with conn.cursor() as cur:
        cur.execute('SELECT * FROM catalog.v_series_sheet')
        columns = [d.name for d in cur.description]
        stored = {row[0]: dict(zip(columns, row)) for row in cur.fetchall()}
        for row in sheets["Données"]:
            code = m.text(row["Code court"])
            db_row = stored.get(code)
            if db_row is None:
                errors.append(f"{code} absent de la base")
                continue
            expected_to_verify = sum(
                1 for label in row["_letters"] if label != "Cellules à vérifier" and m.contains_to_verify(row.get(label))
            )
            for label in m.DATA_COLUMNS:
                if not same(label, row.get(label), db_row.get(label), expected_to_verify):
                    errors.append(f"{code} / {label} : classeur={m.text(row.get(label))!r} base={db_row.get(label)!r}")
        for sheet, table in SHEET_TABLES.items():
            expected = len([r for r in sheets[sheet] if any(
                v is not None for k, v in r.items() if not k.startswith("_"))])
            if sheet == "Variables":
                expected = len([r for r in sheets[sheet] if m.parse_int(r.get("N°")) is not None])
            # Producteurs et fournisseurs : seules les lignes venues du classeur (source_row) comptent ;
            # les fournisseurs ajoutés par l'ingestion (migration 0010) n'ont pas de ligne source.
            where = " WHERE source_row IS NOT NULL" if table in ("ref.producer", "ref.supplier") else ""
            cur.execute(f"SELECT count(*) FROM {table}{where}")
            actual = cur.fetchone()[0]
            if actual != expected:
                errors.append(f"{sheet} : {expected} lignes dans le classeur, {actual} dans {table}")
    for error in errors:
        log(f"ÉCART  {error}")
    log("Contrôle aller-retour : OK" if not errors else f"Contrôle aller-retour : {len(errors)} écart(s)")
    return errors
