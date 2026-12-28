"""Tests d'intégration PostgreSQL.

Ignorés si psycopg n'est pas installé ou si la base n'est pas joignable (npm test sans base).
Lancés en CI par le job « Base de données » sur une base migrée mais vide, et en local par
npm run db:test. Les tests point-in-time créent leur propre série fictive (D-9999) :
ils ne dépendent pas du classeur confidentiel. Chaque test écrit dans une transaction
annulée à la fin : la base n'est pas modifiée.
"""

import unittest

try:
    import psycopg
    from db.connection import connect

    try:
        _probe = connect(connect_timeout=2)
        _probe.close()
        AVAILABLE = True
    except psycopg.OperationalError:
        AVAILABLE = False
except ImportError:
    AVAILABLE = False


class FixtureSeriesCase(unittest.TestCase):
    """Série fictive D-9999 (producteur, fournisseur, politique de révision), annulée après chaque test."""

    def setUp(self):
        self.conn = connect()
        self.cur = self.conn.cursor()
        self.cur.execute(
            "INSERT INTO ref.producer (name, producer_type, methodology_published, calendar_published) "
            "VALUES ('Producteur de test', 'institut_statistique_public', 'oui', 'oui') RETURNING producer_id"
        )
        producer_id = self.cur.fetchone()[0]
        self.cur.execute(
            "INSERT INTO ref.supplier (name, api_available, student_access, licence_type, storage_allowed, "
            "redistribution_allowed, commercial_use_allowed, ai_use_allowed, cost) "
            "VALUES ('Fournisseur de test', 'oui', 'oui', 'domaine_public', 'oui', 'oui', 'oui', 'oui', 'gratuit') "
            "RETURNING supplier_id"
        )
        self.supplier = self.cur.fetchone()[0]
        self.cur.execute(
            """
            INSERT INTO catalog.series (code, identifier, name, producer_id, geo_zone, nature, executability,
              unit_code, unit_label, seasonal_adjustment, frequency, publication_mode, release_time,
              history_available, measurement_mode, priority, status)
            VALUES ('D-9999', 'US-TEST-NFP-P1', 'Série de test', %s, 'US', 'publication_officielle',
              'not_price_yield', 'thousand_jobs', 'Milliers d''emplois', 'corrigee', 'mensuelle', 'programme',
              '08:30', 'oui', 'echantillon', 'eleve', 'rempli')
            RETURNING series_id
            """,
            (producer_id,),
        )
        self.nfp = self.cur.fetchone()[0]
        self.cur.execute(
            "INSERT INTO catalog.series_revision_policy (series_id, declared_stage, is_revised, archives_available) "
            "VALUES (%s, 'preliminaire', 'oui', 'oui')",
            (self.nfp,),
        )
        self.cur.execute(
            "INSERT INTO catalog.series_supply (series_id, supplier_id, quote_type) VALUES (%s, %s, 'published_value')",
            (self.nfp, self.supplier),
        )

    def tearDown(self):
        self.conn.rollback()
        self.conn.close()

    def vintage(self, available_at, stage, levels):
        self.cur.execute(
            "INSERT INTO obs.vintage (series_id, available_at, release_stage, supplier_id) "
            "VALUES (%s, %s, %s, %s) RETURNING vintage_id",
            (self.nfp, available_at, stage, self.supplier),
        )
        vintage_id = self.cur.fetchone()[0]
        for period, value in levels.items():
            self.cur.execute(
                "INSERT INTO obs.observation (vintage_id, series_id, period_start, period_end, value, unit_code, quote_type) "
                "VALUES (%s, %s, %s, (%s::date + interval '1 month - 1 day')::date, %s, 'thousand_jobs', 'published_value')",
                (vintage_id, self.nfp, period, period, value),
            )
        return vintage_id



@unittest.skipUnless(AVAILABLE, "PostgreSQL non joignable ou psycopg absent")
class PointInTimeTests(FixtureSeriesCase):
    def test_as_of_returns_the_last_vintage_known_at_that_time(self):
        self.vintage("2026-10-02 12:30+00", "p1", {"2026-08-01": 159000, "2026-09-01": 159150})
        self.vintage("2026-11-06 13:30+00", "p1", {"2026-09-01": 159120, "2026-10-01": 159200})

        self.cur.execute("SELECT period_start::text, value FROM obs.observations_as_of(%s, '2026-10-15') ORDER BY 1", (self.nfp,))
        self.assertEqual(self.cur.fetchall(), [("2026-08-01", 159000), ("2026-09-01", 159150)])

        self.cur.execute("SELECT period_start::text, value FROM obs.observations_as_of(%s, '2026-11-07') ORDER BY 1", (self.nfp,))
        self.assertEqual(self.cur.fetchall(), [("2026-08-01", 159000), ("2026-09-01", 159120), ("2026-10-01", 159200)])

        self.cur.execute("SELECT count(*) FROM obs.observations_as_of(%s, '2026-10-01')", (self.nfp,))
        self.assertEqual(self.cur.fetchone()[0], 0)

    def test_same_vintage_difference_excludes_the_revision(self):
        """ΔL_t = L_t(v_t) − L_{t−1}(v_t), et non L_t(v_t) − L_{t−1}(v_{t−1}) (note de revue, § 03)."""
        self.vintage("2026-10-02 12:30+00", "p1", {"2026-08-01": 159000, "2026-09-01": 159150})
        v_oct = self.vintage("2026-11-06 13:30+00", "p1", {"2026-09-01": 159120, "2026-10-01": 159200})
        self.cur.execute(
            """
            SELECT cur.value - prev.value
            FROM obs.observation cur
            JOIN obs.observation prev ON prev.vintage_id = cur.vintage_id
             AND prev.period_start = (cur.period_start - interval '1 month')::date
            WHERE cur.vintage_id = %s AND cur.period_start = '2026-10-01'
            """,
            (v_oct,),
        )
        self.assertEqual(self.cur.fetchone()[0], 80)

    def test_first_release_and_revisions(self):
        self.vintage("2026-10-02 12:30+00", "p1", {"2026-09-01": 159150})
        self.vintage("2026-11-06 13:30+00", "p2", {"2026-09-01": 159120})
        self.cur.execute("SELECT value FROM obs.v_first_release WHERE series_id = %s AND period_start = '2026-09-01'", (self.nfp,))
        self.assertEqual(self.cur.fetchone()[0], 159150)
        self.cur.execute("SELECT agent.get_revisions('US-TEST-NFP-P1', '2026-09-01')")
        result = self.cur.fetchone()[0]
        self.assertEqual(result["status"], "ok")
        self.assertEqual([v["release_stage"] for v in result["vintages"]], ["p1", "p2"])

    def test_agent_observations_are_point_in_time(self):
        self.vintage("2026-10-02 12:30+00", "p1", {"2026-09-01": 159150})
        self.vintage("2026-11-06 13:30+00", "p2", {"2026-09-01": 159120})
        self.cur.execute("SELECT agent.get_observations('D-9999', '2026-10-15')")
        result = self.cur.fetchone()[0]
        self.assertEqual(result["status"], "ok")
        self.assertEqual([r["value"] for r in result["rows"]], [159150])
        self.cur.execute("SELECT agent.get_observations('D-9999', '2026-09-01')")
        self.assertEqual(self.cur.fetchone()[0]["status"], "no_data")

    def test_surprise_uses_the_last_consensus_before_release(self):
        self.vintage("2026-11-06 13:30+00", "p1", {"2026-10-01": 159200})
        for captured_at, value in (("2026-11-01", 159100), ("2026-11-05", 159150), ("2026-11-07", 1)):
            self.cur.execute(
                "INSERT INTO obs.consensus (series_id, period_start, value, unit_code, transform, source, captured_at) "
                "VALUES (%s, '2026-10-01', %s, 'thousand_jobs', 'level', 'test', %s)",
                (self.nfp, value, captured_at),
            )
        self.cur.execute("SELECT surprise FROM obs.v_surprise WHERE series_id = %s", (self.nfp,))
        self.assertEqual(self.cur.fetchone()[0], 50)

    def test_agent_functions_answer_with_a_status(self):
        self.cur.execute(
            "INSERT INTO review.issue (issue_id, finding_nature, sheet, cell, problem) "
            "VALUES ('F999', 'ERREUR CERTAINE de test', 'Données', 'A1', 'Problème de test')"
        )
        for call, expected in [
            ("agent.describe_series('D-9999')", "ok"),
            ("agent.describe_series('US-TEST-NFP-P1')", "ok"),
            ("agent.describe_series('inconnue')", "not_found"),
            ("agent.review_item('F999')", "ok"),
            ("agent.review_item('F998')", "not_found"),
        ]:
            self.cur.execute(f"SELECT {call}->>'status'")
            self.assertEqual(self.cur.fetchone()[0], expected, call)
        self.cur.execute("SELECT is_certain_error FROM review.issue WHERE issue_id = 'F999'")
        self.assertTrue(self.cur.fetchone()[0])
        self.cur.execute("SELECT match_mode FROM agent.search('Problème de test', 5) LIMIT 1")
        self.assertIsNotNone(self.cur.fetchone())

    def test_missing_value_requires_a_reason(self):
        vintage_id = self.vintage("2026-11-13 13:30+00", "p1", {})
        with self.assertRaises(psycopg.errors.CheckViolation):
            self.cur.execute(
                "INSERT INTO obs.observation (vintage_id, series_id, period_start, period_end, unit_code, quote_type) "
                "VALUES (%s, %s, '2026-10-01', '2026-10-31', 'thousand_jobs', 'published_value')",
                (vintage_id, self.nfp),
            )

    def test_prediction_must_abstain_explicitly(self):
        self.cur.execute("INSERT INTO quant.outlook (outlook_code) VALUES ('ZTEST') ")
        self.cur.execute("INSERT INTO quant.model_spec (outlook_code, name, formula) VALUES ('ZTEST', 'm', 'p') RETURNING model_id")
        model_id = self.cur.fetchone()[0]
        self.cur.execute("INSERT INTO quant.run (model_id, data_policy) VALUES (%s, 'point_in_time') RETURNING run_id", (model_id,))
        run_id = self.cur.fetchone()[0]
        with self.assertRaises(psycopg.errors.CheckViolation):
            self.cur.execute("INSERT INTO quant.prediction (run_id, decision_at, period_start, abstained) VALUES (%s, now(), '2026-10-01', true)", (run_id,))


@unittest.skipUnless(AVAILABLE, "PostgreSQL non joignable ou psycopg absent")
class AgentRoleTests(unittest.TestCase):
    def test_agent_role_cannot_write(self):
        with connect() as conn:
            conn.execute("SET ROLE macro_agent_ro")
            self.assertGreaterEqual(conn.execute("SELECT count(*) FROM agent.series").fetchone()[0], 0)
            with self.assertRaises(psycopg.errors.InsufficientPrivilege):
                conn.execute("INSERT INTO quant.outlook (outlook_code) VALUES ('ZZ')")
            conn.rollback()
            conn.execute("SET ROLE macro_agent_ro")
            with self.assertRaises(psycopg.errors.InsufficientPrivilege):
                conn.execute("UPDATE catalog.series SET remark = remark")
            conn.rollback()

    def test_every_column_is_documented(self):
        with connect() as conn:
            missing = conn.execute(
                """
                SELECT n.nspname || '.' || c.relname || '.' || a.attname
                FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname IN ('ref', 'catalog', 'obs', 'quant', 'review', 'engine') AND c.relkind = 'r'
                  AND a.attnum > 0 AND NOT a.attisdropped AND col_description(a.attrelid, a.attnum) IS NULL
                """
            ).fetchall()
            self.assertEqual(missing, [], "Ajoutez un COMMENT ON COLUMN dans une migration")

    def test_loaded_catalog_is_complete(self):
        """Contrôle local du chargement réel (ignoré en CI, où le classeur est absent)."""
        with connect() as conn:
            if conn.execute("SELECT count(*) FROM catalog.series").fetchone()[0] == 0:
                self.skipTest("Catalogue non chargé (npm run db:setup) : normal en CI")
            self.assertEqual(conn.execute("SELECT agent.overview()->>'series_count'").fetchone()[0], "22")
            self.assertEqual(conn.execute("SELECT agent.review_item('F001')->>'status'").fetchone()[0], "ok")

@unittest.skipUnless(AVAILABLE, "PostgreSQL non joignable ou psycopg absent")
class IngestTests(FixtureSeriesCase):
    """Ingestion de bout en bout sur la série fictive, avec un faux fournisseur (aucun appel réseau)."""

    def ingest(self, route, body, now):
        import datetime as dt

        from db import ingest

        calls = []

        def fake_fetch(url, params, headers):
            calls.append(params)
            return 200, "application/json", body

        status, vintages, observations, message = ingest.ingest_route(
            self.conn, route, fetch=fake_fetch, now=dt.datetime.fromisoformat(now), force=True)
        self.assertEqual(status, "ok", message)
        return vintages, observations, calls

    def route(self, **extra):
        import os

        os.environ.setdefault("FRED_API_KEY", "test")
        route = dict(code="D-9999", adapter="fred_alfred", source_key="PAYEMS", supplier="FRED / ALFRED (Fed de St. Louis)",
                     unit="thousand_jobs", quote_type="published_value", method="alfred", history_start="2026-01-01",
                     frequency="monthly", first_stage="p1", revision_stage="benchmark", licence="test")
        route.update(extra)
        return route

    def test_alfred_ingestion_is_point_in_time_and_idempotent(self):
        import json

        body = json.dumps({"observations": [
            {"realtime_start": "2026-10-02", "realtime_end": "2026-11-05", "date": "2026-09-01", "value": "159150"},
            {"realtime_start": "2026-11-06", "realtime_end": "9999-12-31", "date": "2026-09-01", "value": "159120"},
            {"realtime_start": "2026-11-06", "realtime_end": "9999-12-31", "date": "2026-10-01", "value": "159200"},
        ]}).encode()
        self.assertEqual(self.ingest(self.route(), body, "2026-12-14T12:00:00+00:00")[:2], (2, 3))
        self.assertEqual(self.ingest(self.route(), body, "2026-12-15T12:00:00+00:00")[:2], (0, 0))
        self.cur.execute("SELECT agent.get_observations('D-9999', '2026-10-15')")
        self.assertEqual([r["value"] for r in self.cur.fetchone()[0]["rows"]], [159150])
        self.cur.execute("SELECT period_start, value FROM obs.observations_as_of(%s, '2026-11-07') ORDER BY 1", (self.nfp,))
        self.assertEqual([int(v) for _, v in self.cur.fetchall()], [159120, 159200])
        self.cur.execute("SELECT agent.describe_series('D-9999')")
        card = self.cur.fetchone()[0]
        self.assertEqual(card["source"]["source_key"], "PAYEMS")
        self.assertEqual(card["stored_values"]["observations"], 3)
        self.cur.execute("SELECT status, vintages_added FROM obs.ingest_run WHERE series_id = %s ORDER BY run_id", (self.nfp,))
        self.assertEqual(self.cur.fetchall(), [("ok", 2), ("ok", 0)])

    def test_per_period_correction_and_substitute_warning(self):
        import json

        route = self.route(adapter="fred", method="per_period", frequency="daily", first_stage="final",
                           unit="pct_yield", access_status="substitut", substitute_label="rendement de test",
                           timing={"lag_days": 1, "time": "16:30", "tz": "America/New_York"})
        first = json.dumps({"observations": [{"date": "2026-12-01", "value": "4.10"}, {"date": "2026-12-02", "value": "4.12"}]}).encode()
        fixed = json.dumps({"observations": [{"date": "2026-12-01", "value": "4.10"}, {"date": "2026-12-02", "value": "4.13"}]}).encode()
        self.assertEqual(self.ingest(route, first, "2026-12-14T12:00:00+00:00")[:2], (2, 2))
        vintages, observations, calls = self.ingest(route, fixed, "2026-12-15T12:00:00+00:00")
        self.assertEqual((vintages, observations), (1, 1))
        self.assertEqual(calls[0]["observation_start"], "2026-10-18")  # dernière période stockée moins 45 jours
        self.cur.execute("SELECT publication_type, available_at FROM obs.vintage WHERE series_id = %s ORDER BY vintage_id DESC LIMIT 1", (self.nfp,))
        self.assertEqual(self.cur.fetchone()[0], "correction")
        self.cur.execute("SELECT value FROM obs.observations_as_of(%s, '2026-12-14T13:00:00+00:00') WHERE period_start = '2026-12-02'", (self.nfp,))
        self.assertEqual(float(self.cur.fetchone()[0]), 4.12)
        self.cur.execute("SELECT agent.series_warnings(%s)", (self.nfp,))
        warnings = " ".join(self.cur.fetchone()[0])
        self.assertIn("substitut", warnings)
        self.assertIn("Unité des valeurs stockées : pct_yield", warnings)

    def test_errors_are_logged_without_leaking_the_key(self):
        import datetime as dt
        import os

        from db import ingest

        os.environ["FRED_API_KEY"] = "cle-secrete-de-test"

        def failing_fetch(url, params, headers):
            raise RuntimeError("HTTP 500 sur " + ingest.redact(url, params))

        status, *_ , message = ingest.ingest_route(self.conn, self.route(), fetch=failing_fetch,
                                                   now=dt.datetime(2026, 12, 14, tzinfo=dt.timezone.utc), force=True)
        self.assertEqual(status, "error")
        self.cur.execute("SELECT last_error FROM catalog.series_source WHERE series_id = %s", (self.nfp,))
        last_error = self.cur.fetchone()[0]
        self.assertIn("HTTP 500", last_error)
        self.assertNotIn("cle-secrete-de-test", last_error)


@unittest.skipUnless(AVAILABLE, "PostgreSQL non joignable ou psycopg absent")
class EngineTests(FixtureSeriesCase):
    """Moteur de régime : entrées publiques point-in-time, lecture du catalogue, résultats et interface agents."""

    def ingest_input(self, code, body, now):
        import datetime as dt
        import os

        from engine import inputs

        os.environ.setdefault("FRED_API_KEY", "test")
        status, added, message = inputs.ingest_one(
            self.conn, inputs.by_code()[code], fetch=lambda url, params, headers: (200, "application/json", body),
            now=dt.datetime.fromisoformat(now), force=True)
        self.assertEqual(status, "ok", message)
        return added

    def test_public_input_is_point_in_time_and_idempotent(self):
        import json

        body = json.dumps({"observations": [{"date": "2026-12-09", "value": "2.2"}]}).encode()
        self.assertEqual(self.ingest_input("GDPC1MDLR", body, "2026-12-14T12:00:00+00:00"), 1)
        self.assertEqual(self.ingest_input("GDPC1MDLR", body, "2026-12-15T12:00:00+00:00"), 0)
        # Projection publiée le 9 décembre à 14 h (New York) : inconnue à 18 h UTC, connue à 20 h UTC.
        self.cur.execute("SELECT count(*) FROM engine.input_as_of('GDPC1MDLR', '2026-12-09T18:00:00+00:00')")
        self.assertEqual(self.cur.fetchone()[0], 0)
        self.cur.execute("SELECT value FROM engine.input_as_of('GDPC1MDLR', '2026-12-09T20:00:00+00:00')")
        self.assertEqual(float(self.cur.fetchone()[0]), 2.2)
        # Une valeur modifiée chez le producteur ajoute une correction, sans écraser l'ancienne.
        fixed = json.dumps({"observations": [{"date": "2026-12-09", "value": "2.3"}]}).encode()
        self.assertEqual(self.ingest_input("GDPC1MDLR", fixed, "2026-12-16T12:00:00+00:00"), 1)
        self.cur.execute("SELECT value FROM engine.input_as_of('GDPC1MDLR', '2026-12-15T00:00:00+00:00')")
        self.assertEqual(float(self.cur.fetchone()[0]), 2.2)
        self.cur.execute("SELECT publication_type FROM engine.input_observation WHERE input_code = 'GDPC1MDLR' ORDER BY available_at DESC LIMIT 1")
        self.assertEqual(self.cur.fetchone()[0], "correction")

    def test_engine_reads_the_catalogue_as_known_at_as_of(self):
        import datetime as dt

        from engine.store import make_fetch

        self.vintage("2026-10-02 12:30+00", "p1", {"2026-08-01": 159000, "2026-09-01": 159150})
        self.vintage("2026-11-06 13:30+00", "p1", {"2026-09-01": 159120, "2026-10-01": 159200})
        utc = dt.timezone.utc
        before = make_fetch(self.conn, dt.datetime(2026, 10, 15, tzinfo=utc))("D-9999")
        self.assertEqual([o.value for o in before.observations], [159000, 159150])
        after = make_fetch(self.conn, dt.datetime(2026, 11, 7, tzinfo=utc))("D-9999")
        self.assertEqual([o.value for o in after.observations], [159000, 159120, 159200])
        self.assertIn("error", make_fetch(self.conn, dt.datetime(2026, 11, 7, tzinfo=utc))("input:INCONNUE").info)

    def test_run_is_stored_and_served_to_agents(self):
        import datetime as dt

        from engine import compute, load_rules
        from engine.signals import Fetched
        from engine.store import comparison, save_references, save_run

        rules = load_rules()
        as_of = dt.datetime(1901, 6, 17, 23, 59, tzinfo=dt.timezone.utc)  # date sans calcul réel possible
        result = compute(rules, lambda code: Fetched([], {}), as_of)        # aucune donnée : tout s'abstient
        run_id = save_run(self.conn, result, "test")
        self.cur.execute("SELECT count(*), count(*) FILTER (WHERE status = 'blank') FROM engine.regime_segment WHERE run_id = %s", (run_id,))
        self.assertEqual(self.cur.fetchone(), (len(rules["segments"]["active"]) + len(rules["segments"]["blank"]),
                                               len(rules["segments"]["blank"])))
        save_references(self.conn, "Référence de test", as_of.date(), [{"segment": "us_duration", "score": 0}])
        rows = comparison(self.conn, "Référence de test", as_of.date())
        self.assertEqual(rows[0][0], "us_duration")
        self.assertIsNone(rows[0][3])                                          # le moteur s'abstient

        self.cur.execute("SET LOCAL ROLE macro_agent_ro")
        self.cur.execute("SELECT agent.get_regime('1901-06-20T00:00:00+00:00')")
        served = self.cur.fetchone()[0]
        self.assertEqual(served["status"], "ok")
        self.assertEqual(served["run_id"], run_id)
        self.assertTrue(any("jours avant" in w for w in served["warnings"]))    # calcul plus ancien que la date demandée
        self.assertEqual(served["comparison"][0]["segment"], "us_duration")
        self.cur.execute("SELECT agent.get_regime('1901-06-01T00:00:00+00:00')->>'status'")
        self.assertEqual(self.cur.fetchone()[0], "no_data")
        with self.assertRaises(psycopg.errors.InsufficientPrivilege):
            self.cur.execute("DELETE FROM engine.regime_run")

    def test_backtest_is_stored_and_served_by_window_and_region(self):
        import copy
        import datetime as dt

        from engine import compute, load_rules
        from engine.backtest import method, month_ends, outcomes, point_summary, save_backtest
        from engine.signals import Fetched, Obs

        rules = load_rules()
        grid = month_ends(dt.date(1901, 1, 1), dt.date(1901, 3, 31))   # dates sans données réelles possibles
        rule_id = next(r["id"] for r in rules["rule"] if {e["segment"] for e in r["effects"]} == {"us_duration"})
        empty = compute(rules, lambda code: Fetched([], {}), grid[0])  # aucune donnée : tout s'abstient
        points = []
        for as_of, quadrant in zip(grid, ["Goldilocks", "Goldilocks", "Surchauffe"]):
            result = copy.deepcopy(empty)
            result["as_of"] = as_of.isoformat()
            result["zones"]["US"]["quadrant"] = quadrant
            for rule in result["rules"]:
                rule["fired"] = True if rule["id"] == rule_id else rule["fired"]
            for seg in result["segments"]:
                if seg["segment"] == "us_duration":
                    seg.update(score=2, status="ok", applied=[{"rule": rule_id, "score": 2}])
            points.append({"as_of": as_of, "result": result, "summary": point_summary(result),
                           "segments": [{k: s[k] for k in ("segment", "zone", "label", "score", "status", "applied")}
                                        for s in result["segments"]]})
        ust = [Obs(d.date(), d.date(), v) for d, v in zip(grid, [4.00, 3.80, 3.90])]   # −20 pb puis +10 pb
        backtest = {"rules_version": rules["meta"]["version"], "grid": grid, "points": points,
                    "outcomes": outcomes(points, {"D-1015": ust}), "method": method(rules, grid)}
        backtest_id = save_backtest(self.conn, backtest, "test", keep=10)

        self.cur.execute("SET LOCAL ROLE macro_agent_ro")
        self.cur.execute("SELECT agent.get_backtest('1901-01-01', '1901-12-31', 'us')")
        served = self.cur.fetchone()[0]
        self.assertEqual(served["status"], "ok")
        self.assertEqual(served["backtest"]["backtest_id"], backtest_id)
        self.assertEqual(served["window"], {"from": "1901-01-31", "to": "1901-03-31", "zone": "US", "months": 3})
        segments = {s["segment"]: s for s in served["segments"]}
        self.assertEqual(set(segments), {s["id"] for s in rules["segments"]["active"] if s["zone"] == "US"})
        d = segments["us_duration"]
        # 2 / 4 × (−1) × (−20) = +10 pb, puis 2 / 4 × (−1) × (+10) = −5 pb ; mars n'a pas encore d'issue.
        self.assertEqual((float(d["pnl_bp"]), d["hits"], d["misses"], float(d["hit_rate"])), (5.0, 1, 1, 0.5))
        self.assertEqual((float(d["max_drawdown_bp"]), float(d["constant_long_bp"]), float(d["market_move_bp"])), (-5.0, 10.0, -10.0))
        self.assertEqual(d["scored_months"], 2)
        self.assertEqual([float(p["segments"][0]["cum_pnl_bp"]) for p in served["points"]], [10.0, 5.0, 5.0])
        self.assertEqual(set(served["points"][0]["zones"]), {"US"})
        regimes = {r["quadrant"]: r for r in served["regimes"]}
        self.assertEqual((regimes["Goldilocks"]["months"], float(regimes["Goldilocks"]["pnl_bp"])), (2, 5.0))
        self.assertEqual([(s["quadrant"], s["months"]) for s in served["spells"]], [("Goldilocks", 2), ("Surchauffe", 1)])
        fired = {r["rule"]: r for r in served["rules"]}
        self.assertEqual((fired[rule_id]["months_fired"], float(fired[rule_id]["pnl_bp"])), (3, 5.0))
        self.assertIn("caveats", served["method"])

        self.cur.execute("SELECT agent.get_backtest('1901-02-01', '1901-02-28', 'EZ')")
        ez = self.cur.fetchone()[0]
        self.assertEqual(ez["window"]["months"], 1)
        self.assertTrue(all(s["zone"] == "EZ" for s in ez["segments"]))
        self.cur.execute("SELECT agent.get_backtest(NULL, NULL, 'FR')->>'status'")
        self.assertEqual(self.cur.fetchone()[0], "error")
        self.cur.execute("SELECT agent.get_backtest('1950-01-01', '1950-12-31', NULL)->>'status'")
        self.assertEqual(self.cur.fetchone()[0], "no_data")
        self.cur.execute("SELECT agent.get_backtest_point('1901-02-15')")
        month = self.cur.fetchone()[0]
        self.assertEqual((month["status"], month["source"], month["month"]), ("ok", "backtest", "1901-01-31"))
        self.assertEqual(len(month["outcomes"]), len(rules["segments"]["active"]))
        self.cur.execute("SELECT agent.get_backtest_point('1900-12-31')->>'status'")
        self.assertEqual(self.cur.fetchone()[0], "no_data")
        with self.assertRaises(psycopg.errors.InsufficientPrivilege):
            self.cur.execute("DELETE FROM engine.backtest_run")


@unittest.skipUnless(AVAILABLE, "PostgreSQL non joignable ou psycopg absent")
class RenumberingTests(FixtureSeriesCase):
    def test_migration_replaces_codes_in_a_filled_database(self):
        """Rejoue le remplacement de la migration 0013 sur des données qui portent les anciens codes."""
        from db.migrate import MIGRATIONS

        sql = (MIGRATIONS / "0013_renumbering.sql").read_text(encoding="utf-8")
        block = sql[sql.index("DO $$"):sql.index("END $$;") + len("END $$;")]
        # Une base chargée contient déjà les nouveaux codes : on les écarte le temps du test.
        self.cur.execute("UPDATE catalog.series SET code = 'D-8' || right(code, 3), identifier = 'XX-' || identifier WHERE code LIKE 'D-1%'")
        self.vintage("2026-10-02 12:30+00", "p1", {"2026-09-01": 159150})
        self.cur.execute("UPDATE catalog.series SET code = 'D-0263', identifier = 'EZ-BCE-DFR', "
                         "name = 'Voir D-0397 et D-0355' WHERE series_id = %s", (self.nfp,))
        self.cur.execute("INSERT INTO engine.regime_run (as_of, rules_version, result) "
                         "VALUES ('1901-01-31', 'test', '{\"sources\": [\"D-0397\", \"D-0001\"], \"score\": 2}') RETURNING run_id")
        run_id = self.cur.fetchone()[0]
        for _ in range(2):  # rejouer ne change plus rien
            self.cur.execute(block)
            self.cur.execute("SELECT code, identifier, name FROM catalog.series WHERE series_id = %s", (self.nfp,))
            self.assertEqual(self.cur.fetchone(), ("D-1010", "EZ-ECB-DFR", "Voir D-1015 et D-0355"))
            self.cur.execute("SELECT result FROM engine.regime_run WHERE run_id = %s", (run_id,))
            self.assertEqual(self.cur.fetchone()[0], {"sources": ["D-1015", "D-1001"], "score": 2})
        self.cur.execute("SELECT value FROM obs.observations_as_of(%s, '2026-10-15')", (self.nfp,))
        self.assertEqual(self.cur.fetchone()[0], 159150)


if __name__ == "__main__":
    unittest.main()
