"""Tests du contrôle du catalogue actif, avec des lignes fictives (le classeur n'est pas dans Git)."""

import contextlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from db import catalogue, mappings as m
from db.verify import ENUM_BY_COLUMN

PRODUCERS = {"Institut A", "Institut B"}
SUPPLIERS = {"Site A"}


def row(code="D-0001", identifier="US-AAA-CPI-HEA-SA", line=3, **changes):
    """Une ligne valide, à modifier selon le test."""
    values = {label: "texte" for label in m.DATA_COLUMNS}
    values |= {label: next(iter(allowed)) for label, allowed in ENUM_BY_COLUMN.items()}
    values |= {"_row": line, "Code court": code, "Identifiant": identifier, "Producteur": "Institut A",
               "Fournisseur": "Site A", "Périmètre géographique": "US", "Statut": "Rempli", "Unité": "% par an"}
    return values | changes


def errors_of(*rows):
    return catalogue.check_rows(list(rows), PRODUCERS, SUPPLIERS)


class NomenclatureTests(unittest.TestCase):
    def test_valid_row_has_no_error(self):
        self.assertEqual(errors_of(row()), [])

    def test_chair_suffix_is_accepted(self):
        self.assertEqual(errors_of(row(identifier="US-AAA-SPEECH-CHAIR")), [])

    def test_only_agreed_fed_abbreviations(self):
        self.assertEqual(len(catalogue.FED_TOKENS), 13)
        self.assertEqual(errors_of(row(identifier="US-SFFED-SPEECH")), [])
        self.assertIn("Fed inconnue", errors_of(row(identifier="US-SANFED-SPEECH"))[0])

    def test_each_defect_is_reported(self):
        cases = {
            "hors format D-XXXX": row(code="À attribuer"),
            "hors format GÉO-PRODUCTEUR-SÉRIE": row(identifier="FOMC Statement"),
            "différente du périmètre": row(identifier="EZ-AAA-CPI"),
            "suffixe": row(identifier="US-AAA-CPI-JANVIER"),
            "producteur absent": row(Producteur="Inconnu"),
            "fournisseur absent": row(Fournisseur="Inconnu"),
            "pas une valeur autorisée": row(Nature="Rumeur"),
            "« Rempli » alors que": row(Description="À vérifier"),
            "« Partiel » alors": row(Statut="Partiel"),
        }
        for expected, bad in cases.items():
            with self.subTest(expected):
                errors = errors_of(bad)
                self.assertEqual(len(errors), 1, errors)
                self.assertIn(expected, errors[0])

    def test_duplicates_are_reported(self):
        self.assertEqual(len(errors_of(row(), row(line=4))), 2)

    def test_one_abbreviation_per_producer(self):
        self.assertIn("aussi abrégé", errors_of(row(), row("D-0002", "US-BBB-PPI", 4))[0])
        self.assertIn("désigne aussi", errors_of(row(), row("D-0002", "US-AAA-PPI", 4, Producteur="Institut B"))[0])

    def test_missing_column_is_reported(self):
        bad = row()
        del bad["Nature"]
        self.assertIn("colonnes absentes", errors_of(bad)[0])


class ProjectTests(unittest.TestCase):
    def test_project_and_catalogue_agree(self):
        api = [{"code": "D-0001", "identifiant": "US-AAA-CPI-HEA-SA"}]
        self.assertEqual(catalogue.check_project([row()], api, [{"code": "D-0001", "supplier": "Site A"}], []), [])

    def test_gaps_are_reported(self):
        api = [{"code": "D-0001", "identifiant": "US-AAA-AUTRE"}, {"code": "D-0009", "identifiant": "US-AAA-X"}]
        errors = catalogue.check_project([row()], api, [{"code": "D-0008"}], [{"code": "T10YIE", "label": "x"}])
        self.assertEqual(len(errors), 4)

    def test_substitute_and_other_supplier_are_reported(self):
        route = {"code": "D-0001", "supplier": "Site B", "access_status": "substitut", "substitute_label": "pas le CPI"}
        errors = catalogue.check_project([row()], [], [route], [])
        self.assertEqual(len(errors), 2)
        self.assertIn("pas le CPI", errors[0])
        self.assertIn("Site B", errors[1])

    def test_unit_difference_is_a_note(self):
        self.assertEqual(catalogue.unit_notes([row()], [{"code": "D-0001", "unit": "pct_per_year"}]), [])
        self.assertEqual(len(catalogue.unit_notes([row()], [{"code": "D-0001", "unit": "points"}])), 1)


class PairTests(unittest.TestCase):
    IDS = {"D-1001": "US-AAA-CPI", "D-1002": "US-AAA-CPI-SA"}

    def test_code_needs_its_identifier_on_the_line(self):
        good = 'source = "D-1001"  # US-AAA-CPI : note\nx: ["D-1001", "D-1002"],  // US-AAA-CPI ; US-AAA-CPI-SA\n# D-1001 cité'
        self.assertEqual(catalogue.check_pairs("f", good, self.IDS), [])
        self.assertIn("accompagné", catalogue.check_pairs("f", 'source = "D-1001"', self.IDS)[0])
        self.assertIn("accompagné", catalogue.check_pairs("f", 'source = "D-1001"  # US-AAA-CPI-SA', self.IDS)[0])
        self.assertIn("ordre", catalogue.check_pairs("f", 'x: ["D-1001", "D-1002"],  // US-AAA-CPI-SA ; US-AAA-CPI', self.IDS)[0])
        self.assertIn("absent", catalogue.check_pairs("f", 'source = "D-0001"  # US-AAA-CPI', self.IDS)[0])

    def test_project_files_are_paired(self):
        series = json.loads(catalogue.API_SOURCES.read_text(encoding="utf-8"))["series"]
        identifiers = {entry["code"]: entry["identifiant"] for entry in series}
        for name in catalogue.PAIRED_FILES:
            content = (catalogue.ROOT / name).read_text(encoding="utf-8")
            self.assertRegex(content, r"D-\d{4}")
            self.assertEqual(catalogue.check_pairs(name, content, identifiers), [])


class VersionTests(unittest.TestCase):
    def test_right_name_with_wrong_content_is_refused(self):
        with tempfile.TemporaryDirectory() as folder, contextlib.ExitStack() as stack:
            Path(folder, "c.xlsx").write_bytes(b"autre contenu")
            stack.enter_context(mock.patch.object(catalogue, "SOURCES", Path(folder)))
            stack.enter_context(mock.patch.object(catalogue, "active_catalogue",
                                                  return_value={"file": "c.xlsx", "sha256": "0" * 64}))
            reader = stack.enter_context(mock.patch.object(catalogue, "read_workbook"))
            lines = []
            self.assertEqual(catalogue.run(lines.append), 1)
            self.assertIn("Version non approuvée", lines[0])
            reader.assert_not_called()

    def test_declared_version_is_complete(self):
        active = catalogue.active_catalogue()
        self.assertRegex(active["sha256"], r"^[0-9a-f]{64}$")
        # Traits d'union simples seulement : un tiret long donnerait un autre nom de fichier.
        self.assertRegex(active["file"], r"^Data Catalogue - Fixed Income - v[0-9]+\.xlsx$")


if __name__ == "__main__":
    unittest.main()
