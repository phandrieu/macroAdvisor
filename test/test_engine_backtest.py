"""Tests du back-test du moteur (engine/backtest.py) : grille, niveaux de marché, issues, attribution, fraîcheur.

Sans base ni réseau : les séries de marché sont fabriquées ici et chaque valeur attendue est calculée à la main.
"""

import copy
import datetime as dt
import unittest

from engine import compute, load_rules
from engine.__main__ import parse_month
from engine.backtest import (MARKETS, TO_BP, backtest_due, last_month_end, level_at, market_level, month_ends,
                             outcomes, point_summary, rule_meta, run_backtest, segment_totals)
from engine.signals import Fetched, Obs

UTC = dt.timezone.utc
RULES = load_rules()


def daily(code_values):
    """{code: [(date, valeur), …]} → {code: [Obs]} triés par date."""
    return {code: [Obs(day, day, value) for day, value in sorted(values)] for code, values in code_values.items()}


def point(as_of, scores):
    """Point de back-test minimal : vues par segment (None = abstention), règle appliquée fictive."""
    return {"as_of": as_of, "segments": [
        {"segment": seg, "zone": MARKETS_ZONE[seg], "label": seg, "score": score,
         "status": "abstain" if score is None else "ok",
         "applied": [] if not score else [{"rule": "R-test", "score": score}]}
        for seg, score in scores.items()]}


MARKETS_ZONE = {s["id"]: s["zone"] for s in RULES["segments"]["active"]}
JAN, FEB, MAR = (dt.datetime(2020, m, d, 23, 59, 59, tzinfo=UTC) for m, d in ((1, 31), (2, 29), (3, 31)))


class GridTests(unittest.TestCase):
    def test_month_ends_cover_the_window_at_end_of_day_utc(self):
        grid = month_ends(dt.date(2016, 1, 15), dt.date(2016, 4, 30))
        self.assertEqual([d.date().isoformat() for d in grid], ["2016-01-31", "2016-02-29", "2016-03-31", "2016-04-30"])
        self.assertTrue(all(d.time() == dt.time(23, 59, 59) and d.tzinfo == UTC for d in grid))
        self.assertEqual(len(month_ends(dt.date(2016, 1, 31), dt.date(2016, 2, 28))), 1)   # février pas fini
        self.assertEqual(month_ends(dt.date(2016, 3, 1), dt.date(2016, 2, 1)), [])

    def test_last_month_end_and_cli_months(self):
        self.assertEqual(last_month_end(dt.date(2026, 12, 14)), dt.date(2026, 11, 30))
        self.assertEqual(last_month_end(dt.date(2026, 11, 30)), dt.date(2026, 11, 30))
        self.assertEqual(last_month_end(dt.date(2026, 1, 3)), dt.date(2025, 12, 31))
        self.assertEqual(parse_month("2016-02", end=False), dt.date(2016, 2, 1))
        self.assertEqual(parse_month("2016-02", end=True), dt.date(2016, 2, 29))
        self.assertEqual(parse_month("2016-02-10", end=True), dt.date(2016, 2, 10))
        self.assertIsNone(parse_month(None, end=True))


class MarketTests(unittest.TestCase):
    def test_level_is_the_last_value_on_or_before_the_day(self):
        obs = daily({"X": [(dt.date(2020, 1, 30), 1.5), (dt.date(2020, 2, 3), 1.7)]})["X"]
        self.assertIsNone(level_at(obs, dt.date(2020, 1, 29)))
        self.assertEqual(level_at(obs, dt.date(2020, 1, 31)), 1.5)        # week-end ou jour férié : veille
        self.assertEqual(level_at(obs, dt.date(2020, 2, 29)), 1.7)

    def test_curve_proxy_combines_legs_and_needs_both(self):
        series = daily({"D-0397": [(dt.date(2020, 1, 31), 1.51)], "D-0253": [(dt.date(2019, 10, 31), 1.75)]})
        self.assertAlmostEqual(market_level("us_curve", series, dt.date(2020, 1, 31)), 1.51 - 1.75)
        self.assertIsNone(market_level("eu_curve", series, dt.date(2020, 1, 31)))

    def test_markets_map_engine_segments_with_a_sign_and_a_unit(self):
        active = {s["id"] for s in RULES["segments"]["active"]}
        self.assertEqual(set(MARKETS), active)        # chaque segment évalué par le moteur a un proxy
        for seg, m in MARKETS.items():
            self.assertIn(m["direction"], (-1, 1), seg)
            self.assertIn(m["unit"], TO_BP, seg)
        # Sens du moteur : duration + = acheteur (gagne quand le taux baisse), courbe + = pentification,
        # périphériques + = resserrement BTP–Bund (gagne quand l'écart baisse).
        self.assertEqual([MARKETS[s]["direction"] for s in ("us_duration", "us_curve", "eu_periphery")], [-1, 1, -1])


class OutcomeTests(unittest.TestCase):
    SERIES = daily({
        "D-0397": [(dt.date(2020, 1, 31), 1.51), (dt.date(2020, 2, 28), 1.13), (dt.date(2020, 3, 31), 0.70)],
        "D-0253": [(dt.date(2019, 10, 31), 1.75), (dt.date(2020, 3, 3), 1.25), (dt.date(2020, 3, 15), 0.25)],
        "D-0234": [(dt.date(2020, 1, 31), 140.0), (dt.date(2020, 2, 28), 172.0), (dt.date(2020, 3, 31), 190.0)],
    })

    def rows(self):
        points = [point(JAN, {"us_duration": 2, "us_curve": -1, "eu_periphery": None}),
                  point(FEB, {"us_duration": 4, "us_curve": 0, "eu_periphery": 1}),
                  point(MAR, {"us_duration": 1, "us_curve": 1, "eu_periphery": 1})]
        return {(r["as_of"].month, r["segment"]): r for r in outcomes(points, self.SERIES)}

    def test_duration_view_captures_score_over_four_times_the_fall_in_yield(self):
        r = self.rows()[(1, "us_duration")]
        self.assertEqual((r["level"], r["next_level"]), (1.51, 1.13))
        self.assertEqual(r["move_bp"], -38.0)                        # (1,13 − 1,51) × 100
        self.assertEqual(r["pnl_bp"], 19.0)                          # 2 / 4 × (−1) × (−38)
        self.assertEqual(self.rows()[(2, "us_duration")]["pnl_bp"], 43.0)   # 4 / 4 × (−1) × (0,70 − 1,13) × 100

    def test_curve_uses_ten_year_minus_policy_rate_and_a_flat_view_captures_nothing(self):
        r = self.rows()[(1, "us_curve")]
        self.assertAlmostEqual(r["level"], -0.24)                    # 1,51 − 1,75
        self.assertAlmostEqual(r["next_level"], -0.62)               # 1,13 − 1,75 (baisse de la Fed le 3 mars)
        self.assertEqual(r["move_bp"], -38.0)
        self.assertEqual(r["pnl_bp"], 9.5)                           # −1 / 4 × (+1) × (−38)
        self.assertEqual(self.rows()[(2, "us_curve")]["pnl_bp"], 0.0)

    def test_spread_in_bp_abstention_and_last_point(self):
        rows = self.rows()
        self.assertIsNone(rows[(1, "eu_periphery")]["pnl_bp"])       # abstention : pas de vue, pas de pb captés
        self.assertEqual(rows[(1, "eu_periphery")]["move_bp"], 32.0)  # l'issue reste mesurée
        self.assertEqual(rows[(2, "eu_periphery")]["pnl_bp"], -4.5)   # 1 / 4 × (−1) × 18 pb
        last = rows[(3, "us_duration")]
        self.assertIsNone(last["next_level"])                         # mois suivant pas encore connu
        self.assertIsNone(last["pnl_bp"])
        self.assertEqual(rows[(1, "us_duration")]["applied"], [{"rule": "R-test", "score": 2}])

    def test_segment_totals(self):
        totals = {t["segment"]: t for t in segment_totals(list(self.rows().values()))}
        self.assertEqual(totals["us_duration"]["pnl_bp"], 62.0)
        self.assertEqual((totals["us_duration"]["active"], totals["us_duration"]["hit_rate"]), (2, 1.0))
        self.assertEqual(totals["us_curve"]["active"], 1)            # la vue nulle de février ne compte pas
        self.assertEqual(totals["eu_duration"]["months"], 0)


class SummaryTests(unittest.TestCase):
    def test_point_summary_keeps_quadrants_states_fired_rules_and_reconstruction(self):
        result = compute(RULES, lambda code: Fetched([], {}), JAN)
        result = copy.deepcopy(result)
        result["rules"][0]["fired"] = True
        result["warnings"] = ["Valeurs reconstituées après coup (pas captées en direct) dans : us_r_star"]
        summary = point_summary(result)
        self.assertEqual(set(summary["zones"]), {"US", "EZ"})
        self.assertIsNone(summary["zones"]["US"]["quadrant"])        # aucune donnée : le moteur s'abstient
        self.assertEqual(summary["rules_fired"], [result["rules"][0]["id"]])
        self.assertTrue(summary["reconstructed"])
        self.assertEqual(summary["warnings"], 1)

    def test_rule_meta_gives_the_zones_each_rule_acts_on(self):
        meta = rule_meta(RULES)
        zone_of = {s["id"]: s["zone"] for s in RULES["segments"]["active"] + RULES["segments"]["blank"]}
        self.assertEqual(set(meta), {r["id"] for r in RULES["rule"]})
        for rule in RULES["rule"]:
            self.assertEqual(set(meta[rule["id"]]["zones"]), {zone_of[e["segment"]] for e in rule["effects"]}, rule["id"])
            self.assertEqual(meta[rule["id"]]["status"], rule["status"])
        us_only = next(r for r in RULES["rule"] if {e["segment"] for e in r["effects"]} == {"us_duration"})
        self.assertEqual(meta[us_only["id"]]["zones"], ["US"])


class RunTests(unittest.TestCase):
    def test_each_month_is_computed_with_the_information_known_that_day(self):
        seen = []

        def fetch_at(as_of):
            seen.append(as_of)
            return lambda code: Fetched([], {})

        backtest = run_backtest(RULES, fetch_at, {}, [JAN, FEB])
        self.assertEqual(seen, [JAN, FEB])
        self.assertEqual([p["result"]["as_of"] for p in backtest["points"]], [JAN.isoformat(), FEB.isoformat()])
        self.assertEqual(len(backtest["outcomes"]), 2 * len(MARKETS))
        self.assertTrue(all(r["pnl_bp"] is None for r in backtest["outcomes"]))   # sans données : aucune vue, rien d'inventé
        self.assertEqual([m["segment"] for m in backtest["method"]["markets"]], list(MARKETS))
        self.assertEqual(backtest["rules_version"], RULES["meta"]["version"])

    def test_backtest_due(self):
        now = dt.datetime(2026, 12, 14, 12, tzinfo=UTC)
        fresh = (now - dt.timedelta(hours=2), RULES["meta"]["version"], dt.date(2026, 11, 30))
        self.assertTrue(backtest_due(None, "0.2", now.date(), now))
        self.assertFalse(backtest_due(fresh, RULES["meta"]["version"], now.date(), now))
        self.assertTrue(backtest_due(fresh, "9.9", now.date(), now))                                   # règles changées
        self.assertTrue(backtest_due((fresh[0], fresh[1], dt.date(2026, 10, 31)), fresh[1], now.date(), now))  # mois fini
        self.assertTrue(backtest_due((now - dt.timedelta(hours=25), fresh[1], fresh[2]), fresh[1], now.date(), now))


if __name__ == "__main__":
    unittest.main()
