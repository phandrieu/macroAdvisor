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

    def test_change_says_when_one_release_is_not_guaranteed(self):
        self.vintage("2026-10-02 12:30+00", "p1", {"2026-08-01": 100, "2026-09-01": 110})
        ask = "SELECT agent.get_change('D-9999')"
        self.cur.execute(ask)
        answer = self.cur.fetchone()[0]
        self.assertEqual((answer["change"], answer["percent"], answer["same_release"]), (10, 10, False))
        self.assertTrue(any("non garantie" in w for w in answer["warnings"]))
        self.cur.execute("INSERT INTO catalog.series_source (series_id, access_status, supplier_id, adapter, source_key, source_url, "
                         "value_unit_code, quote_type, vintage_method, history_start, licence) "
                         "VALUES (%s, 'direct', %s, 'test', 'x', 'x', 'thousand_jobs', 'published_value', 'alfred', '2020-01-01', 'x')", (self.nfp, self.supplier))
        self.cur.execute(ask)
        self.assertTrue(self.cur.fetchone()[0]["same_release"])
        self.cur.execute("SELECT obs.percent_change(5, -5, 'points'), obs.percent_change(2.0, 2.2, 'pct_yoy'), obs.percent_change(102, 100, 'index_2025')")
        self.assertEqual(self.cur.fetchone(), (None, None, 2))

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
                WHERE n.nspname IN ('ref', 'catalog', 'obs', 'quant', 'review', 'engine', 'exam') AND c.relkind = 'r'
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

        # La base locale peut déjà contenir la vraie série : on part de rien, dans la transaction annulée.
        self.cur.execute("DELETE FROM engine.input_observation WHERE input_code = 'GDPC1MDLR'")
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


JOBS, HEAD, CORE = "D-9989", "D-9988", "D-9987"


def month_values(levels, start=(2020, 9)):
    """{premier jour du mois: valeur} à partir de start."""
    first = start[0] * 12 + start[1] - 1
    return {f"{(first + i) // 12}-{(first + i) % 12 + 1:02}-01": v for i, v in enumerate(levels)}


def jobs_data(levels, unit="thousand_jobs"):
    return {JOBS: {"unit": unit, "values": month_values(levels)}}


def cpi_data(head, core):
    return {code: {"unit": "index_1982_84", "values": month_values(v)} for code, v in ((HEAD, head), (CORE, core))}


# Publications inventées : (instant, type, révision annuelle, niveaux depuis septembre 2020).
EXAMPLE = [
    ("2020-11-06 13:30+00", "baseline", False, [9900, 9950]),
    ("2020-12-04 13:30+00", "regular", False, [9900, 9955, 9990]),
    ("2021-01-08 13:30+00", "regular", False, [9900, 9955, 10000, 10050]),
    ("2021-02-05 13:30+00", "regular", True, [8900, 8955, 9000, 9050, 9170]),
    ("2021-03-05 13:30+00", "regular", False, [8900, 8955, 9000, 8985, 9110, 9060]),
    ("2021-04-02 12:30+00", "regular", False, [8900, 8955, 9000, 8985, 9140, 9065, 9145]),
]
MAY = ("test_jobs", "2021-05-07 12:30+00", "regular", False)
MAY_LEVELS = [8900, 8955, 9000, 8985, 9140, 9070, 9150, 9200]


class ReleaseCase(unittest.TestCase):
    """Trois séries fictives stockées par publications complètes, et deux agents testés ; tout est annulé après chaque test."""

    def setUp(self):
        self.conn = connect()
        self.cur = self.conn.cursor()
        self.addCleanup(self.conn.close)
        self.addCleanup(self.conn.rollback)
        producer = self.one("INSERT INTO ref.producer (name, producer_type, methodology_published, calendar_published) "
                            "VALUES ('Producteur de test', 'institut_statistique_public', 'oui', 'oui') RETURNING producer_id")
        self.supplier = self.one(
            "INSERT INTO ref.supplier (name, api_available, student_access, licence_type, storage_allowed, redistribution_allowed, "
            "commercial_use_allowed, ai_use_allowed, cost) VALUES ('Fournisseur de test', 'oui', 'oui', 'domaine_public', 'oui', "
            "'oui', 'oui', 'oui', 'gratuit') RETURNING supplier_id")
        self.sid = {}
        for code, identifier, unit, group, numbered in ((JOBS, "US-TEST-JOBS", "thousand_jobs", "test_jobs", True),
                                                        (HEAD, "US-TEST-CPI-HEA", "index_1982_84", "test_cpi", False),
                                                        (CORE, "US-TEST-CPI-COR", "index_1982_84", "test_cpi", False)):
            self.sid[code] = self.one(
                "INSERT INTO catalog.series (code, identifier, name, producer_id, geo_zone, nature, executability, unit_code, unit_label, "
                "seasonal_adjustment, frequency, publication_mode, release_time, history_available, measurement_mode, priority, status) "
                "VALUES (%s, %s, 'Série de test', %s, 'US', 'publication_officielle', 'not_price_yield', %s, 'Test', 'corrigee', 'mensuelle', "
                "'programme', '08:30', 'oui', 'echantillon', 'eleve', 'rempli') RETURNING series_id", (code, identifier, producer, unit))
            self.cur.execute("INSERT INTO obs.release_rule VALUES (%s, %s, %s, '2020-09-01')", (self.sid[code], group, numbered))
            self.cur.execute("INSERT INTO catalog.series_revision_policy (series_id, declared_stage, is_revised, archives_available) "
                             "VALUES (%s, 'preliminaire', 'oui', 'oui')", (self.sid[code],))
            self.cur.execute("INSERT INTO catalog.series_supply (series_id, supplier_id, quote_type) VALUES (%s, %s, 'published_value')",
                             (self.sid[code], self.supplier))
        for login in ("test_exam_a", "test_exam_b"):
            self.cur.execute(f"CREATE ROLE {login} IN ROLE macro_exam_agent")
        self.cur.execute("CREATE ROLE test_exam_controller IN ROLE macro_exam_controller")
        for at, kind, yearly, levels in EXAMPLE:
            self.load("test_jobs", at, kind, yearly, jobs_data(levels))

    def one(self, query, args=()):
        self.cur.execute(query, args)
        return self.cur.fetchone()[0]

    def load(self, group, at, kind, yearly, data, new=1, replaces=None, reason=None, verify=True, rebuilt=True, first_seen=False,
             day=None, refiles=None):
        """Charge une publication, comme le fait la collecte, puis la vérifie."""
        import hashlib
        import json

        raw = json.dumps(data).encode()
        payload = self.one("INSERT INTO obs.raw_payload (supplier_id, sha256, content, storage_allowed) VALUES (%s, %s, %s, 'oui') "
                           "ON CONFLICT (sha256) DO UPDATE SET note = excluded.note RETURNING payload_id",
                           (self.supplier, hashlib.sha256(raw).digest(), raw))
        rid = self.one("SELECT obs.load_release(%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, p_refiles => %s)",
                       (group, day or at[:10], at, kind, yearly, self.supplier, json.dumps(data), payload, rebuilt, new, replaces, reason,
                        first_seen, refiles))
        if verify:
            self.assertEqual(self.verify(rid, at, kind, yearly, data), [])
        return rid

    def verify(self, rid, at, kind, yearly, data):
        import json

        self.cur.execute("SELECT * FROM obs.verify_release(%s, %s, %s, %s, %s)", (rid, at, kind, yearly, json.dumps(data)))
        return self.cur.fetchall()

    def fails(self, text, query, args=()):
        with self.subTest(query), self.assertRaisesRegex(psycopg.Error, text), self.conn.transaction():
            self.cur.execute(query, args)

    def refused(self, text, *args, **kwargs):
        with self.assertRaisesRegex(psycopg.Error, text), self.conn.transaction():
            self.load(*args, **kwargs)

    def value(self, month, as_of, loaded="infinity"):
        """Dernière valeur connue d'un mois, None s'il n'est pas encore publié."""
        self.cur.execute("SELECT value FROM obs.versions(%s, %s) WHERE period_start = %s AND available_at <= %s ORDER BY available_at DESC LIMIT 1",
                         (self.sid[JOBS], loaded, month, as_of))
        row = self.cur.fetchone()
        return row and row[0]

    def exam(self, date, call, loaded="infinity", login="test_exam_a"):
        """Le contrôleur pose la date, puis l'agent testé pose sa question sous son propre login."""
        self.cur.execute("SELECT exam.set_clock(%s, %s, %s)", (login, date, loaded))
        return self.as_login(login, "SELECT " + call)

    def as_login(self, login, query):
        self.cur.execute(f"SET SESSION AUTHORIZATION {login}")
        try:
            with self.conn.transaction():
                return self.one(query)
        finally:
            self.cur.execute("RESET SESSION AUTHORIZATION")

    def strategist(self, query):
        """Même chose avec le rôle de l'agent normal."""
        self.cur.execute("SET ROLE macro_agent_ro")
        try:
            with self.conn.transaction():
                return self.one(query)
        finally:
            self.cur.execute("RESET ROLE")


@unittest.skipUnless(AVAILABLE, "PostgreSQL non joignable ou psycopg absent")
class ReleaseLoadTests(ReleaseCase):
    """Chargement : ce qui est accepté, ce qui est refusé, et ce qui reste en base."""

    def test_incomplete_release_is_refused_whole(self):
        before = self.one("SELECT count(*) FROM obs.observation")
        data = jobs_data(MAY_LEVELS)
        del data[JOBS]["values"]["2020-12-01"]
        self.refused("2020-12 manque dans D-9989 sans raison approuvée", *MAY, data)
        data[JOBS]["values"]["2020-12-01"] = None
        self.refused("sans raison approuvée", *MAY, data)
        self.assertEqual(self.one("SELECT count(*) FROM obs.observation"), before)

    def test_refusals(self):
        good = jobs_data(MAY_LEVELS)
        self.refused("déjà chargée", "test_jobs", EXAMPLE[-1][0], "regular", False, jobs_data(EXAMPLE[-1][3]))
        self.refused("une publication manque peut-être", "test_jobs", "2021-06-04 12:30+00", "regular", False, jobs_data(MAY_LEVELS + [9250]))
        self.refused("une publication manque peut-être", *MAY, jobs_data(EXAMPLE[-1][3]))
        self.refused("unité de", *MAY, jobs_data(MAY_LEVELS, unit="points"))
        self.refused("dans l'ordre", "test_jobs", "2021-03-20 12:30+00", "regular", False, good)
        self.refused("dans le futur", "test_jobs", "2099-01-01 12:30+00", "regular", False, good)
        self.refused("mal formé", *MAY, jobs_data(MAY_LEVELS[:-1] + ["NaN"]))
        self.refused("historique de départ", MAY[0], MAY[1], "baseline", False, good)
        self.refused("non terminé", "test_jobs", "2021-04-20 12:30+00", "regular", False, good)
        for new in (0, -1):
            self.refused("au moins un nouveau mois", *MAY, good, new=new)

    def test_two_months_in_one_release(self):
        self.load("test_jobs", "2021-06-04 12:30+00", "regular", False, jobs_data(MAY_LEVELS + [9250]), new=2)
        self.cur.execute("SELECT estimate FROM obs.versions(%s) WHERE available_at = '2021-06-04 12:30+00' ORDER BY period_start DESC LIMIT 3",
                         (self.sid[JOBS],))
        self.assertEqual([r[0] for r in self.cur], ["1st", "1st", "2nd"])

    def test_interim_revision_does_not_advance_the_estimate(self):
        last = "SELECT estimate FROM obs.versions(%s) WHERE period_start = '2021-03-01' ORDER BY available_at DESC LIMIT 1"
        self.load("test_jobs", "2021-04-20 12:30+00", "interim", False, jobs_data([8900, 8955, 9000, 8985, 9140, 9065, 9148]))
        self.assertEqual(self.one(last, (self.sid[JOBS],)), "1st")
        self.load(*MAY, jobs_data(MAY_LEVELS))
        self.assertEqual(self.one(last, (self.sid[JOBS],)), "2nd")

    def test_yearly_mark_only_on_the_months_it_revised(self):
        self.cur.execute("SELECT to_char(period_start, 'YYYY-MM') FROM obs.versions(%s) WHERE yearly_revision ORDER BY 1", (self.sid[JOBS],))
        self.assertEqual([r[0] for r in self.cur], ["2020-09", "2020-10", "2020-11", "2020-12"])
        self.load("test_cpi", "2020-12-10 13:30+00", "baseline", False, cpi_data([100, 101, 102], [200, 201, 202]))
        self.load("test_cpi", "2021-01-13 13:30+00", "regular", False, cpi_data([100, 101, 102, 103], [200, 201, 202, 203]))
        self.load("test_cpi", "2021-02-08 13:30+00", "interim", True, cpi_data([100, 101.5, 102, 103], [200, 201, 202, 203]))
        self.cur.execute("SELECT to_char(period_start, 'YYYY-MM') FROM obs.versions(%s) WHERE yearly_revision", (self.sid[HEAD],))
        self.assertEqual(self.cur.fetchall(), [("2020-10",)])
        self.assertEqual(self.exam("2021-02-09", "exam.get_change('D-9988', 2)")["change"], 1.5)

    def test_repair_is_not_a_revision_and_the_wrong_value_is_kept(self):
        wrong = self.load(*MAY, jobs_data(MAY_LEVELS[:-1] + [2900]))
        before = self.one("SELECT clock_timestamp()")
        fixed = self.load(*MAY, jobs_data(MAY_LEVELS), replaces=wrong, reason="mauvaise valeur chargée")
        self.assertEqual(self.value("2021-04-01", "2021-05-31"), 9200)
        self.assertEqual(self.value("2021-04-01", "2021-05-31", before), 2900)
        self.assertEqual(self.one("SELECT count(*) FROM obs.versions(%s) WHERE period_start = '2021-04-01' AND changed", (self.sid[JOBS],)), 0)
        self.assertEqual(self.one("SELECT value FROM obs.v_first_release WHERE series_id = %s AND period_start = '2021-04-01'", (self.sid[JOBS],)), 9200)
        self.assertEqual(len(self.one("SELECT agent.get_revisions('D-9989', '2021-04-01')")["vintages"]), 1)
        self.load(*MAY, jobs_data(MAY_LEVELS[:-1] + [9201]), replaces=fixed, reason="seconde réparation")
        self.assertEqual(self.value("2021-04-01", "2021-05-31"), 9201)
        with self.assertRaises(psycopg.errors.UniqueViolation), self.conn.transaction():
            self.load(*MAY, jobs_data(MAY_LEVELS), replaces=wrong, reason="déjà réparée")

    def test_unverified_release_stays_hidden(self):
        rid = self.load(*MAY, jobs_data(MAY_LEVELS[:-1] + [2900]), verify=False)
        self.assertEqual([r[2:] for r in self.verify(rid, *MAY[1:], jobs_data(MAY_LEVELS))], [("2900", "9200")])
        self.fails("pas encore vérifiée", "SELECT count(*) FROM obs.observations_as_of(%s, now())", (self.sid[JOBS],))
        self.assertIsNone(self.value("2021-04-01", "2021-05-31"))
        self.refused("pas encore vérifiée", "test_jobs", "2021-06-04 12:30+00", "regular", False, jobs_data(MAY_LEVELS + [9250]))

    def test_nothing_stored_is_changed_or_deleted(self):
        for query in ("UPDATE obs.observation SET value = 1", "DELETE FROM obs.vintage", "UPDATE obs.release SET available_at = now()",
                      "DELETE FROM obs.release", "TRUNCATE obs.observation", "UPDATE obs.raw_payload SET content = 'x'"):
            self.fails("jamais modifiées", query)
        for query in ("UPDATE obs.release_rule SET history_start = '1990-01-01' WHERE release_group = 'test_jobs'",
                      "DELETE FROM obs.release_rule WHERE release_group = 'test_jobs'"):
            self.fails("figée", query)
        rid = self.one("SELECT max(release_id) FROM obs.release")
        self.fails("publication vérifiée", "INSERT INTO obs.vintage (series_id, available_at, release_stage, supplier_id, release_id) "
                   "VALUES (%s, '2021-04-20Z', 'p1', %s, %s)", (self.sid[JOBS], self.supplier, rid))
        self.fails("publications complètes", "INSERT INTO obs.vintage (series_id, available_at, release_stage, supplier_id) "
                   "VALUES (%s, '2021-04-20Z', 'p1', %s)", (self.sid[JOBS], self.supplier))
        self.fails("fichier brut", "SELECT obs.load_release('test_jobs', '2021-05-07', '2021-05-07', 'regular', false, %s, '{}', NULL, true)",
                   (self.supplier,))

    def test_group_is_loaded_together_and_missing_month_is_never_filled(self):
        head, core = [100, 101, 102], [200, 201, 202]
        data = cpi_data(head, core)
        del data[CORE]
        start = ("test_cpi", "2020-12-10 13:30+00", "baseline", False)
        self.refused("D-9987 absente", *start, data)
        self.refused("ne finissent pas au même mois", *start, cpi_data(head, core[:2]))
        self.load(*start, cpi_data(head, core))
        for code in (HEAD, CORE):
            self.cur.execute("INSERT INTO obs.approved_gap VALUES (%s, '2020-12-01', 'jamais publié')", (self.sid[code],))
        self.load("test_cpi", "2021-02-10 13:30+00", "regular", False, cpi_data(head + [None, 104], core + [None, 204]), new=2)
        one = self.one("SELECT agent.get_change('D-9988', 1)")
        self.assertEqual((one["status"], one["reason"]), ("no_result", "mois de base manquant : jamais publié"))
        self.assertNotIn("change", one)
        two = self.one("SELECT agent.get_change('D-9988', 2)")
        self.assertEqual((two["change"], two["percent"], two["estimate"]), (2, 1.9608, None))
        self.assertTrue(any("2020-12" in w for w in two["warnings"]))

    def test_publication_dates(self):
        self.load("test_jobs", "2021-05-07", "regular", False, jobs_data(MAY_LEVELS))       # jour seul : minuit suivant, à New York
        self.assertIsNone(self.value("2021-04-01", "2021-05-08 03:59+00"))
        self.assertEqual(self.value("2021-04-01", "2021-05-08 04:00+00"), 9200)
        answer = self.one("SELECT agent.get_change('D-9989')")
        self.assertEqual((answer["published_on"], answer["date_precision"], answer["visible_from"][:10]), ("2021-05-07", "day_only", "2021-05-08"))
        for zone in ("Asia/Tokyo", "America/Los_Angeles"):
            self.cur.execute("SELECT set_config('TimeZone', %s, true)", (zone,))
            self.assertTrue(self.one("SELECT at = '2021-05-08 04:00+00' FROM obs.release_time('2021-05-07', 'America/New_York')"))
        for text in ("2021-05-07 12:30", "7 mai 2021", "2021-05"):
            self.fails("jour seul", "SELECT * FROM obs.release_time(%s, 'America/New_York')", (text,))

    def test_midnight_and_live_collection_need_a_real_time(self):
        data = jobs_data(MAY_LEVELS)
        self.refused("ne concordent pas", "test_jobs", "2021-05-07 00:00+00", "regular", False, data)     # encore le 6 mai à New York
        self.refused("ne concordent pas", *MAY, data, day="2021-05-08")
        for at in ("2021-05-07 00:00-04", "2021-05-08 00:00+00"):
            self.refused("minuit ressemble", "test_jobs", at, "regular", False, data, day="2021-05-07")
        self.refused("exige une heure", "test_jobs", "2021-05-07", "regular", False, data, rebuilt=False)
        self.load(*MAY, data, rebuilt=False, first_seen=True)
        self.assertEqual(self.one("SELECT agent.get_change('D-9989')")["date_precision"], "first_seen")

    def test_wrong_date_can_be_cancelled_and_loaded_again(self):
        wrong = ("test_jobs", "2021-05-01 12:30+00", "regular", False)
        data = jobs_data(MAY_LEVELS)
        rid = self.load(*wrong, data, verify=False)
        self.assertEqual([r[0] for r in self.verify(rid, MAY[1], "regular", False, data)], ["date de publication"])
        self.assertEqual([r[0] for r in self.verify(rid, wrong[1], "interim", True, data)], ["révision annuelle", "type"])
        self.assertEqual(self.verify(rid, *wrong[1:], data), [])
        seen = self.one("SELECT clock_timestamp()")
        self.cur.execute("SELECT obs.cancel_release(%s, 'mauvaise date', false)", (rid,))
        self.load(*MAY, data, refiles=rid)
        self.assertIsNone(self.value("2021-04-01", "2021-05-03"))
        self.assertEqual(self.value("2021-04-01", "2021-05-03", seen), 9200)
        first = self.one("SELECT min(release_id) FROM obs.release WHERE release_group = 'test_jobs'")
        self.fails("publications suivantes", "SELECT obs.cancel_release(%s, 'x', false)", (first,))

    def test_starting_history_and_late_month(self):
        self.assertEqual(self.one("SELECT to_char(min(period_start), 'YYYY-MM') FROM obs.v_first_release WHERE series_id = %s", (self.sid[JOBS],)), "2020-11")
        self.assertEqual(self.one("SELECT agent.get_change('D-9989', 1, '2020-10-01', now(), 1)")["status"], "no_result")
        self.cur.execute("INSERT INTO obs.approved_gap VALUES (%s, '2021-04-01', 'en retard')", (self.sid[JOBS],))
        self.load(*MAY, jobs_data(MAY_LEVELS[:-1] + [None]))
        self.load("test_jobs", "2021-06-04 12:30+00", "regular", False, jobs_data(MAY_LEVELS + [9250]))
        self.cur.execute("SELECT estimate, changed FROM obs.versions(%s) WHERE period_start = '2021-04-01' AND value IS NOT NULL", (self.sid[JOBS],))
        self.assertEqual(self.cur.fetchall(), [("1st", False)])
        self.assertEqual(self.one("SELECT agent.get_change('D-9989', 1, '2021-04-01', now(), 1)")["change"], 50)


@unittest.skipUnless(AVAILABLE, "PostgreSQL non joignable ou psycopg absent")
class ReleaseReadTests(ReleaseCase):
    """Lecture par l'agent normal, l'agent testé et le moteur."""

    def test_agent_reads_each_estimate_at_its_date(self):
        def rows(date):
            return {r["month"][:7]: (r["value"], r["estimate"]) for r in self.exam(date, "exam.get_observations('D-9989')")["rows"]}

        self.assertEqual(rows("2021-03-31 12:00+00"), {
            "2020-09": (8900, None), "2020-10": (8955, None), "2020-11": (9000, "after 3rd"),
            "2020-12": (8985, "3rd"), "2021-01": (9110, "2nd"), "2021-02": (9060, "1st")})
        self.assertNotIn("2021-02", rows("2021-03-05 13:29+00"))
        self.assertIn("2021-02", rows("2021-03-05 13:30+00"))
        r = self.exam("2021-04-30", "exam.get_observations('D-9989', NULL, '2020-12-01', '2021-01-01')")["rows"]
        self.assertEqual([x["month"] for x in r], ["2021-01-01", "2020-12-01"])
        self.assertEqual((r[0]["unit"], r[0]["source"], r[0]["rebuilt"], r[0]["quote_type"], r[0]["published_on"]),
                         ("thousand_jobs", "Fournisseur de test", True, "published_value", "2021-04-02"))

    def test_change_uses_one_release(self):
        """La révision annuelle déplace tous les niveaux : 9170 − 10050 serait faux, 9170 − 9050 est juste."""
        for date, change in (("2021-01-31", 50), ("2021-02-28", 120), ("2021-03-31", -50), ("2021-04-30", 80)):
            self.assertEqual(self.exam(date, "exam.get_change('D-9989')")["change"], change)
            self.assertEqual(self.strategist(f"SELECT agent.get_change('D-9989', 1, NULL, '{date}')")["change"], change)
        announced = "SELECT agent.get_change('D-9989', 1, '2021-01-01', now(), 1)"
        self.assertEqual(self.strategist(announced)["change"], 120)
        self.assertEqual(self.strategist("SELECT agent.get_change('D-9989', 1, '2021-01-01')")["change"], 155)
        self.assertEqual(self.strategist("SELECT agent.get_change('D-9989', 1, '2021-01-01', now(), 9)")["status"], "no_result")
        self.assertEqual(self.strategist("SELECT agent.get_change('D-9989', 0)")["status"], "no_result")
        self.assertEqual(self.strategist("SELECT agent.get_change('inconnue')")["status"], "not_found")

    def test_strategist_reads_every_version_but_not_the_raw_tables(self):
        versions = self.strategist("SELECT agent.get_revisions('D-9989', '2021-01-01')")["vintages"]
        self.assertEqual([(v["value"], v["estimate"], v["yearly_revision"]) for v in versions],
                         [(9170, "1st", False), (9110, "2nd", False), (9140, "3rd", False)])
        for query in ("SELECT count(*) FROM obs.observation", "SELECT count(*) FROM obs.vintage", "SELECT count(*) FROM obs.release",
                      "SELECT count(*) FROM obs.raw_payload", "SELECT count(*) FROM obs.versions(1)",
                      "SELECT count(*) FROM obs.v_active_vintage",
                      "SELECT obs.cancel_release(1, 'x', true)", "SELECT exam.set_clock('test_exam_a', now())"):
            with self.subTest(query), self.assertRaises(psycopg.errors.InsufficientPrivilege):
                self.strategist(query)

    def test_every_agent_function_works_without_the_raw_tables(self):
        for call in ("agent.overview()", "agent.describe_series('D-9989')", "agent.get_observations('D-9989')",
                     "agent.get_revisions('D-9989', '2021-01-01')", "agent.get_change('D-9989')"):
            with self.subTest(call):
                self.assertEqual(self.strategist(f"SELECT {call}").get("status", "ok"), "ok")
        self.assertEqual(self.strategist("SELECT agent.get_surprises('D-9989')")["status"], "no_data")
        self.assertEqual(self.strategist("SELECT n FROM agent.series_version WHERE code = 'D-9989'"), 6)
        self.assertEqual(self.strategist("SELECT value FROM obs.v_latest JOIN catalog.series USING (series_id) "
                                         "WHERE code = 'D-9989' AND period_start = '2021-03-01'"), 9145)

    def test_tested_agent_cannot_see_the_future_or_go_around(self):
        self.exam("2021-03-31", "exam.get_date()")
        for call in ("exam.get_observations('D-9989', '2021-04-30')", "exam.get_change('D-9989', 1, NULL, '2021-04-30')"):
            with self.subTest(call), self.assertRaisesRegex(psycopg.Error, "postérieure à celle de l'agent"):
                self.exam("2021-03-31", call)
        self.assertEqual(self.exam("2021-03-31", "exam.get_change('D-9989', 1, '2021-03-01')")["status"], "no_result")
        self.assertEqual(len(self.exam("2021-03-31", "exam.get_revisions('D-9989', '2021-01-01')")["rows"]), 2)
        for query in ("SELECT count(*) FROM obs.observation", "SELECT count(*) FROM exam.clock", "SELECT count(*) FROM engine.backtest_point",
                      "SELECT exam.set_clock('test_exam_a', now())", "SELECT agent.get_observations('D-9989')", "SELECT agent.get_backtest()",
                      "SELECT agent.get_change('D-9989')", "SELECT exam.context('D-9989', NULL)", "SET ROLE macro_agent_ro"):
            with self.subTest(query), self.assertRaises(psycopg.errors.InsufficientPrivilege):
                self.as_login("test_exam_a", query)

    def test_two_tested_agents_have_two_dates(self):
        self.as_login("test_exam_controller", "SELECT exam.set_clock('test_exam_a', '2021-02-28')")
        self.as_login("test_exam_controller", "SELECT exam.set_clock('test_exam_b', '2021-04-30')")
        self.assertEqual([self.as_login(a, "SELECT exam.get_change('D-9989')")["change"] for a in ("test_exam_a", "test_exam_b")], [120, 80])

    def test_repair_of_an_old_month_and_the_former_state(self):
        at, kind, yearly, good = EXAMPLE[-1]
        root = self.one("SELECT release_id FROM obs.release WHERE available_at = %s", (at,))
        before = self.one("SELECT clock_timestamp()")
        self.load("test_jobs", at, kind, yearly, jobs_data(good[:4] + [9141] + good[5:]), replaces=root, reason="inventée")
        now, then = (self.exam("2021-04-30", "exam.get_revisions('D-9989', '2021-01-01')", x) for x in ("infinity", before))
        self.assertEqual([(v["value"], v["estimate"]) for v in now["rows"]], [(9170, "1st"), (9110, "2nd"), (9141, "3rd")])
        self.assertEqual(then["rows"][-1]["value"], 9140)
        self.assertEqual((now["producer_revisions"], then["producer_revisions"]), (2, 2))

    def test_consensus_seen_after_the_release_never_counts(self):
        """Jour de publication connu, heure inconnue : un consensus relevé le jour même peut être postérieur."""
        self.load("test_jobs", "2021-05-07", "regular", False, jobs_data(MAY_LEVELS))
        for captured, value in (("2021-05-06 18:00+00", 9180), ("2021-05-07 19:00+00", 9200)):
            self.cur.execute("INSERT INTO obs.consensus (series_id, period_start, value, unit_code, transform, source, captured_at) "
                             "VALUES (%s, '2021-04-01', %s, 'thousand_jobs', 'level', 'test', %s)", (self.sid[JOBS], value, captured))
        rows = self.strategist("SELECT agent.get_surprises('D-9989', '2021-04-01')")["rows"]
        self.assertEqual([(r["consensus"], r["surprise"]) for r in rows], [(9180, 20)])

    def test_observations_carry_their_origin(self):
        row = self.strategist("SELECT agent.get_observations('D-9989', '2021-04-30')")["rows"][0]
        self.assertEqual((row["is_reconstructed"], row["published_on"], row["date_precision"], row["estimate"]), (True, "2021-04-02", "official_time", "1st"))

    def test_wrong_copies_are_neither_counted_nor_announced(self):
        rid = self.load("test_jobs", "2021-05-10 12:30+00", "regular", False, jobs_data(MAY_LEVELS))
        self.cur.execute("SELECT obs.cancel_release(%s, 'jamais parue', true)", (rid,))
        self.assertEqual(self.strategist("SELECT vintage_count FROM agent.series WHERE code = 'D-9989'"), 6)
        stored = self.strategist("SELECT agent.describe_series('D-9989')")["stored_values"]
        self.assertEqual((stored["vintages"], stored["last_period"]), (6, "2021-03-01"))
        self.load(*MAY, jobs_data(MAY_LEVELS), verify=False)
        self.assertEqual(self.strategist("SELECT count(*) FROM agent.series_version WHERE code = 'D-9989'"), 0)

    def all_refuse(self, why):
        """Agent normal, agent testé et moteur s'abstiennent ; les dates antérieures restent lisibles."""
        import datetime as dt

        from engine.store import make_fetch

        for call in ("agent.get_observations('D-9989', '2021-05-31')", "agent.get_change('D-9989', 1, NULL, '2021-05-31')",
                     "agent.get_revisions('D-9989', '2021-04-01')", "agent.get_surprises('D-9989')"):
            with self.subTest(call):
                answer = self.strategist(f"SELECT {call}")
                self.assertEqual(answer["status"], "refused")
                self.assertIn(why, answer["reason"])
        with self.assertRaisesRegex(psycopg.Error, why):
            self.strategist(f"SELECT count(*) FROM obs.observations_as_of({self.sid[JOBS]}, '2021-05-31')")
        for view in ("v_latest", "v_first_release"):
            self.assertEqual(self.strategist(f"SELECT count(*) FROM obs.{view} WHERE series_id = {self.sid[JOBS]}"), 0)
        for call in ("get_observations('D-9989')", "get_change('D-9989')", "get_revisions('D-9989', '2021-04-01')",
                     "get_level_at_estimate('D-9989', 1)", "get_level_after_delay('D-9989', 5)", "compare_releases('D-9989', '2021-04-10')",
                     "get_change_at_estimate('D-9989', '2021-04-01')"):
            with self.subTest(call), self.assertRaisesRegex(psycopg.Error, why):
                self.exam("2021-05-31", "exam." + call)
        fetched = make_fetch(self.conn, dt.datetime(2021, 5, 31, tzinfo=dt.timezone.utc))(JOBS)
        self.assertEqual(fetched.observations, [])
        self.assertIn(why, fetched.info["error"])
        self.assertEqual(self.strategist("SELECT agent.get_change('D-9989', 1, NULL, '2021-04-30')")["change"], 80)
        self.assertEqual(self.exam("2021-04-30", "exam.get_change('D-9989')")["change"], 80)

    def all_answer(self, change):
        self.assertEqual(self.strategist("SELECT agent.get_change('D-9989', 1, NULL, '2021-05-31')")["change"], change)
        self.assertEqual(self.exam("2021-05-31", "exam.get_change('D-9989')")["change"], change)

    def test_everyone_abstains_on_an_unverified_repair(self):
        data = jobs_data(MAY_LEVELS)
        wrong = self.load(*MAY, jobs_data(MAY_LEVELS[:-1] + [2900]))
        fixed = self.load(*MAY, data, replaces=wrong, reason="mauvaise valeur", verify=False)
        self.all_refuse("pas encore vérifiée")
        self.assertEqual(self.verify(fixed, *MAY[1:], data), [])
        self.all_answer(50)

    def test_everyone_abstains_until_a_cancelled_release_is_loaded_again(self):
        data = jobs_data(MAY_LEVELS)
        rid = self.load("test_jobs", "2021-05-10 12:30+00", "regular", False, data)
        self.cur.execute("SELECT obs.cancel_release(%s, 'mauvaise date', false)", (rid,))
        self.all_refuse("pas encore été rechargée")
        with self.assertRaisesRegex(psycopg.Error, "pas encore été rechargée"):   # la vraie date peut précéder la fausse
            self.exam("2021-05-08", "exam.get_change('D-9989')")
        new = self.load(*MAY, data, refiles=rid, verify=False)
        self.all_refuse("pas encore vérifiée")
        self.assertEqual(self.verify(new, *MAY[1:], data), [])
        self.all_answer(50)

    def test_release_that_never_existed_needs_no_reload(self):
        rid = self.load(*MAY, jobs_data(MAY_LEVELS))
        self.cur.execute("SELECT obs.cancel_release(%s, 'à vérifier', false)", (rid,))
        self.all_refuse("pas encore été rechargée")
        self.cur.execute("SELECT obs.cancel_release(%s, 'jamais parue', true)", (rid,))
        self.all_answer(80)
        self.refused("peut être rechargée", *MAY, jobs_data(MAY_LEVELS), refiles=rid)
        self.fails("jamais existé", "SELECT obs.cancel_release(%s, 'x', NULL)", (rid,))

    def test_reload_without_its_link_stays_blocked(self):
        rid = self.load(*MAY, jobs_data(MAY_LEVELS))
        self.cur.execute("SELECT obs.cancel_release(%s, 'mauvais type', false)", (rid,))
        self.load(*MAY, jobs_data(MAY_LEVELS))
        self.all_refuse("pas encore été rechargée")

    def test_engine_abstains_on_one_series_and_still_reads_the_others(self):
        """Sans ce garde, l'erreur SQL d'une série refusée ferait échouer toutes les lectures suivantes du calcul."""
        import datetime as dt

        from engine.store import make_fetch

        self.load("test_cpi", "2020-12-10 13:30+00", "baseline", False, cpi_data([100, 101], [200, 201]))
        self.load(*MAY, jobs_data(MAY_LEVELS), verify=False)
        fetch = make_fetch(self.conn, dt.datetime(2021, 5, 31, tzinfo=dt.timezone.utc))
        try:
            refused = fetch(JOBS)
        except psycopg.Error:                      # ce que fait engine/signals.py : noter l'erreur et continuer
            refused = None
        self.assertEqual([o.value for o in fetch(HEAD).observations], [100, 101])
        self.assertIsNotNone(refused)
        self.assertEqual(refused.observations, [])


@unittest.skipUnless(AVAILABLE, "PostgreSQL non joignable ou psycopg absent")
class ReleaseIngestTests(ReleaseCase):
    """Collecte par publications complètes, avec un faux ALFRED (aucun appel réseau, chiffres inventés)."""

    GROUP = dict(codes=[HEAD, CORE], active=True, numbered=False, history_start="2020-09-01", first_release="2021-01-01", gaps={})

    def alfred(self, *releases):
        """releases : (jour, {série FRED: niveaux}). Répond comme ALFRED : un intervalle de validité par valeur."""
        import json

        bodies = {}
        for source in ("HEAD", "CORE"):
            rows = []
            for i, (day, levels) in enumerate(releases):
                end = releases[i + 1][0] if i + 1 < len(releases) else None
                last = "9999-12-31" if end is None else str(self.one("SELECT %s::date - 1", (end,)))
                rows += [{"realtime_start": day, "realtime_end": last, "date": m, "value": "." if v is None else str(v)}
                         for m, v in month_values(levels[source]).items()]
            bodies[source] = json.dumps({"observations": rows}).encode()
        return lambda url, params, headers: (200, "application/json", bodies[params["series_id"]])

    def ingest(self, fetch, now="2021-06-30T12:00:00+00:00", **group):
        import datetime as dt
        import os
        from unittest import mock

        from db.ingest import releases, routes

        os.environ.setdefault("FRED_API_KEY", "test")
        fake = [dict(code=code, adapter="fred_alfred", source_key=source, supplier="Fournisseur de test", unit="index_1982_84",
                     quote_type="published_value", method="alfred", history_start="2020-09-01", frequency="monthly", first_stage="p1",
                     licence="test") for code, source in ((HEAD, "HEAD"), (CORE, "CORE"))]
        with mock.patch.object(routes, "ROUTES", fake):
            return releases.ingest_group(self.conn, "test_cpi", {**self.GROUP, **group}, fetch, now=dt.datetime.fromisoformat(now))

    THREE = (("2020-12-10", {"HEAD": [100, 101, 102], "CORE": [200, 201, 202]}),
             ("2021-01-13", {"HEAD": [100, 101, 102, 103.5], "CORE": [200, 201, 202, 203]}),
             ("2021-02-10", {"HEAD": [100, 101.5, 102, 103.5, 104], "CORE": [200, 201, 202, 203, 204]}))
    MARCH = ("2021-03-10", {"HEAD": [100, 101.5, 102, 103.5, 104, 105], "CORE": [200, 201, 202, 203, 204, 205]})

    def test_loads_history_then_only_the_new_release(self):
        self.assertEqual(self.ingest(self.alfred(*self.THREE))[:2], ("ok", 3))
        self.assertEqual(self.ingest(self.alfred(*self.THREE))[:2], ("ok", 0))
        self.assertEqual(self.ingest(self.alfred(*self.THREE, self.MARCH))[:2], ("ok", 1))
        self.cur.execute("SELECT published_on::text, kind, yearly_revision, date_precision, is_rebuilt FROM obs.release "
                         "WHERE release_group = 'test_cpi' ORDER BY release_id")
        self.assertEqual(self.cur.fetchall(), [("2020-12-10", "baseline", False, "day_only", True), ("2021-01-13", "regular", False, "day_only", True),
                                               ("2021-02-10", "regular", True, "day_only", True), ("2021-03-10", "regular", False, "day_only", True)])
        self.assertEqual(self.strategist("SELECT agent.get_change('D-9988', 1, NULL, '2021-02-28')")["change"], 0.5)
        import gzip
        import json
        raw = self.one("SELECT content FROM obs.raw_payload WHERE source_url = 'ALFRED, groupe test_cpi' ORDER BY payload_id LIMIT 1")
        self.assertEqual(sorted(json.loads(gzip.decompress(raw))), [CORE, HEAD])

    def test_release_seen_the_same_day_is_dated_by_our_clock(self):
        self.ingest(self.alfred(*self.THREE))
        self.assertEqual(self.ingest(self.alfred(*self.THREE, self.MARCH), now="2021-03-10T15:00:00+00:00")[:2], ("ok", 1))
        r = self.one("SELECT agent.get_change('D-9988')")
        self.assertEqual((r["date_precision"], r["rebuilt"], r["visible_from"][:16]), ("first_seen", False, "2021-03-10T15:00"))
        self.assertEqual(self.ingest(self.alfred(*self.THREE, self.MARCH))[:2], ("ok", 0))       # relue, toujours égale

    def failed(self, text, fetch, **group):
        """Erreur annoncée, rien de chargé en plus, journal rempli."""
        before = self.one("SELECT count(*) FROM obs.release")
        status, _, message = self.ingest(fetch, **group)
        self.assertEqual(status, "error", message)
        self.assertIn(text, message)
        self.assertEqual(self.one("SELECT count(*) FROM obs.release"), before)
        self.assertEqual(self.one("SELECT status FROM obs.ingest_run WHERE series_id = %s ORDER BY run_id DESC LIMIT 1", (self.sid[HEAD],)), "error")

    def test_any_doubt_cancels_the_whole_load(self):
        self.failed("aucune publication avant", self.alfred(*self.THREE), first_release="2020-01-01")
        late = ("2021-03-10", {"HEAD": self.MARCH[1]["HEAD"], "CORE": self.THREE[2][1]["CORE"]})
        self.failed("une publication manque peut-être", self.alfred(*self.THREE, late))
        hole = ("2021-03-10", {"HEAD": [100, 101.5, 102, 103.5, None, 105], "CORE": [200, 201, 202, 203, None, 205]})
        self.failed("sans raison approuvée", self.alfred(*self.THREE, hole))
        answers = [self.alfred(*self.THREE)] * 2 + [self.alfred(*self.THREE[:2], ("2021-02-10", {"HEAD": [1, 2, 3, 4, 5], "CORE": [1, 2, 3, 4, 5]}))] * 2
        self.failed("différente de la source", lambda *a: answers.pop(0)(*a))            # second téléchargement différent
        error = self.one("SELECT last_error FROM catalog.series_source WHERE series_id = %s", (self.sid[HEAD],))
        self.assertRegex(error, r"par exemple D-9987 2020-09-01$")                         # la série et le mois, jamais les chiffres
        self.assertEqual(self.ingest(self.alfred(*self.THREE, hole), gaps={"2021-01-01": "jamais publié"})[:2], ("ok", 4))

    def test_archive_that_changed_its_past_stops_the_collection(self):
        self.ingest(self.alfred(*self.THREE))
        self.failed("publications différentes", self.alfred(self.THREE[0], self.THREE[2], self.MARCH))
        changed = (self.THREE[2][0], {"HEAD": [100, 101.5, 102, 103.5, 109], "CORE": [200, 201, 202, 203, 204]})
        self.failed("différente de la source", self.alfred(*self.THREE[:2], changed, self.MARCH))
        rid = self.one("SELECT max(release_id) FROM obs.release WHERE release_group = 'test_cpi'")
        self.cur.execute("SELECT obs.cancel_release(%s, 'à revoir', false)", (rid,))
        self.failed("à recharger par une personne", self.alfred(*self.THREE))

    def test_active_group_replaces_the_simple_route(self):
        from unittest import mock

        from db import ingest
        from db.ingest import releases, routes

        called = []
        with mock.patch.dict(routes.RELEASE_GROUPS, {"us_jobs": {**routes.RELEASE_GROUPS["us_jobs"], "active": True}}), \
                mock.patch.object(releases, "ingest_group", lambda conn, name, *a: called.append(name) or ("ok", 0, "")), \
                mock.patch.object(ingest, "ingest_route", lambda conn, route, **k: called.append(route["code"]) or ("ok", 0, 0, "")):
            self.assertEqual(ingest.run(self.conn, codes=["D-1007", "D-1009"], log=lambda *a: None), 0)
        self.assertEqual(called, ["us_jobs", "D-1009"])


@unittest.skipUnless(AVAILABLE, "base PostgreSQL non joignable")
class SovereignYieldTests(unittest.TestCase):
    """Taux souverains du Desk : ajout seul, dernière valeur reçue servie, table brute fermée à l'agent. Annulé à la fin."""

    def setUp(self):
        self.conn = connect()
        self.cur = self.conn.cursor()

    def tearDown(self):
        self.conn.rollback()
        self.conn.close()

    def test_repeat_adds_nothing_and_a_correction_keeps_both_values(self):
        import datetime as dt
        from decimal import Decimal
        from db.ingest import yields

        row = ("ES", 7, dt.date(1900, 1, 2))
        self.cur.execute("INSERT INTO obs.sovereign_yield (country, maturity_years, day, yield_pct, received_at) "
                         "VALUES ('ES', 7, '1900-01-02', 3.1, '1900-01-03')")
        self.assertEqual(yields.write(self.cur, [(*row, Decimal("3.1"))]), 0)
        self.assertEqual(yields.write(self.cur, [(*row, Decimal("3.2"))]), 1)
        self.cur.execute("SELECT count(*) FROM obs.sovereign_yield WHERE country = 'ES' AND maturity_years = 7 AND day = '1900-01-02'")
        self.assertEqual(self.cur.fetchone()[0], 2)
        self.cur.execute("SET LOCAL ROLE macro_agent_ro")
        self.cur.execute("SELECT yield_pct FROM agent.sovereign_yields WHERE country = 'ES' AND maturity_years = 7 AND day = '1900-01-02'")
        self.assertEqual(self.cur.fetchall(), [(Decimal("3.2"),)])
        with self.assertRaises(psycopg.errors.InsufficientPrivilege):
            self.cur.execute("SELECT 1 FROM obs.sovereign_yield")

    def test_stored_yields_cannot_be_changed(self):
        self.cur.execute("INSERT INTO obs.sovereign_yield (country, maturity_years, day, yield_pct) VALUES ('ES', 7, '1900-01-02', 3.1)")
        with self.assertRaisesRegex(psycopg.Error, "jamais modifiées"):
            self.cur.execute("UPDATE obs.sovereign_yield SET yield_pct = 9 WHERE country = 'ES' AND maturity_years = 7 AND day = '1900-01-02'")


if __name__ == "__main__":
    unittest.main()
