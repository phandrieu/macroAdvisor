-- 0004 — Valeurs point-in-time.
--
-- Principe (note de revue, § 03) : on ne part pas de la date économique, mais de la date
-- à laquelle l'information devient disponible. Pour une période s et une décision à τ,
-- on ne retient que le dernier vintage publié avant ou à τ.
--
--   obs.raw_payload     données brutes conservées telles que reçues, pour rejouer les transformations ;
--   obs.vintage         une publication : quand l'information est devenue disponible, à quel stade ;
--   obs.observation     les valeurs d'une publication, par période de référence ;
--   obs.contract        contrats à terme (échéance, roll, CTD) ;
--   obs.release_schedule calendrier des publications à venir ;
--   obs.consensus       consensus pré-annonce, pour mesurer les surprises S = A − C⁻.

CREATE TABLE obs.raw_payload (
  payload_id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  supplier_id     integer NOT NULL REFERENCES ref.supplier,
  series_id       integer REFERENCES catalog.series,
  source_url      text,
  fetched_at      timestamptz NOT NULL DEFAULT now(),
  http_status     smallint,
  content_type    text,
  sha256          bytea NOT NULL UNIQUE CHECK (octet_length(sha256) = 32),
  content         bytea,
  storage_path    text,
  storage_allowed ref.permission NOT NULL,
  note            text,
  CONSTRAINT payload_kept CHECK (content IS NOT NULL OR storage_path IS NOT NULL)
);
COMMENT ON TABLE  obs.raw_payload IS 'Réponse brute d''un fournisseur, conservée pour reproduire les transformations.';
COMMENT ON COLUMN obs.raw_payload.supplier_id     IS 'Fournisseur interrogé.';
COMMENT ON COLUMN obs.raw_payload.series_id       IS 'Série concernée, si la réponse n''en couvre qu''une.';
COMMENT ON COLUMN obs.raw_payload.source_url      IS 'URL ou requête exacte.';
COMMENT ON COLUMN obs.raw_payload.fetched_at      IS 'Instant de récupération.';
COMMENT ON COLUMN obs.raw_payload.http_status     IS 'Code HTTP reçu.';
COMMENT ON COLUMN obs.raw_payload.content_type    IS 'Type MIME reçu.';
COMMENT ON COLUMN obs.raw_payload.sha256          IS 'Empreinte SHA-256 du contenu : évite les doublons et prouve l''intégrité.';
COMMENT ON COLUMN obs.raw_payload.content         IS 'Contenu brut, quand le stockage est autorisé.';
COMMENT ON COLUMN obs.raw_payload.storage_path    IS 'Chemin hors base (data/local/…) quand le contenu n''est pas mis en base.';
COMMENT ON COLUMN obs.raw_payload.storage_allowed IS 'Droit de stockage du fournisseur au moment de la récupération (copie de ref.supplier.storage_allowed).';
COMMENT ON COLUMN obs.raw_payload.note            IS 'Remarque libre.';

CREATE TABLE obs.vintage (
  vintage_id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  series_id        integer NOT NULL REFERENCES catalog.series,
  available_at     timestamptz NOT NULL,
  scheduled_at     timestamptz,
  release_stage    ref.release_stage NOT NULL DEFAULT 'unspecified',
  publication_type ref.publication_type NOT NULL DEFAULT 'standard',
  supplier_id      integer NOT NULL REFERENCES ref.supplier,
  retrieved_at     timestamptz NOT NULL DEFAULT now(),
  payload_id       bigint REFERENCES obs.raw_payload,
  is_reconstructed boolean NOT NULL DEFAULT false,
  note             text,
  UNIQUE (series_id, available_at, release_stage, publication_type)
);
COMMENT ON TABLE  obs.vintage IS 'Une publication d''une série : l''ensemble des valeurs connues à un instant donné.';
COMMENT ON COLUMN obs.vintage.available_at     IS 'Instant où l''information devient disponible (heure de publication, ou heure d''arrivée chez le fournisseur si elle est plus tardive). Clé de toute requête point-in-time.';
COMMENT ON COLUMN obs.vintage.scheduled_at     IS 'Instant annoncé au calendrier, s''il existe.';
COMMENT ON COLUMN obs.vintage.release_stage    IS 'Stade de cette publication : flash, p1, final, révision saisonnière, mise à jour de nowcast…';
COMMENT ON COLUMN obs.vintage.publication_type IS 'standard, republication (€STR republiée à 09:00 CET) ou correction.';
COMMENT ON COLUMN obs.vintage.supplier_id      IS 'Fournisseur qui a livré les valeurs.';
COMMENT ON COLUMN obs.vintage.retrieved_at     IS 'Instant où nous avons récupéré la publication.';
COMMENT ON COLUMN obs.vintage.payload_id       IS 'Données brutes d''origine.';
COMMENT ON COLUMN obs.vintage.is_reconstructed IS 'true si le vintage est reconstitué après coup (ex. archive ALFRED, archive GDPNow avant T2 2014) et non capté en direct.';
COMMENT ON COLUMN obs.vintage.note             IS 'Remarque libre.';

CREATE INDEX vintage_series_available_idx ON obs.vintage (series_id, available_at DESC);

CREATE TABLE obs.contract (
  contract_id        integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  series_id          integer NOT NULL REFERENCES catalog.series,
  root_symbol        text NOT NULL,
  contract_month     date NOT NULL CHECK (extract(day FROM contract_month) = 1),
  first_trade_date   date,
  last_trade_date    date,
  expiry_date        date,
  tick_size          numeric,
  tick_value         numeric,
  currency           char(3),
  notional           numeric,
  ctd_isin           text,
  conversion_factor  numeric,
  UNIQUE (series_id, root_symbol, contract_month)
);
COMMENT ON TABLE  obs.contract IS 'Échéances des contrats à terme (FGBL, ZN, BZ, B). Sert à gérer le roll et, si besoin, CTD et facteur de conversion pour la DV01.';
COMMENT ON COLUMN obs.contract.root_symbol       IS 'Symbole racine du contrat.';
COMMENT ON COLUMN obs.contract.contract_month    IS 'Mois d''échéance (premier jour du mois).';
COMMENT ON COLUMN obs.contract.first_trade_date  IS 'Premier jour de cotation.';
COMMENT ON COLUMN obs.contract.last_trade_date   IS 'Dernier jour de cotation.';
COMMENT ON COLUMN obs.contract.expiry_date       IS 'Date d''échéance ou de livraison.';
COMMENT ON COLUMN obs.contract.tick_size         IS 'Pas de cotation, dans l''unité du prix.';
COMMENT ON COLUMN obs.contract.tick_value        IS 'Valeur d''un tick dans la devise du contrat.';
COMMENT ON COLUMN obs.contract.currency          IS 'Devise ISO 4217.';
COMMENT ON COLUMN obs.contract.notional          IS 'Nominal du contrat.';
COMMENT ON COLUMN obs.contract.ctd_isin          IS 'ISIN du titre le moins cher à livrer, si connu.';
COMMENT ON COLUMN obs.contract.conversion_factor IS 'Facteur de conversion du CTD.';

CREATE TABLE obs.observation (
  observation_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vintage_id     bigint NOT NULL REFERENCES obs.vintage ON DELETE CASCADE,
  series_id      integer NOT NULL REFERENCES catalog.series,
  period_start   date NOT NULL,
  period_end     date NOT NULL,
  observed_at    timestamptz,
  value          numeric,
  unit_code      text NOT NULL REFERENCES ref.unit,
  quote_type     ref.quote_type NOT NULL,
  price_basis    ref.price_basis NOT NULL DEFAULT 'not_applicable',
  contract_id    integer REFERENCES obs.contract,
  missing_reason text,
  CONSTRAINT period_order   CHECK (period_end >= period_start),
  CONSTRAINT value_or_reason CHECK (value IS NOT NULL OR missing_reason IS NOT NULL)
);
COMMENT ON TABLE  obs.observation IS 'Valeur d''une période de référence dans une publication donnée. La même période apparaît une fois par vintage.';
COMMENT ON COLUMN obs.observation.vintage_id     IS 'Publication qui contient la valeur.';
COMMENT ON COLUMN obs.observation.series_id      IS 'Série (dupliquée depuis le vintage pour indexer directement).';
COMMENT ON COLUMN obs.observation.period_start   IS 'Début de la période de référence économique (premier jour du mois pour une série mensuelle, jour de séance pour une série quotidienne).';
COMMENT ON COLUMN obs.observation.period_end     IS 'Fin de la période de référence.';
COMMENT ON COLUMN obs.observation.observed_at    IS 'Horodatage précis pour un prix intraday ou un relevé de séance ; NULL pour une statistique.';
COMMENT ON COLUMN obs.observation.value          IS 'Valeur dans l''unité unit_code. NULL si la valeur manque, avec missing_reason.';
COMMENT ON COLUMN obs.observation.unit_code      IS 'Unité de la valeur stockée.';
COMMENT ON COLUMN obs.observation.quote_type     IS 'Nature de la valeur : valeur publiée, fixing, settlement, mid…';
COMMENT ON COLUMN obs.observation.price_basis    IS 'clean, dirty, yield, ou not_applicable.';
COMMENT ON COLUMN obs.observation.contract_id    IS 'Échéance cotée, pour un contrat à terme.';
COMMENT ON COLUMN obs.observation.missing_reason IS 'Pourquoi la valeur manque (ex. « indice d''octobre 2025 non publié par le BLS »).';

CREATE UNIQUE INDEX observation_unique_idx
  ON obs.observation (vintage_id, period_start, observed_at, contract_id) NULLS NOT DISTINCT;
CREATE INDEX observation_series_period_idx ON obs.observation (series_id, period_start, vintage_id);
CREATE INDEX observation_observed_at_brin  ON obs.observation USING brin (observed_at);

CREATE FUNCTION obs.observation_series_matches() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.series_id IS DISTINCT FROM (SELECT series_id FROM obs.vintage WHERE vintage_id = NEW.vintage_id) THEN
    RAISE EXCEPTION 'observation.series_id (%) differs from its vintage series', NEW.series_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER observation_series_matches
  BEFORE INSERT OR UPDATE ON obs.observation
  FOR EACH ROW EXECUTE FUNCTION obs.observation_series_matches();

CREATE TABLE obs.release_schedule (
  series_id      integer NOT NULL REFERENCES catalog.series,
  period_start   date NOT NULL,
  release_stage  ref.release_stage NOT NULL DEFAULT 'unspecified',
  scheduled_at   timestamptz NOT NULL,
  source_url     text,
  captured_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (series_id, period_start, release_stage, captured_at)
);
COMMENT ON TABLE  obs.release_schedule IS 'Calendrier annoncé des publications. Une date peut changer : chaque relevé du calendrier est gardé (captured_at).';
COMMENT ON COLUMN obs.release_schedule.period_start  IS 'Période de référence annoncée.';
COMMENT ON COLUMN obs.release_schedule.release_stage IS 'Stade annoncé.';
COMMENT ON COLUMN obs.release_schedule.scheduled_at  IS 'Date et heure annoncées.';
COMMENT ON COLUMN obs.release_schedule.source_url    IS 'Page du calendrier lue.';
COMMENT ON COLUMN obs.release_schedule.captured_at   IS 'Instant du relevé.';

CREATE TABLE obs.consensus (
  consensus_id  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  series_id     integer NOT NULL REFERENCES catalog.series,
  period_start  date NOT NULL,
  release_stage ref.release_stage NOT NULL DEFAULT 'unspecified',
  value         numeric NOT NULL,
  unit_code     text NOT NULL REFERENCES ref.unit,
  transform     text NOT NULL,
  source        text NOT NULL,
  captured_at   timestamptz NOT NULL,
  note          text,
  UNIQUE (series_id, period_start, release_stage, source, captured_at)
);
COMMENT ON TABLE  obs.consensus IS 'Consensus pré-annonce (à fournir par Amundi). La surprise vaut S = A − C⁻ ; ce n''est pas l''innovation probabiliste u = A − E[A | F⁻].';
COMMENT ON COLUMN obs.consensus.period_start  IS 'Période de référence visée.';
COMMENT ON COLUMN obs.consensus.release_stage IS 'Stade visé (le consensus porte en général sur la première publication).';
COMMENT ON COLUMN obs.consensus.value         IS 'Valeur du consensus.';
COMMENT ON COLUMN obs.consensus.unit_code     IS 'Unité du consensus.';
COMMENT ON COLUMN obs.consensus.transform     IS 'Grandeur visée : level, mom_pct, yoy_pct, change_thousands… Un consensus MoM SA ne se compare pas à un YoY NSA.';
COMMENT ON COLUMN obs.consensus.source        IS 'Origine du consensus.';
COMMENT ON COLUMN obs.consensus.captured_at   IS 'Instant du relevé ; doit précéder la publication pour compter comme C⁻.';
COMMENT ON COLUMN obs.consensus.note          IS 'Remarque libre.';

-- Requêtes point-in-time.

CREATE FUNCTION obs.observations_as_of(p_series_id integer, p_as_of timestamptz)
RETURNS TABLE (
  period_start date, period_end date, observed_at timestamptz, value numeric,
  unit_code text, quote_type ref.quote_type, missing_reason text,
  vintage_id bigint, available_at timestamptz, release_stage ref.release_stage,
  publication_type ref.publication_type
)
LANGUAGE sql STABLE AS $$
  SELECT DISTINCT ON (o.period_start, o.observed_at, o.contract_id)
         o.period_start, o.period_end, o.observed_at, o.value, o.unit_code, o.quote_type,
         o.missing_reason, v.vintage_id, v.available_at, v.release_stage, v.publication_type
  FROM obs.observation o
  JOIN obs.vintage v USING (vintage_id)
  WHERE o.series_id = p_series_id
    AND v.available_at <= p_as_of
  ORDER BY o.period_start, o.observed_at, o.contract_id, v.available_at DESC, v.vintage_id DESC
$$;
COMMENT ON FUNCTION obs.observations_as_of(integer, timestamptz) IS 'Valeurs connues à l''instant p_as_of : pour chaque période, le dernier vintage disponible avant ou à p_as_of.';

CREATE VIEW obs.v_first_release AS
SELECT DISTINCT ON (o.series_id, o.period_start, o.observed_at, o.contract_id)
       o.series_id, o.period_start, o.period_end, o.observed_at, o.contract_id, o.value, o.unit_code,
       o.quote_type, v.vintage_id, v.available_at, v.release_stage
FROM obs.observation o
JOIN obs.vintage v USING (vintage_id)
ORDER BY o.series_id, o.period_start, o.observed_at, o.contract_id, v.available_at, v.vintage_id;
COMMENT ON VIEW obs.v_first_release IS 'Première valeur publiée de chaque période (valeur initialement calculable, utile pour définir des labels sans révision).';

CREATE VIEW obs.v_latest AS
SELECT DISTINCT ON (o.series_id, o.period_start, o.observed_at, o.contract_id)
       o.series_id, o.period_start, o.period_end, o.observed_at, o.contract_id, o.value, o.unit_code,
       o.quote_type, v.vintage_id, v.available_at, v.release_stage
FROM obs.observation o
JOIN obs.vintage v USING (vintage_id)
ORDER BY o.series_id, o.period_start, o.observed_at, o.contract_id, v.available_at DESC, v.vintage_id DESC;
COMMENT ON VIEW obs.v_latest IS 'Dernière valeur connue de chaque période (historique révisé). Pour un exercice rétrospectif explicitement nommé, pas pour une validation point-in-time.';

CREATE VIEW obs.v_surprise AS
SELECT f.series_id, f.period_start, f.release_stage, f.available_at,
       f.value AS actual, c.value AS consensus, f.value - c.value AS surprise,
       f.unit_code, c.unit_code AS consensus_unit_code, c.transform, c.source, c.captured_at
FROM obs.v_first_release f
JOIN LATERAL (
  SELECT * FROM obs.consensus c
  WHERE c.series_id = f.series_id
    AND c.period_start = f.period_start
    AND c.captured_at < f.available_at
  ORDER BY c.captured_at DESC
  LIMIT 1
) c ON true;
COMMENT ON VIEW obs.v_surprise IS 'Surprise S = A − C⁻ : première publication moins dernier consensus relevé avant la publication. Ne compare que des unités identiques : vérifier unit_code = consensus_unit_code et transform.';
