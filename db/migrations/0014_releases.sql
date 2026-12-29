-- 0014 : publications complètes (voir docs/vintages-et-revisions.md et docs/database/point-in-time.md).
--
-- Une « publication » (obs.release) est ce qu'un producteur publie en une fois pour un groupe de séries :
-- tous les mois, même inchangés. Les valeurs restent dans obs.vintage et obs.observation.
--
-- Sans effet tant qu'aucune série n'a de règle dans obs.release_rule : les séries existantes gardent leur
-- fonctionnement. Une fois sa règle posée, une série n'est plus lue que dans ses publications vérifiées.

CREATE TABLE obs.release_rule (
  series_id     integer PRIMARY KEY REFERENCES catalog.series,
  release_group text NOT NULL,
  numbered      boolean NOT NULL DEFAULT false,      -- 1re / 2e / 3e estimation : emploi seulement
  history_start date NOT NULL CHECK (extract(day FROM history_start) = 1)
);
CREATE TABLE obs.approved_gap (                      -- mois jamais publiés, approuvés par une personne
  series_id    integer NOT NULL REFERENCES catalog.series,
  period_start date NOT NULL,
  reason       text NOT NULL CHECK (btrim(reason) <> ''),
  PRIMARY KEY (series_id, period_start)
);
CREATE TABLE obs.release (
  release_id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  root_id         bigint REFERENCES obs.release,     -- première copie de cette publication (NULL = elle-même)
  replaces_id     bigint UNIQUE REFERENCES obs.release, -- copie erronée que celle-ci répare
  release_group   text NOT NULL,
  published_on    date NOT NULL,                     -- jour de publication, donné à part de l'heure
  available_at    timestamptz NOT NULL,              -- quand elle est devenue publique
  date_precision  text NOT NULL CHECK (date_precision IN ('official_time','first_seen','day_only')),
  kind            text NOT NULL CHECK (kind IN ('baseline','regular','interim')),
  yearly_revision boolean NOT NULL DEFAULT false,
  loaded_at       timestamptz NOT NULL DEFAULT clock_timestamp(),
  verified_at     timestamptz,                       -- invisible tant qu'elle n'est pas vérifiée
  repair_reason   text,
  time_zone       text NOT NULL CHECK (time_zone = 'UTC' OR time_zone ~ '^[A-Z][A-Za-z_]+/[A-Za-z_/]+$'), -- 'UTC+2' veut dire l'inverse dans PostgreSQL
  is_rebuilt      boolean NOT NULL DEFAULT false,    -- historique chargé après coup
  cancelled_at    timestamptz,                       -- jamais parue, ou mal datée
  cancel_reason   text,
  never_existed   boolean,                           -- annulée : true = rien à recharger, false = à recharger
  refiles_id      bigint UNIQUE REFERENCES obs.release, -- publication annulée que celle-ci recharge
  CHECK (date_precision <> 'day_only' OR is_rebuilt),    -- une collecte en direct connaît toujours l'heure
  CHECK (date_precision <> 'first_seen' OR NOT is_rebuilt),
  CHECK ((cancelled_at IS NULL) = (cancel_reason IS NULL) AND (cancelled_at IS NULL) = (never_existed IS NULL)),
  CHECK ((replaces_id IS NULL) = (repair_reason IS NULL)),
  CHECK (NOT (kind = 'baseline' AND yearly_revision))
);
CREATE UNIQUE INDEX release_once ON obs.release (release_group, available_at) WHERE replaces_id IS NULL AND cancelled_at IS NULL;

ALTER TABLE obs.vintage ADD COLUMN release_id bigint REFERENCES obs.release;
ALTER TABLE obs.vintage DROP CONSTRAINT vintage_series_id_available_at_release_stage_publication_ty_key;
ALTER TABLE obs.vintage ADD CONSTRAINT vintage_once
  UNIQUE NULLS NOT DISTINCT (series_id, available_at, release_stage, publication_type, release_id);

-- Rien n'est réécrit ni effacé. Seules la vérification et l'annulation se posent, une fois chacune.
CREATE FUNCTION obs.block_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'release' AND TG_OP = 'UPDATE' THEN
    IF OLD.verified_at IS NULL AND NEW.verified_at IS NOT NULL
       AND to_jsonb(OLD) - 'verified_at' = to_jsonb(NEW) - 'verified_at' THEN RETURN NEW; END IF;
    IF OLD.cancelled_at IS NULL AND NEW.cancelled_at IS NOT NULL
       AND to_jsonb(OLD) - 'cancelled_at' - 'cancel_reason' - 'never_existed' = to_jsonb(NEW) - 'cancelled_at' - 'cancel_reason' - 'never_existed' THEN RETURN NEW; END IF;
    IF OLD.never_existed = false AND NEW.never_existed AND to_jsonb(OLD) - 'never_existed' = to_jsonb(NEW) - 'never_existed' THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION 'les versions stockées ne sont jamais modifiées ni supprimées (%.%)', TG_TABLE_SCHEMA, TG_TABLE_NAME;
END $$;
CREATE TRIGGER no_change BEFORE UPDATE OR DELETE ON obs.release     FOR EACH ROW EXECUTE FUNCTION obs.block_change();
CREATE TRIGGER no_change BEFORE UPDATE OR DELETE ON obs.vintage     FOR EACH ROW EXECUTE FUNCTION obs.block_change();
CREATE TRIGGER no_change BEFORE UPDATE OR DELETE ON obs.observation FOR EACH ROW EXECUTE FUNCTION obs.block_change();
CREATE TRIGGER no_change BEFORE DELETE OR UPDATE OF content, sha256, supplier_id ON obs.raw_payload FOR EACH ROW EXECUTE FUNCTION obs.block_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON obs.release     FOR EACH STATEMENT EXECUTE FUNCTION obs.block_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON obs.vintage     FOR EACH STATEMENT EXECUTE FUNCTION obs.block_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON obs.observation FOR EACH STATEMENT EXECUTE FUNCTION obs.block_change();

-- La règle d'un groupe chargé est figée. Une nouvelle série peut le rejoindre, mais reste illisible
-- tant que toutes les publications du groupe n'ont pas été réparées avec elle (obs.unreadable_reason).
CREATE FUNCTION obs.freeze_rule() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM obs.release r WHERE r.release_group = OLD.release_group) THEN
    RAISE EXCEPTION 'refus : la règle d''un groupe est figée dès qu''une publication est chargée'; END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER frozen BEFORE UPDATE OR DELETE ON obs.release_rule FOR EACH ROW EXECUTE FUNCTION obs.freeze_rule();

-- Une seule entrée : rien ne s'ajoute à une publication vérifiée, et une série à règle n'entre que par publication.
CREATE FUNCTION obs.check_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE rid bigint;
BEGIN
  IF TG_TABLE_NAME = 'vintage' THEN
    rid := NEW.release_id;
    IF rid IS NULL AND EXISTS (SELECT 1 FROM obs.release_rule WHERE series_id = NEW.series_id) THEN
      RAISE EXCEPTION 'refus : cette série ne se charge que par publications complètes'; END IF;
  ELSE SELECT v.release_id INTO rid FROM obs.vintage v WHERE v.vintage_id = NEW.vintage_id; END IF;
  IF EXISTS (SELECT 1 FROM obs.release WHERE release_id = rid AND verified_at IS NOT NULL) THEN
    RAISE EXCEPTION 'refus : on n''ajoute rien à une publication vérifiée'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER one_way_in BEFORE INSERT ON obs.vintage     FOR EACH ROW EXECUTE FUNCTION obs.check_insert();
CREATE TRIGGER one_way_in BEFORE INSERT ON obs.observation FOR EACH ROW EXECUTE FUNCTION obs.check_insert();

-- Date de publication, écrite en texte pour qu'aucun fuseau de session ne la déplace.
-- '2021-05-07' = seul le jour est connu : disponible à minuit suivant, à l'heure du producteur.
-- '2021-05-07 12:30+00' = heure exacte, décalage obligatoire.
CREATE FUNCTION obs.release_time(p_published text, p_zone text, OUT at timestamptz, OUT day_only boolean) LANGUAGE plpgsql STABLE AS $$
BEGIN
  day_only := p_published ~ '^\d{4}-\d{2}-\d{2}$';
  IF day_only THEN at := (p_published::date + 1)::timestamp AT TIME ZONE p_zone;
  ELSIF p_published ~ '^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}(:?\d{2})?)$' THEN at := p_published::timestamptz;
  ELSE RAISE EXCEPTION 'refus : écrire un jour seul (2021-05-07) ou une heure avec son décalage (2021-05-07 12:30+00), pas %', p_published; END IF;
END $$;

-- La bonne copie de chaque publication, telle que notre base la connaissait à p_loaded.
CREATE FUNCTION obs.active_releases(p_loaded timestamptz DEFAULT 'infinity') RETURNS SETOF obs.release
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT DISTINCT ON (coalesce(r.root_id, r.release_id)) r.* FROM obs.release r
  WHERE r.verified_at <= p_loaded AND NOT coalesce(r.cancelled_at <= p_loaded, false) ORDER BY coalesce(r.root_id, r.release_id), r.release_id DESC
$$;

-- Charge une publication complète, acceptée ou refusée en bloc. Elle reste invisible jusqu'à obs.verify_release.
-- p_data : {"D-9989": {"unit": "thousand_jobs", "values": {"2021-01-01": 9170, ...}}}
CREATE FUNCTION obs.load_release(
  p_group text, p_day date, p_published text, p_kind text, p_yearly boolean, p_supplier integer, p_data jsonb,
  p_payload bigint, p_rebuilt boolean,               -- fichier brut conservé ; historique ou direct : toujours dit
  p_new_months integer DEFAULT 1, p_replaces bigint DEFAULT NULL, p_repair_reason text DEFAULT NULL,
  p_first_seen boolean DEFAULT false, p_time_zone text DEFAULT 'America/New_York',
  p_refiles bigint DEFAULT NULL                      -- publication annulée que ce chargement remplace
) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  old obs.release; prev obs.release; rid bigint; vid bigint; rule record; vals jsonb; newest date; group_newest date;
  prev_newest date; m date; added integer;
  p_available_at timestamptz; p_date_precision text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('release:' || p_group));
  SELECT t.at, CASE WHEN t.day_only THEN 'day_only' WHEN p_first_seen THEN 'first_seen' ELSE 'official_time' END
    INTO p_available_at, p_date_precision FROM obs.release_time(p_published, p_time_zone) t;
  -- Un jour transformé en minuit par un script montrerait le chiffre trop tôt.
  IF p_date_precision = 'day_only' THEN
    IF p_published::date <> p_day THEN RAISE EXCEPTION 'refus : l''heure et le jour de publication ne concordent pas'; END IF;
  ELSIF p_day IS NULL OR (p_available_at AT TIME ZONE p_time_zone)::date <> p_day THEN RAISE EXCEPTION 'refus : l''heure et le jour de publication ne concordent pas';
  ELSIF (p_available_at AT TIME ZONE p_time_zone)::time = '00:00' OR (p_available_at AT TIME ZONE 'UTC')::time = '00:00' THEN
    RAISE EXCEPTION 'refus : minuit ressemble à un jour sans heure, donner le jour seul'; END IF;
  IF p_date_precision = 'day_only' AND (p_first_seen OR NOT p_rebuilt) THEN RAISE EXCEPTION 'refus : une collecte en direct exige une heure, pas seulement un jour'; END IF;
  IF NOT EXISTS (SELECT 1 FROM obs.raw_payload y WHERE y.payload_id = p_payload AND y.content IS NOT NULL AND y.supplier_id = p_supplier) THEN
    RAISE EXCEPTION 'refus : le fichier brut de ce fournisseur doit d''abord être conservé'; END IF;
  IF p_kind = 'regular' AND coalesce(p_new_months, 0) < 1 THEN RAISE EXCEPTION 'refus : une publication régulière apporte au moins un nouveau mois'; END IF;
  IF p_available_at > clock_timestamp() THEN RAISE EXCEPTION 'refus : date de publication dans le futur'; END IF;
  IF NOT EXISTS (SELECT 1 FROM obs.release_rule WHERE release_group = p_group) THEN
    RAISE EXCEPTION 'refus : groupe de publication inconnu : %', p_group; END IF;
  IF p_replaces IS NOT NULL THEN
    SELECT * INTO old FROM obs.release WHERE release_id = p_replaces;
    IF old IS NULL OR old.release_group <> p_group OR old.available_at <> p_available_at OR old.published_on <> p_day
       OR old.kind <> p_kind OR old.yearly_revision <> p_yearly OR old.cancelled_at IS NOT NULL THEN
      RAISE EXCEPTION 'refus : une réparation doit porter sur la même publication'; END IF;
  ELSE
    IF EXISTS (SELECT 1 FROM obs.release r WHERE r.release_group = p_group AND r.cancelled_at IS NULL AND r.available_at = p_available_at) THEN
      RAISE EXCEPTION 'refus : publication déjà chargée'; END IF;
    IF EXISTS (SELECT 1 FROM obs.release r WHERE r.release_group = p_group AND r.cancelled_at IS NULL AND r.available_at > p_available_at) THEN
      RAISE EXCEPTION 'refus : les publications se chargent dans l''ordre'; END IF;
    IF EXISTS (SELECT 1 FROM obs.release r WHERE r.release_group = p_group AND r.cancelled_at IS NULL AND r.verified_at IS NULL
               AND NOT EXISTS (SELECT 1 FROM obs.release x WHERE x.replaces_id = r.release_id)) THEN
      RAISE EXCEPTION 'refus : la publication précédente n''est pas encore vérifiée'; END IF;
    IF (p_kind = 'baseline') = EXISTS (SELECT 1 FROM obs.release r WHERE r.release_group = p_group AND r.cancelled_at IS NULL) THEN
      RAISE EXCEPTION 'refus : le premier chargement, et lui seul, est l''historique de départ'; END IF;
  END IF;
  IF p_refiles IS NOT NULL AND (p_replaces IS NOT NULL OR NOT EXISTS (SELECT 1 FROM obs.release r
       WHERE r.release_id = p_refiles AND r.root_id IS NULL AND r.release_group = p_group AND r.never_existed = false)) THEN
    RAISE EXCEPTION 'refus : seule une publication annulée de ce groupe, en attente de rechargement, peut être rechargée'; END IF;
  IF EXISTS (SELECT k FROM jsonb_object_keys(p_data) k EXCEPT
             SELECT s.code FROM obs.release_rule rr JOIN catalog.series s USING (series_id) WHERE rr.release_group = p_group)
    THEN RAISE EXCEPTION 'refus : série étrangère au groupe'; END IF;
  SELECT * INTO prev FROM obs.active_releases() a WHERE a.release_group = p_group AND a.available_at < p_available_at
    ORDER BY a.available_at DESC LIMIT 1;

  INSERT INTO obs.release (root_id, replaces_id, release_group, published_on, available_at, date_precision, kind, yearly_revision, repair_reason, time_zone, is_rebuilt, refiles_id)
  VALUES (coalesce(old.root_id, old.release_id), p_replaces, p_group, p_day, p_available_at, p_date_precision, p_kind, p_yearly, p_repair_reason, p_time_zone, p_rebuilt, p_refiles)
  RETURNING release_id INTO rid;

  FOR rule IN SELECT rr.*, s.code, s.unit_code FROM obs.release_rule rr JOIN catalog.series s USING (series_id)
              WHERE rr.release_group = p_group ORDER BY s.code LOOP
    IF NOT p_data ? rule.code THEN RAISE EXCEPTION 'refus : série % absente, toute la publication est refusée', rule.code; END IF;
    IF p_data -> rule.code ->> 'unit' IS DISTINCT FROM rule.unit_code THEN
      RAISE EXCEPTION 'refus : unité de % différente du catalogue', rule.code; END IF;
    vals := p_data -> rule.code -> 'values';
    IF EXISTS (SELECT 1 FROM jsonb_each(vals) e WHERE jsonb_typeof(e.value) NOT IN ('number','null')
               OR extract(day FROM e.key::date) <> 1 OR e.key <> (e.key::date)::text) THEN
      RAISE EXCEPTION 'refus : % contient une valeur ou un mois mal formé', rule.code; END IF;
    SELECT max(k::date) INTO newest FROM jsonb_object_keys(vals) k;
    IF newest IS NULL THEN RAISE EXCEPTION 'refus : % est vide', rule.code; END IF;
    IF (newest + interval '1 month')::date > (p_available_at AT TIME ZONE p_time_zone)::date THEN RAISE EXCEPTION 'refus : % couvre un mois non terminé à la publication', rule.code; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(vals) k WHERE k::date < rule.history_start) THEN
      RAISE EXCEPTION 'refus : % commence avant son historique', rule.code; END IF;
    IF group_newest IS NOT NULL AND group_newest <> newest THEN
      RAISE EXCEPTION 'refus : les séries du groupe ne finissent pas au même mois'; END IF;
    group_newest := newest;
    SELECT max(o.period_start) INTO prev_newest FROM obs.observation o JOIN obs.vintage v USING (vintage_id)
      WHERE v.release_id = prev.release_id AND v.series_id = rule.series_id;
    IF prev_newest IS NOT NULL THEN
      added := (extract(year FROM newest) - extract(year FROM prev_newest)) * 12
             + extract(month FROM newest) - extract(month FROM prev_newest);
      IF added <> (CASE WHEN p_kind = 'interim' THEN 0 ELSE p_new_months END) THEN
        RAISE EXCEPTION 'refus : % nouveau(x) mois dans %, % annoncé(s) : une publication manque peut-être', added, rule.code,
          CASE WHEN p_kind = 'interim' THEN 0 ELSE p_new_months END; END IF;
    END IF;
    INSERT INTO obs.vintage (series_id, available_at, release_stage, publication_type, supplier_id, release_id, payload_id, is_reconstructed)
    VALUES (rule.series_id, p_available_at, 'unspecified', 'standard', p_supplier, rid, p_payload, p_rebuilt) RETURNING vintage_id INTO vid;
    SELECT min(d)::date INTO m FROM generate_series(rule.history_start, newest, interval '1 month') d
      WHERE coalesce(jsonb_typeof(vals -> d::date::text), 'null') = 'null'
        AND NOT EXISTS (SELECT 1 FROM obs.approved_gap g WHERE g.series_id = rule.series_id AND g.period_start = d::date);
    IF m IS NOT NULL THEN RAISE EXCEPTION 'refus : % manque dans % sans raison approuvée', to_char(m,'YYYY-MM'), rule.code; END IF;
    INSERT INTO obs.observation (vintage_id, series_id, period_start, period_end, value, unit_code, quote_type, missing_reason)
    SELECT vid, rule.series_id, d::date, (d + interval '1 month - 1 day')::date, (e.value #>> '{}')::numeric, rule.unit_code, 'published_value',
           CASE WHEN e.value #>> '{}' IS NULL THEN g.reason END
    FROM generate_series(rule.history_start, newest, interval '1 month') d
    LEFT JOIN jsonb_each(vals) e ON e.key = d::date::text
    LEFT JOIN obs.approved_gap g ON g.series_id = rule.series_id AND g.period_start = d::date;
  END LOOP;
  RETURN rid;
END $$;

-- Compare valeurs, date, type et marque annuelle avec la source relue. Aucun écart = visible.
CREATE FUNCTION obs.verify_release(p_release bigint, p_published text, p_kind text, p_yearly boolean, p_data jsonb)
RETURNS TABLE (item text, month date, stored text, source text) LANGUAGE plpgsql AS $$
DECLARE r obs.release;
BEGIN
  SELECT * INTO r FROM obs.release WHERE release_id = p_release AND cancelled_at IS NULL;
  IF r.release_id IS NULL THEN RAISE EXCEPTION 'refus : publication inconnue ou annulée'; END IF;
  RETURN QUERY
  WITH st AS (SELECT s.code, o.period_start, o.value FROM obs.vintage v JOIN obs.observation o USING (vintage_id)
              JOIN catalog.series s ON s.series_id = v.series_id WHERE v.release_id = p_release),
       so AS (SELECT d.key AS code, e.key::date AS period_start, (e.value #>> '{}')::numeric AS value
              FROM jsonb_each(p_data) d, jsonb_each(d.value -> 'values') e)
  SELECT * FROM (
    SELECT coalesce(st.code, so.code), coalesce(st.period_start, so.period_start), st.value::text, so.value::text
    FROM st FULL JOIN so ON st.code = so.code AND st.period_start = so.period_start WHERE st.value IS DISTINCT FROM so.value
    UNION ALL SELECT x.i, NULL, x.a, x.b FROM (VALUES
      ('date de publication', r.available_at::text, (SELECT t.at FROM obs.release_time(p_published, r.time_zone) t)::text),
      ('type', r.kind, p_kind), ('révision annuelle', r.yearly_revision::text, p_yearly::text)) x(i, a, b) WHERE x.a IS DISTINCT FROM x.b) d
  ORDER BY 1, 2;
  IF NOT FOUND THEN
    UPDATE obs.release SET verified_at = clock_timestamp() WHERE release_id = p_release AND verified_at IS NULL;
  END IF;
END $$;

-- Annule une publication ; la trace reste. Dernière publication du groupe seulement.
-- p_never_existed = true : rien à recharger. false : date ou type faux, ou publication précédente oubliée ;
-- la lecture est refusée jusqu'au rechargement (p_refiles) et à sa vérification.
CREATE FUNCTION obs.cancel_release(p_release bigint, p_reason text, p_never_existed boolean) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r obs.release;
BEGIN
  IF p_never_existed IS NULL THEN RAISE EXCEPTION 'refus : préciser si la publication n''a jamais existé'; END IF;
  -- Après réflexion, une publication en attente de rechargement n'a jamais existé.
  IF p_never_existed AND EXISTS (SELECT 1 FROM obs.release w WHERE w.release_id = p_release AND w.root_id IS NULL AND w.never_existed = false
       AND NOT EXISTS (SELECT 1 FROM obs.release x WHERE x.refiles_id = w.release_id)) THEN
    UPDATE obs.release SET never_existed = true WHERE release_id = p_release; RETURN; END IF;
  SELECT * INTO r FROM obs.release WHERE release_id = p_release AND cancelled_at IS NULL;
  IF r.release_id IS NULL OR coalesce(btrim(p_reason), '') = '' THEN RAISE EXCEPTION 'refus : publication inconnue, déjà annulée, ou raison absente'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('release:' || r.release_group));
  IF EXISTS (SELECT 1 FROM obs.release x WHERE x.release_group = r.release_group AND x.cancelled_at IS NULL AND x.available_at > r.available_at) THEN
    RAISE EXCEPTION 'refus : annuler d''abord les publications suivantes'; END IF;
  UPDATE obs.release x SET cancelled_at = clock_timestamp(), cancel_reason = p_reason, never_existed = p_never_existed
  WHERE coalesce(x.root_id, x.release_id) = coalesce(r.root_id, r.release_id) AND x.cancelled_at IS NULL;
END $$;

-- Toutes les versions de chaque mois, avec le numéro d'estimation calculé et la marque annuelle.
CREATE TYPE obs.version_line AS (period_start date, value numeric, missing_reason text, unit_code text, release_id bigint, available_at timestamptz,
               kind text, estimate text, changed boolean, yearly_revision boolean, source text, rebuilt boolean, quote_type text, period_end date, published_on date, date_precision text);
CREATE FUNCTION obs.versions(p_series integer, p_loaded timestamptz DEFAULT 'infinity')
RETURNS SETOF obs.version_line
LANGUAGE sql STABLE AS $$
  WITH rel AS (
    SELECT a.*, count(*) FILTER (WHERE a.kind = 'regular') OVER (ORDER BY a.available_at) AS n
    FROM obs.active_releases(p_loaded) a JOIN obs.release_rule rr ON rr.release_group = a.release_group AND rr.series_id = p_series),
  x AS (
    SELECT o.period_start, o.period_end, o.value, o.missing_reason, o.unit_code, o.quote_type, su.name AS source, rel.is_rebuilt, rel.published_on, rel.date_precision, rel.release_id, rel.available_at, rel.kind, rel.yearly_revision, rel.n,
           first_value(rel.kind) OVER w AS first_kind, first_value(rel.n) OVER w AS first_n,
           row_number() OVER w AS k, CASE WHEN lag(o.unit_code) OVER w = o.unit_code THEN lag(o.value) OVER w END AS before
    FROM rel JOIN obs.vintage v ON v.release_id = rel.release_id AND v.series_id = p_series
    JOIN ref.supplier su ON su.supplier_id = v.supplier_id JOIN obs.observation o USING (vintage_id) WINDOW w AS (PARTITION BY o.period_start, (o.value IS NULL) ORDER BY rel.available_at))
  SELECT x.period_start, x.value, x.missing_reason, x.unit_code, x.release_id, x.available_at, x.kind,
    CASE WHEN NOT (SELECT numbered FROM obs.release_rule WHERE series_id = p_series) OR x.first_kind = 'baseline' OR x.value IS NULL THEN NULL
         WHEN x.n - x.first_n >= 3 THEN 'after 3rd'
         ELSE (ARRAY['1st','2nd','3rd'])[(x.n - x.first_n + 1)::integer] END,
    coalesce(x.k > 1 AND x.value <> x.before, false),
    coalesce(x.yearly_revision AND x.k > 1 AND x.value <> x.before, false), x.source, x.is_rebuilt, x.quote_type::text, x.period_end, x.published_on, x.date_precision
  FROM x
$$;

-- Variation entre deux mois, toujours dans UNE SEULE publication. Une raison à la place du chiffre si c'est impossible.
-- p_estimate : NULL = dernière publication connue ; n = celle où p_month atteint sa n-ième estimation.
CREATE FUNCTION obs.change(p_series integer, p_as_of timestamptz, p_loaded timestamptz, p_lag integer, p_month date, p_estimate integer)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE rel record; a record; b record; bm date; numbered boolean := (SELECT rr.numbered FROM obs.release_rule rr WHERE rr.series_id = p_series);
BEGIN
  IF p_estimate IS NOT NULL AND (p_month IS NULL OR p_estimate NOT BETWEEN 1 AND 3) THEN RETURN jsonb_build_object('status','no_result','reason','donner un mois et une estimation de 1 à 3'); END IF;
  IF p_estimate > 1 AND NOT numbered THEN RETURN jsonb_build_object('status','no_result','reason','les estimations ne sont pas numérotées pour cette série'); END IF;
  IF p_lag < 1 THEN RETURN jsonb_build_object('status','no_result','reason','l''écart doit être d''au moins un mois'); END IF;
  IF numbered IS NULL THEN
    RETURN jsonb_build_object('status','no_result','reason','cette série n''est pas stockée par publications complètes'); END IF;
  SELECT v.release_id, v.available_at, max(v.period_start) AS newest INTO rel FROM obs.versions(p_series, p_loaded) v
  WHERE v.available_at <= p_as_of
    AND (p_estimate IS NULL OR (v.kind <> 'baseline' AND v.available_at =
         (SELECT min(f.available_at) FROM obs.versions(p_series, p_loaded) f WHERE f.period_start = p_month AND f.value IS NOT NULL
            AND (p_estimate = 1 OR f.estimate = (ARRAY['1st','2nd','3rd'])[p_estimate]))))
  GROUP BY 1, 2 ORDER BY 2 DESC LIMIT 1;
  IF rel IS NULL THEN RETURN jsonb_build_object('status','no_result','reason', CASE WHEN p_estimate IS NOT NULL THEN 'cette estimation de ce mois n''est pas connue à cette date' ELSE 'aucune publication à cette date' END); END IF;
  p_month := coalesce(p_month, rel.newest); bm := (p_month - make_interval(months => p_lag))::date;
  SELECT * INTO a FROM obs.versions(p_series, p_loaded) v WHERE v.release_id = rel.release_id AND v.period_start = p_month;
  SELECT * INTO b FROM obs.versions(p_series, p_loaded) v WHERE v.release_id = rel.release_id AND v.period_start = bm;
  IF a.value IS NULL THEN RETURN jsonb_build_object('status','no_result','month',p_month,'reason',coalesce(a.missing_reason,'mois non publié à cette date')); END IF;
  IF b.value IS NULL THEN RETURN jsonb_build_object('status','no_result','month',p_month,'base_month',bm,'reason','mois de base manquant : ' || coalesce(b.missing_reason,'absent de cette publication')); END IF;
  IF a.unit_code <> b.unit_code THEN RETURN jsonb_build_object('status','no_result','reason','unités différentes'); END IF;
  RETURN jsonb_build_object('status','ok','month',p_month,'base_month',bm,'level',a.value,'base_level',b.value,'change',a.value - b.value,
    'percent', obs.percent_change(a.value, b.value, a.unit_code),
    'unit',a.unit_code,'quote_type',a.quote_type,'source',a.source,'rebuilt',a.rebuilt,'published_on',a.published_on,'date_precision',a.date_precision,'visible_from',rel.available_at,'estimate',a.estimate,'base_estimate',b.estimate,
    'warning', (SELECT 'mois manquant(s) entre les deux : ' || string_agg(to_char(v.period_start,'YYYY-MM'), ', ' ORDER BY v.period_start)
                FROM obs.versions(p_series, p_loaded) v WHERE v.release_id = rel.release_id AND v.value IS NULL AND v.period_start > bm AND v.period_start < p_month));
END $$;

-- Un seul garde pour tous les lecteurs (agent testé, agent normal, moteur) : pourquoi une série est illisible. NULL = lisible.
CREATE FUNCTION obs.unreadable_reason(p_series integer, p_as_of timestamptz, p_loaded timestamptz DEFAULT 'infinity') RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE
    -- La copie la plus récente (premier chargement ou réparation) n'est pas vérifiée.
    WHEN EXISTS (SELECT 1 FROM (SELECT DISTINCT ON (coalesce(r.root_id, r.release_id)) r.verified_at
                   FROM obs.release r WHERE r.release_group = g.release_group AND r.available_at <= p_as_of AND r.loaded_at <= p_loaded
                     AND NOT coalesce(r.cancelled_at <= p_loaded, false)
                   ORDER BY coalesce(r.root_id, r.release_id), r.release_id DESC) c
                 WHERE c.verified_at IS NULL OR c.verified_at > p_loaded)
      THEN 'une publication parue à cette date n''est pas encore vérifiée'
    -- Annulée, pas encore rechargée. Sa vraie date est inconnue : après la fin de son dernier mois
    -- et après la publication précédente.
    WHEN EXISTS (SELECT 1 FROM obs.release r WHERE r.release_group = g.release_group AND r.root_id IS NULL AND r.never_existed = false AND r.cancelled_at <= p_loaded
                   AND NOT EXISTS (SELECT 1 FROM obs.release x WHERE x.refiles_id = r.release_id AND x.loaded_at <= p_loaded)
                   AND p_as_of >= (SELECT (max(o.period_end) + 1)::timestamp AT TIME ZONE r.time_zone FROM obs.vintage v JOIN obs.observation o USING (vintage_id) WHERE v.release_id = r.release_id)
                   AND p_as_of > coalesce((SELECT max(a.available_at) FROM obs.active_releases(p_loaded) a WHERE a.release_group = r.release_group AND a.available_at < r.available_at), '-infinity'))
      THEN 'une publication annulée n''a pas encore été rechargée'
    -- Une série arrivée après coup doit être dans chaque publication avant d'être lue.
    WHEN EXISTS (SELECT 1 FROM obs.active_releases(p_loaded) a WHERE a.release_group = g.release_group AND a.available_at <= p_as_of
                   AND NOT EXISTS (SELECT 1 FROM obs.vintage v WHERE v.release_id = a.release_id AND v.series_id = p_series))
      THEN 'cette série n''est pas encore chargée dans toutes les publications' END
  FROM obs.release_rule g WHERE g.series_id = p_series $$;
CREATE FUNCTION obs.check_readable(p_series integer, p_as_of timestamptz, p_loaded timestamptz DEFAULT 'infinity') RETURNS void LANGUAGE plpgsql STABLE AS $$
DECLARE why text := obs.unreadable_reason(p_series, p_as_of, p_loaded);
BEGIN IF why IS NOT NULL THEN RAISE EXCEPTION 'refus : %', why; END IF; END $$;

-- ---------- Lectures existantes ----------
-- Vintages visibles : bonnes copies vérifiées ; pour les séries sans règle, tous les vintages, comme avant.
CREATE VIEW obs.v_active_vintage AS
SELECT v.* FROM obs.vintage v
WHERE CASE WHEN v.release_id IS NULL THEN NOT EXISTS (SELECT 1 FROM obs.release_rule rr WHERE rr.series_id = v.series_id)
           ELSE v.release_id IN (SELECT a.release_id FROM obs.active_releases() a) END;
COMMENT ON VIEW obs.v_active_vintage IS 'Vintages visibles : publications vérifiées et non remplacées, plus les vintages des séries sans règle de publication complète.';

-- Lue par le moteur, les outils et run_sql. SECURITY DEFINER : l'agent n'a plus accès aux tables brutes.
CREATE OR REPLACE FUNCTION obs.observations_as_of(p_series_id integer, p_as_of timestamptz)
RETURNS TABLE (
  period_start date, period_end date, observed_at timestamptz, value numeric,
  unit_code text, quote_type ref.quote_type, missing_reason text,
  vintage_id bigint, available_at timestamptz, release_stage ref.release_stage,
  publication_type ref.publication_type
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT obs.check_readable(p_series_id, p_as_of);
  SELECT DISTINCT ON (o.period_start, o.observed_at, o.contract_id)
         o.period_start, o.period_end, o.observed_at, o.value, o.unit_code, o.quote_type,
         o.missing_reason, v.vintage_id, v.available_at, v.release_stage, v.publication_type
  FROM obs.observation o
  JOIN obs.v_active_vintage v USING (vintage_id)
  WHERE o.series_id = p_series_id
    AND v.available_at <= p_as_of
  ORDER BY o.period_start, o.observed_at, o.contract_id, v.available_at DESC, v.vintage_id DESC
$$;
COMMENT ON FUNCTION obs.observations_as_of(integer, timestamptz) IS 'Valeurs connues à l''instant p_as_of : pour chaque période, le dernier vintage disponible avant ou à p_as_of. Erreur « refus » si une publication douteuse concerne cette date.';

-- L'historique de départ n'est pas une première publication. Une série illisible est absente, plutôt que fausse.
CREATE OR REPLACE VIEW obs.v_first_release AS
SELECT DISTINCT ON (o.series_id, o.period_start, o.observed_at, o.contract_id)
       o.series_id, o.period_start, o.period_end, o.observed_at, o.contract_id, o.value, o.unit_code,
       o.quote_type, v.vintage_id, v.available_at, v.release_stage
FROM obs.observation o
JOIN obs.v_active_vintage v USING (vintage_id)
WHERE o.series_id NOT IN (SELECT rr.series_id FROM obs.release_rule rr WHERE obs.unreadable_reason(rr.series_id, now()) IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM obs.release_rule rr JOIN obs.active_releases() b USING (release_group)
                  JOIN obs.vintage bv ON bv.release_id = b.release_id AND bv.series_id = rr.series_id
                  JOIN obs.observation bo ON bo.vintage_id = bv.vintage_id
                  WHERE b.kind = 'baseline' AND rr.series_id = o.series_id AND bo.period_start = o.period_start)
ORDER BY o.series_id, o.period_start, o.observed_at, o.contract_id, v.available_at, v.vintage_id;

CREATE OR REPLACE VIEW obs.v_latest AS
SELECT DISTINCT ON (o.series_id, o.period_start, o.observed_at, o.contract_id)
       o.series_id, o.period_start, o.period_end, o.observed_at, o.contract_id, o.value, o.unit_code,
       o.quote_type, v.vintage_id, v.available_at, v.release_stage
FROM obs.observation o
JOIN obs.v_active_vintage v USING (vintage_id)
WHERE o.series_id NOT IN (SELECT rr.series_id FROM obs.release_rule rr WHERE obs.unreadable_reason(rr.series_id, now()) IS NOT NULL)
ORDER BY o.series_id, o.period_start, o.observed_at, o.contract_id, v.available_at DESC, v.vintage_id DESC;

-- Le consensus doit précéder la publication. Si son heure officielle est inconnue, seul un relevé antérieur au jour compte.
CREATE OR REPLACE VIEW obs.v_surprise AS
SELECT f.series_id, f.period_start, f.release_stage, f.available_at,
       f.value AS actual, c.value AS consensus, f.value - c.value AS surprise,
       f.unit_code, c.unit_code AS consensus_unit_code, c.transform, c.source, c.captured_at
FROM obs.v_first_release f
JOIN obs.vintage v ON v.vintage_id = f.vintage_id
LEFT JOIN obs.release r ON r.release_id = v.release_id AND r.date_precision <> 'official_time'
JOIN LATERAL (
  SELECT * FROM obs.consensus c
  WHERE c.series_id = f.series_id
    AND c.period_start = f.period_start
    AND c.captured_at < coalesce(r.published_on::timestamp AT TIME ZONE r.time_zone, f.available_at)
  ORDER BY c.captured_at DESC
  LIMIT 1
) c ON true;

-- Un pourcentage n'a de sens que pour un indice, un effectif ou un prix, pas pour un taux ou un solde.
CREATE FUNCTION obs.percent_change(p_new numeric, p_old numeric, p_unit text) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE WHEN p_old > 0 AND u.dimension IN ('index', 'count', 'price') THEN round((p_new / p_old - 1) * 100, 4) END
  FROM ref.unit u WHERE u.code = p_unit $$;
COMMENT ON FUNCTION obs.percent_change(numeric,numeric,text) IS 'Variation en % pour un indice, un effectif ou un prix ; NULL pour un taux, un écart ou un solde.';

-- ---------- Interface agent ----------
-- Réponse commune quand une série est illisible : statut, raison, aucune valeur.
CREATE FUNCTION agent.refusal(p_series integer, p_as_of timestamptz) RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object('status', 'refused', 'series', (SELECT code || ' ' || identifier FROM catalog.series WHERE series_id = p_series),
    'as_of', p_as_of, 'reason', w.why, 'warnings', jsonb_build_array('Lecture refusée : ' || w.why || '. S''abstenir de chiffrer.'), 'rows', '[]'::jsonb)
  FROM (SELECT obs.unreadable_reason(p_series, p_as_of) AS why) w WHERE w.why IS NOT NULL $$;
COMMENT ON FUNCTION agent.refusal(integer, timestamptz) IS 'Réponse « refused » si la série est illisible à cette date, NULL sinon.';

CREATE OR REPLACE FUNCTION agent.get_observations(
  p_ref text,
  p_as_of timestamptz DEFAULT now(),
  p_start date DEFAULT NULL,
  p_end date DEFAULT NULL,
  p_limit integer DEFAULT 500
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  sid integer := agent.resolve_series(p_ref);
  rows jsonb;
  total integer;
  lim integer := greatest(1, least(coalesce(p_limit, 500), 5000));
  refused jsonb := agent.refusal(sid, p_as_of);
BEGIN
  IF sid IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found', 'query', p_ref, 'warnings', jsonb_build_array('Série inconnue.'));
  END IF;
  IF refused IS NOT NULL THEN RETURN refused; END IF;
  WITH pit AS (
    SELECT * FROM obs.observations_as_of(sid, p_as_of) o
    WHERE (p_start IS NULL OR o.period_start >= p_start)
      AND (p_end IS NULL OR o.period_start <= p_end)
  )
  SELECT count(*), (
    SELECT jsonb_agg(to_jsonb(x) || jsonb_build_object('is_reconstructed', v.is_reconstructed)
             || CASE WHEN n.release_id IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('published_on', n.published_on,
                  'date_precision', n.date_precision, 'estimate', n.estimate, 'yearly_revision', n.yearly_revision) END
             ORDER BY x.period_start DESC, x.observed_at DESC)
    FROM (SELECT * FROM pit ORDER BY period_start DESC, observed_at DESC NULLS LAST LIMIT lim) x
    JOIN obs.vintage v USING (vintage_id)
    LEFT JOIN obs.versions(sid) n ON n.release_id = v.release_id AND n.period_start = x.period_start)
  INTO total, rows
  FROM pit;
  RETURN jsonb_build_object(
    'status', CASE WHEN total = 0 THEN 'no_data' ELSE 'ok' END,
    'series', (SELECT code || ' ' || identifier FROM catalog.series WHERE series_id = sid),
    'as_of', p_as_of,
    'rule', 'Pour chaque période, dernier vintage disponible avant ou à as_of. Pour une variation, utiliser get_change.',
    'total_rows', total,
    'returned_rows', least(total, lim),
    'truncated', total > lim,
    'warnings', coalesce(to_jsonb(agent.series_warnings(sid)), '[]') ||
      CASE WHEN total = 0 THEN jsonb_build_array('Aucune valeur connue à cette date : s''abstenir plutôt qu''estimer.') ELSE '[]'::jsonb END,
    'rows', coalesce(rows, '[]'));
END $$;

-- Numéro d'estimation et marque annuelle : seulement pour les séries stockées par publications complètes.
CREATE OR REPLACE FUNCTION agent.get_revisions(p_ref text, p_period date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  sid integer := agent.resolve_series(p_ref);
  rows jsonb;
  refused jsonb := agent.refusal(sid, now());
BEGIN
  IF sid IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found', 'query', p_ref);
  END IF;
  IF refused IS NOT NULL THEN RETURN refused || jsonb_build_object('vintages', '[]'::jsonb); END IF;
  SELECT jsonb_agg(jsonb_build_object(
           'available_at', v.available_at, 'release_stage', v.release_stage, 'publication_type', v.publication_type,
           'is_reconstructed', v.is_reconstructed, 'value', o.value, 'unit_code', o.unit_code,
           'missing_reason', o.missing_reason, 'vintage_id', v.vintage_id)
         || CASE WHEN n.release_id IS NULL THEN '{}'::jsonb ELSE jsonb_build_object(
           'published_on', n.published_on, 'estimate', n.estimate, 'yearly_revision', n.yearly_revision) END ORDER BY v.available_at)
  INTO rows
  FROM obs.observation o JOIN obs.v_active_vintage v USING (vintage_id)
  LEFT JOIN obs.versions(sid) n ON n.release_id = v.release_id AND n.period_start = o.period_start
  WHERE o.series_id = sid AND o.period_start = p_period;
  RETURN jsonb_build_object('status', CASE WHEN rows IS NULL THEN 'no_data' ELSE 'ok' END,
    'period_start', p_period, 'vintages', coalesce(rows, '[]'));
END $$;

CREATE OR REPLACE FUNCTION agent.get_surprises(p_ref text, p_start date DEFAULT NULL, p_end date DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
  sid integer := agent.resolve_series(p_ref);
  rows jsonb;
  refused jsonb := agent.refusal(sid, now());
BEGIN
  IF sid IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found', 'query', p_ref);
  END IF;
  IF refused IS NOT NULL THEN RETURN refused; END IF;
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

-- Variation à vintage commun : les deux niveaux sont ceux connus à la même publication.
CREATE FUNCTION agent.get_change(p_ref text, p_lag integer DEFAULT 1, p_month date DEFAULT NULL, p_as_of timestamptz DEFAULT now(), p_estimate integer DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  sid integer := agent.resolve_series(p_ref);
  refused jsonb := agent.refusal(sid, p_as_of);
  result jsonb; a record; b record;
  same boolean;  -- true si la source garde les versions passées : les deux niveaux ont bien coexisté
BEGIN
  IF sid IS NULL THEN RETURN jsonb_build_object('status', 'not_found', 'query', p_ref); END IF;
  IF refused IS NOT NULL THEN RETURN refused; END IF;
  same := EXISTS (SELECT 1 FROM obs.release_rule WHERE series_id = sid)
       OR EXISTS (SELECT 1 FROM catalog.series_source src WHERE src.series_id = sid AND src.vintage_method = 'alfred');
  IF EXISTS (SELECT 1 FROM obs.release_rule WHERE series_id = sid) THEN
    result := obs.change(sid, p_as_of, 'infinity', p_lag, p_month, p_estimate);
  ELSIF p_estimate IS NOT NULL OR p_lag < 1 OR (SELECT s.frequency::text FROM catalog.series s WHERE s.series_id = sid) <> 'mensuelle' THEN
    result := jsonb_build_object('status', 'no_result', 'reason', 'série mensuelle, écart d''au moins un mois, et sans numéro d''estimation tant que la série n''est pas stockée par publications complètes');
  ELSE  -- État connu à une même date : même règle, à partir des seules valeurs modifiées de chaque vintage.
    SELECT * INTO a FROM obs.observations_as_of(sid, p_as_of) o WHERE p_month IS NULL OR o.period_start = p_month ORDER BY o.period_start DESC LIMIT 1;
    SELECT * INTO b FROM obs.observations_as_of(sid, p_as_of) o WHERE o.period_start = (a.period_start - make_interval(months => p_lag))::date;
    result := CASE WHEN a.value IS NULL OR b.value IS NULL OR a.unit_code <> b.unit_code
      THEN jsonb_build_object('status', 'no_result', 'month', a.period_start, 'reason', 'un des deux mois manque à cette date, ou unités différentes')
      ELSE jsonb_build_object('status', 'ok', 'month', a.period_start, 'base_month', b.period_start, 'level', a.value, 'base_level', b.value, 'change', a.value - b.value,
        'percent', obs.percent_change(a.value, b.value, a.unit_code), 'unit', a.unit_code, 'quote_type', a.quote_type, 'visible_from', greatest(a.available_at, b.available_at)) END;
  END IF;
  RETURN result || jsonb_build_object('series', (SELECT s.code || ' ' || s.identifier FROM catalog.series s WHERE s.series_id = sid), 'as_of', p_as_of, 'same_release', same,
    'warnings', CASE WHEN same THEN '[]'::jsonb ELSE jsonb_build_array('Publication commune non garantie : la source ne garde pas les versions passées. Une révision entre les deux mois fausserait cette variation.') END || coalesce(to_jsonb(agent.series_warnings(sid)), '[]') || CASE WHEN result ? 'warning' AND result ->> 'warning' IS NOT NULL THEN jsonb_build_array(result ->> 'warning') ELSE '[]'::jsonb END);
END $$;
COMMENT ON FUNCTION agent.get_change(text, integer, date, timestamptz, integer) IS 'Variation d''un mois par rapport à p_lag mois avant, les deux niveaux venant de la même publication (same_release = false et avertissement si la source ne permet pas de le garantir) ; p_estimate : telle qu''annoncée à la 1re, 2e ou 3e estimation. Une raison remplace le chiffre si le calcul est impossible.';
GRANT EXECUTE ON FUNCTION agent.get_change(text, integer, date, timestamptz, integer), agent.refusal(integer, timestamptz), obs.unreadable_reason(integer, timestamptz, timestamptz), obs.check_readable(integer, timestamptz, timestamptz) TO macro_agent_ro;

-- La fiche et la liste des séries ne comptent que les publications visibles.
CREATE OR REPLACE FUNCTION agent.describe_series(p_ref text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, agent, public, pg_temp AS $$
DECLARE
  sid integer := agent.resolve_series(p_ref);
  base jsonb := agent.describe_series_catalog(p_ref);
BEGIN
  IF sid IS NULL THEN
    RETURN base;
  END IF;
  RETURN base || jsonb_build_object(
    'source', (SELECT (to_jsonb(src) - 'series_id' - 'supplier_id') || jsonb_build_object('supplier', su.name)
               FROM catalog.series_source src JOIN ref.supplier su USING (supplier_id) WHERE src.series_id = sid),
    'stored_values', jsonb_build_object(
      'vintages', (SELECT count(*) FROM obs.v_active_vintage WHERE series_id = sid),
      'observations', (SELECT count(*) FROM obs.observation JOIN obs.v_active_vintage v USING (vintage_id) WHERE v.series_id = sid),
      'first_period', (SELECT min(period_start) FROM obs.observation JOIN obs.v_active_vintage v USING (vintage_id) WHERE v.series_id = sid),
      'last_period', (SELECT max(period_start) FROM obs.observation JOIN obs.v_active_vintage v USING (vintage_id) WHERE v.series_id = sid),
      'last_available_at', (SELECT max(available_at) FROM obs.v_active_vintage WHERE series_id = sid)));
END $$;

CREATE OR REPLACE VIEW agent.series AS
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
  (SELECT count(*) FROM obs.v_active_vintage v WHERE v.series_id = s.series_id) AS vintage_count,
  (SELECT max(available_at) FROM obs.v_active_vintage v WHERE v.series_id = s.series_id) AS last_available_at,
  agent.series_warnings(s.series_id) AS warnings
FROM catalog.series s
JOIN ref.producer p USING (producer_id)
JOIN catalog.series_supply sp USING (series_id)
JOIN ref.supplier su ON su.supplier_id = sp.supplier_id
JOIN catalog.series_revision_policy r USING (series_id);

-- Version de chaque série pour le flux live du Desk (server/dashboard.ts). Une série refusée en disparaît : le Desk le voit.
CREATE VIEW agent.series_version AS
SELECT s.code, count(*) AS n, max(v.vintage_id) AS last_vintage, max(v.available_at) AS last_available_at
FROM obs.v_active_vintage v JOIN catalog.series s USING (series_id)
WHERE v.available_at <= now() AND s.series_id NOT IN (SELECT rr.series_id FROM obs.release_rule rr WHERE obs.unreadable_reason(rr.series_id, now()) IS NOT NULL)
GROUP BY s.code;
COMMENT ON VIEW agent.series_version IS 'Nombre de vintages visibles et dernier vintage de chaque série : change dès qu''une valeur arrive.';
GRANT SELECT ON agent.series_version TO macro_agent_ro;

-- Les tables brutes contiennent les copies fausses, non vérifiées ou annulées : l'agent ne les lit plus,
-- run_sql compris. Il garde obs.observations_as_of, obs.v_latest, obs.v_first_release et les fonctions agent.*.
REVOKE SELECT ON obs.observation, obs.vintage, obs.raw_payload, obs.release, obs.v_active_vintage FROM macro_agent_ro;
ALTER FUNCTION agent.overview() SECURITY DEFINER SET search_path = pg_catalog, agent, public, pg_temp;

REVOKE ALL ON FUNCTION obs.load_release(text,date,text,text,boolean,integer,jsonb,bigint,boolean,integer,bigint,text,boolean,text,bigint),
  obs.verify_release(bigint,text,text,boolean,jsonb), obs.cancel_release(bigint,text,boolean) FROM PUBLIC;

-- Descriptions
COMMENT ON TABLE obs.release_rule IS 'Règle de stockage de chaque série révisable : groupe de publication et numérotation. Aucune ligne : la série garde l''ancien stockage.';
COMMENT ON COLUMN obs.release_rule.series_id IS 'Série concernée.';
COMMENT ON COLUMN obs.release_rule.release_group IS 'Séries publiées ensemble : acceptées ou refusées ensemble.';
COMMENT ON COLUMN obs.release_rule.numbered IS 'true si la 1re, 2e et 3e estimation ont un sens (emploi).';
COMMENT ON COLUMN obs.release_rule.history_start IS 'Premier mois exigé dans chaque publication complète.';
COMMENT ON TABLE obs.approved_gap IS 'Mois jamais publiés par le producteur, approuvés par une personne.';
COMMENT ON COLUMN obs.approved_gap.series_id IS 'Série concernée.';
COMMENT ON COLUMN obs.approved_gap.period_start IS 'Mois absent.';
COMMENT ON COLUMN obs.approved_gap.reason IS 'Raison de l''absence.';
COMMENT ON TABLE obs.release IS 'Une publication d''un groupe de séries. Une réparation est une nouvelle ligne.';
COMMENT ON COLUMN obs.release.release_id IS 'Identifiant.';
COMMENT ON COLUMN obs.release.root_id IS 'Première copie de cette publication, pour une réparation.';
COMMENT ON COLUMN obs.release.replaces_id IS 'Copie erronée remplacée par celle-ci.';
COMMENT ON COLUMN obs.release.release_group IS 'Groupe de séries publié.';
COMMENT ON COLUMN obs.release.published_on IS 'Jour de publication selon la source, donné à part de l''heure : un désaccord est refusé.';
COMMENT ON COLUMN obs.release.available_at IS 'Instant où la publication est devenue publique. Inchangé par une réparation.';
COMMENT ON COLUMN obs.release.date_precision IS 'official_time : heure officielle. first_seen : instant où nous l''avons vue (collecte en direct). day_only : jour seul, visible à minuit suivant (historique seulement). Une date estimée est interdite.';
COMMENT ON COLUMN obs.release.kind IS 'baseline : historique de départ. regular : nouveau mois. interim : révision sans nouveau mois.';
COMMENT ON COLUMN obs.release.yearly_revision IS 'La publication contient la révision annuelle (déduite par db/ingest/releases.py ou saisie).';
COMMENT ON COLUMN obs.release.loaded_at IS 'Instant du chargement chez nous.';
COMMENT ON COLUMN obs.release.verified_at IS 'Instant où la copie a été trouvée égale à la source. NULL : invisible.';
COMMENT ON COLUMN obs.release.repair_reason IS 'Raison de la réparation.';
COMMENT ON COLUMN obs.vintage.release_id IS 'Publication d''origine. NULL pour les lignes de l''ancienne collecte.';
COMMENT ON COLUMN obs.release.time_zone IS 'Fuseau du producteur.';
COMMENT ON COLUMN obs.release.is_rebuilt IS 'true si la publication est chargée après coup depuis une archive.';
COMMENT ON COLUMN obs.release.cancelled_at IS 'Instant de l''annulation : publication inexistante ou mal datée.';
COMMENT ON COLUMN obs.release.never_existed IS 'Annulation : true si rien n''est à recharger ; false tant qu''une nouvelle copie est attendue, lecture refusée entre-temps.';
COMMENT ON COLUMN obs.release.refiles_id IS 'Publication annulée que celle-ci recharge correctement.';
COMMENT ON FUNCTION obs.unreadable_reason(integer,timestamptz,timestamptz) IS 'Raison pour laquelle une série ne peut pas être lue à une date ; NULL si elle est lisible.';
COMMENT ON TYPE obs.version_line IS 'Une version d''un mois : valeur, publication, numéro d''estimation, révision, source.';
COMMENT ON FUNCTION obs.block_change() IS 'Trigger : refuse toute modification ou suppression des versions stockées.';
COMMENT ON FUNCTION obs.freeze_rule() IS 'Trigger : fige la règle d''un groupe déjà chargé.';
COMMENT ON FUNCTION obs.check_insert() IS 'Trigger : une série à règle n''entre que par publication complète, et rien ne s''ajoute à une publication vérifiée.';
COMMENT ON FUNCTION obs.release_time(text,text) IS 'Lit une date de publication écrite en texte ; un jour seul devient visible à minuit suivant, à l''heure du producteur.';
COMMENT ON FUNCTION obs.active_releases(timestamptz) IS 'Bonne copie de chaque publication, telle que la base la connaissait à p_loaded.';
COMMENT ON FUNCTION obs.load_release(text,date,text,text,boolean,integer,jsonb,bigint,boolean,integer,bigint,text,boolean,text,bigint) IS 'Seule entrée des publications complètes : accepte ou refuse la publication en bloc. Invisible jusqu''à obs.verify_release.';
COMMENT ON FUNCTION obs.verify_release(bigint,text,text,boolean,jsonb) IS 'Compare une publication avec la source relue. Aucune ligne renvoyée = identique, donc visible.';
COMMENT ON FUNCTION obs.cancel_release(bigint,text,boolean) IS 'Annule la dernière publication d''un groupe, en gardant la trace ; dit si elle doit être rechargée.';
COMMENT ON FUNCTION obs.versions(integer,timestamptz) IS 'Toutes les versions de chaque mois, avec leur numéro d''estimation calculé et la marque de révision annuelle.';
COMMENT ON FUNCTION obs.change(integer,timestamptz,timestamptz,integer,date,integer) IS 'Variation entre deux mois d''une même publication, ou la raison pour laquelle elle est impossible.';
COMMENT ON FUNCTION obs.check_readable(integer,timestamptz,timestamptz) IS 'Erreur « refus » si la série est illisible à cette date (obs.unreadable_reason).';
COMMENT ON COLUMN obs.release.cancel_reason IS 'Raison de l''annulation.';
