"""Tests unitaires de l'ingestion : lecture des réponses, calendrier, stades des vintages, routes.

Bibliothèque standard uniquement (lancés par npm test). Les réponses sont de petits extraits fabriqués
sur le modèle des réponses réelles du 14/12/2026.
"""

import datetime as dt
import json
import os
import unittest
from decimal import Decimal
from unittest import mock

from db import ingest
from db.ingest import plan, routes, sources

UTC = dt.timezone.utc
NOW = dt.datetime(2026, 12, 14, 12, 0, tzinfo=UTC)
CATALOG_NFP = {"release_time": dt.time(8, 30), "release_timezone": "America/New_York", "publication_lag_days": 6}


def alfred_body(rows):
    return json.dumps({"observations": [
        {"realtime_start": rs, "realtime_end": "9999-12-31", "date": d, "value": v} for rs, d, v in rows
    ]}).encode()


class ParsingTests(unittest.TestCase):
    def test_period_bounds(self):
        self.assertEqual(sources.period_bounds("2026-11-03"), (dt.date(2026, 11, 3), dt.date(2026, 11, 3)))
        self.assertEqual(sources.period_bounds("2026-02"), (dt.date(2026, 2, 1), dt.date(2026, 2, 28)))
        self.assertEqual(sources.period_bounds("2026-Q3"), (dt.date(2026, 7, 1), dt.date(2026, 9, 30)))
        with self.assertRaises(sources.ParseError):
            sources.period_bounds("novembre")

    def test_fred_alfred_keeps_publication_dates_and_missing_values(self):
        body = alfred_body([("2026-11-06", "2026-10-01", "159150"), ("2026-12-04", "2026-10-01", "."),])
        points = sources.fred_alfred_parse(body, {"frequency": "monthly"})
        self.assertEqual(points[0].period_end, dt.date(2026, 10, 31))
        self.assertEqual(points[0].realtime_start, dt.date(2026, 11, 6))
        self.assertEqual(points[0].value, Decimal("159150"))
        self.assertIsNone(points[1].value)
        self.assertIn("FRED", points[1].missing_reason)

    def test_fred_error_message_is_raised(self):
        with self.assertRaises(sources.ParseError) as ctx:
            sources.fred_parse(b'{"error_code": 400, "error_message": "Bad Request. The value for variable api_key is not registered."}', {})
        self.assertIn("api_key", str(ctx.exception))

    def test_fred_skips_holidays(self):
        body = json.dumps({"observations": [{"date": "2026-11-26", "value": "."}, {"date": "2026-11-27", "value": "4.05"}]}).encode()
        self.assertEqual([p.value for p in sources.fred_parse(body, {"frequency": "daily"})], [Decimal("4.05")])

    def test_eurostat_jsonstat(self):
        body = json.dumps({
            "id": ["freq", "unit", "geo", "time"], "size": [1, 1, 1, 3],
            "dimension": {"time": {"category": {"index": {"2026-09": 0, "2026-10": 1, "2026-11": 2}}}},
            "value": {"0": 2.2, "2": 2.1},
        }).encode()
        points = sources.eurostat_parse(body, {})
        self.assertEqual([(p.period_start, p.value) for p in points],
                         [(dt.date(2026, 9, 1), Decimal("2.2")), (dt.date(2026, 11, 1), Decimal("2.1"))])

    def test_eurostat_refuses_unfiltered_dimension(self):
        body = json.dumps({"id": ["geo", "time"], "size": [2, 1],
                           "dimension": {"time": {"category": {"index": {"2026-11": 0}}}}, "value": {"0": 1}}).encode()
        with self.assertRaises(sources.ParseError):
            sources.eurostat_parse(body, {})

    def test_ecb_csv(self):
        body = b"KEY,FREQ,TIME_PERIOD,OBS_VALUE,OBS_STATUS\nEST.B,B,2026-11-02,2.441,A\nEST.B,B,2026-11-03,,A\n"
        points = sources.ecb_parse(body, {})
        self.assertEqual([(p.period_start, p.value) for p in points], [(dt.date(2026, 11, 2), Decimal("2.441"))])

    def test_bundesbank_csv_in_both_languages(self):
        german = '﻿"";BBSIS.D\nDezimalstellen;2;\n2026-11-01;.;Kein Wert vorhanden\n2026-11-02;3,34;\n'.encode()
        english = '﻿"",BBSIS.D\nDecimals,2,\nlast update,2026-12-11 12:48:46,\n2026-12-01,3.33,\n'.encode()
        self.assertEqual([p.value for p in sources.bundesbank_parse(german, {})], [Decimal("3.34")])
        self.assertEqual([p.value for p in sources.bundesbank_parse(english, {})], [Decimal("3.33")])

    def test_bonds_spread(self):
        body = json.dumps({"success": True, "spreads": [
            {"spread_bps": 112.1, "date": "2026-11-02", "country_date": "2026-11-02", "benchmark_date": "2026-11-02", "unit": "basis_points"},
            {"spread_bps": 99.0, "date": "2026-11-03", "country_date": "2026-11-03", "benchmark_date": "2026-10-31", "unit": "basis_points"},
        ]}).encode()
        self.assertEqual([p.value for p in sources.bonds_spread_parse(body, {})], [Decimal("112.1")])
        with self.assertRaises(sources.ParseError):
            sources.bonds_spread_parse(b'{"success": false, "error": {"code": "api_key_invalid"}}', {})

    def test_bonds_requests_are_split_by_year(self):
        route = routes.by_code()["D-0234"]
        with mock.patch.dict(os.environ, {"BONDS_API_KEY": "test"}):
            calls = sources.bonds_spread_request(route, dt.date(2024, 1, 1))
        spans = [(dt.date.fromisoformat(p["start"]), dt.date.fromisoformat(p["end"])) for _, p, _ in calls]
        self.assertTrue(all((end - start).days < sources.BONDS_MAX_DAYS for start, end in spans))
        self.assertEqual(spans[0][0], dt.date(2024, 1, 1))
        self.assertTrue(all(b[0] == a[1] + dt.timedelta(days=1) for a, b in zip(spans, spans[1:])))

    def test_missing_key_is_explicit(self):
        with mock.patch.dict(os.environ, {}, clear=True):
            with self.assertRaises(sources.MissingKey):
                sources.fred_request(routes.by_code()["D-0397"], None)

    def test_api_key_never_appears_in_logged_urls(self):
        logged = ingest.redact("https://api.stlouisfed.org/fred/series/observations", {"series_id": "DGS10", "api_key": "secret123"})
        self.assertNotIn("secret123", logged)
        self.assertIn("series_id=DGS10", logged)


class PlanningTests(unittest.TestCase):
    route = {"first_stage": "p1", "revision_stage": "benchmark"}

    def test_alfred_stage_depends_on_new_periods(self):
        points = sources.fred_alfred_parse(alfred_body([
            ("2026-11-06", "2026-10-01", "159150"),   # P1 d'octobre
            ("2026-12-04", "2026-10-01", "159120"),   # révision d'octobre…
            ("2026-12-04", "2026-11-01", "159114"),   # …dans le vintage qui publie novembre : P1
            ("2027-02-06", "2026-10-01", "159000"),   # révision seule : benchmark
        ]), {"frequency": "monthly"})
        rows = plan.alfred_rows(points, self.route, CATALOG_NFP, dt.datetime(2027, 3, 1, tzinfo=UTC))
        self.assertEqual([r.stage for r in rows], ["p1", "p1", "p1", "benchmark"])
        # 8 h 30 à New York le 4 décembre = 13 h 30 UTC (heure d'hiver)
        self.assertEqual(rows[1].available_at, dt.datetime(2026, 12, 4, 13, 30, tzinfo=UTC))
        self.assertFalse(any(r.is_reconstructed for r in rows))

    def test_alfred_bulk_load_is_marked_reconstructed(self):
        points = sources.fred_alfred_parse(alfred_body(
            [("2016-05-17", f"2015-{m:02d}-01", "2.0") for m in range(1, 6)] + [("2016-06-01", "2015-06-01", "1.0")]
        ), {"frequency": "monthly"})
        rows = plan.alfred_rows(points, {"first_stage": "nowcast_update"}, {}, NOW)
        self.assertEqual([r.is_reconstructed for r in rows], [True] * 5 + [False])

    def test_available_at_never_after_retrieval(self):
        points = sources.fred_alfred_parse(alfred_body([("2026-12-14", "2026-11-01", "1")]), {"frequency": "monthly"})
        rows = plan.alfred_rows(points, self.route, CATALOG_NFP, dt.datetime(2026, 12, 14, 9, 0, tzinfo=UTC))
        self.assertEqual(rows[0].available_at, dt.datetime(2026, 12, 14, 9, 0, tzinfo=UTC))

    def test_per_period_new_unchanged_and_corrected(self):
        route = {"first_stage": "final", "timing": {"lag_days": 1, "time": "16:30", "tz": "America/New_York"}}
        points = [sources.Point(dt.date(2026, 12, d), dt.date(2026, 12, d), Decimal(v)) for d, v in ((10, "4.10"), (11, "4.12"), (12, "4.15"))]
        latest = {dt.date(2026, 12, 10): Decimal("4.10"), dt.date(2026, 12, 11): Decimal("4.11")}
        rows = plan.per_period_rows(points, route, {}, NOW, latest)
        self.assertEqual([(r.period_start.day, r.publication_type) for r in rows], [(11, "correction"), (12, "standard")])
        self.assertEqual(rows[0].available_at, NOW)
        self.assertIn("4.11", rows[0].note)
        # 12 déc. + 1 jour, à 16 h 30 New York (21 h 30 UTC)
        self.assertEqual(rows[1].available_at, dt.datetime(2026, 12, 13, 21, 30, tzinfo=UTC))
        self.assertFalse(rows[1].is_reconstructed)

    def test_per_period_backfill_is_reconstructed(self):
        route = {"first_stage": "final", "timing": {"lag_days": 1, "time": "16:30", "tz": "America/New_York"}}
        point = sources.Point(dt.date(2020, 3, 2), dt.date(2020, 3, 2), Decimal("1.1"))
        row = plan.per_period_rows([point], route, {}, NOW, {})[0]
        self.assertEqual(row.available_at, dt.datetime(2020, 3, 3, 21, 30, tzinfo=UTC))
        self.assertTrue(row.is_reconstructed)

    def test_catalog_calendar_is_used_without_override(self):
        timing = plan.timing_for({}, CATALOG_NFP)
        self.assertEqual(timing.available_at(dt.date(2026, 11, 30)), dt.datetime(2026, 12, 6, 13, 30, tzinfo=UTC))

    def test_incremental_start_keeps_a_margin(self):
        route = {"history_start": "2015-01-01"}
        self.assertIsNone(plan.incremental_start(route, None))
        self.assertEqual(plan.incremental_start(route, dt.date(2026, 12, 1)), dt.date(2026, 10, 17))
        self.assertEqual(plan.incremental_start(route, dt.date(2015, 1, 10)), dt.date(2015, 1, 1))


KNOWN_UNITS = {"bp", "diffusion_index_pct", "index_1982_84", "index_2025", "log_pct_annualized", "pct", "pct_of_nominal",
               "pct_per_year", "pct_qoq_saar", "pct_yield", "pct_yield_x10", "pct_yoy", "points", "thousand_jobs", "usd_per_bbl"}
KNOWN_STAGES = {"flash", "advance", "p1", "p2", "p3", "final", "benchmark", "seasonal_revision", "nowcast_update",
                "market_close", "intraday", "unspecified"}


class RouteTests(unittest.TestCase):
    def test_one_complete_route_per_series(self):
        codes = [r["code"] for r in routes.ROUTES]
        self.assertEqual(len(codes), len(set(codes)))
        self.assertEqual(len(codes), 22)
        for route in routes.ROUTES:
            with self.subTest(route["code"]):
                self.assertIn(route["adapter"], sources.ADAPTERS)
                self.assertIn(route["method"], ("alfred", "per_period"))
                self.assertIn(route["unit"], KNOWN_UNITS)
                self.assertIn(route["first_stage"], KNOWN_STAGES)
                self.assertIn(route.get("revision_stage", "unspecified"), KNOWN_STAGES)
                self.assertTrue(route["licence"])
                dt.date.fromisoformat(route["history_start"])
                if route.get("access_status") == "substitut":
                    self.assertTrue(route.get("substitute_label"))
                self.assertNotIn("api_key", routes.source_url(route))
                if route["method"] == "alfred":
                    self.assertEqual(route["adapter"], "fred_alfred")


if __name__ == "__main__":
    unittest.main()
