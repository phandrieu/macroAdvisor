-- 0013 — Nouveaux codes du catalogue (décision du 28/12/2026, docs/renumerotation-codes.md).
--
-- Les codes D-0001 à D-0397 étaient des exemples. Chaque série reçoit un code définitif, à partir de D-1001.
-- Les valeurs stockées ne bougent pas : elles sont rattachées à series_id, pas au code.
-- Même table que db/renumbering.py, qui traduit le classeur de revue au chargement.

CREATE TABLE catalog.code_change (
  old_code   text PRIMARY KEY CHECK (old_code ~ '^D-[0-9]{4}$'),
  new_code   text NOT NULL UNIQUE CHECK (new_code ~ '^D-[0-9]{4}$'),
  identifier text NOT NULL UNIQUE
);
COMMENT ON TABLE  catalog.code_change            IS 'Anciens codes du catalogue et codes actuels (renumérotation du 28/12/2026). Un ancien code n''est jamais réutilisé.';
COMMENT ON COLUMN catalog.code_change.old_code   IS 'Code utilisé avant le 28/12/2026.';
COMMENT ON COLUMN catalog.code_change.new_code   IS 'Code actuel, définitif.';
COMMENT ON COLUMN catalog.code_change.identifier IS 'Identifiant de la série au moment de la renumérotation.';
GRANT SELECT ON catalog.code_change TO macro_agent_ro;

INSERT INTO catalog.code_change (old_code, new_code, identifier) VALUES
  ('D-0001', 'D-1001', 'US-BLS-CPI-HEA-SA'),
  ('D-0002', 'D-1002', 'US-BLS-CPI-HEA-NSA'),
  ('D-0003', 'D-1003', 'US-BLS-CPI-COR-SA'),
  ('D-0004', 'D-1004', 'US-BLS-CPI-COR-NSA'),
  ('D-0016', 'D-1005', 'EZ-ESTAT-HICP-FLASH'),
  ('D-0017', 'D-1006', 'EZ-ESTAT-HICP-FINAL'),
  ('D-0154', 'D-1007', 'US-BLS-NFP-P1'),
  ('D-0093', 'D-1008', 'US-ISM-PMIMFG'),
  ('D-0253', 'D-1009', 'US-FED-FFR'),
  ('D-0263', 'D-1010', 'EZ-ECB-DFR'),
  ('D-0264', 'D-1011', 'EZ-ECB-ESTR'),
  ('D-0381', 'D-1012', 'DE-EUREX-FGBL'),
  ('D-0349', 'D-1013', 'US-OTC-UST10Y'),
  ('D-0396', 'D-1014', 'US-CBOE-TNX'),
  ('D-0397', 'D-1015', 'US-UST-PAR10Y'),
  ('D-0375', 'D-1016', 'US-CBOT-ZN'),
  ('D-0234', 'D-1017', 'IT-CALC-BTPBUND10Y'),
  ('D-0189', 'D-1018', 'US-NYFED-ACMTP10Y'),
  ('D-0152', 'D-1019', 'US-ATLFED-GDPNOW'),
  ('D-0075', 'D-1020', 'GLOBAL-ICE-BRENT'),
  ('D-0395', 'D-1021', 'GLOBAL-NYMEX-BRENT'),
  ('D-0133', 'D-1022', 'DE-ZEW-SENTIMENT');

-- Remplace les anciens codes partout où ils sont écrits : clés, remarques, revue, résultats du moteur.
-- Les deux identifiants de la BCE passent en même temps à l'abréviation anglaise.
DO $$
DECLARE
  target record;
  change record;
  expression text;
BEGIN
  FOR target IN
    SELECT c.table_schema, c.table_name, c.column_name, c.data_type
    FROM information_schema.columns c
    JOIN information_schema.tables t USING (table_schema, table_name)
    WHERE c.table_schema IN ('ref', 'catalog', 'quant', 'review', 'engine') AND t.table_type = 'BASE TABLE'
      AND c.data_type IN ('text', 'jsonb') AND c.is_generated = 'NEVER' AND c.table_name <> 'code_change'
  LOOP
    expression := format('%I::text', target.column_name);
    FOR change IN
      SELECT old_code AS old, new_code AS new FROM catalog.code_change
      UNION ALL VALUES ('EZ-BCE-DFR', 'EZ-ECB-DFR'), ('EZ-BCE-ESTR', 'EZ-ECB-ESTR')
    LOOP
      expression := format('replace(%s, %L, %L)', expression, change.old, change.new);
    END LOOP;
    EXECUTE format('UPDATE %I.%I SET %I = (%s)::%s WHERE %I::text ~ %L',
                   target.table_schema, target.table_name, target.column_name, expression, target.data_type,
                   target.column_name, 'D-0[0-9]{3}|EZ-BCE-');
  END LOOP;
END $$;

-- Exemples montrés aux agents et dans la documentation.
DO $$ BEGIN
  EXECUTE replace(pg_get_functiondef('agent.overview()'::regprocedure), 'D-0001', 'D-1001');
END $$;
COMMENT ON FUNCTION agent.resolve_series(text) IS 'Retrouve une série par code court (D-1001), identifiant (US-BLS-CPI-HEA-SA) ou code officiel (CPIAUCSL, CUSR0000SA0…).';
COMMENT ON TABLE  review.cell_ref IS 'Références de cellules éclatées (Données!U3 → feuille Données, colonne U, ligne 3, série D-1001).';
COMMENT ON TABLE  catalog.series_relation IS 'Relations entre séries : entrées d''un calcul interne (écart BTP–Bund ← taux BTP et Bund 10 ans) ou série citée dans une remarque.';
