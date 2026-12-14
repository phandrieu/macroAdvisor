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


@unittest.skipUnless(AVAILABLE, "PostgreSQL non joignable ou psycopg absent")
class PointInTimeTests(unittest.TestCase):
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
                WHERE n.nspname IN ('ref', 'catalog', 'obs', 'quant', 'review') AND c.relkind = 'r'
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

if __name__ == "__main__":
    unittest.main()
