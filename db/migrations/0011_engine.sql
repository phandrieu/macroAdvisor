-- 0011 — Moteur de régime macro (engine/).
--
-- Le moteur lit les séries du catalogue point-in-time (obs.observations_as_of) et quelques entrées
-- publiques hors catalogue : taux neutres (Fed de New York, FOMC), croissance potentielle (FOMC),
-- population active (BLS), point mort d'inflation 10 ans (FRED T10YIE). Il écrit un résultat par exécution.
--   engine.input_series        entrées publiques hors catalogue : origine, licence, état de l'ingestion ;
--   engine.input_observation   leurs valeurs, datées de leur disponibilité (point-in-time) ;
--   engine.regime_run          un calcul de régime à une date as_of (résultat JSON complet) ;
--   engine.regime_segment      la vue de chaque segment pour ce calcul (échelle −4..+4) ;
--   engine.reference_view      vues de référence datées (Amundi…), pour comparaison seulement.
-- Les règles sont dans engine/rules.toml ; documentation : docs/engine.md.

CREATE SCHEMA IF NOT EXISTS engine;
COMMENT ON SCHEMA engine IS 'Moteur de régime macro : entrées publiques hors catalogue, régimes calculés, vues par segment, vues de référence.';

CREATE TABLE engine.input_series (
  input_code      text PRIMARY KEY CHECK (input_code ~ '^[A-Z0-9_]+$'),
  label           text NOT NULL,
  zone            text NOT NULL REFERENCES ref.geo_zone,
  unit            text NOT NULL,
  producer        text NOT NULL,
  source_url      text NOT NULL,
  licence         text NOT NULL,
  model_based     boolean NOT NULL,
  purpose         text NOT NULL,
  last_run_at     timestamptz,
  last_success_at timestamptz,
  last_error      text
);
COMMENT ON TABLE  engine.input_series IS 'Entrée publique du moteur hors catalogue des 22 séries. Déclarée dans engine/inputs.py, recopiée à chaque ingestion.';
COMMENT ON COLUMN engine.input_series.input_code      IS 'Code de l''entrée, tel qu''il apparaît dans engine/rules.toml après « input: » (ex. T10YIE, HLW_RSTAR_US).';
COMMENT ON COLUMN engine.input_series.label           IS 'Ce que mesure l''entrée.';
COMMENT ON COLUMN engine.input_series.zone            IS 'Zone couverte.';
COMMENT ON COLUMN engine.input_series.unit            IS 'Unité des valeurs stockées.';
COMMENT ON COLUMN engine.input_series.producer        IS 'Producteur de la donnée (BLS, FOMC, Fed de New York…).';
COMMENT ON COLUMN engine.input_series.source_url      IS 'URL interrogée, sans clé d''API.';
COMMENT ON COLUMN engine.input_series.licence         IS 'Conditions de réutilisation lues chez le producteur.';
COMMENT ON COLUMN engine.input_series.model_based     IS 'true si la valeur est l''estimation d''un modèle (taux neutre, croissance potentielle) plutôt qu''une observation.';
COMMENT ON COLUMN engine.input_series.purpose         IS 'Rôle dans le moteur (seuil, signal…).';
COMMENT ON COLUMN engine.input_series.last_run_at     IS 'Dernière tentative d''ingestion.';
COMMENT ON COLUMN engine.input_series.last_success_at IS 'Dernière ingestion réussie.';
COMMENT ON COLUMN engine.input_series.last_error      IS 'Message de la dernière erreur, NULL après un succès.';

CREATE TABLE engine.input_observation (
  input_code       text NOT NULL REFERENCES engine.input_series ON DELETE CASCADE,
  period_start     date NOT NULL,
  period_end       date NOT NULL,
  value            numeric NOT NULL,
  available_at     timestamptz NOT NULL,
  publication_type ref.publication_type NOT NULL DEFAULT 'standard',
  is_reconstructed boolean NOT NULL DEFAULT false,
  retrieved_at     timestamptz NOT NULL DEFAULT now(),
  note             text,
  PRIMARY KEY (input_code, period_start, available_at),
  CONSTRAINT input_period_order CHECK (period_end >= period_start)
);
COMMENT ON TABLE  engine.input_observation IS 'Valeur d''une entrée publique pour une période, avec l''instant où elle est devenue disponible. Une révision ajoute une ligne : rien n''est écrasé.';
COMMENT ON COLUMN engine.input_observation.input_code       IS 'Entrée concernée.';
COMMENT ON COLUMN engine.input_observation.period_start     IS 'Début de la période de référence (trimestre pour un taux neutre, date de réunion pour une projection du FOMC).';
COMMENT ON COLUMN engine.input_observation.period_end       IS 'Fin de la période de référence.';
COMMENT ON COLUMN engine.input_observation.value            IS 'Valeur, dans l''unité de engine.input_series.unit.';
COMMENT ON COLUMN engine.input_observation.available_at     IS 'Instant où la valeur est devenue publique (date ALFRED, calendrier de publication, ou heure de récupération pour une correction).';
COMMENT ON COLUMN engine.input_observation.publication_type IS 'standard, ou correction quand la valeur a changé chez le producteur.';
COMMENT ON COLUMN engine.input_observation.is_reconstructed IS 'true si la date de disponibilité est reconstituée (historique chargé après coup), pas captée en direct.';
COMMENT ON COLUMN engine.input_observation.retrieved_at     IS 'Instant de récupération.';
COMMENT ON COLUMN engine.input_observation.note             IS 'Remarque (ancienne valeur en cas de correction…).';

CREATE FUNCTION engine.input_as_of(p_input_code text, p_as_of timestamptz)
RETURNS TABLE (period_start date, period_end date, value numeric, available_at timestamptz, is_reconstructed boolean)
LANGUAGE sql STABLE AS $$
  SELECT DISTINCT ON (o.period_start) o.period_start, o.period_end, o.value, o.available_at, o.is_reconstructed
  FROM engine.input_observation o
  WHERE o.input_code = p_input_code AND o.available_at <= p_as_of
  ORDER BY o.period_start, o.available_at DESC
$$;
COMMENT ON FUNCTION engine.input_as_of(text, timestamptz) IS 'Valeurs d''une entrée publique connues à p_as_of : pour chaque période, la dernière valeur disponible avant ou à p_as_of.';

CREATE TABLE engine.regime_run (
  run_id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  as_of         timestamptz NOT NULL,
  computed_at   timestamptz NOT NULL DEFAULT now(),
  rules_version text NOT NULL,
  code_version  text,
  label_us      text,
  label_ez      text,
  result        jsonb NOT NULL
);
CREATE INDEX regime_run_as_of_idx ON engine.regime_run (as_of DESC, computed_at DESC);
COMMENT ON TABLE  engine.regime_run IS 'Un calcul du régime à une date de décision as_of, avec toute l''information connue à cette date.';
COMMENT ON COLUMN engine.regime_run.run_id        IS 'Identifiant du calcul.';
COMMENT ON COLUMN engine.regime_run.as_of         IS 'Date de décision : seules les valeurs disponibles à cet instant sont lues.';
COMMENT ON COLUMN engine.regime_run.computed_at   IS 'Instant du calcul.';
COMMENT ON COLUMN engine.regime_run.rules_version IS 'Version de engine/rules.toml utilisée.';
COMMENT ON COLUMN engine.regime_run.code_version  IS 'Commit git du code, s''il est connu.';
COMMENT ON COLUMN engine.regime_run.label_us      IS 'Étiquette composite des États-Unis (quadrant, tags, dimensions abstenues).';
COMMENT ON COLUMN engine.regime_run.label_ez      IS 'Étiquette composite de la zone euro.';
COMMENT ON COLUMN engine.regime_run.result        IS 'Résultat complet : signaux (valeur, unité, source, disponibilité), dimensions, règles évaluées, segments, avertissements.';

CREATE TABLE engine.regime_segment (
  run_id  bigint NOT NULL REFERENCES engine.regime_run ON DELETE CASCADE,
  segment text NOT NULL,
  zone    text NOT NULL,
  score   smallint CHECK (score BETWEEN -4 AND 4),
  status  text NOT NULL CHECK (status IN ('ok', 'partial', 'abstain', 'blank')),
  applied jsonb NOT NULL DEFAULT '[]',
  PRIMARY KEY (run_id, segment),
  CONSTRAINT score_or_no_view CHECK ((score IS NULL) = (status IN ('abstain', 'blank')))
);
COMMENT ON TABLE  engine.regime_segment IS 'Vue d''un segment obligataire pour un calcul, sur l''échelle −4..+4 d''Amundi.';
COMMENT ON COLUMN engine.regime_segment.run_id  IS 'Calcul concerné.';
COMMENT ON COLUMN engine.regime_segment.segment IS 'Segment (us_duration, eu_periphery…), défini dans engine/rules.toml.';
COMMENT ON COLUMN engine.regime_segment.zone    IS 'Zone du segment.';
COMMENT ON COLUMN engine.regime_segment.score   IS 'Vue de −4 à +4 ; NULL si le moteur s''abstient ou si le segment n''a pas encore de données.';
COMMENT ON COLUMN engine.regime_segment.status  IS 'ok, partial (une règle indéterminée), abstain (aucune règle calculable) ou blank (données à ajouter).';
COMMENT ON COLUMN engine.regime_segment.applied IS 'Règles retenues avec leur effet, leur chaîne causale et leur justification.';

CREATE TABLE engine.reference_view (
  source    text NOT NULL,
  as_of     date NOT NULL,
  segment   text NOT NULL,
  horizon   text NOT NULL DEFAULT 'actuelle',
  score     numeric NOT NULL CHECK (score BETWEEN -4 AND 4),
  note      text,
  loaded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source, as_of, segment, horizon)
);
COMMENT ON TABLE  engine.reference_view IS 'Vue publiée par un tiers (ex. Amundi, 17 juin 2026), chargée depuis data/local/ pour comparer le moteur. Jamais utilisée comme résultat.';
COMMENT ON COLUMN engine.reference_view.source    IS 'Auteur et document de la vue.';
COMMENT ON COLUMN engine.reference_view.as_of     IS 'Date des données de la vue de référence.';
COMMENT ON COLUMN engine.reference_view.segment   IS 'Segment du moteur correspondant.';
COMMENT ON COLUMN engine.reference_view.horizon   IS 'actuelle, ou horizon annoncé (ex. S2 2026).';
COMMENT ON COLUMN engine.reference_view.score     IS 'Vue de −4 à +4.';
COMMENT ON COLUMN engine.reference_view.note      IS 'Libellé d''origine ou précision.';
COMMENT ON COLUMN engine.reference_view.loaded_at IS 'Instant du chargement.';

CREATE VIEW engine.v_reference_comparison AS
SELECT r.source, r.as_of, r.segment, r.horizon, r.score AS reference_score,
       s.score AS engine_score, s.status AS engine_status, s.score - r.score AS difference,
       run.run_id, run.as_of AS engine_as_of
FROM engine.reference_view r
LEFT JOIN LATERAL (
  SELECT * FROM engine.regime_run x
  WHERE x.as_of::date = r.as_of
  ORDER BY x.computed_at DESC
  LIMIT 1
) run ON true
LEFT JOIN engine.regime_segment s ON s.run_id = run.run_id AND s.segment = r.segment;
COMMENT ON VIEW engine.v_reference_comparison IS 'Vue de référence face au dernier calcul du moteur au même jour : différence de score par segment (contrôle, pas validation).';

-- Interface agents.
CREATE FUNCTION agent.get_regime(p_as_of timestamptz) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
  run engine.regime_run;
  age interval;
BEGIN
  SELECT * INTO run FROM engine.regime_run
  WHERE as_of <= p_as_of
  ORDER BY as_of DESC, computed_at DESC
  LIMIT 1;
  IF run.run_id IS NULL THEN
    RETURN jsonb_build_object('status', 'no_data', 'as_of', p_as_of,
      'warnings', jsonb_build_array('Aucun régime calculé à cette date ou avant.'),
      'advice', 'Lancer « python -m engine run --as-of <date> » ; ne pas déduire de régime sans ce calcul.');
  END IF;
  age := p_as_of - run.as_of;
  RETURN jsonb_build_object(
    'status', 'ok',
    'requested_as_of', p_as_of,
    'run_id', run.run_id,
    'as_of', run.as_of,
    'computed_at', run.computed_at,
    'rules_version', run.rules_version,
    'warnings', (run.result -> 'warnings') || CASE WHEN age > interval '2 days'
      THEN jsonb_build_array(format('Régime calculé au %s, %s jours avant la date demandée.', run.as_of::date, extract(day FROM age)))
      ELSE '[]'::jsonb END,
    'zones', run.result -> 'zones',
    'segments', run.result -> 'segments',
    'rules', run.result -> 'rules',
    'signals', run.result -> 'signals',
    'disclaimer', run.result -> 'disclaimer',
    'comparison', (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.horizon, c.segment)
                   FROM engine.v_reference_comparison c WHERE c.run_id = run.run_id));
END $$;
COMMENT ON FUNCTION agent.get_regime(timestamptz) IS 'Dernier régime calculé à p_as_of ou avant : étiquette par zone, dimensions, signaux, règles et vues par segment, avertissements, comparaison avec les vues de référence du même jour.';

CREATE OR REPLACE VIEW agent.schema_guide AS
SELECT c.table_schema AS schema_name, c.table_name, obj_description(format('%I.%I', c.table_schema, c.table_name)::regclass) AS table_comment,
       c.column_name, c.data_type, c.udt_name,
       col_description(format('%I.%I', c.table_schema, c.table_name)::regclass, c.ordinal_position) AS column_comment
FROM information_schema.columns c
WHERE c.table_schema IN ('ref', 'catalog', 'obs', 'quant', 'review', 'agent', 'engine')
ORDER BY c.table_schema, c.table_name, c.ordinal_position;
COMMENT ON VIEW agent.schema_guide IS 'Tables, colonnes et commentaires de la base : permet à un agent de découvrir la structure.';

GRANT USAGE ON SCHEMA engine TO macro_agent_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA engine TO macro_agent_ro;
ALTER DEFAULT PRIVILEGES IN SCHEMA engine GRANT SELECT ON TABLES TO macro_agent_ro;
GRANT EXECUTE ON FUNCTION engine.input_as_of(text, timestamptz), agent.get_regime(timestamptz) TO macro_agent_ro;
