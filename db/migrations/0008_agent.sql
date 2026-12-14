-- 0008 — Interface pour les agents.
--
-- Le schéma `agent` est le contrat stable lu par le serveur MCP (db/mcp_server.py) et par
-- tout agent qui se connecte en SQL. Les tables des autres schémas peuvent évoluer ; les
-- fonctions et vues de `agent` gardent leur signature.
--
-- Règles communes :
--   • chaque réponse JSON porte un champ `status` (ok, not_found, no_data) et des `warnings` ;
--     un agent doit s'abstenir plutôt qu'inventer quand status <> 'ok' ;
--   • chaque réponse sur une série rappelle unité, quote_type, droits d'usage et cellules à vérifier ;
--   • les observations sont toujours servies point-in-time (paramètre as_of).
--
-- Le rôle `macro_agent_ro` ne peut que lire. Ses transactions sont en lecture seule et
-- limitées à 5 secondes.

CREATE SCHEMA IF NOT EXISTS agent;
COMMENT ON SCHEMA agent IS 'Interface stable pour les agents : vues lisibles et fonctions JSON (recherche, fiche série, observations point-in-time, revue).';

-- Avertissements d'usage calculés pour chaque série.
CREATE FUNCTION agent.series_warnings(p_series_id integer) RETURNS text[]
LANGUAGE sql STABLE AS $$
  SELECT array_remove(ARRAY[
    CASE WHEN su.storage_allowed IN ('non', 'avec_accord') THEN 'Stockage non autorisé sans accord du fournisseur (' || su.name || ').' END,
    CASE WHEN su.storage_allowed IN ('non_precise', 'a_verifier') THEN 'Droit de stockage non précisé ou à vérifier chez ' || su.name || '.' END,
    CASE WHEN su.ai_use_allowed <> 'oui' THEN 'Usage par une IA : ' || su.ai_use_allowed::text || ' chez ' || su.name || '.' END,
    CASE WHEN su.name = 'No access' OR sp.value_retained ILIKE 'Aucun accès%' THEN 'Aucun accès aux valeurs pour l''instant.' END,
    CASE WHEN sp.quote_type = 'settlement' THEN 'Prix de settlement : calculé, pas exécutable. C''est le contrat qui est négociable.' END,
    CASE WHEN s.nature IN ('modele_observations', 'prevision_economique') THEN 'Valeur estimée par un modèle ou un nowcast, pas une observation.' END,
    CASE WHEN r.is_revised <> 'non' THEN 'Série révisée ou à vérifier : utiliser les vintages (as_of) pour toute analyse ex ante.' END,
    CASE WHEN s.priority = 'non_score' THEN 'Non scoré : pas d''Expected, donc pas de surprise mesurable.' END,
    CASE WHEN EXISTS (SELECT 1 FROM catalog.series_cell_to_verify v WHERE v.series_id = s.series_id)
         THEN (SELECT count(*) FROM catalog.series_cell_to_verify v WHERE v.series_id = s.series_id)::text || ' cellule(s) « À vérifier » dans le catalogue.' END
  ], NULL)
  FROM catalog.series s
  JOIN catalog.series_supply sp USING (series_id)
  JOIN ref.supplier su ON su.supplier_id = sp.supplier_id
  JOIN catalog.series_revision_policy r USING (series_id)
  WHERE s.series_id = p_series_id
$$;
COMMENT ON FUNCTION agent.series_warnings(integer) IS 'Avertissements à rappeler avant d''utiliser une série : droits, accès, nature de la valeur, révisions, cellules à vérifier.';

CREATE VIEW agent.series AS
SELECT
  s.code, s.identifier, s.name, s.description, s.geo_zone,
  p.name AS producer, su.name AS supplier,
  s.nature, s.executability, sp.quote_type,
  s.unit_code, s.unit_label, s.market_transform, s.seasonal_adjustment,
  s.frequency, s.publication_mode, s.release_time, s.release_timezone, s.publication_lag_days,
  r.declared_stage, r.is_revised, r.archives_available,
  s.priority, s.status,
  ARRAY(SELECT regime_code FROM catalog.series_regime g WHERE g.series_id = s.series_id ORDER BY regime_code) AS regimes,
  su.licence_type, su.storage_allowed, su.redistribution_allowed, su.commercial_use_allowed, su.ai_use_allowed, su.cost,
  (SELECT count(*) FROM catalog.series_cell_to_verify v WHERE v.series_id = s.series_id) AS cells_to_verify,
  (SELECT count(*) FROM obs.vintage v WHERE v.series_id = s.series_id) AS vintage_count,
  (SELECT max(available_at) FROM obs.vintage v WHERE v.series_id = s.series_id) AS last_available_at,
  agent.series_warnings(s.series_id) AS warnings
FROM catalog.series s
JOIN ref.producer p USING (producer_id)
JOIN catalog.series_supply sp USING (series_id)
JOIN ref.supplier su ON su.supplier_id = sp.supplier_id
JOIN catalog.series_revision_policy r USING (series_id);
COMMENT ON VIEW agent.series IS 'Une ligne par série, colonnes utiles à un agent : identité, unité, calendrier, révisions, droits, données disponibles, avertissements.';

CREATE FUNCTION agent.resolve_series(p_ref text) RETURNS integer
LANGUAGE sql STABLE AS $$
  SELECT series_id FROM (
    SELECT s.series_id, 1 AS rank FROM catalog.series s WHERE upper(s.code) = upper(trim(p_ref))
    UNION ALL
    SELECT s.series_id, 2 FROM catalog.series s WHERE upper(s.identifier) = upper(trim(p_ref))
    UNION ALL
    SELECT c.series_id, 3 FROM catalog.series_official_code c WHERE lower(c.code) = lower(trim(p_ref))
  ) m
  ORDER BY rank
  LIMIT 1
$$;
COMMENT ON FUNCTION agent.resolve_series(text) IS 'Retrouve une série par code court (D-0001), identifiant (US-BLS-CPI-HEA-SA) ou code officiel (CPIAUCSL, CUSR0000SA0…).';

CREATE FUNCTION agent.search_tsquery(p_tsq tsquery, p_limit integer DEFAULT 20)
RETURNS TABLE (kind text, key text, title text, snippet text, rank real)
LANGUAGE sql STABLE AS $$
  WITH q AS (SELECT p_tsq AS tsq)
  SELECT * FROM (
    SELECT 'series'::text, s.code, s.identifier || ' — ' || s.name,
           ts_headline('public.fr_unaccent', coalesce(s.description, '') || ' ' || coalesce(s.remark, ''), q.tsq, 'MaxFragments=2,MaxWords=25'),
           ts_rank(s.search, q.tsq) * 2
    FROM catalog.series s, q WHERE s.search @@ q.tsq
    UNION ALL
    SELECT 'issue', i.issue_id, i.finding_nature,
           ts_headline('public.fr_unaccent', coalesce(i.problem, ''), q.tsq, 'MaxFragments=2,MaxWords=25'),
           ts_rank(i.search, q.tsq)
    FROM review.issue i, q WHERE i.search @@ q.tsq
    UNION ALL
    SELECT 'previous_conclusion', c.old_issue_id, coalesce(c.counterreview_decision, ''),
           ts_headline('public.fr_unaccent', coalesce(c.justification, ''), q.tsq, 'MaxFragments=2,MaxWords=25'),
           ts_rank(c.search, q.tsq)
    FROM review.previous_conclusion c, q WHERE c.search @@ q.tsq
    UNION ALL
    SELECT 'recommendation', r.reassessment_id, coalesce(r.title, r.old_id),
           ts_headline('public.fr_unaccent', coalesce(r.correction, '') || ' ' || coalesce(r.minimal_necessity, ''), q.tsq, 'MaxFragments=2,MaxWords=25'),
           ts_rank(r.search, q.tsq)
    FROM review.recommendation r, q WHERE r.search @@ q.tsq
    UNION ALL
    SELECT 'additional_data', a.proposal_id, a.name,
           ts_headline('public.fr_unaccent', coalesce(a.definition, '') || ' ' || coalesce(a.necessity, ''), q.tsq, 'MaxFragments=2,MaxWords=25'),
           ts_rank(a.search, q.tsq)
    FROM review.additional_data a, q WHERE a.search @@ q.tsq
    UNION ALL
    SELECT 'series_review', s.code, 'Revue de ' || s.identifier,
           ts_headline('public.fr_unaccent', coalesce(sr.representation_judgement, '') || ' ' || coalesce(sr.limitation, ''), q.tsq, 'MaxFragments=2,MaxWords=25'),
           ts_rank(sr.search, q.tsq)
    FROM review.series_review sr JOIN catalog.series s USING (series_id), q WHERE sr.search @@ q.tsq
    UNION ALL
    SELECT 'scientific_claim', s.code, 'Réaction de marché citée pour ' || s.identifier,
           ts_headline('public.fr_unaccent', coalesce(c.claim, '') || ' ' || coalesce(c.objection, ''), q.tsq, 'MaxFragments=2,MaxWords=25'),
           ts_rank(c.search, q.tsq)
    FROM review.scientific_claim c JOIN catalog.series s USING (series_id), q WHERE c.search @@ q.tsq
    UNION ALL
    SELECT 'note_paragraph', n.note_id || ':' || n.position, coalesce(n.section, n.style),
           ts_headline('public.fr_unaccent', n.text, q.tsq, 'MaxFragments=2,MaxWords=30'),
           ts_rank(n.search, q.tsq)
    FROM review.note_paragraph n, q WHERE n.search @@ q.tsq
    UNION ALL
    SELECT 'executive_summary', e.position::text, e.topic,
           ts_headline('public.fr_unaccent', e.conclusion, q.tsq, 'MaxFragments=2,MaxWords=25'),
           ts_rank(e.search, q.tsq)
    FROM review.executive_summary e, q WHERE e.search @@ q.tsq
  ) hits (kind, key, title, snippet, rank)
  ORDER BY rank DESC, kind, key
  LIMIT greatest(1, least(p_limit, 100))
$$;
COMMENT ON FUNCTION agent.search_tsquery(tsquery, integer) IS 'Recherche plein texte à partir d''une tsquery déjà construite. Utiliser agent.search.';

CREATE FUNCTION agent.search(p_query text, p_limit integer DEFAULT 20)
RETURNS TABLE (kind text, key text, title text, snippet text, rank real, match_mode text)
LANGUAGE plpgsql STABLE AS $$
DECLARE
  strict_q tsquery := websearch_to_tsquery('public.fr_unaccent', p_query);
  loose_q tsquery;
BEGIN
  RETURN QUERY SELECT s.*, 'all_terms'::text FROM agent.search_tsquery(strict_q, p_limit) s;
  IF NOT FOUND AND strict_q::text LIKE '%&%' THEN
    loose_q := replace(strict_q::text, '&', '|')::tsquery;
    RETURN QUERY SELECT s.*, 'any_term'::text FROM agent.search_tsquery(loose_q, p_limit) s;
  END IF;
END $$;
COMMENT ON FUNCTION agent.search(text, integer) IS 'Recherche plein texte (français, accents ignorés, syntaxe web : "mots exacts", OR, -exclu) dans le catalogue, la revue et la note. Cherche d''abord tous les termes, puis n''importe lequel si rien ne correspond (match_mode). Ouvrir ensuite un résultat avec agent.describe_series ou agent.review_item.';

CREATE FUNCTION agent.describe_series(p_ref text) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
  sid integer := agent.resolve_series(p_ref);
  result jsonb;
BEGIN
  IF sid IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found', 'query', p_ref,
      'warnings', jsonb_build_array('Série inconnue. Utiliser agent.search ou la vue agent.series.'));
  END IF;
  SELECT jsonb_build_object(
    'status', 'ok',
    'series', to_jsonb(a) - 'warnings',
    'warnings', to_jsonb(a.warnings),
    'catalog', jsonb_build_object(
      'description', s.description, 'sector_scope', s.sector_scope,
      'tradable_instrument', s.tradable_instrument, 'date_rule', s.date_rule,
      'release_time_text', s.release_time_text, 'history_start', s.history_start_text,
      'measurement_mode', s.measurement_mode, 'published_error_margin', s.published_error_margin,
      'why_it_matters', s.why_it_matters, 'documented_market_reaction', s.documented_market_reaction,
      'argument_source', s.argument_source, 'remark', s.remark,
      'control_framework', coalesce(s.control_framework_override, p.control_framework)),
    'revision_policy', to_jsonb(r) - 'series_id',
    'supply', (to_jsonb(sp) - 'series_id' - 'supplier_id') || jsonb_build_object('supplier', to_jsonb(su) - 'supplier_id' - 'source_row'),
    'producer', to_jsonb(p) - 'producer_id' - 'source_row',
    'official_codes', coalesce((SELECT jsonb_agg(jsonb_build_object('namespace', namespace, 'code', code, 'note', note) ORDER BY namespace)
                                FROM catalog.series_official_code WHERE series_id = sid), '[]'),
    'links', coalesce((SELECT jsonb_agg(jsonb_build_object('kind', kind, 'url', url, 'label', label) ORDER BY kind, position)
                       FROM catalog.series_link WHERE series_id = sid), '[]'),
    'relations', coalesce((SELECT jsonb_agg(jsonb_build_object('code', related_code, 'kind', kind, 'in_catalog', related_series_id IS NOT NULL))
                           FROM catalog.series_relation WHERE series_id = sid), '[]'),
    'cells_to_verify', coalesce((SELECT jsonb_agg(jsonb_build_object('column', column_label, 'cell', column_letter || s.source_row, 'text', original_text) ORDER BY column_letter)
                                 FROM catalog.series_cell_to_verify WHERE series_id = sid), '[]'),
    'review', jsonb_build_object(
      'series_review', (SELECT to_jsonb(x) - 'series_id' - 'search' FROM review.series_review x WHERE x.series_id = sid),
      'scientific_claim', (SELECT to_jsonb(x) - 'series_id' - 'search' FROM review.scientific_claim x WHERE x.series_id = sid),
      'supplier_id_review', (SELECT to_jsonb(x) - 'series_id' FROM review.supplier_id_review x WHERE x.series_id = sid),
      'note_feedback', (SELECT jsonb_agg(x.comment) FROM review.note_series_feedback x WHERE x.series_id = sid),
      'issues', coalesce((SELECT jsonb_agg(DISTINCT c.owner_id) FROM review.cell_ref c WHERE c.series_id = sid AND c.owner_kind = 'issue'), '[]'),
      'previous_conclusions', coalesce((SELECT jsonb_agg(DISTINCT c.owner_id) FROM review.cell_ref c WHERE c.series_id = sid AND c.owner_kind = 'previous_conclusion'), '[]')),
    'outlooks', coalesce((SELECT jsonb_agg(jsonb_build_object('outlook', outlook_code, 'role', role)) FROM quant.outlook_series WHERE series_id = sid), '[]')
  )
  INTO result
  FROM catalog.series s
  JOIN agent.series a ON a.code = s.code
  JOIN ref.producer p USING (producer_id)
  JOIN catalog.series_revision_policy r USING (series_id)
  JOIN catalog.series_supply sp USING (series_id)
  JOIN ref.supplier su ON su.supplier_id = sp.supplier_id
  WHERE s.series_id = sid;
  RETURN result;
END $$;
COMMENT ON FUNCTION agent.describe_series(text) IS 'Fiche complète d''une série en JSON : catalogue, révisions, fournisseur et droits, codes, liens, relations, cellules à vérifier, constats de revue, résultats liés.';

CREATE FUNCTION agent.get_observations(
  p_ref text,
  p_as_of timestamptz DEFAULT now(),
  p_start date DEFAULT NULL,
  p_end date DEFAULT NULL,
  p_limit integer DEFAULT 500
) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
  sid integer := agent.resolve_series(p_ref);
  rows jsonb;
  total integer;
  lim integer := greatest(1, least(coalesce(p_limit, 500), 5000));
BEGIN
  IF sid IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found', 'query', p_ref, 'warnings', jsonb_build_array('Série inconnue.'));
  END IF;
  WITH pit AS (
    SELECT * FROM obs.observations_as_of(sid, p_as_of) o
    WHERE (p_start IS NULL OR o.period_start >= p_start)
      AND (p_end IS NULL OR o.period_start <= p_end)
  )
  SELECT count(*), (
    SELECT jsonb_agg(to_jsonb(x) ORDER BY x.period_start DESC, x.observed_at DESC)
    FROM (SELECT * FROM pit ORDER BY period_start DESC, observed_at DESC NULLS LAST LIMIT lim) x)
  INTO total, rows
  FROM pit;
  RETURN jsonb_build_object(
    'status', CASE WHEN total = 0 THEN 'no_data' ELSE 'ok' END,
    'series', (SELECT code || ' ' || identifier FROM catalog.series WHERE series_id = sid),
    'as_of', p_as_of,
    'rule', 'Pour chaque période, dernier vintage disponible avant ou à as_of.',
    'total_rows', total,
    'returned_rows', least(total, lim),
    'truncated', total > lim,
    'warnings', to_jsonb(agent.series_warnings(sid)) ||
      CASE WHEN total = 0 THEN jsonb_build_array('Aucune valeur connue à cette date : s''abstenir plutôt qu''estimer.') ELSE '[]'::jsonb END,
    'rows', coalesce(rows, '[]'));
END $$;
COMMENT ON FUNCTION agent.get_observations(text, timestamptz, date, date, integer) IS 'Valeurs point-in-time d''une série (les plus récentes d''abord), avec unité, quote_type, vintage et avertissements. status = no_data si rien n''était connu à as_of.';

CREATE FUNCTION agent.get_revisions(p_ref text, p_period date) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
  sid integer := agent.resolve_series(p_ref);
  rows jsonb;
BEGIN
  IF sid IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found', 'query', p_ref);
  END IF;
  SELECT jsonb_agg(jsonb_build_object(
           'available_at', v.available_at, 'release_stage', v.release_stage, 'publication_type', v.publication_type,
           'is_reconstructed', v.is_reconstructed, 'value', o.value, 'unit_code', o.unit_code,
           'missing_reason', o.missing_reason, 'vintage_id', v.vintage_id) ORDER BY v.available_at)
  INTO rows
  FROM obs.observation o JOIN obs.vintage v USING (vintage_id)
  WHERE o.series_id = sid AND o.period_start = p_period;
  RETURN jsonb_build_object('status', CASE WHEN rows IS NULL THEN 'no_data' ELSE 'ok' END,
    'period_start', p_period, 'vintages', coalesce(rows, '[]'));
END $$;
COMMENT ON FUNCTION agent.get_revisions(text, date) IS 'Toutes les publications successives d''une même période (première estimation, révisions, republications).';

CREATE FUNCTION agent.get_surprises(p_ref text, p_start date DEFAULT NULL, p_end date DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
  sid integer := agent.resolve_series(p_ref);
  rows jsonb;
BEGIN
  IF sid IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found', 'query', p_ref);
  END IF;
  SELECT jsonb_agg(to_jsonb(x) - 'series_id' ORDER BY x.period_start DESC) INTO rows
  FROM obs.v_surprise x
  WHERE x.series_id = sid
    AND (p_start IS NULL OR x.period_start >= p_start)
    AND (p_end IS NULL OR x.period_start <= p_end);
  RETURN jsonb_build_object(
    'status', CASE WHEN rows IS NULL THEN 'no_data' ELSE 'ok' END,
    'definition', 'S = A − C⁻ : première publication moins dernier consensus relevé avant la publication. Ce n''est pas l''innovation u = A − E[A | F⁻].',
    'warnings', jsonb_build_array('Vérifier que unit_code = consensus_unit_code et que transform correspond au chiffre publié.'),
    'rows', coalesce(rows, '[]'));
END $$;
COMMENT ON FUNCTION agent.get_surprises(text, date, date) IS 'Surprises par rapport au consensus pré-annonce pour une série.';

CREATE FUNCTION agent.review_item(p_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
  k text := upper(trim(p_id));
  item jsonb;
  kind text;
BEGIN
  IF k ~ '^F[0-9]{3}$' THEN
    kind := 'issue';
    SELECT to_jsonb(x) - 'search' INTO item FROM review.issue x WHERE issue_id = k;
  ELSIF k ~ '^Q[0-9]{3}$' THEN
    kind := 'previous_conclusion';
    SELECT to_jsonb(x) - 'search' INTO item FROM review.previous_conclusion x WHERE old_issue_id = k;
  ELSIF k ~ '^RR[0-9]{3}$' THEN
    kind := 'recommendation';
    SELECT to_jsonb(x) - 'search' INTO item FROM review.recommendation x WHERE reassessment_id = k;
  ELSIF k ~ '^AD[0-9]{2}$' THEN
    kind := 'additional_data';
    SELECT (to_jsonb(x) - 'search') || jsonb_build_object('internal_evidence', (SELECT to_jsonb(e) FROM review.internal_evidence e WHERE e.proposal_id = k))
    INTO item FROM review.additional_data x WHERE proposal_id = k;
  ELSIF k ~ '^SYST-' THEN
    kind := 'internal_evidence';
    SELECT to_jsonb(x) INTO item FROM review.internal_evidence x WHERE proposal_id = k;
  ELSIF k ~ '^V[0-9]{2}$' THEN
    kind := 'validation_protocol';
    SELECT jsonb_build_object(
      'validation_protocol', (SELECT to_jsonb(x) FROM review.validation_protocol x WHERE protocol_id = k),
      'previous_framework', (SELECT to_jsonb(x) FROM review.previous_framework x WHERE criterion_id = k)) INTO item;
    IF item = '{"previous_framework": null, "validation_protocol": null}'::jsonb THEN item := NULL; END IF;
  ELSE
    SELECT to_jsonb(x) INTO item FROM review.source_document x WHERE upper(doc_code) = k;
    kind := 'source_document';
  END IF;
  IF item IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found', 'query', p_id,
      'warnings', jsonb_build_array('Identifiants reconnus : F001, Q001, RR001, AD01, SYST-…, V01, codes de preuve (SRC01…).'));
  END IF;
  RETURN jsonb_build_object('status', 'ok', 'kind', kind, 'item', item,
    'cell_refs', coalesce((SELECT jsonb_agg(jsonb_build_object('sheet', sheet, 'cell', cell,
                    'series', (SELECT code FROM catalog.series s WHERE s.series_id = c.series_id)))
                  FROM review.cell_ref c WHERE c.owner_id = k), '[]'));
END $$;
COMMENT ON FUNCTION agent.review_item(text) IS 'Ouvre un élément de revue par son identifiant : constat F…, ancienne critique Q…, recommandation RR…, donnée supplémentaire AD…, protocole V…, preuve SRC01….';

CREATE FUNCTION agent.overview() RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
    'status', 'ok',
    'purpose', 'Catalogue et revue quantitative des 22 séries du Rate Strategist (taux, inflation, activité, politique monétaire), avec stockage point-in-time des valeurs.',
    'how_to_use', jsonb_build_array(
      'Chercher : agent.search(''texte'') ; lister : vue agent.series.',
      'Ouvrir une série : agent.describe_series(''D-0001'' | ''US-BLS-CPI-HEA-SA'' | ''CPIAUCSL'').',
      'Valeurs : agent.get_observations(série, as_of) — toujours point-in-time ; agent.get_revisions(série, période).',
      'Revue : agent.review_item(''F001'' | ''Q006'' | ''RR001'' | ''AD01'' | ''V01'').',
      'Structure : vue agent.schema_guide.',
      'Si status <> ok ou si une valeur manque, s''abstenir et le dire.'),
    'series_count', (SELECT count(*) FROM catalog.series),
    'series_by_zone', (SELECT jsonb_object_agg(geo_zone, n) FROM (SELECT geo_zone, count(*) n FROM catalog.series GROUP BY 1) x),
    'series_by_regime', (SELECT jsonb_object_agg(regime_code, n) FROM (SELECT regime_code, count(*) n FROM catalog.series_regime GROUP BY 1) x),
    'series_by_priority', (SELECT jsonb_object_agg(priority, n) FROM (SELECT priority, count(*) n FROM catalog.series GROUP BY 1) x),
    'series_with_values', (SELECT count(DISTINCT series_id) FROM obs.vintage),
    'observations', (SELECT count(*) FROM obs.observation),
    'cells_to_verify', (SELECT count(*) FROM catalog.series_cell_to_verify),
    'review', jsonb_build_object(
      'issues', (SELECT count(*) FROM review.issue),
      'certain_errors', (SELECT jsonb_agg(issue_id ORDER BY issue_id) FROM review.issue WHERE is_certain_error),
      'previous_conclusions', (SELECT count(*) FROM review.previous_conclusion),
      'recommendations', (SELECT count(*) FROM review.recommendation),
      'additional_data', (SELECT count(*) FROM review.additional_data),
      'open_questions', (SELECT jsonb_agg(question ORDER BY position) FROM review.open_question)),
    'outlooks', (SELECT jsonb_agg(jsonb_build_object('code', o.outlook_code, 'label', o.label, 'status', o.status,
                   'series', (SELECT jsonb_agg(s.code ORDER BY s.code) FROM quant.outlook_series os JOIN catalog.series s USING (series_id) WHERE os.outlook_code = o.outlook_code))
                 ORDER BY o.outlook_code) FROM quant.outlook o),
    'executive_summary', (SELECT jsonb_agg(jsonb_build_object('topic', topic, 'conclusion', conclusion) ORDER BY position) FROM review.executive_summary)
  )
$$;
COMMENT ON FUNCTION agent.overview() IS 'Point de départ d''un agent : contenu de la base, mode d''emploi des fonctions, volumes, erreurs certaines, questions ouvertes, résultats envisagés.';

CREATE VIEW agent.schema_guide AS
SELECT c.table_schema AS schema_name, c.table_name, obj_description(format('%I.%I', c.table_schema, c.table_name)::regclass) AS table_comment,
       c.column_name, c.data_type, c.udt_name,
       col_description(format('%I.%I', c.table_schema, c.table_name)::regclass, c.ordinal_position) AS column_comment
FROM information_schema.columns c
WHERE c.table_schema IN ('ref', 'catalog', 'obs', 'quant', 'review', 'agent')
ORDER BY c.table_schema, c.table_name, c.ordinal_position;
COMMENT ON VIEW agent.schema_guide IS 'Tables, colonnes et commentaires de la base : permet à un agent de découvrir la structure.';

-- Rôle en lecture seule.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'macro_agent_ro') THEN
    CREATE ROLE macro_agent_ro NOLOGIN;
  END IF;
END $$;
COMMENT ON ROLE macro_agent_ro IS 'Lecture seule pour les agents. Le login est créé par « python3 -m db agent-user ».';

GRANT USAGE ON SCHEMA ref, catalog, obs, quant, review, agent TO macro_agent_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA ref, catalog, obs, quant, review, agent TO macro_agent_ro;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA obs, agent TO macro_agent_ro;
ALTER DEFAULT PRIVILEGES IN SCHEMA ref, catalog, obs, quant, review, agent GRANT SELECT ON TABLES TO macro_agent_ro;
ALTER ROLE macro_agent_ro SET default_transaction_read_only = on;
ALTER ROLE macro_agent_ro SET statement_timeout = '5s';
ALTER ROLE macro_agent_ro SET search_path = agent, public;
