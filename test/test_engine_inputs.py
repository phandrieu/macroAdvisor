"""Tests des entrées publiques et des vues de référence du moteur, sans réseau ni base.

Le lecteur HLW est testé sur des lignes reproduisant la mise en page de la feuille « HLW Estimates »
de la Fed de New York (en-têtes sur deux lignes, valeurs « NA » avant 1972 pour la zone euro).
"""

import datetime as dt
import tempfile
import unittest
from decimal import Decimal
from pathlib import Path

from db.ingest import sources
from engine import load_rules
from engine.compare import format_comparison, load_reference
from engine.inputs import INPUTS, parse_hlw_rows, quarter_end

HEADER = [
    ["Final data point: 2026Q3", None, None, "All estimates are one-sided"],
    [None] * 14,
    [None, None, "Trend Growth (g), Annualized", None, None, None, "Other Determinants (z)", None, None, None,
     "Natural Rate (r*)", None, None, None],
    ["Date", None, "US", "Canada", "Euro Area", None, "US", "Canada", "Euro Area", None, "US", "Canada", "Euro Area", None],
]
ROWS = HEADER + [
    [dt.datetime(1961, 1, 1), None, 5.0, 3.1, "NA", None, 0.006, -0.04, "NA", None, 5.43, 3.52, "NA", None],
    [dt.datetime(2026, 4, 1), None, 2.47, 1.98, 1.33, None, -1.6, -0.46, -1.1, None, 1.076, 1.79, 0.1712, None],
    [dt.datetime(2026, 7, 1), None, 2.56, 1.96, 1.33, None, -1.69, -0.42, -1.11, None, 1.094, 1.81, 0.1706, None],
]


class HlwTests(unittest.TestCase):
    def test_reads_the_r_star_column_of_each_zone(self):
        us = parse_hlw_rows(ROWS, ("Natural Rate (r*)", "US"))
        self.assertEqual([(p.period_start, p.value) for p in us][-1], (dt.date(2026, 7, 1), Decimal("1.094")))
        self.assertEqual(us[-1].period_end, dt.date(2026, 9, 30))
        ea = parse_hlw_rows(ROWS, ("Natural Rate (r*)", "Euro Area"))
        self.assertEqual([p.value for p in ea], [Decimal("0.1712"), Decimal("0.1706")])   # « NA » ignoré

    def test_trend_growth_is_not_confused_with_r_star(self):
        growth = parse_hlw_rows(ROWS, ("Trend Growth (g), Annualized", "US"))
        self.assertEqual(growth[-1].value, Decimal("2.56"))

    def test_layout_change_is_an_error_not_a_silent_zero(self):
        with self.assertRaises(sources.ParseError):
            parse_hlw_rows(ROWS[1:3], ("Natural Rate (r*)", "US"))
        with self.assertRaises(sources.ParseError):
            parse_hlw_rows(ROWS, ("Natural Rate (r*)", "Japan"))

    def test_quarter_end(self):
        self.assertEqual(quarter_end(dt.date(2026, 10, 1)), dt.date(2026, 12, 31))
        self.assertEqual(quarter_end(dt.date(2026, 1, 1)), dt.date(2026, 3, 31))

    def test_every_input_used_by_the_rules_is_declared(self):
        rules = load_rules()
        used = {s["source"].removeprefix("input:") for s in rules["signal"] if str(s.get("source", "")).startswith("input:")}
        declared = {spec["code"] for spec in INPUTS}
        self.assertEqual(used - declared, set())
        for spec in INPUTS:
            self.assertTrue(spec["licence"] and spec["purpose"], spec["code"])


class ReferenceTests(unittest.TestCase):
    def write(self, text):
        handle = tempfile.NamedTemporaryFile("w", suffix=".toml", delete=False, encoding="utf-8")
        handle.write(text)
        handle.close()
        self.addCleanup(Path(handle.name).unlink)
        return handle.name

    def test_reference_file_is_checked_against_the_engine_segments(self):
        rules = load_rules()
        path = self.write('source = "Test"\nas_of = 2026-06-17\n[[view]]\nsegment = "us_duration"\nscore = 0\n')
        source, as_of, views = load_reference(path, rules)
        self.assertEqual((source, as_of, views[0]["score"]), ("Test", dt.date(2026, 6, 17), 0))
        with self.assertRaises(ValueError):
            load_reference(self.write('source = "T"\nas_of = 2026-06-17\n[[view]]\nsegment = "jgb"\nscore = 0\n'), rules)
        with self.assertRaises(ValueError):
            load_reference(self.write('source = "T"\nas_of = 2026-06-17\n[[view]]\nsegment = "us_hy"\nscore = 7\n'), rules)

    def test_comparison_table_shows_abstentions(self):
        text = format_comparison([("us_duration", "actuelle", Decimal("0"), -1, "ok", Decimal("-1")),
                                  ("us_hy", "actuelle", Decimal("-2"), None, "blank", None)])
        self.assertIn("us_duration", text)
        self.assertRegex(text, r"us_hy\s+actuelle\s+-2\s+—\s+—\s+blank")


if __name__ == "__main__":
    unittest.main()
