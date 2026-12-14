import io
import unittest
from datetime import date
from unittest.mock import patch

from urllib.error import HTTPError

from backend.download_bonds import explain_error, fetch, fetch_many


class BondsTest(unittest.TestCase):
    @patch("backend.download_bonds.urlopen")
    def test_year_and_yield(self, api):
        api.return_value = io.BytesIO(b'''{"series":[{"country":"FR","maturity":"10Y",
            "timeseries":[{"date":"2024-02-28","yield":4.12}]}]}''')
        self.assertEqual(fetch("test", date(2024, 2, 29)), [("2024-02-28", 4.12)])
        self.assertIn("country=FR", api.call_args.args[0].full_url)
        self.assertIn("start=2023-02-28", api.call_args.args[0].full_url)

    def test_forbidden(self):
        for body, expected in [
            (b'{"error":{"code":"subscription_required"}}', "abonnement"),
            (b'{"error":"plan_upgrade_required"}', "forfait"),
            (b'<html>secret</html>', "non JSON"),
        ]:
            error = HTTPError("url", 403, "", {}, io.BytesIO(body))
            message = explain_error(error)
            self.assertIn(expected, message)
            self.assertNotIn("secret", message)

    @patch("backend.download_bonds.urlopen")
    def test_single_series(self, api):
        for field in ("series", "timeseries"):
            api.return_value = io.BytesIO(('{"' + field + '''":[
                {"date":"2024-01-01","yield":3.1},
                {"date":"2025-01-02","yield":4.2}]}''').encode())
            self.assertEqual(fetch("test", date(2025, 1, 2), "1Y"), [("2025-01-02", 4.2)])
            self.assertIn("maturity=1Y", api.call_args.args[0].full_url)

    @patch("backend.download_bonds.urlopen")
    def test_multiple_countries(self, api):
        api.return_value = io.BytesIO(b'''{"series":[
            {"country":"FR","maturity":"5Y","timeseries":[{"date":"2026-03-01","yield":3}]},
            {"country":"DE","maturity":"5Y","timeseries":[{"date":"2026-03-01","yield":0}]}
        ]}''')
        rows = fetch_many("test", date(2026, 4, 1), "5Y", ["FR", "DE", "RU"])
        self.assertEqual(rows, {"FR": [("2026-03-01", 3)], "DE": [("2026-03-01", 0)], "RU": []})
        self.assertIn("countries=FR%2CDE%2CRU", api.call_args.args[0].full_url)
