import unittest

from backend.treasury import to_csv


class TreasuryTest(unittest.TestCase):
    def test_exchange_date_and_missing_prices(self):
        quote = {key: [112, None] for key in ("open", "high", "low", "close")}
        quote.update(low=[None, None], volume=[0, None])
        result = {
            "meta": {"symbol": "TN=F", "exchangeTimezoneName": "America/Chicago"},
            "timestamp": [1704067200, 1704153600],
            "indicators": {"quote": [quote]},
        }
        lines = to_csv({"chart": {"result": [result]}}).decode().splitlines()
        self.assertEqual(lines[1:], ["2023-12-31,TN=F,112,112,,112,0,Yahoo Finance"])
