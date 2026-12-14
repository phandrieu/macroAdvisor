-- 0005 — Résultats d'outlook.
--
-- Exemple de la note (§ 04, C12) : après chaque CPI US, probabilité que le momentum annualisé
-- sur trois mois augmente au cours des trois mois économiques suivants.
--   m_t = 400 ln[I_t(v_t) / I_{t-3}(v_t)] ;  Y_t = 1{m_{t+3} > m_t}
--   p_t = σ(α + β m_t + γ (m_t − m_{t-3}))
--   Brier = (1/N) Σ (p_t − Y_t)²
-- Les tables gardent la définition de la cible, les spécifications, chaque exécution
-- walk-forward, chaque prédiction (ou abstention) et les métriques.

CREATE TABLE quant.outlook (
  outlook_code     text PRIMARY KEY CHECK (outlook_code ~ '^[A-Z0-9][A-Za-z0-9_-]*$'),
  label            text,
  question         text,
  target_definition text,
  event_definition text,
  horizon          text,
  status           text NOT NULL DEFAULT 'propose' CHECK (status IN ('propose', 'retenu', 'abandonne')),
  note             text
);
COMMENT ON TABLE  quant.outlook IS 'Résultats envisagés (codes C01…, X02…, C12). Le choix du résultat conditionne les données à compléter.';
COMMENT ON COLUMN quant.outlook.outlook_code      IS 'Code du résultat, tel que cité dans le classeur.';
COMMENT ON COLUMN quant.outlook.label             IS 'Intitulé court.';
COMMENT ON COLUMN quant.outlook.question          IS 'Question posée, en une phrase.';
COMMENT ON COLUMN quant.outlook.target_definition IS 'Grandeur mesurée, avec unité et vintage (ex. m_t = 400 ln[I_t(v_t)/I_{t-3}(v_t)]).';
COMMENT ON COLUMN quant.outlook.event_definition  IS 'Événement prévu (ex. Y_t = 1{m_{t+3} > m_t}, égalité = 0).';
COMMENT ON COLUMN quant.outlook.horizon           IS 'Horizon, en mois économiques ou calendaires (le préciser).';
COMMENT ON COLUMN quant.outlook.status            IS 'propose, retenu ou abandonne.';
COMMENT ON COLUMN quant.outlook.note              IS 'Limites et hypothèses.';

CREATE TABLE quant.outlook_series (
  outlook_code text NOT NULL REFERENCES quant.outlook ON DELETE CASCADE,
  series_id    integer NOT NULL REFERENCES catalog.series,
  role         text NOT NULL CHECK (role IN ('target', 'feature', 'benchmark', 'candidate')),
  PRIMARY KEY (outlook_code, series_id, role)
);
COMMENT ON TABLE  quant.outlook_series IS 'Séries utilisées par un résultat.';
COMMENT ON COLUMN quant.outlook_series.role IS 'target (cible), feature (variable explicative), benchmark, candidate (usage potentiel cité par la revue).';

CREATE TABLE quant.model_spec (
  model_id     integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  outlook_code text NOT NULL REFERENCES quant.outlook,
  name         text NOT NULL,
  formula      text NOT NULL,
  is_baseline  boolean NOT NULL DEFAULT false,
  parameters   jsonb NOT NULL DEFAULT '{}',
  UNIQUE (outlook_code, name)
);
COMMENT ON TABLE  quant.model_spec IS 'Spécifications comparées : modèle et baselines (fréquence historique lissée (k+1)/(n+2), logistique momentum seul, intercept seul).';
COMMENT ON COLUMN quant.model_spec.name        IS 'Nom court.';
COMMENT ON COLUMN quant.model_spec.formula     IS 'Formule.';
COMMENT ON COLUMN quant.model_spec.is_baseline IS 'true pour une baseline.';
COMMENT ON COLUMN quant.model_spec.parameters  IS 'Hyperparamètres fixés avant le test (pénalité, normalisation…).';

CREATE TABLE quant.run (
  run_id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  model_id       integer NOT NULL REFERENCES quant.model_spec,
  data_policy    text NOT NULL CHECK (data_policy IN ('point_in_time', 'retrospective_revised')),
  started_at     timestamptz NOT NULL DEFAULT now(),
  test_start     date,
  test_end       date,
  code_version   text,
  note           text
);
COMMENT ON TABLE  quant.run IS 'Une exécution walk-forward. Sans vintages, data_policy = retrospective_revised : exercice rétrospectif, pas validation point-in-time.';
COMMENT ON COLUMN quant.run.data_policy  IS 'point_in_time (features du vintage d''origine) ou retrospective_revised (historique révisé, à nommer comme tel).';
COMMENT ON COLUMN quant.run.test_start   IS 'Début de l''échantillon de test.';
COMMENT ON COLUMN quant.run.test_end     IS 'Fin de l''échantillon de test.';
COMMENT ON COLUMN quant.run.code_version IS 'Commit git du code qui a produit l''exécution.';

CREATE TABLE quant.prediction (
  run_id              bigint NOT NULL REFERENCES quant.run ON DELETE CASCADE,
  decision_at         timestamptz NOT NULL,
  period_start        date NOT NULL,
  probability         numeric CHECK (probability BETWEEN 0 AND 1),
  abstained           boolean NOT NULL DEFAULT false,
  abstention_reason   text,
  features            jsonb NOT NULL DEFAULT '{}',
  feature_vintage_ids bigint[] NOT NULL DEFAULT '{}',
  label               smallint CHECK (label IN (0, 1)),
  label_observable_at timestamptz,
  PRIMARY KEY (run_id, decision_at),
  CONSTRAINT probability_or_abstention CHECK ((probability IS NULL) = abstained),
  CONSTRAINT abstention_explained CHECK (NOT abstained OR abstention_reason IS NOT NULL)
);
COMMENT ON TABLE  quant.prediction IS 'Prédiction faite à τ_t, ou abstention justifiée quand une donnée manque.';
COMMENT ON COLUMN quant.prediction.decision_at         IS 'Instant τ_t de la décision (juste après la publication).';
COMMENT ON COLUMN quant.prediction.period_start        IS 'Mois économique t.';
COMMENT ON COLUMN quant.prediction.probability         IS 'p_t, entre 0 et 1.';
COMMENT ON COLUMN quant.prediction.abstained           IS 'true si l''agent s''abstient.';
COMMENT ON COLUMN quant.prediction.abstention_reason   IS 'Raison de l''abstention.';
COMMENT ON COLUMN quant.prediction.features            IS 'Valeurs des variables utilisées.';
COMMENT ON COLUMN quant.prediction.feature_vintage_ids IS 'Vintages lus pour construire les variables.';
COMMENT ON COLUMN quant.prediction.label               IS 'Y_t, connu seulement après label_observable_at.';
COMMENT ON COLUMN quant.prediction.label_observable_at IS 'Instant τ_{t+3} où le label devient observable. Une observation n''entre dans l''apprentissage que si ce moment précède la décision.';

CREATE TABLE quant.evaluation (
  run_id          bigint NOT NULL REFERENCES quant.run ON DELETE CASCADE,
  metric          text NOT NULL CHECK (metric IN ('brier', 'brier_gain', 'log_loss', 'calibration_bin', 'coverage', 'other')),
  bucket          text NOT NULL DEFAULT '',
  value           numeric,
  n               integer,
  baseline_run_id bigint REFERENCES quant.run,
  inference       text,
  details         jsonb NOT NULL DEFAULT '{}',
  PRIMARY KEY (run_id, metric, bucket)
);
COMMENT ON TABLE  quant.evaluation IS 'Métriques fixées avant le test : Brier, gain = Brier_baseline − Brier_modèle, log-loss, calibration par classe avec effectifs.';
COMMENT ON COLUMN quant.evaluation.bucket          IS 'Classe de probabilité pour la calibration, vide sinon.';
COMMENT ON COLUMN quant.evaluation.n               IS 'Effectif.';
COMMENT ON COLUMN quant.evaluation.baseline_run_id IS 'Baseline de comparaison pour un gain.';
COMMENT ON COLUMN quant.evaluation.inference       IS 'Méthode d''inférence (blocs temporels, HAC…) : les fenêtres chevauchantes créent de la dépendance.';
COMMENT ON COLUMN quant.evaluation.details         IS 'Détails complémentaires.';
