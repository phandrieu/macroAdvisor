-- 0015 : date imposée pendant un test du Strategist.
--
-- Chaque agent testé a son propre login, membre de macro_exam_agent : aucun accès aux tables, seulement les
-- fonctions exam.get_* et exam.compare_releases, qui lisent la date de son login et refusent toute date ultérieure.
-- Un autre login, membre de macro_exam_controller, pose cette date. Aucun login n'est créé ici.

-- Une date par login, posée par le contrôleur.
CREATE SCHEMA exam;
COMMENT ON SCHEMA exam IS 'Lecture à une date imposée, pour tester un agent sans lui montrer le futur.';
CREATE TABLE exam.clock (login name PRIMARY KEY, as_of timestamptz NOT NULL, loaded_as_of timestamptz NOT NULL DEFAULT 'infinity');
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'macro_exam_agent') THEN CREATE ROLE macro_exam_agent NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'macro_exam_controller') THEN CREATE ROLE macro_exam_controller NOLOGIN; END IF;
END $$;

CREATE FUNCTION exam.set_clock(p_login name, p_as_of timestamptz, p_loaded timestamptz DEFAULT 'infinity') RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT pg_has_role(p_login, 'macro_exam_agent', 'MEMBER') OR p_as_of > clock_timestamp() THEN
    RAISE EXCEPTION 'refus : login de test inconnu ou date dans le futur'; END IF;
  INSERT INTO exam.clock VALUES (p_login, p_as_of, p_loaded)
  ON CONFLICT (login) DO UPDATE SET as_of = excluded.as_of, loaded_as_of = excluded.loaded_as_of;
END $$;
CREATE FUNCTION exam.context(p_ref text, p_as_of timestamptz, OUT sid integer, OUT as_of timestamptz, OUT loaded timestamptz)
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  SELECT c.as_of, c.loaded_as_of INTO as_of, loaded FROM exam.clock c WHERE c.login = session_user;
  IF as_of IS NULL THEN RAISE EXCEPTION 'refus : aucune date posée pour ce login'; END IF;
  IF p_as_of > as_of THEN RAISE EXCEPTION 'refus : date postérieure à celle de l''agent'; END IF;
  as_of := coalesce(p_as_of, as_of);
  SELECT s.series_id INTO sid FROM catalog.series s JOIN obs.release_rule USING (series_id) WHERE p_ref IN (s.code, s.identifier);
  IF sid IS NULL THEN RAISE EXCEPTION 'refus : série inconnue ou pas prête pour un test'; END IF;
  PERFORM obs.check_readable(sid, as_of, loaded);
END $$;

CREATE FUNCTION exam.get_date() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d timestamptz; l timestamptz;
BEGIN
  SELECT c.as_of, least(c.loaded_as_of, clock_timestamp()) INTO d, l FROM exam.clock c WHERE c.login = session_user;
  IF d IS NULL THEN RAISE EXCEPTION 'refus : aucune date posée pour ce login'; END IF;
  RETURN jsonb_build_object('status', 'ok', 'agent_date', d, 'database_state_of', l);
END $$;
CREATE FUNCTION exam.list_series() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT jsonb_build_object('status', 'ok', 'series', coalesce(jsonb_agg(jsonb_build_object('code', s.code, 'identifier', s.identifier, 'name', s.name,
    'unit', s.unit_code, 'seasonal_adjustment', s.seasonal_adjustment, 'frequency', s.frequency, 'estimates_numbered', rr.numbered) ORDER BY s.code), '[]'))
  FROM catalog.series s JOIN obs.release_rule rr USING (series_id) $$;

-- Une ligne de réponse : chaque chiffre porte son unité, sa source, son jour de publication et son stade.
CREATE FUNCTION exam.line(v obs.version_line) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_build_object('month', v.period_start, 'value', v.value, 'unit', v.unit_code, 'quote_type', v.quote_type, 'source', v.source,
    'rebuilt', v.rebuilt, 'published_on', v.published_on, 'date_precision', v.date_precision, 'visible_from', v.available_at, 'estimate', v.estimate, 'yearly_revision', v.yearly_revision, 'missing_reason', v.missing_reason) $$;
CREATE FUNCTION exam.answer(p_as_of timestamptz, p_reading text, p_rows jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_build_object('status', CASE WHEN p_rows IS NULL THEN 'no_data' ELSE 'ok' END, 'reading', p_reading, 'as_of', p_as_of, 'rows', coalesce(p_rows, '[]')) $$;

CREATE FUNCTION exam.get_observations(p_ref text, p_as_of timestamptz DEFAULT NULL, p_start date DEFAULT NULL, p_end date DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT exam.answer(c.as_of, 'connu à la date', (SELECT jsonb_agg(exam.line(x) ORDER BY x.period_start DESC) FROM
    (SELECT DISTINCT ON (y.period_start) y.* FROM obs.versions(c.sid, c.loaded) y WHERE y.available_at <= c.as_of
       AND y.period_start >= coalesce(p_start, '-infinity') AND y.period_start <= coalesce(p_end, 'infinity')
     ORDER BY y.period_start, y.available_at DESC) x)) FROM exam.context(p_ref, p_as_of) c $$;
CREATE FUNCTION exam.get_revisions(p_ref text, p_month date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT exam.answer(c.as_of, 'historique d''un mois', (SELECT jsonb_agg(exam.line(v) ORDER BY v.available_at)
      FROM obs.versions(c.sid, c.loaded) v WHERE v.period_start = p_month AND v.available_at <= c.as_of))
    || jsonb_build_object('month', p_month, 'producer_revisions', (SELECT count(*) FROM obs.versions(c.sid, c.loaded) v
      WHERE v.period_start = p_month AND v.available_at <= c.as_of AND v.changed)) FROM exam.context(p_ref, NULL) c $$;
CREATE FUNCTION exam.get_change(p_ref text, p_lag integer DEFAULT 1, p_month date DEFAULT NULL, p_as_of timestamptz DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT obs.change(c.sid, c.as_of, c.loaded, p_lag, p_month, NULL) || jsonb_build_object('as_of', c.as_of, 'reading', 'variation dans la dernière publication connue') FROM exam.context(p_ref, p_as_of) c $$;
CREATE FUNCTION exam.get_change_at_estimate(p_ref text, p_month date, p_estimate integer DEFAULT 1, p_lag integer DEFAULT 1) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT obs.change(c.sid, c.as_of, c.loaded, p_lag, p_month, coalesce(p_estimate, 1)) || jsonb_build_object('as_of', c.as_of, 'reading', 'variation annoncée à l''estimation ' || coalesce(p_estimate, 1)) FROM exam.context(p_ref, NULL) c $$;
CREATE FUNCTION exam.get_level_at_estimate(p_ref text, p_estimate integer) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE WHEN NOT (SELECT rr.numbered FROM obs.release_rule rr WHERE rr.series_id = c.sid) OR p_estimate IS NULL OR p_estimate NOT BETWEEN 1 AND 3
    THEN jsonb_build_object('status', 'no_result', 'reason', 'seulement les estimations 1 à 3 d''une série numérotée') ELSE
    exam.answer(c.as_of, 'même stade : estimation ' || p_estimate || '. Ne jamais soustraire deux de ces niveaux', (SELECT jsonb_agg(exam.line(x) ORDER BY x.period_start DESC) FROM
      (SELECT DISTINCT ON (v.period_start) v.* FROM obs.versions(c.sid, c.loaded) v
       WHERE v.available_at <= c.as_of AND v.estimate = (ARRAY['1st','2nd','3rd'])[p_estimate] ORDER BY v.period_start, v.available_at) x)) END
  FROM exam.context(p_ref, NULL) c $$;
CREATE FUNCTION exam.get_level_after_delay(p_ref text, p_days integer) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE WHEN p_days IS NULL OR p_days < 0 THEN jsonb_build_object('status', 'no_result', 'reason', 'le délai doit être d''au moins zéro jour') ELSE
    exam.answer(c.as_of, 'même délai : ' || p_days || ' jours après la fin de chaque mois. Ne jamais soustraire deux de ces niveaux', (SELECT jsonb_agg(exam.line(x) ORDER BY x.period_start DESC) FROM
      (SELECT DISTINCT ON (v.period_start) v.* FROM obs.versions(c.sid, c.loaded) v JOIN obs.release r USING (release_id)
         CROSS JOIN LATERAL (SELECT (v.period_end + 1 + p_days)::timestamp AT TIME ZONE r.time_zone AS ends) d
       WHERE d.ends <= c.as_of AND v.available_at <= d.ends ORDER BY v.period_start, v.available_at DESC) x)) END
  FROM exam.context(p_ref, NULL) c $$;
CREATE FUNCTION exam.compare_releases(p_ref text, p_older timestamptz, p_newer timestamptz DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE WHEN p_older IS NULL OR p_older > n.as_of THEN jsonb_build_object('status', 'no_result', 'reason', 'la date la plus ancienne vient d''abord') ELSE
    jsonb_build_object('status', 'ok', 'reading', 'ce qui a changé entre deux dates', 'older', o.as_of, 'newer', n.as_of, 'rows', coalesce((
    SELECT jsonb_agg(jsonb_build_object('month', b.period_start, 'older', a.value, 'newer', b.value, 'unit', b.unit_code, 'source', b.source, 'rebuilt', b.rebuilt,
        'published_on', b.published_on, 'date_precision', b.date_precision, 'visible_from', b.available_at, 'what', CASE WHEN a.period_start IS NULL THEN 'new' WHEN a.unit_code <> b.unit_code THEN 'different units' ELSE 'revised' END,
        'revision', CASE WHEN a.unit_code = b.unit_code THEN b.value - a.value END, 'yearly_revision', b.yearly_revision) ORDER BY b.period_start DESC)
    FROM (SELECT DISTINCT ON (v.period_start) v.* FROM obs.versions(n.sid, n.loaded) v WHERE v.available_at <= n.as_of ORDER BY v.period_start, v.available_at DESC) b
    LEFT JOIN (SELECT DISTINCT ON (v.period_start) v.* FROM obs.versions(o.sid, o.loaded) v WHERE v.available_at <= o.as_of ORDER BY v.period_start, v.available_at DESC) a USING (period_start)
    WHERE a.period_start IS NULL OR (a.value, a.unit_code) IS DISTINCT FROM (b.value, b.unit_code)), '[]')) END
  FROM exam.context(p_ref, p_newer) n, exam.context(p_ref, p_older) o $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA exam FROM PUBLIC;
GRANT USAGE ON SCHEMA exam TO macro_exam_agent, macro_exam_controller;
GRANT EXECUTE ON FUNCTION exam.get_observations(text,timestamptz,date,date), exam.get_revisions(text,date),
  exam.get_change(text,integer,date,timestamptz), exam.get_change_at_estimate(text,date,integer,integer),
  exam.get_level_at_estimate(text,integer), exam.get_level_after_delay(text,integer),
  exam.compare_releases(text,timestamptz,timestamptz), exam.get_date(), exam.list_series() TO macro_exam_agent;
GRANT EXECUTE ON FUNCTION exam.set_clock(name,timestamptz,timestamptz) TO macro_exam_controller;

-- Descriptions
COMMENT ON ROLE macro_exam_agent IS 'Agent testé : lit seulement par les fonctions exam.*, à la date imposée.';
COMMENT ON ROLE macro_exam_controller IS 'Pose la date des agents testés.';
COMMENT ON TABLE exam.clock IS 'Date imposée à chaque login de test.';
COMMENT ON COLUMN exam.clock.login IS 'Login de l''agent testé.';
COMMENT ON COLUMN exam.clock.as_of IS 'Date de l''agent : rien de publié après n''est lisible.';
COMMENT ON COLUMN exam.clock.loaded_as_of IS 'État de notre base à relire (nos erreurs comprises).';
COMMENT ON FUNCTION exam.set_clock(name,timestamptz,timestamptz) IS 'Place un login de test à une date (réservé au contrôleur).';
COMMENT ON FUNCTION exam.context(text,timestamptz) IS 'Date du login et série demandée ; refuse une date ultérieure ou une série illisible.';
COMMENT ON FUNCTION exam.get_date() IS 'Date de l''agent et état de la base qu''il lit.';
COMMENT ON FUNCTION exam.list_series() IS 'Séries lisibles pendant un test.';
COMMENT ON FUNCTION exam.line(obs.version_line) IS 'Met en forme une valeur avec son unité, sa source, son jour de publication et son stade.';
COMMENT ON FUNCTION exam.answer(timestamptz,text,jsonb) IS 'Met en forme une réponse : statut, lecture, date, lignes.';
COMMENT ON FUNCTION exam.get_observations(text,timestamptz,date,date) IS 'Dernière version connue de chaque mois à la date de l''agent.';
COMMENT ON FUNCTION exam.get_revisions(text,date) IS 'Toutes les versions d''un mois connues à la date de l''agent.';
COMMENT ON FUNCTION exam.get_change(text,integer,date,timestamptz) IS 'Variation dans la dernière publication connue.';
COMMENT ON FUNCTION exam.get_change_at_estimate(text,date,integer,integer) IS 'Variation telle qu''annoncée à la 1re, 2e ou 3e estimation.';
COMMENT ON FUNCTION exam.get_level_at_estimate(text,integer) IS 'Niveaux au même stade d''estimation. Ne jamais les soustraire.';
COMMENT ON FUNCTION exam.get_level_after_delay(text,integer) IS 'Niveaux connus après le même délai. Ne jamais les soustraire.';
COMMENT ON FUNCTION exam.compare_releases(text,timestamptz,timestamptz) IS 'Mois nouveaux et révisés entre deux dates.';
