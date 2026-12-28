"""Charge le classeur de revue (xlsx) et la note de revue (docx) dans la base.

Le chargement est idempotent : il peut être relancé après une nouvelle version du classeur.
  • ref.producer, ref.supplier et catalog.series sont mis à jour par clé naturelle (nom, code D-XXXX),
    donc les observations déjà stockées dans obs restent attachées à leur série ;
  • les tables filles du catalogue et toutes les tables review sont vidées puis rechargées.
Tout se fait dans une transaction : en cas d'erreur, rien n'est modifié.
"""

import datetime as dt
import hashlib
import json
from pathlib import Path

from . import mappings as m
from .connection import ROOT
from .renumbering import current

SOURCES = ROOT / "data" / "local" / "sources"
DEFAULT_XLSX = SOURCES / "CENTRALE_FINAL_QUANT_REVIEW.xlsx"
DEFAULT_DOCX = SOURCES / "Note_Quant_Centrale.docx"


# Lecture ---------------------------------------------------------------------------------------

def sha256_file(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def sheet_rows(ws, header_row, convert=current):
    """Lignes d'une feuille sous forme de dictionnaires, avec numéro de ligne et lettres de colonnes."""
    header_cells = list(ws.iter_rows(min_row=header_row, max_row=header_row))[0]
    headers = [(c.column_letter, m.text(c.value)) for c in header_cells]
    rows = []
    for row in ws.iter_rows(min_row=header_row + 1):
        values = {}
        for (letter, header), cell in zip(headers, row):
            if header:
                values[header] = convert(cell.value)
        if any(v is not None for v in values.values()):
            rows.append({"_row": row[0].row, "_letters": {h: l for l, h in headers if h}, **values})
    return rows


def read_workbook(path, translate=True):
    """Feuilles du classeur. translate : anciens codes → codes actuels ; False pour lire le fichier tel quel."""
    import openpyxl

    wb = openpyxl.load_workbook(path)
    header_rows = {"Données": 2, "Producteurs": 1, "Fournisseurs": 1, "Variables": 1}
    convert = current if translate else (lambda value: value)
    return {name: sheet_rows(wb[name], header_rows.get(name, 3), convert) for name in wb.sheetnames}


def read_note(path):
    import docx

    document = docx.Document(path)
    paragraphs = [(p.style.name, current(p.text.strip())) for p in document.paragraphs if p.text.strip()]
    tables = [[[current(cell.text.strip()) for cell in row.cells] for row in table.rows] for table in document.tables]
    return paragraphs, tables


def column(row, label):
    return row.get(label)


# Référentiels ----------------------------------------------------------------------------------

def load_producers(cur, rows):
    ids = {}
    for row in rows:
        name = m.text(row["Producteur"])
        if not name:
            continue
        cur.execute(
            """
            INSERT INTO ref.producer (name, producer_type, methodology_published, calendar_published,
                                      control_framework, control_framework_urls, remark, source_row)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (name) DO UPDATE SET
              producer_type = EXCLUDED.producer_type,
              methodology_published = EXCLUDED.methodology_published,
              calendar_published = EXCLUDED.calendar_published,
              control_framework = EXCLUDED.control_framework,
              control_framework_urls = EXCLUDED.control_framework_urls,
              remark = EXCLUDED.remark,
              source_row = EXCLUDED.source_row
            RETURNING producer_id
            """,
            (
                name,
                m.to_enum(m.PRODUCER_TYPE, row["Type de producteur"], "Type de producteur"),
                m.to_enum(m.METHODOLOGY, row["Méthodologie publiée"], "Méthodologie publiée"),
                m.to_enum(m.TRI_STATE, row["Calendrier publié à l'avance"], "Calendrier publié à l'avance"),
                m.text(row["Cadre de contrôle"]),
                m.parse_url_list(row.get("Lien cadre de contrôle")),
                m.text(row.get("Remarque")),
                row["_row"],
            ),
        )
        ids[name] = cur.fetchone()[0]
    return ids


def load_suppliers(cur, rows):
    ids = {}
    for row in rows:
        name = m.text(row["Fournisseur"])
        if not name:
            continue
        cur.execute(
            """
            INSERT INTO ref.supplier (name, api_available, api_name, api_limits, student_access, access_restriction,
                                      licence_type, storage_allowed, redistribution_allowed, commercial_use_allowed,
                                      ai_use_allowed, cost, pricing, terms_urls, remark, source_row)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (name) DO UPDATE SET
              api_available = EXCLUDED.api_available, api_name = EXCLUDED.api_name, api_limits = EXCLUDED.api_limits,
              student_access = EXCLUDED.student_access, access_restriction = EXCLUDED.access_restriction,
              licence_type = EXCLUDED.licence_type, storage_allowed = EXCLUDED.storage_allowed,
              redistribution_allowed = EXCLUDED.redistribution_allowed,
              commercial_use_allowed = EXCLUDED.commercial_use_allowed, ai_use_allowed = EXCLUDED.ai_use_allowed,
              cost = EXCLUDED.cost, pricing = EXCLUDED.pricing, terms_urls = EXCLUDED.terms_urls,
              remark = EXCLUDED.remark, source_row = EXCLUDED.source_row
            RETURNING supplier_id
            """,
            (
                name,
                m.to_enum(m.TRI_STATE, row["API disponible"], "API disponible"),
                m.text(row.get("Nom de l'API")),
                m.text(row.get("Limites de l'API")),
                m.to_enum(m.STUDENT_ACCESS, row["Accès étudiants"], "Accès étudiants"),
                m.text(row.get("Restriction d'accès")),
                m.to_enum(m.LICENCE_TYPE, row["Type de licence"], "Type de licence"),
                m.to_enum(m.PERMISSION, row["Stockage autorisé"], "Stockage autorisé"),
                m.to_enum(m.PERMISSION, row["Redistribution autorisée"], "Redistribution autorisée"),
                m.to_enum(m.PERMISSION, row["Usage commercial autorisé"], "Usage commercial autorisé"),
                m.to_enum(m.PERMISSION, row["Usage par une IA autorisé"], "Usage par une IA autorisé"),
                m.to_enum(m.COST, row["Coût"], "Coût"),
                m.text(row.get("Tarif")),
                m.parse_url_list(row.get("Lien conditions d'utilisation")),
                m.text(row.get("Remarque")),
                row["_row"],
            ),
        )
        ids[name] = cur.fetchone()[0]
    return ids


# Catalogue -------------------------------------------------------------------------------------

def series_record(row, producer_ids, producers_by_name):
    """Ligne de la feuille Données → valeurs typées. Lève MappingError sur toute valeur imprévue."""
    get = {key: row.get(label) for label, key in m.DATA_COLUMNS.items()}
    missing = [label for label in m.DATA_COLUMNS if label not in row]
    if missing:
        raise m.MappingError(f"Colonnes absentes de la feuille Données : {missing}")
    release_time, release_time_text = m.parse_release_time(get["release_time"])
    producer = m.text(get["producer"])
    if producer not in producer_ids:
        raise m.MappingError(f"{get['code']} : producteur absent de la feuille Producteurs : {producer!r}")
    control = m.text(get["control_framework"])
    nature = m.to_enum(m.NATURE, get["nature"], "Nature")
    return {
        "code": m.text(get["code"]),
        "identifier": m.text(get["identifier"]),
        "name": m.text(get["name"]),
        "description": m.text(get["description"]),
        "producer_id": producer_ids[producer],
        "geo_zone": m.text(get["geo_zone"]),
        "sector_scope": m.text(get["sector_scope"]),
        "nature": nature,
        "executability": m.to_enum(m.EXECUTABILITY, get["executability"], "Exécutabilité"),
        "tradable_instrument": m.text(get["tradable_instrument"]),
        "unit_code": m.parse_unit(get["unit"]),
        "unit_label": m.text(get["unit"]),
        "market_transform": m.text(get["market_transform"]),
        "seasonal_adjustment": m.to_enum(m.SEASONAL, get["seasonal_adjustment"], "Correction saisonnière"),
        "frequency": m.to_enum(m.FREQUENCY, get["frequency"], "Fréquence de la donnée"),
        "publication_mode": m.to_enum(m.PUBLICATION_MODE, get["publication_mode"], "Mode de publication"),
        "date_rule": m.text(get["date_rule"]),
        "release_time": release_time,
        "release_time_text": release_time_text,
        "release_timezone": m.parse_timezone(get["timezone"]),
        "release_timezone_label": m.text(get["timezone"]),
        "publication_lag_days": m.parse_int(get["publication_lag_days"]),
        "history_available": m.to_enum(m.TRI_STATE, get["history_available"], "Historique disponible"),
        "history_start_text": m.text(get["history_start"]),
        "measurement_mode": m.to_enum(m.MEASUREMENT_MODE, get["measurement_mode"], "Mode de mesure"),
        "published_error_margin": m.text(get["published_error_margin"]),
        "reality_vs_data": m.text(get["reality_vs_data"]),
        "official_code_text": m.text(get["official_code"]),
        "why_it_matters": m.text(get["why_it_matters"]),
        "documented_market_reaction": m.text(get["documented_market_reaction"]),
        "argument_source": m.text(get["argument_source"]),
        "regimes_text": m.text(get["regimes"]),
        "priority": m.to_enum(m.PRIORITY, get["priority"], "Priorité"),
        "consensus_note": m.text(get["consensus_note"]),
        "control_framework_override": control if control != producers_by_name[producer] else None,
        "remark": m.text(get["remark"]),
        "status": m.to_enum(m.ROW_STATUS, get["status"], "Statut"),
        "source_row": row["_row"],
        "_raw": get,
    }


SERIES_COLUMNS = [
    "code", "identifier", "name", "description", "producer_id", "geo_zone", "sector_scope", "nature",
    "executability", "tradable_instrument", "unit_code", "unit_label", "market_transform",
    "seasonal_adjustment", "frequency", "publication_mode", "date_rule", "release_time",
    "release_time_text", "release_timezone", "release_timezone_label", "publication_lag_days",
    "history_available", "history_start_text", "measurement_mode", "published_error_margin",
    "reality_vs_data", "official_code_text", "why_it_matters", "documented_market_reaction",
    "argument_source", "regimes_text", "priority", "consensus_note", "control_framework_override",
    "remark", "status", "source_row",
]


def load_series(cur, rows, producer_ids, supplier_ids):
    cur.execute("SELECT name, control_framework FROM ref.producer")
    producers_by_name = dict(cur.fetchall())
    records = [series_record(row, producer_ids, producers_by_name) for row in rows]
    identifier_to_code = {r["identifier"]: r["code"] for r in records}
    ids = {}
    placeholders = ", ".join(["%s"] * len(SERIES_COLUMNS))
    updates = ", ".join(f"{c} = EXCLUDED.{c}" for c in SERIES_COLUMNS if c != "code")
    for record, row in zip(records, rows):
        cur.execute(
            f"INSERT INTO catalog.series ({', '.join(SERIES_COLUMNS)}) VALUES ({placeholders}) "
            f"ON CONFLICT (code) DO UPDATE SET {updates} RETURNING series_id",
            [record[c] for c in SERIES_COLUMNS],
        )
        sid = cur.fetchone()[0]
        ids[record["code"]] = sid
        raw = record["_raw"]
        for table in ("series_revision_policy", "series_supply", "series_official_code", "series_link",
                      "series_regime", "series_relation", "series_cell_to_verify"):
            cur.execute(f"DELETE FROM catalog.{table} WHERE series_id = %s", (sid,))
        cur.execute(
            """
            INSERT INTO catalog.series_revision_policy (series_id, declared_stage, is_revised, revision_rules,
              revision_schedule, revision_depth, archives_available, archive_location, mean_revision)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                sid,
                m.to_enum(m.PUBLICATION_STAGE, raw["declared_stage"], "Stade de publication"),
                m.to_enum(m.TRI_STATE, raw["is_revised"], "Révisée"),
                m.text(raw["revision_rules"]),
                m.text(raw["revision_schedule"]),
                m.text(raw["revision_depth"]),
                m.to_enum(m.TRI_STATE, raw["archives_available"], "Archives disponibles"),
                m.text(raw["archive_location"]),
                m.text(raw["mean_revision"]),
            ),
        )
        supplier = m.text(raw["supplier"])
        if supplier not in supplier_ids:
            raise m.MappingError(f"{record['code']} : fournisseur absent de la feuille Fournisseurs : {supplier!r}")
        cur.execute("SELECT producer_type FROM ref.producer WHERE producer_id = %s", (record["producer_id"],))
        producer_type = cur.fetchone()[0]
        cur.execute(
            """
            INSERT INTO catalog.series_supply (series_id, supplier_id, obtained_frequency_text, value_retained,
              quote_type, supplier_delay_text, supplier_delay_minutes, history_at_frequency)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                sid,
                supplier_ids[supplier],
                m.text(raw["obtained_frequency"]),
                m.text(raw["value_retained"]),
                m.parse_quote_type(raw["value_retained"], record["nature"], producer_type),
                m.text(raw["supplier_delay"]),
                m.parse_delay_minutes(raw["supplier_delay"]),
                m.text(raw["history_at_frequency"]),
            ),
        )
        for namespace, code, note in m.parse_official_codes(raw["official_code"]):
            cur.execute(
                "INSERT INTO catalog.series_official_code (series_id, namespace, code, note) VALUES (%s, %s, %s, %s) "
                "ON CONFLICT DO NOTHING",
                (sid, namespace, code, note),
            )
        for kind, key in (("argument_source", "argument_links"), ("methodology", "methodology_links"),
                          ("calendar", "calendar_links"), ("archive", "archive_location")):
            for position, link in enumerate(m.parse_links(raw[key]), start=1):
                cur.execute(
                    "INSERT INTO catalog.series_link (series_id, kind, position, url, label) VALUES (%s, %s, %s, %s, %s)",
                    (sid, kind, position, link["url"], link["label"]),
                )
        for regime in m.parse_regimes(raw["regimes"]):
            cur.execute("INSERT INTO catalog.series_regime (series_id, regime_code) VALUES (%s, %s)", (sid, regime))
        for label, letter in row["_letters"].items():
            if label == "Cellules à vérifier":
                continue
            value = row.get(label)
            if m.contains_to_verify(value):
                cur.execute(
                    "INSERT INTO catalog.series_cell_to_verify (series_id, column_label, column_letter, original_text) "
                    "VALUES (%s, %s, %s, %s)",
                    (sid, label, letter, m.text(value)),
                )
    for record in records:
        for code, kind in m.parse_relations(record["code"], record["remark"], identifier_to_code):
            cur.execute(
                "INSERT INTO catalog.series_relation (series_id, related_code, related_series_id, kind) VALUES (%s, %s, %s, %s)",
                (ids[record["code"]], code, ids.get(code), kind),
            )
    return ids


def load_dictionary(cur, rows):
    cur.execute("DELETE FROM catalog.field_dictionary")
    for row in rows:
        number = m.parse_int(row.get("N°"))
        if number is None:
            continue
        sheet, label = m.text(row["Feuille"]), m.text(row["Colonne"])
        target = m.FIELD_TARGETS.get((sheet, label), (None, None))
        cur.execute(
            """
            INSERT INTO catalog.field_dictionary (number, sheet, block, column_label, question, allowed_values,
              previous_column, remarks, target_table, target_column)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (number, sheet, m.text(row.get("Bloc")), label, m.text(row.get("Question à laquelle elle répond")),
             m.text(row.get("Valeurs autorisées")), m.text(row.get("Ancienne colonne (tableau de la dernière fois)")),
             m.text(row.get("Remarques")), target[0], target[1]),
        )


# Revue -----------------------------------------------------------------------------------------

REVIEW_TABLES = [
    "note_reference_check", "bibliography", "note_outcome_requirement", "note_series_feedback",
    "note_correction", "note_qa", "note_paragraph", "note", "cell_ref", "cell_review_link", "cell_review",
    "internal_evidence", "additional_data", "recommendation", "series_review", "scientific_claim",
    "supplier_id_review", "issue", "previous_conclusion", "math_counterreview", "previous_framework",
    "validation_protocol", "executive_summary", "open_question", "review_validation", "source_document",
]


def insert(cur, table, values):
    columns = list(values)
    cur.execute(
        f"INSERT INTO {table} ({', '.join(columns)}) VALUES ({', '.join(['%s'] * len(columns))})",
        [values[c] for c in columns],
    )


def values_of(row, mapping):
    return {column: m.text(row.get(label)) for column, label in mapping.items()}


def add_cell_refs(cur, owner_kind, owner_id, text_value, row_to_series):
    for sheet, cell, letter, number in m.parse_cell_refs(text_value):
        cur.execute(
            "INSERT INTO review.cell_ref (owner_kind, owner_id, sheet, cell, column_letter, row_number, series_id) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s) ON CONFLICT DO NOTHING",
            (owner_kind, owner_id, sheet, cell, letter, number, row_to_series.get(number) if sheet == "Données" else None),
        )


def series_by_code(series_ids, code, context):
    code = m.text(code)
    if code not in series_ids:
        raise m.MappingError(f"{context} : série inconnue {code!r}")
    return series_ids[code]


def load_review(cur, sheets, series_ids, row_to_series, xlsx_path):
    for table in REVIEW_TABLES:
        cur.execute(f"DELETE FROM review.{table}")

    for row in sheets["Evidence Registry"]:
        insert(cur, "review.source_document", values_of(row, {
            "doc_code": "Evidence ID", "file_name": "Fichier exact", "sha256": "SHA-256 avant",
            "nature": "Nature", "control": "Contrôle présent", "scope": "Portée", "confidentiality": "Confidentialité",
        }) | {"sha256": (lambda s: s if s and len(s) == 64 else None)(m.text(row.get("SHA-256 avant")))})
    insert(cur, "review.source_document", {
        "doc_code": "XLSX_REVIEW", "file_name": Path(xlsx_path).name, "sha256": sha256_file(xlsx_path),
        "nature": "Classeur de revue quantitative chargé dans la base", "control": "Chargement python3 -m db load",
        "scope": "Catalogue des 22 séries et feuilles de revue", "confidentiality": "Interne",
        "loaded_at": dt.datetime.now(dt.timezone.utc),
    })

    for position, row in enumerate(sheets["Executive Summary"], start=1):
        insert(cur, "review.executive_summary", {"position": position, "topic": m.text(row["Sujet"]), "conclusion": m.text(row["Conclusion"])})

    for row in sheets["Cell-by-Cell Issues"]:
        values = values_of(row, {
            "issue_id": "Issue ID", "finding_nature": "Nature du constat", "sheet": "Feuille", "cell": "Cellule",
            "original_content": "Contenu original", "exact_refs": "Références exactes",
            "linked_contents": "Contenus originaux liés", "problem": "Problème / limite",
            "justification": "Justification mathématique / financière", "consequence": "Conséquence",
            "proposed_correction": "Correction proposée — non appliquée",
            "proposed_validation": "Validation proposée — non exécutée sur séries",
            "domain_proportionality": "Domaine / proportionnalité", "evidence": "Preuve",
        })
        insert(cur, "review.issue", values)
        add_cell_refs(cur, "issue", values["issue_id"], f"{values['sheet']}!{values['cell']};{values['exact_refs'] or ''}", row_to_series)

    for row in sheets["Previous Conclusions"]:
        values = values_of(row, {
            "old_issue_id": "Ancien Issue ID", "old_classification": "Ancienne classification",
            "old_assertion": "Ancienne assertion exacte", "old_consequence": "Ancienne conséquence / proposition",
            "counterreview_decision": "Décision de contre-revue", "justification": "Justification / correction",
            "control_cells": "Cellules originales de contrôle", "current_values": "Valeurs originales actuelles",
            "evidence": "Preuve", "remaining_hypothesis": "Hypothèse restante",
        })
        insert(cur, "review.previous_conclusion", values)
        add_cell_refs(cur, "previous_conclusion", values["old_issue_id"], values["control_cells"], row_to_series)

    for row in sheets["Cell Review Ledger"]:
        values = values_of(row, {
            "sheet": "Feuille", "cell": "Cellule", "object_code": "Code / objet", "field": "Champ",
            "original_content": "Contenu original", "original_type": "Type original", "review_state": "État de revue",
            "field_control": "Contrôle du champ / domaine", "series_reading": "Lecture spécifique de série / mandat",
            "new_findings": "Nouveaux constats", "old_critiques": "Anciennes critiques à reconsidérer",
            "evidence": "Preuve", "limit_note": "Limite",
        })
        values["series_id"] = series_ids.get(values["object_code"])
        insert(cur, "review.cell_review", values)
        for issue_id in m.parse_finding_codes(values["new_findings"], "F"):
            insert(cur, "review.cell_review_link", {"sheet": values["sheet"], "cell": values["cell"], "issue_id": issue_id})
        for old_id in m.parse_finding_codes(values["old_critiques"], "Q"):
            insert(cur, "review.cell_review_link", {"sheet": values["sheet"], "cell": values["cell"], "old_issue_id": old_id})

    for row in sheets["Series Review"]:
        sid = series_by_code(series_ids, row["Code Centrale"], "Series Review")
        values = values_of(row, {
            "scientific_nature": "Nature scientifique", "original_unit": "Unité originale",
            "original_tracking": "Suivi original", "representation_judgement": "Jugement représentation / définition",
            "declared_native_frequency": "Fréquence native déclarée",
            "declared_obtained_frequency": "Fréquence obtenue déclarée",
            "declared_history": "Historique déclaré / obtenu", "original_revisions": "Révisions / archive originales",
            "point_in_time_status": "Point-in-time actuel", "potential_use": "Usage potentiel sous mandat",
            "limitation": "Limite / donnée conditionnelle", "original_priority": "Priorité originale",
            "updated_priority": "Priorité actualisée", "original_regime": "Régime candidat original",
            "regime_validity": "Validité régimes", "demonstrated_availability": "Disponibilité démontrée ici",
            "evidence": "Preuve",
        })
        priorities = m.parse_old_priorities(row.get("Anciennes priorités de notre revue"))
        values |= {
            "series_id": sid,
            "source_row": m.parse_int(row.get("Ligne")),
            "old_priorities": json.dumps(priorities, ensure_ascii=False) if priorities else None,
        }
        insert(cur, "review.series_review", values)
        link_outlooks(cur, sid, values["potential_use"])

    for row in sheets["Scientific Claims"]:
        sid = series_by_code(series_ids, row["Code Centrale"], "Scientific Claims")
        values = values_of(row, {
            "claim_cell": "Cellule de claim", "claim": "Claim original exact", "citation": "Citation originale",
            "links": "Liens originaux exacts", "verification": "Vérification effectuée",
            "factual_accuracy": "Exactitude factuelle du paper", "objection": "Objection proportionnée",
            "test_if_used": "Test requis seulement si claim utilisé", "consequence": "Conséquence", "evidence": "Preuve",
        })
        insert(cur, "review.scientific_claim", values | {"series_id": sid})

    for row in sheets["Supplier ID Review"]:
        sid = series_by_code(series_ids, row["Code Centrale"], "Supplier ID Review")
        values = values_of(row, {
            "exact_reference": "Référence exacte", "original_ids": "Identifiants originaux",
            "producer_channel": "Producteur / canal original", "unit_content": "Unité / contenu visé",
            "code_evidence_status": "Statut de preuve du code", "specific_check": "Contrôle spécifique",
            "collection_test": "Test à collecte", "first_poc_impact": "Impact premier POC", "evidence": "Preuve",
        })
        insert(cur, "review.supplier_id_review", values | {"series_id": sid})
        link_outlooks(cur, sid, values["first_poc_impact"])

    for row in sheets["Recommendation Counterreview"]:
        values = values_of(row, {
            "reassessment_id": "Reassessment ID", "version_table": "Version / table", "old_id": "Ancien identifiant",
            "title": "Intitulé original", "old_priority": "Ancienne priorité",
            "decision": "Décision mandat confirmé", "minimal_necessity": "Nécessité minimale / hypothèses",
            "conditional_result": "Résultat conditionnel", "correction": "Correction de notre recommandation",
            "availability": "Disponibilité actuelle", "locator": "Preuve / exact locator", "topic_key": "Clé topic",
        })
        raw_object = m.text(row.get("Objet original complet"))
        try:
            original = json.loads(raw_object)
        except (TypeError, ValueError):
            original = {"texte": raw_object}
        insert(cur, "review.recommendation", values | {"original_object": json.dumps(original, ensure_ascii=False)})

    for position, row in enumerate(sheets["Mathematical Counterreview"], start=1):
        insert(cur, "review.math_counterreview", {"position": position} | values_of(row, {
            "source": "Source", "formulation": "Formulation originale", "verdict": "Verdict", "correction": "Correction / limite",
        }))

    for row in sheets["Previous Framework"]:
        insert(cur, "review.previous_framework", values_of(row, {
            "criterion_id": "Ancien critère ID", "subject": "Ancien sujet", "statement": "Ancien énoncé exact",
            "hypotheses": "Anciennes hypothèses", "decision": "Décision / correction mandat", "evidence": "Preuve", "test": "Test",
        }))

    for row in sheets["Validation Framework"]:
        insert(cur, "review.validation_protocol", values_of(row, {
            "protocol_id": "Protocol ID", "subject": "Objet", "rule": "Règle scientifique / hypothèses",
            "proportionality": "Proportionnalité / usage", "empirical_state": "État empirique",
        }))

    for row in sheets["Additional Data Rescoped"]:
        values = values_of(row, {
            "proposal_id": "Proposal ID", "name": "Donnée", "definition": "Définition", "nature": "Nature",
            "geography": "Géographie", "unit_conventions": "Unité / conventions",
            "target_frequency": "Fréquence cible — non vérifiée", "dedicated_status": "Série dédiée / mention / nouvelle",
            "relation_cells": "Cellules prouvant la relation", "decision": "Décision au mandat confirmé",
            "conditional_use": "Usage conditionnel", "necessity": "Nécessité et corrections",
            "current_priority": "Priorité actuelle", "primary_source": "Source primaire / identifiant exact",
            "history_access_pit": "Historique / accès / PIT", "internal_locator": "Localisateur interne antérieur",
            "sharing_rights": "Droits de partage", "minimal_validation": "Validation minimale",
        })
        insert(cur, "review.additional_data", values)
        add_cell_refs(cur, "additional_data", values["proposal_id"], values["relation_cells"], row_to_series)

    for row in sheets["Internal Evidence"]:
        values = values_of(row, {
            "proposal_id": "Proposal ID", "proposed_data": "Donnée proposée",
            "access_conclusion": "Conclusion d’accès / qualité", "prior_locator": "Localisateur preuve antérieure",
            "verification_now": "Vérification exécutée maintenant", "scope_limits": "Portée / limites",
            "centrale_rights": "Droits Centrale", "report_evidence": "Preuve de rapport",
            "reverification_status": "Statut de re-vérification présent", "provenance": "Provenance présente",
            "updated_decision": "Décision actualisée", "inference_correction": "Correction des inférences",
        })
        values["additional_data_id"] = values["proposal_id"] if values["proposal_id"].startswith("AD") else None
        insert(cur, "review.internal_evidence", values)

    for position, row in enumerate(sheets["Open Questions"], start=1):
        insert(cur, "review.open_question", {"position": position} | values_of(row, {"question": "Question", "owner": "Qui", "reason": "Pourquoi"}))

    for position, row in enumerate(sheets["Review Validation"], start=1):
        insert(cur, "review.review_validation", {"position": position} | values_of(row, {"control": "Contrôle", "status": "Statut"}))


def link_outlooks(cur, series_id, value):
    for code in m.parse_outlook_codes(value):
        cur.execute("INSERT INTO quant.outlook (outlook_code) VALUES (%s) ON CONFLICT DO NOTHING", (code,))
        cur.execute(
            "INSERT INTO quant.outlook_series (outlook_code, series_id, role) VALUES (%s, %s, 'candidate') ON CONFLICT DO NOTHING",
            (code, series_id),
        )


# Note de revue ---------------------------------------------------------------------------------

NOTE_TABLE_HEADERS = {
    "qa": "Question",
    "corrections": "Référence",
    "series": "Ligne / série",
    "outcomes": "Résultat envisagé",
    "references": "Référence / cellules",
}


def classify_tables(tables):
    found = {}
    for table in tables:
        if table and table[0]:
            for key, header in NOTE_TABLE_HEADERS.items():
                if table[0][0] == header:
                    found[key] = [row for row in table[1:] if any(cell for cell in row)]
    missing = set(NOTE_TABLE_HEADERS) - set(found)
    if missing:
        raise m.MappingError(f"Tableaux absents de la note : {sorted(missing)}")
    return found


def load_note(cur, docx_path, row_to_series):
    paragraphs, tables = read_note(docx_path)
    insert(cur, "review.source_document", {
        "doc_code": "DOCX_NOTE", "file_name": Path(docx_path).name, "sha256": sha256_file(docx_path),
        "nature": "Note de revue quantitative chargée dans la base", "control": "Chargement python3 -m db load",
        "scope": "Avis, corrections, retour série par série, exemple C12, références",
        "confidentiality": "Interne", "loaded_at": dt.datetime.now(dt.timezone.utc),
    })
    title = next(text for style, text in paragraphs if style == "Title")
    note_date = next((m.parse_french_date(text) for _, text in paragraphs if m.parse_french_date(text)), None)
    insert(cur, "review.note", {"note_id": 1, "title": title, "note_date": note_date, "doc_code": "DOCX_NOTE"})

    section = None
    for position, (style, text) in enumerate(paragraphs, start=1):
        if style.startswith("Heading"):
            section = text
        insert(cur, "review.note_paragraph", {"note_id": 1, "position": position, "style": style, "section": section, "text": text})
        reference = m.parse_bibliography_line(text)
        if reference:
            insert(cur, "review.bibliography", {"ref_number": reference[0], "citation": reference[1], "url": reference[2]})

    found = classify_tables(tables)
    for position, (question, answer, *_) in enumerate(found["qa"], start=1):
        insert(cur, "review.note_qa", {"note_id": 1, "position": position, "question": question, "answer": answer})
    for position, (reference, comment, *_) in enumerate(found["corrections"], start=1):
        insert(cur, "review.note_correction", {"note_id": 1, "position": position, "reference": reference, "comment": comment})
        add_cell_refs(cur, "note_correction", f"N1-{position}", expand_note_refs(reference), row_to_series)
    for label, comment, *_ in found["series"]:
        parsed = m.parse_note_series_label(label)
        if not parsed or parsed[0] not in row_to_series:
            raise m.MappingError(f"Ligne de série inconnue dans la note : {label!r}")
        insert(cur, "review.note_series_feedback", {"note_id": 1, "series_id": row_to_series[parsed[0]], "label": parsed[1], "comment": comment})
    for position, (outcome, complement, tbc, *_) in enumerate(found["outcomes"], start=1):
        insert(cur, "review.note_outcome_requirement", {"note_id": 1, "position": position, "outcome": outcome,
                                                        "complement": complement, "tbc_amundi": m.text(tbc.strip("-").strip())})
    for position, (reference, result, *_) in enumerate(found["references"], start=1):
        cells = ", ".join(part.strip() for part in reference.split(",")[1:]).split("[")[0].strip(" ,") or None
        insert(cur, "review.note_reference_check", {"note_id": 1, "position": position, "reference": reference,
                                                    "ref_number": m.parse_reference_number(reference), "cells": cells, "result": result})


def expand_note_refs(reference):
    """« Données!U3,U5,U10 / V,X » : seules les cellules complètes sont retenues."""
    return reference.replace(" ; ", ";").replace(" / ", ";")


# Point d'entrée --------------------------------------------------------------------------------

def load_all(conn, xlsx_path=DEFAULT_XLSX, docx_path=DEFAULT_DOCX, log=print):
    for path in (xlsx_path, docx_path):
        if not Path(path).exists():
            raise FileNotFoundError(f"Fichier source absent : {path}. Placez-le dans data/local/sources/.")
    sheets = read_workbook(xlsx_path)
    with conn.transaction():
        with conn.cursor() as cur:
            producer_ids = load_producers(cur, sheets["Producteurs"])
            supplier_ids = load_suppliers(cur, sheets["Fournisseurs"])
            series_ids = load_series(cur, sheets["Données"], producer_ids, supplier_ids)
            row_to_series = {row["_row"]: series_ids[m.text(row["Code court"])] for row in sheets["Données"]}
            load_dictionary(cur, sheets["Variables"])
            cur.execute("DELETE FROM quant.outlook_series WHERE role = 'candidate'")
            load_review(cur, sheets, series_ids, row_to_series, xlsx_path)
            load_note(cur, docx_path, row_to_series)
    log(f"Chargé : {len(producer_ids)} producteurs, {len(supplier_ids)} fournisseurs, {len(series_ids)} séries, "
        f"{len(sheets['Cell Review Ledger'])} cellules revues, note de revue.")
    return series_ids
