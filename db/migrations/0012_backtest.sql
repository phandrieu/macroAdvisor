-- 0012 — Back-test du moteur de régime.
--
-- « python -m engine backtest » recalcule le régime à chaque fin de mois, avec la seule information connue
-- ce jour-là (point-in-time), puis mesure ce qu'auraient capté les vues par segment sur le mois suivant.
--   engine.backtest_run      un back-test : version des règles, grille, méthode (proxys de marché, sens, mises en garde) ;
--   engine.backtest_point    le régime calculé à une fin de mois (résumé et résultat complet) ;
--   engine.backtest_outcome  la vue d'un segment à cette date et son issue sur le mois suivant.
-- Lecture : agent.get_backtest (fenêtre, région) et agent.get_backtest_point (un mois en détail).
-- Code : engine/backtest.py ; documentation : docs/engine.md (section Back-test).

CREATE TABLE engine.backtest_run (
  backtest_id   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  computed_at   timestamptz NOT NULL DEFAULT now(),
  rules_version text NOT NULL,
  code_version  text,
  step          text NOT NULL DEFAULT 'month' CHECK (step IN ('month')),
  first_as_of   date NOT NULL,
  last_as_of    date NOT NULL,
  method        jsonb NOT NULL,
  CONSTRAINT backtest_window_order CHECK (last_as_of >= first_as_of)
);
CREATE INDEX backtest_run_computed_idx ON engine.backtest_run (computed_at DESC);
COMMENT ON TABLE  engine.backtest_run IS 'Un back-test du moteur : le régime recalculé point-in-time à chaque date de la grille, avec les mêmes règles.';
COMMENT ON COLUMN engine.backtest_run.backtest_id   IS 'Identifiant du back-test.';
COMMENT ON COLUMN engine.backtest_run.computed_at   IS 'Instant du calcul.';
COMMENT ON COLUMN engine.backtest_run.rules_version IS 'Version de engine/rules.toml utilisée pour toutes les dates.';
COMMENT ON COLUMN engine.backtest_run.code_version  IS 'Commit git du code, s''il est connu.';
COMMENT ON COLUMN engine.backtest_run.step          IS 'Pas de la grille : month (dernier jour du mois, 23:59:59 UTC).';
COMMENT ON COLUMN engine.backtest_run.first_as_of   IS 'Première date de la grille.';
COMMENT ON COLUMN engine.backtest_run.last_as_of    IS 'Dernière date de la grille (sans issue mesurable : le mois suivant n''est pas fini).';
COMMENT ON COLUMN engine.backtest_run.method        IS 'Méthode : proxys de marché par segment (séries, unité, sens), règle de position, zones de chaque règle, mises en garde.';

CREATE TABLE engine.backtest_point (
  backtest_id bigint NOT NULL REFERENCES engine.backtest_run ON DELETE CASCADE,
  as_of       date NOT NULL,
  label_us    text,
  label_ez    text,
  summary     jsonb NOT NULL,
  result      jsonb NOT NULL,
  PRIMARY KEY (backtest_id, as_of)
);
COMMENT ON TABLE  engine.backtest_point IS 'Régime calculé à une date de la grille d''un back-test, avec la seule information disponible ce jour-là.';
COMMENT ON COLUMN engine.backtest_point.backtest_id IS 'Back-test concerné.';
COMMENT ON COLUMN engine.backtest_point.as_of       IS 'Date de décision (fin de mois) ; le calcul lit l''état connu à 23:59:59 UTC ce jour-là.';
COMMENT ON COLUMN engine.backtest_point.label_us    IS 'Étiquette composite des États-Unis à cette date.';
COMMENT ON COLUMN engine.backtest_point.label_ez    IS 'Étiquette composite de la zone euro à cette date.';
COMMENT ON COLUMN engine.backtest_point.summary     IS 'Résumé : quadrant, tags, états et tendances de croissance et d''inflation par zone, règles déclenchées, nombre d''avertissements, présence de valeurs reconstituées.';
COMMENT ON COLUMN engine.backtest_point.result      IS 'Résultat complet du moteur à cette date, au même format que engine.regime_run.result.';

CREATE TABLE engine.backtest_outcome (
  backtest_id bigint NOT NULL,
  as_of       date NOT NULL,
  segment     text NOT NULL,
  zone        text NOT NULL,
  label       text NOT NULL,
  score       smallint CHECK (score BETWEEN -4 AND 4),
  status      text NOT NULL CHECK (status IN ('ok', 'partial', 'abstain')),
  market      text NOT NULL,
  direction   smallint NOT NULL CHECK (direction IN (-1, 1)),
  level       numeric,
  next_level  numeric,
  move_bp     numeric,
  pnl_bp      numeric,
  applied     jsonb NOT NULL DEFAULT '[]',
  PRIMARY KEY (backtest_id, as_of, segment),
  FOREIGN KEY (backtest_id, as_of) REFERENCES engine.backtest_point ON DELETE CASCADE,
  CONSTRAINT pnl_needs_view CHECK (pnl_bp IS NULL OR (score IS NOT NULL AND move_bp IS NOT NULL))
);
COMMENT ON TABLE  engine.backtest_outcome IS 'Vue d''un segment évalué à une date du back-test et ce qu''elle aurait capté jusqu''à la date suivante. Ni portage, ni roulement, ni coûts.';
COMMENT ON COLUMN engine.backtest_outcome.backtest_id IS 'Back-test concerné.';
COMMENT ON COLUMN engine.backtest_outcome.as_of       IS 'Date de la vue.';
COMMENT ON COLUMN engine.backtest_outcome.segment     IS 'Segment évalué (us_duration, us_curve, eu_duration, eu_curve, eu_periphery).';
COMMENT ON COLUMN engine.backtest_outcome.zone        IS 'Zone du segment.';
COMMENT ON COLUMN engine.backtest_outcome.label       IS 'Libellé du segment.';
COMMENT ON COLUMN engine.backtest_outcome.score       IS 'Vue de −4 à +4 à cette date ; NULL si le moteur s''abstient.';
COMMENT ON COLUMN engine.backtest_outcome.status      IS 'ok, partial (une règle indéterminée) ou abstain.';
COMMENT ON COLUMN engine.backtest_outcome.market      IS 'Proxy de marché de l''issue (ex. UST 10y yield, BTP–Bund 10y spread).';
COMMENT ON COLUMN engine.backtest_outcome.direction   IS 'Sens : −1 si la vue gagne quand le proxy baisse (duration, spread), +1 s''il monte (pentification).';
COMMENT ON COLUMN engine.backtest_outcome.level       IS 'Niveau du proxy à la date de la vue (en %, ou en pb pour un spread), valeur connue aujourd''hui.';
COMMENT ON COLUMN engine.backtest_outcome.next_level  IS 'Niveau du proxy à la date suivante de la grille ; NULL pour la dernière date.';
COMMENT ON COLUMN engine.backtest_outcome.move_bp     IS 'Variation du proxy jusqu''à la date suivante, en points de base.';
COMMENT ON COLUMN engine.backtest_outcome.pnl_bp      IS 'Points de base captés : score / 4 × sens × variation. NULL si pas de vue ou pas encore d''issue.';
COMMENT ON COLUMN engine.backtest_outcome.applied     IS 'Règles retenues pour la vue et leur effet ([{rule, score}]), pour attribuer les points de base captés.';

-- Interface agents.

CREATE FUNCTION agent.get_backtest(p_from date DEFAULT NULL, p_to date DEFAULT NULL, p_zone text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
  bt         engine.backtest_run;
  v_zone     text := upper(coalesce(nullif(btrim(p_zone), ''), 'ALL'));
  v_zones    text[];
  v_targets  text[];
  v_order    text[];
  v_from     date;
  v_to       date;
  v_first    date;
  v_last     date;
  v_months   integer;
  v_warnings jsonb := '[]';
  v_segments jsonb;
  v_totals   jsonb;
  v_regimes  jsonb;
  v_spells   jsonb;
  v_rules    jsonb;
  v_points   jsonb;
  v_meta     jsonb;
BEGIN
  IF v_zone NOT IN ('ALL', 'US', 'EZ') THEN
    RETURN jsonb_build_object('status', 'error', 'error', format('Région inconnue : %s (ALL, US ou EZ).', p_zone));
  END IF;
  SELECT * INTO bt FROM engine.backtest_run ORDER BY computed_at DESC, backtest_id DESC LIMIT 1;
  IF bt.backtest_id IS NULL THEN
    RETURN jsonb_build_object('status', 'no_data',
      'warnings', jsonb_build_array('Aucun back-test calculé.'),
      'advice', 'Lancer « python -m engine backtest » ; ne pas évaluer la stratégie du moteur sans ce calcul.');
  END IF;

  v_zones   := CASE v_zone WHEN 'ALL' THEN ARRAY['US', 'EZ'] ELSE ARRAY[v_zone] END;
  v_targets := v_zones || 'GLOBAL'::text;
  v_from    := greatest(coalesce(p_from, bt.first_as_of), bt.first_as_of);
  v_to      := least(coalesce(p_to, bt.last_as_of), bt.last_as_of);
  SELECT array_agg(m ->> 'segment' ORDER BY n) INTO v_order
  FROM jsonb_array_elements(bt.method -> 'markets') WITH ORDINALITY AS a(m, n);
  v_meta := jsonb_build_object('backtest_id', bt.backtest_id, 'computed_at', bt.computed_at,
    'rules_version', bt.rules_version, 'code_version', bt.code_version, 'step', bt.step,
    'first_as_of', bt.first_as_of, 'last_as_of', bt.last_as_of);

  IF p_from IS NOT NULL AND p_from < bt.first_as_of THEN
    v_warnings := v_warnings || to_jsonb(format('Début ramené au %s, première date du back-test.', bt.first_as_of));
  END IF;
  IF p_to IS NOT NULL AND p_to > bt.last_as_of THEN
    v_warnings := v_warnings || to_jsonb(format('Fin ramenée au %s, dernière date du back-test.', bt.last_as_of));
  END IF;

  SELECT count(*), min(p.as_of), max(p.as_of) INTO v_months, v_first, v_last FROM engine.backtest_point p
  WHERE p.backtest_id = bt.backtest_id AND p.as_of BETWEEN v_from AND v_to;
  IF v_months = 0 THEN
    RETURN jsonb_build_object('status', 'no_data', 'backtest', v_meta,
      'window', jsonb_build_object('from', v_from, 'to', v_to, 'zone', v_zone, 'months', 0),
      'warnings', v_warnings || to_jsonb(format('Aucune date du back-test entre le %s et le %s.', v_from, v_to)));
  END IF;
  v_from := v_first;  -- la fenêtre renvoyée est celle des fins de mois effectivement couvertes
  v_to := v_last;

  -- Par segment : mois, mois avec une vue, réussites, points de base captés, pire repli, corrélation vue / variation.
  SELECT coalesce(jsonb_agg(to_jsonb(s) - 'ord' ORDER BY s.ord), '[]') INTO v_segments FROM (
    SELECT o.segment, min(o.zone) AS zone, min(o.label) AS label, min(o.market) AS market, min(o.direction) AS direction,
           array_position(v_order, o.segment) AS ord,
           count(*) AS months,
           count(*) FILTER (WHERE o.move_bp IS NOT NULL) AS scored_months,
           count(*) FILTER (WHERE o.score IS NULL) AS abstained_months,
           count(*) FILTER (WHERE o.score <> 0 AND o.pnl_bp IS NOT NULL) AS active_months,
           count(*) FILTER (WHERE o.pnl_bp > 0) AS hits,
           count(*) FILTER (WHERE o.pnl_bp < 0) AS misses,
           round(count(*) FILTER (WHERE o.pnl_bp > 0)::numeric
                 / nullif(count(*) FILTER (WHERE o.score <> 0 AND o.pnl_bp IS NOT NULL), 0), 3) AS hit_rate,
           round(coalesce(sum(o.pnl_bp), 0), 1) AS pnl_bp,
           round(avg(abs(o.score)), 2) AS avg_abs_score,
           round(corr(o.score, o.direction * o.move_bp)::numeric, 2) AS score_move_corr,
           round(coalesce(sum(o.move_bp), 0), 1) AS market_move_bp,
           round(coalesce(sum(o.direction * o.move_bp), 0), 1) AS constant_long_bp,
           (array_agg(jsonb_build_object('as_of', o.as_of, 'pnl_bp', o.pnl_bp) ORDER BY o.pnl_bp DESC) FILTER (WHERE o.pnl_bp IS NOT NULL))[1] AS best,
           (array_agg(jsonb_build_object('as_of', o.as_of, 'pnl_bp', o.pnl_bp) ORDER BY o.pnl_bp ASC) FILTER (WHERE o.pnl_bp IS NOT NULL))[1] AS worst,
           (SELECT round(min(d.cum - d.peak), 1) FROM (
              SELECT c.cum, greatest(0, max(c.cum) OVER (ORDER BY c.as_of)) AS peak FROM (
                SELECT x.as_of, sum(coalesce(x.pnl_bp, 0)) OVER (ORDER BY x.as_of) AS cum
                FROM engine.backtest_outcome x
                WHERE x.backtest_id = bt.backtest_id AND x.segment = o.segment AND x.as_of BETWEEN v_from AND v_to) c) d
           ) AS max_drawdown_bp
    FROM engine.backtest_outcome o
    WHERE o.backtest_id = bt.backtest_id AND o.as_of BETWEEN v_from AND v_to AND o.zone = ANY (v_zones)
    GROUP BY o.segment) s;

  SELECT jsonb_build_object(
           'pnl_bp', round(coalesce(sum(o.pnl_bp), 0), 1),
           'active_months', count(*) FILTER (WHERE o.score <> 0 AND o.pnl_bp IS NOT NULL),
           'hits', count(*) FILTER (WHERE o.pnl_bp > 0),
           'misses', count(*) FILTER (WHERE o.pnl_bp < 0),
           'hit_rate', round(count(*) FILTER (WHERE o.pnl_bp > 0)::numeric
                             / nullif(count(*) FILTER (WHERE o.score <> 0 AND o.pnl_bp IS NOT NULL), 0), 3),
           'constant_long_bp', round(coalesce(sum(o.direction * o.move_bp), 0), 1))
  INTO v_totals
  FROM engine.backtest_outcome o
  WHERE o.backtest_id = bt.backtest_id AND o.as_of BETWEEN v_from AND v_to AND o.zone = ANY (v_zones);

  -- Par quadrant : mois passés dans chaque régime et ce qu'ont capté les segments de la zone pendant ces mois.
  SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY array_position(v_zones, r.zone), r.months DESC), '[]') INTO v_regimes FROM (
    SELECT q.zone, q.quadrant, count(DISTINCT q.as_of) AS months,
           round(coalesce(sum(o.pnl_bp), 0), 1) AS pnl_bp,
           count(o.segment) FILTER (WHERE o.pnl_bp > 0) AS hits,
           count(o.segment) FILTER (WHERE o.score <> 0 AND o.pnl_bp IS NOT NULL) AS active
    FROM (SELECT z.zone, p.as_of, coalesce(p.summary #>> ARRAY['zones', z.zone, 'quadrant'], 'Indéterminé') AS quadrant
          FROM engine.backtest_point p CROSS JOIN unnest(v_zones) AS z(zone)
          WHERE p.backtest_id = bt.backtest_id AND p.as_of BETWEEN v_from AND v_to) q
    LEFT JOIN engine.backtest_outcome o ON o.backtest_id = bt.backtest_id AND o.as_of = q.as_of AND o.zone = q.zone
    GROUP BY q.zone, q.quadrant) r;

  -- Épisodes : suites de mois consécutifs dans le même quadrant.
  SELECT coalesce(jsonb_agg(to_jsonb(e) - 'grp' ORDER BY array_position(v_zones, e.zone), e."from"), '[]') INTO v_spells FROM (
    SELECT g.zone, g.quadrant, g.grp, min(g.as_of) AS "from", max(g.as_of) AS "to", count(*) AS months FROM (
      SELECT q.*, row_number() OVER (PARTITION BY q.zone ORDER BY q.as_of)
                - row_number() OVER (PARTITION BY q.zone, q.quadrant ORDER BY q.as_of) AS grp
      FROM (SELECT z.zone, p.as_of, coalesce(p.summary #>> ARRAY['zones', z.zone, 'quadrant'], 'Indéterminé') AS quadrant
            FROM engine.backtest_point p CROSS JOIN unnest(v_zones) AS z(zone)
            WHERE p.backtest_id = bt.backtest_id AND p.as_of BETWEEN v_from AND v_to) q) g
    GROUP BY g.zone, g.quadrant, g.grp) e;

  -- Règles : mois déclenchés et points de base attribués (effet / 4 × sens × variation, avant plafonnement à ±4).
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'rule', r.key, 'chain', r.value -> 'chain', 'status', r.value -> 'status', 'zones', r.value -> 'zones',
           'months_fired', coalesce(f.n, 0), 'months_applied', coalesce(a.n, 0), 'pnl_bp', a.pnl)
         ORDER BY coalesce(f.n, 0) DESC, r.key), '[]') INTO v_rules
  FROM jsonb_each(bt.method -> 'rules') AS r(key, value)
  LEFT JOIN (SELECT x.rule, count(*) AS n
             FROM engine.backtest_point p, jsonb_array_elements_text(p.summary -> 'rules_fired') AS x(rule)
             WHERE p.backtest_id = bt.backtest_id AND p.as_of BETWEEN v_from AND v_to
             GROUP BY x.rule) f ON f.rule = r.key
  LEFT JOIN (SELECT ap ->> 'rule' AS rule, count(DISTINCT o.as_of) AS n,
                    round(sum((ap ->> 'score')::numeric / 4 * o.direction * o.move_bp), 1) AS pnl
             FROM engine.backtest_outcome o, jsonb_array_elements(o.applied) AS ap
             WHERE o.backtest_id = bt.backtest_id AND o.as_of BETWEEN v_from AND v_to AND o.zone = ANY (v_zones)
             GROUP BY 1) a ON a.rule = r.key
  WHERE (r.value -> 'zones') ?| v_targets OR jsonb_array_length(r.value -> 'zones') = 0;

  -- Mois par mois : régime des zones demandées, règles déclenchées, vue et issue de chaque segment, cumul.
  WITH o AS (
    SELECT x.*, sum(coalesce(x.pnl_bp, 0)) OVER (PARTITION BY x.segment ORDER BY x.as_of) AS cum
    FROM engine.backtest_outcome x
    WHERE x.backtest_id = bt.backtest_id AND x.as_of BETWEEN v_from AND v_to AND x.zone = ANY (v_zones)
  ), m AS (
    SELECT o.as_of, sum(o.pnl_bp) AS pnl,
           jsonb_agg(jsonb_build_object('segment', o.segment, 'score', o.score, 'status', o.status,
             'level', o.level, 'next_level', o.next_level, 'move_bp', o.move_bp, 'pnl_bp', o.pnl_bp,
             'cum_pnl_bp', round(o.cum, 1)) ORDER BY array_position(v_order, o.segment)) AS segs
    FROM o GROUP BY o.as_of
  ), t AS (
    SELECT m.*, sum(coalesce(m.pnl, 0)) OVER (ORDER BY m.as_of) AS cum FROM m
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'as_of', p.as_of,
           'zones', (SELECT coalesce(jsonb_object_agg(e.key, e.value), '{}') FROM jsonb_each(p.summary -> 'zones') e WHERE e.key = ANY (v_zones)),
           'rules_fired', (SELECT coalesce(jsonb_agg(x.rule), '[]') FROM jsonb_array_elements_text(p.summary -> 'rules_fired') AS x(rule)
                           WHERE bt.method #> ARRAY['rules', x.rule, 'zones'] ?| v_targets),
           'warnings', p.summary -> 'warnings', 'reconstructed', p.summary -> 'reconstructed',
           'segments', coalesce(t.segs, '[]'), 'pnl_bp', round(t.pnl, 1), 'cum_pnl_bp', round(t.cum, 1))
         ORDER BY p.as_of), '[]') INTO v_points
  FROM engine.backtest_point p LEFT JOIN t ON t.as_of = p.as_of
  WHERE p.backtest_id = bt.backtest_id AND p.as_of BETWEEN v_from AND v_to;

  SELECT v_warnings || CASE WHEN count(*) > 0 THEN jsonb_build_array(format(
           '%s mois sur %s utilisent des valeurs reconstituées après coup (pas captées en direct).', count(*), v_months))
         ELSE '[]'::jsonb END
  INTO v_warnings
  FROM engine.backtest_point p
  WHERE p.backtest_id = bt.backtest_id AND p.as_of BETWEEN v_from AND v_to AND (p.summary ->> 'reconstructed')::boolean;

  RETURN jsonb_build_object(
    'status', 'ok',
    'backtest', v_meta,
    'window', jsonb_build_object('from', v_from, 'to', v_to, 'zone', v_zone, 'months', v_months),
    'totals', v_totals,
    'segments', v_segments,
    'regimes', v_regimes,
    'spells', v_spells,
    'rules', v_rules,
    'points', v_points,
    'method', bt.method - 'rules',
    'warnings', v_warnings,
    'disclaimer', 'Back-test des règles déterministes du moteur, sans portage, roulement ni coûts. Les règles ont été écrites '
                  'après la période testée : c''est un contrôle de cohérence, pas une performance hors échantillon ni un conseil.');
END $$;
COMMENT ON FUNCTION agent.get_backtest(date, date, text) IS 'Dernier back-test du moteur sur une fenêtre (dates incluses) et une région (ALL, US ou EZ) : points de base captés et taux de réussite par segment, par quadrant et par règle, épisodes de régime, détail mois par mois, méthode et mises en garde.';

CREATE FUNCTION agent.get_backtest_point(p_as_of date) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
  bt engine.backtest_run;
  pt engine.backtest_point;
BEGIN
  SELECT * INTO bt FROM engine.backtest_run ORDER BY computed_at DESC, backtest_id DESC LIMIT 1;
  IF bt.backtest_id IS NULL THEN
    RETURN jsonb_build_object('status', 'no_data', 'warnings', jsonb_build_array('Aucun back-test calculé.'),
      'advice', 'Lancer « python -m engine backtest ».');
  END IF;
  SELECT * INTO pt FROM engine.backtest_point p
  WHERE p.backtest_id = bt.backtest_id AND p.as_of <= p_as_of
  ORDER BY p.as_of DESC LIMIT 1;
  IF pt.as_of IS NULL THEN
    RETURN jsonb_build_object('status', 'no_data', 'requested_as_of', p_as_of,
      'warnings', jsonb_build_array(format('Le back-test commence le %s.', bt.first_as_of)));
  END IF;
  RETURN jsonb_build_object(
    'status', 'ok',
    'source', 'backtest',
    'backtest_id', bt.backtest_id,
    'requested_as_of', p_as_of,
    'month', pt.as_of,
    'as_of', pt.result -> 'as_of',
    'computed_at', bt.computed_at,
    'rules_version', bt.rules_version,
    'warnings', pt.result -> 'warnings',
    'zones', pt.result -> 'zones',
    'segments', pt.result -> 'segments',
    'rules', pt.result -> 'rules',
    'signals', pt.result -> 'signals',
    'disclaimer', pt.result -> 'disclaimer',
    'outcomes', (SELECT coalesce(jsonb_agg(jsonb_build_object('segment', o.segment, 'score', o.score, 'market', o.market,
                   'direction', o.direction, 'level', o.level, 'next_level', o.next_level, 'move_bp', o.move_bp,
                   'pnl_bp', o.pnl_bp, 'applied', o.applied) ORDER BY o.segment), '[]')
                 FROM engine.backtest_outcome o WHERE o.backtest_id = bt.backtest_id AND o.as_of = pt.as_of));
END $$;
COMMENT ON FUNCTION agent.get_backtest_point(date) IS 'Régime du dernier back-test à la fin de mois p_as_of (ou la précédente) : résultat complet du moteur à cette date et issue de chaque vue sur le mois suivant.';

GRANT SELECT ON engine.backtest_run, engine.backtest_point, engine.backtest_outcome TO macro_agent_ro;
GRANT EXECUTE ON FUNCTION agent.get_backtest(date, date, text), agent.get_backtest_point(date) TO macro_agent_ro;
