"""Tests du moteur de régime (engine/) : règles, transformations, abstention, étiquette, vues par segment.

Sans base ni réseau : les séries sont fabriquées ici. Chaque valeur attendue est calculée à la main
dans le test pour vérifier la formule, pas seulement l'absence d'erreur.
"""

import copy
import datetime as dt
import math
import unittest

from engine import compute, load_rules, validate
from engine.evaluate import Context, evaluate_dimensions, evaluate_rules, label_zone, neutral_zones, score_segments, tri_state
from engine.signals import Abstain, Fetched, Obs, Point, add_months, merge_first, pct_rank, reduce, subtract_aligned, transform

UTC = dt.timezone.utc
AS_OF = dt.datetime(2026, 12, 14, 12, tzinfo=UTC)
RULES = load_rules()


def monthly(values, last=dt.date(2026, 11, 1)):
    """Série mensuelle se terminant au mois last."""
    start = add_months(last, -(len(values) - 1))
    return [Point(add_months(start, i), v) for i, v in enumerate(values)]


def month_obs(values, last=dt.date(2026, 11, 1)):
    out = []
    for p in monthly(values, last):
        end = add_months(p.date, 1) - dt.timedelta(days=1)
        out.append(Obs(p.date, end, p.value, dt.datetime.combine(end, dt.time(13, 30), UTC)))
    return out


def daily_obs(values, last=dt.date(2026, 12, 11)):
    days, d = [], last
    while len(days) < len(values):
        if d.weekday() < 5:
            days.append(d)
        d -= dt.timedelta(days=1)
    days.reverse()
    return [Obs(day, day, v, dt.datetime.combine(day, dt.time(22), UTC)) for day, v in zip(days, values)]


class RulesFileTests(unittest.TestCase):
    def test_rules_file_is_valid(self):
        self.assertEqual(validate(RULES), [])

    def test_validation_catches_unknown_references(self):
        broken = copy.deepcopy(RULES)
        broken["rule"][0]["when"][0]["signal"] = "inconnu"
        broken["rule"][0]["effects"][0]["segment"] = "nulle_part"
        broken["signal"][0]["transform"] = "magie"
        broken["state"][0]["when"][0]["value"] = "parametre_absent"
        errors = "\n".join(validate(broken))
        for expected in ("signal inconnu 'inconnu'", "segment inconnu 'nulle_part'", "transformation inconnue 'magie'",
                         "valeur inconnue 'parametre_absent'"):
            self.assertIn(expected, errors)

    def test_pending_rules_name_their_missing_data_and_active_rules_have_conditions(self):
        for rule in RULES["rule"]:
            if rule["status"] == "pending_data":
                self.assertTrue(rule["missing"], rule["id"])
            else:
                self.assertTrue(rule["when"], rule["id"])

    def test_decisions_of_the_team_are_encoded(self):
        specs = {s["id"]: s for s in RULES["signal"]}
        self.assertEqual(specs["us_policy_rate"]["source"], "D-0253")            # borne haute
        c2 = next(r for r in RULES["rule"] if r["id"] == "C2-desancrage")
        self.assertEqual(c2["status"], "active")
        self.assertTrue(all(c["signal"].startswith("us_be10y") for c in c2["when"]))
        self.assertEqual(specs["us_be10y_pct"]["source"], "input:T10YIE")
        blank = {s["id"] for s in RULES["segments"]["blank"]}
        self.assertEqual(blank, {"us_ig", "us_hy", "eu_ig", "eu_hy", "us_linkers", "eu_linkers", "usd_vs_eur"})
        # Les seuils de marché sont des percentiles, pas des valeurs fixées à la main.
        for sid in ("brent_3m_pct", "us_tp_3m_pct", "it_de_spread_pct", "ez_estr_dfr_pct", "us_be10y_pct"):
            self.assertEqual(specs[sid]["reduce"], "pct_rank", sid)


class TransformTests(unittest.TestCase):
    def test_yoy_and_annualised_log_rate_use_calendar_months(self):
        values = [100 * 1.03 ** (i / 12) for i in range(15)]
        yoy = transform(monthly(values), "yoy")
        self.assertAlmostEqual(yoy[-1].value, 3.0, places=9)
        self.assertEqual(len(yoy), 3)
        ann = transform(monthly(values), "ann3m_log")
        self.assertAlmostEqual(ann[-1].value, 400 * math.log(1.03 ** 0.25), places=9)

    def test_missing_month_makes_the_change_undefined_instead_of_shifting(self):
        full = monthly([100, 101, 102, 103, 104])
        series = [p for i, p in enumerate(full) if i != 1]   # le 2e mois manque
        changes = {p.date: p.value for p in transform(series, "change_n", 3)}
        self.assertEqual(changes, {full[3].date: 3.0})        # M3 − M0 ; M4 − M1 indéfini, pas M4 − M0

    def test_diff_mean3_is_the_average_monthly_change(self):
        levels = [1000, 1100, 1150, 1300, 1310]
        series = transform(monthly(levels), "diff_mean3")
        self.assertAlmostEqual(series[-1].value, ((1150 - 1100) + (1300 - 1150) + (1310 - 1300)) / 3)

    def test_daily_change_counts_observations(self):
        series = [Point(dt.date(2026, 1, 1) + dt.timedelta(days=i), float(i)) for i in range(70)]
        self.assertEqual(transform(series, "change_n", 63)[-1].value, 63.0)

    def test_percentile_rank_and_median_absolute(self):
        self.assertEqual(pct_rank([1, 2, 3, 4]), 100.0)
        self.assertEqual(pct_rank([4, 3, 2, 1]), 25.0)
        series = [Point(dt.date(2026, 1, i + 1), v) for i, v in enumerate([-3, 1, -2, 4, 0.5])]
        self.assertEqual(reduce(series, "median_abs", 5, 3), 2)
        with self.assertRaises(Abstain):
            reduce(series, "pct_rank", 10, 6)

    def test_alignment_takes_the_last_known_value(self):
        daily = [Point(dt.date(2026, 3, d), 4.0) for d in (1, 15, 31)]
        monthly_core = [Point(dt.date(2026, 2, 1), 3.0), Point(dt.date(2026, 3, 1), 2.5)]
        out = subtract_aligned(daily, monthly_core)
        self.assertEqual([p.value for p in out], [1.5, 1.5, 1.5])
        merged = merge_first([[Point(dt.date(2026, 1, 1), 1.0)], [Point(dt.date(2026, 1, 1), 9.0), Point(dt.date(2026, 2, 1), 2.0)]])
        self.assertEqual([p.value for p in merged], [1.0, 2.0])


def signal_table(**values):
    """Tous les signaux du fichier, abstenus sauf ceux donnés ; les zones neutres sont calculées."""
    signals = {s["id"]: {"id": s["id"], "zone": s["zone"], "status": "abstain", "value": None,
                         "confidence": s.get("confidence", "normal"), "reason": "test"} for s in RULES["signal"]}
    for sid, value in values.items():
        signals[sid].update(status="ok", value=value, reason=None)
    neutral_zones(RULES, signals)
    return signals


def run(signals):
    ctx = Context(RULES, signals)
    evaluate_dimensions(ctx)
    evaluated = evaluate_rules(ctx)
    segments = {s["segment"]: s for s in score_segments(RULES, evaluated)}
    return ctx, evaluated, segments


class EvaluationTests(unittest.TestCase):
    def test_three_valued_logic(self):
        c = lambda r: {"result": r}  # noqa: E731
        self.assertTrue(tri_state([c(True), c(True), c(None)], 2))
        self.assertFalse(tri_state([c(False), c(False), c(None)], 2))
        self.assertIsNone(tri_state([c(True), c(False), c(None)], 2))
        self.assertTrue(tri_state([], 0))

    def test_phazer_bands_are_half_open(self):
        for cpi, expected in ((1.99, "deflationniste"), (2.0, "normal"), (2.99, "normal"), (3.0, "inflationniste"), (6.0, "hyperinflationniste")):
            ctx, _, _ = run(signal_table(us_cpi_yoy=cpi))
            self.assertEqual(ctx.dimensions[("US", "inflation")]["state"], expected, cpi)

    def test_stagflation_label_and_no_double_counting(self):
        # CPI 3,5 % : C5 et R-stagflation sont dans le même groupe → −1, pas −2.
        signals = signal_table(us_cpi_yoy=3.5, us_gdpnow=0.5, us_trend_growth=2.2, us_mfg_survey=-5.0,
                               us_nfp_3m=20.0, us_payroll_breakeven=60.0)
        ctx, evaluated, segments = run(signals)
        label = label_zone(ctx, "US")
        self.assertEqual(label["quadrant"], "Stagflation")
        fired = {r["id"] for r in evaluated if r["fired"]}
        self.assertTrue({"C5-correlation-us", "R-stagflation-us"} <= fired)
        duration = segments["us_duration"]
        self.assertEqual([a["rule"] for a in duration["applied"]], ["C5-correlation-us"])
        self.assertEqual(duration["overridden"], [{"rule": "R-stagflation-us", "group": "inflation_duration"}])
        self.assertIn(duration["status"], ("partial", "ok"))
        self.assertEqual(duration["score"], -1)

    def test_growth_abstains_when_the_outcome_depends_on_a_missing_signal(self):
        # GDPNow au-dessus du potentiel, enquête négative, NFP inconnu : 1 vrai, 1 inconnu, il en faut 2.
        ctx, _, _ = run(signal_table(us_gdpnow=3.0, us_trend_growth=2.2, us_mfg_survey=-1.0))
        growth = ctx.dimensions[("US", "croissance")]
        self.assertIsNone(growth["state"])
        self.assertIn("us_nfp_3m", growth["reason"])
        self.assertIn("Indéterminé", label_zone(ctx, "US")["label"])
        # Avec deux vrais, l'inconnue ne change plus rien.
        ctx, _, _ = run(signal_table(us_gdpnow=3.0, us_trend_growth=2.2, us_mfg_survey=1.0))
        self.assertEqual(ctx.dimensions[("US", "croissance")]["state"], "solide")

    def test_neutral_zone_from_public_estimates(self):
        signals = signal_table(us_rstar_hlw=1.1, us_rstar_sep=1.4, ez_rstar_hlw=0.17)
        self.assertAlmostEqual(signals["us_neutral_low"]["value"], 1.0)    # centre 1,25, demi-largeur 0,25 minimum
        self.assertAlmostEqual(signals["us_neutral_high"]["value"], 1.5)
        self.assertAlmostEqual(signals["ez_neutral_low"]["value"], -0.08)
        self.assertEqual(signals["ez_neutral_low"]["confidence"], "low")   # une seule estimation
        wide = signal_table(us_rstar_hlw=0.5, us_rstar_sep=1.5)
        self.assertEqual((wide["us_neutral_low"]["value"], wide["us_neutral_high"]["value"]), (0.5, 1.5))
        self.assertEqual(signal_table()["us_neutral_low"]["status"], "abstain")

    def test_restrictive_fed_in_a_slowdown_buys_duration(self):
        signals = signal_table(us_cpi_yoy=2.5, us_gdpnow=0.5, us_trend_growth=2.2, us_mfg_survey=-5.0, us_nfp_3m=10.0,
                               us_payroll_breakeven=60.0, us_policy_rate=4.0, us_core_yoy=2.6, us_real_policy=1.4,
                               us_rstar_hlw=0.5, us_rstar_sep=0.9)
        ctx, _, segments = run(signals)
        self.assertEqual(label_zone(ctx, "US")["quadrant"], "Ralentissement")
        self.assertEqual(ctx.dimensions[("US", "credibilite_monetaire")]["state"], "restrictive")
        self.assertIn("politique restrictive", label_zone(ctx, "US")["tags"])
        applied = {a["rule"]: a["score"] for a in segments["us_duration"]["applied"]}
        self.assertEqual(applied, {"R-ralentissement-us": 2, "R-fed-restrictive": 1})
        self.assertEqual(segments["us_duration"]["score"], 3)

    def test_scores_are_capped_on_the_amundi_scale(self):
        signals = signal_table(us_cpi_yoy=1.5, us_gdpnow=0.5, us_trend_growth=2.2, us_mfg_survey=-5.0, us_nfp_3m=10.0,
                               us_payroll_breakeven=60.0, us_real_policy=2.0, us_rstar_hlw=0.5, us_rstar_sep=0.9,
                               us_10y_level_pct=99.0, brent_3m_pct=5.0, us_infl_momentum=-1.0, us_infl_momentum_band=0.2)
        _, _, segments = run(signals)
        duration = segments["us_duration"]
        self.assertEqual(duration["raw_sum"], 3 + 1 + 1 + 1)   # désinflation, Fed restrictive, Trésor, reflux pétrolier
        self.assertEqual(duration["score"], 4)

    def test_blank_and_pending_segments(self):
        _, _, segments = run(signal_table())
        self.assertEqual(segments["us_hy"]["status"], "blank")
        self.assertEqual(segments["us_hy"]["pending"][0]["rule"], "C8-fragilite-hy")
        self.assertEqual(segments["us_duration"]["status"], "abstain")      # rien de calculable
        self.assertIsNone(segments["us_duration"]["score"])

    def test_dimensions_without_series_abstain(self):
        ctx, _, _ = run(signal_table())
        self.assertIsNone(ctx.dimensions[("US", "liquidite_systeme")]["state"])
        self.assertIn("aucune série", ctx.dimensions[("US", "risk_on_risk_off")]["reason"])

    def test_ez_growth_is_flagged_low_confidence(self):
        ctx, _, _ = run(signal_table(ez_esi_de=95.0, ez_hicp_yoy=2.2))
        self.assertEqual(ctx.dimensions[("EZ", "croissance")]["confidence"], "low")
        self.assertEqual(label_zone(ctx, "EZ")["quadrant"], "Ralentissement")
        self.assertIn("croissance", label_zone(ctx, "EZ")["low_confidence"])


class EndToEndTests(unittest.TestCase):
    """compute() sur des séries fabriquées : formules, fraîcheur, entrées manquantes."""

    def fake_sources(self):
        months = 160
        cpi = [100 * 1.035 ** (i / 12) for i in range(months)]
        core = [100 * (1.03 ** (i / 12)) * (1 + 0.001 * (i % 2)) for i in range(months)]
        daily = 2700
        data = {
            "D-0002": month_obs(cpi), "D-0004": month_obs(core), "D-0003": month_obs(core),
            "D-0154": month_obs([150000 + 10 * i for i in range(months)]),       # +10 k emplois par mois
            "D-0093": month_obs([-4.0 + (i % 3) for i in range(months)]),
            "D-0253": daily_obs([4.0] * daily), "D-0397": daily_obs([3.0 + i / daily for i in range(daily)]),
            "D-0189": daily_obs([0.5 + 0.0001 * i for i in range(daily)]),
            "D-0075": daily_obs([60 + 10 * math.sin(i / 50) for i in range(daily)]),
            "input:CLF16OV": month_obs([160000 + 50 * i for i in range(months)]),  # +50 k actifs par mois
            "input:GDPC1MDLR": [Obs(dt.date(2026, 12, 9), dt.date(2026, 12, 9), 2.2)],
            "input:HLW_RSTAR_US": [Obs(dt.date(2026, 7, 1), dt.date(2026, 9, 30), 1.09)],
        }
        data["D-0152"] = [Obs(dt.date(2026, 10, 1), dt.date(2026, 12, 31), 1.0)]
        return data

    def fetch(self, data):
        return lambda code: Fetched(list(data.get(code, [])), {"substitute": "enquête de Philadelphie"} if code == "D-0093" else {})

    def test_full_run_computes_what_it_can_and_abstains_elsewhere(self):
        data = self.fake_sources()
        result = compute(RULES, self.fetch(data), AS_OF)
        sig = result["signals"]
        self.assertAlmostEqual(sig["us_cpi_yoy"]["value"], 3.5, places=4)
        self.assertAlmostEqual(sig["us_nfp_3m"]["value"], 10.0, places=6)
        self.assertAlmostEqual(sig["us_payroll_breakeven"]["value"], 50.0, places=4)
        self.assertEqual(sig["us_policy_rate"]["value"], 4.0)
        self.assertEqual(sig["us_be10y_pct"]["status"], "abstain")             # T10YIE non fourni
        self.assertIn("aucune donnée", sig["us_be10y_pct"]["reason"])
        self.assertEqual(result["zones"]["US"]["dimensions"]["inflation"]["state"], "inflationniste")
        # GDPNow 1,0 < 2,2 ; enquête < 0 ; NFP 10 k < seuil 50 k → croissance faible → stagflation.
        self.assertEqual(result["zones"]["US"]["quadrant"], "Stagflation")
        self.assertTrue(any("Philadelphie" in w for w in result["warnings"]))
        self.assertIn("Indéterminé", result["zones"]["EZ"]["label"])        # aucune série euro fournie
        self.assertEqual(result["rules_version"], RULES["meta"]["version"])

    def test_stale_data_abstains(self):
        data = self.fake_sources()
        data["D-0002"] = month_obs([100 * 1.035 ** (i / 12) for i in range(160)], last=dt.date(2026, 6, 1))
        result = compute(RULES, self.fetch(data), AS_OF)
        self.assertEqual(result["signals"]["us_cpi_yoy"]["status"], "abstain")
        self.assertIn("périmée", result["signals"]["us_cpi_yoy"]["reason"])
        self.assertIsNone(result["zones"]["US"]["dimensions"]["inflation"]["state"])

    def test_a_failing_source_is_reported_not_estimated(self):
        data = self.fake_sources()

        def fetch(code):
            if code == "D-0397":
                raise RuntimeError("base injoignable")
            return self.fetch(data)(code)

        result = compute(RULES, fetch, AS_OF)
        self.assertEqual(result["signals"]["us_10y_level_pct"]["status"], "abstain")
        self.assertIn("base injoignable", result["signals"]["us_10y_level_pct"]["reason"])
        self.assertEqual(result["signals"]["us_curve_proxy_bp"]["status"], "abstain")

    def test_as_of_needs_a_timezone(self):
        with self.assertRaises(ValueError):
            compute(RULES, self.fetch({}), dt.datetime(2026, 12, 14))


if __name__ == "__main__":
    unittest.main()
