"""Tests des correspondances classeur → base (bibliothèque standard uniquement)."""

import datetime as dt
import unittest

from db import mappings as m
from db.migrate import migration_files


class EnumTests(unittest.TestCase):
    def test_labels_map_to_codes_ignoring_accents_and_case(self):
        self.assertEqual(m.to_enum(m.TRI_STATE, "À vérifier", "x"), "a_verifier")
        self.assertEqual(m.to_enum(m.PRIORITY, "Très élevé", "x"), "tres_eleve")
        self.assertEqual(m.to_enum(m.PERMISSION, "Avec accord du fournisseur", "x"), "avec_accord")
        self.assertEqual(m.to_enum(m.EXECUTABILITY, "Not a price/yield", "x"), "not_price_yield")

    def test_unknown_label_is_rejected(self):
        with self.assertRaises(m.MappingError):
            m.to_enum(m.NATURE, "Rumeur", "Nature")

    def test_every_enum_code_exists_in_the_migration(self):
        sql = "".join(path.read_text(encoding="utf-8") for path in migration_files())
        for mapping in (m.TRI_STATE, m.METHODOLOGY, m.STUDENT_ACCESS, m.PRODUCER_TYPE, m.LICENCE_TYPE,
                        m.PERMISSION, m.COST, m.NATURE, m.EXECUTABILITY, m.SEASONAL, m.FREQUENCY,
                        m.PUBLICATION_MODE, m.PUBLICATION_STAGE, m.MEASUREMENT_MODE, m.PRIORITY,
                        m.ROW_STATUS, m.REGIME):
            for code in mapping.values():
                self.assertIn(f"'{code}'", sql)
        for _, code in m.UNIT_PREFIXES:
            self.assertIn(f"'{code}'", sql)


class ParserTests(unittest.TestCase):
    def test_units_keep_the_longest_prefix(self):
        self.assertEqual(m.parse_unit("% (rendement). Le Cboe publie 10 fois ce chiffre"), "pct_yield")
        self.assertEqual(m.parse_unit("Points de base"), "bp")
        self.assertEqual(m.parse_unit("Points"), "points")
        self.assertEqual(m.parse_unit("%"), "pct")

    def test_release_time_separates_fixed_hours_from_ranges(self):
        self.assertEqual(m.parse_release_time(dt.time(8, 30)), (dt.time(8, 30), None))
        self.assertEqual(m.parse_release_time("En continu"), (None, "En continu"))

    def test_timezone_maps_to_iana(self):
        self.assertEqual(m.parse_timezone("Heure de New York (ET)"), "America/New_York")
        self.assertIsNone(m.parse_timezone("À vérifier"))

    def test_lag_to_verify_becomes_null(self):
        self.assertEqual(m.parse_int(10.0), 10)
        self.assertIsNone(m.parse_int("À vérifier"))

    def test_official_codes(self):
        self.assertEqual(m.parse_official_codes("BLS : CUSR0000SA0. FRED : CPIAUCSL"),
                         [("BLS", "CUSR0000SA0", None), ("FRED", "CPIAUCSL", None)])
        self.assertEqual(m.parse_official_codes("FRED : DFEDTARU (borne haute), DFEDTARL (borne basse)"),
                         [("FRED", "DFEDTARU", "borne haute"), ("FRED", "DFEDTARL", "borne basse")])
        self.assertEqual(m.parse_official_codes("ISIN : EU000A2X2A25. ECB Data Portal : EST.B.EU000A2X2A25.WT"),
                         [("ISIN", "EU000A2X2A25", None), ("ECB Data Portal", "EST.B.EU000A2X2A25.WT", None)])
        self.assertEqual(m.parse_official_codes("Eurostat : prc_hicp_minr (taux de variation). Table de l'indice : À vérifier"),
                         [("Eurostat", "prc_hicp_minr", "taux de variation")])
        self.assertEqual(m.parse_official_codes("Aucun code publié"), [])

    def test_links_take_the_previous_line_as_label(self):
        links = m.parse_links("Tableau des révisions\nhttps://www.bls.gov/x.htm\nALFRED : https://alfred.example/a")
        self.assertEqual(links, [{"url": "https://www.bls.gov/x.htm", "label": "Tableau des révisions"},
                                 {"url": "https://alfred.example/a", "label": "ALFRED"}])
        self.assertEqual(m.parse_links("À vérifier"), [])

    def test_quote_type_follows_nature_and_value(self):
        self.assertEqual(m.parse_quote_type("Valeur publiée", "publication_officielle"), "published_value")
        self.assertEqual(m.parse_quote_type("Valeur publiée", "modele_observations"), "model_estimate")
        self.assertEqual(m.parse_quote_type("Prix de settlement quotidien du CBOT", "observation"), "settlement")
        self.assertEqual(m.parse_quote_type("À vérifier", "observation", "calcul_interne"), "computed")
        self.assertIsNone(m.parse_quote_type("Aucun accès pour l'instant", "observation"))

    def test_relations_detect_inputs_and_mentions(self):
        remark = "Entrées : D-0361 (taux BTP) et D-0355 (taux Bund). Voir aussi US-BLS-CPI-HEA-NSA."
        self.assertEqual(m.parse_relations("D-0234", remark, {"US-BLS-CPI-HEA-NSA": "D-0002"}),
                         [("D-0002", "mentioned"), ("D-0355", "input"), ("D-0361", "input")])

    def test_cell_refs_expand_continuations(self):
        self.assertEqual(m.parse_cell_refs("Variables!F22;Données!U3,U5"),
                         [("Variables", "F22", "F", 22), ("Données", "U3", "U", 3), ("Données", "U5", "U", 5)])

    def test_old_priorities_become_a_dict(self):
        self.assertEqual(m.parse_old_priorities("P description:P0; P prévision:P1"),
                         {"description": "P0", "prévision": "P1"})

    def test_note_helpers(self):
        self.assertEqual(m.parse_french_date("2 décembre 2026"), dt.date(2026, 12, 2))
        self.assertEqual(m.parse_bibliography_line("[3] FRED — Target Rate. https://fred.example/x"),
                         (3, "FRED — Target Rate.", "https://fred.example/x"))
        self.assertEqual(m.parse_note_series_label("3 • CPI headline SA"), (3, "CPI headline SA"))
        self.assertEqual(m.parse_reference_number("Kuttner (2001), AJ11–12 [8]"), 8)
        self.assertEqual(m.parse_outlook_codes("C01;C11 / X06"), ["C01", "C11", "X06"])


if __name__ == "__main__":
    unittest.main()
