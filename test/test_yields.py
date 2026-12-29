"""Taux souverains du Desk : lecture de la réponse Bonds API, sans base ni réseau. Chiffres inventés."""

import datetime as dt
import json
import unittest
from decimal import Decimal

from db.ingest import yields
from db.ingest.sources import ParseError

TODAY = dt.date(2026, 1, 8)


def body(points, country="ES", maturity="10Y"):
    return json.dumps({"success": True, "series": [{"country": country, "maturity": maturity, "timeseries": points}]}).encode()


class ParseTests(unittest.TestCase):
    def test_keeps_finished_days_and_invents_nothing(self):
        rows = yields.parse(body([{"date": "2026-01-06", "yield": 3.21}, {"date": "2026-01-07", "yield": None},
                                  {"date": "2026-01-08", "yield": 3.3}]), 10, TODAY)
        self.assertEqual(rows, [("ES", 10, dt.date(2026, 1, 6), Decimal("3.21"))])

    def test_refuses_an_unexpected_answer(self):
        for answer in (b'{"success": false, "error": "x"}', b"[]", body([], country="GB"), body([], maturity="5Y")):
            with self.assertRaises(ParseError):
                yields.parse(answer, 10, TODAY)


if __name__ == "__main__":
    unittest.main()
