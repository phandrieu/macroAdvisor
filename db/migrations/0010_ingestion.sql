-- Ingestion des valeurs depuis les API publiques (python -m db ingest).
-- Fournisseurs effectivement interrogés, route retenue pour chaque série, journal des exécutions.
-- La route de chaque série est déclarée dans db/ingest/routes.py et recopiée ici à chaque ingestion.

-- Fournisseurs interrogés par l'ingestion et absents de la feuille Fournisseurs.
-- Droits lus chez chaque fournisseur le 14/12/2026 (voir data/sources/api_sources.json).
INSERT INTO ref.supplier (name, api_available, api_name, api_limits, student_access, licence_type,
                          storage_allowed, redistribution_allowed, commercial_use_allowed, ai_use_allowed,
                          cost, terms_urls, remark)
VALUES
  ('FRED / ALFRED (Fed de St. Louis)', 'oui', 'FRED API v1', '120 requêtes par minute, clé FRED_API_KEY',
   'oui', 'reutilisation_libre_conditions', 'oui', 'non_precise', 'non_precise', 'non_precise', 'gratuit',
   ARRAY['https://fred.stlouisfed.org/docs/api/terms_of_use.html'],
   'Les droits dépendent de la série d''origine (tag FRED : domaine public ou « copyrighted: citation required »). Voir catalog.series_source.licence.'),
  ('Bundesbank (API statistique SDMX)', 'oui', 'Bundesbank Statistics REST API', 'Non précisées',
   'oui', 'reutilisation_libre_conditions', 'non_precise', 'oui', 'oui', 'non_precise', 'gratuit',
   ARRAY['https://www.bundesbank.de/en/statistics/time-series-databases/help-for-sdmx-web-service'],
   'Réutilisation gratuite, y compris commerciale, en citant la source et sans modifier les données. Stockage et usage par une IA non mentionnés.'),
  ('Bonds API (bonds-api.com)', 'oui', 'Bonds API REST v1', 'Starter : 1 000 requêtes par mois, 60 par minute ; clé BONDS_API_KEY',
   'a_verifier', 'a_verifier', 'a_verifier', 'a_verifier', 'a_verifier', 'a_verifier', 'payant',
   ARRAY['https://bonds-api.com/docs'],
   'Conditions d''utilisation non publiées dans la documentation. Sources amont citées par l''API : us_treasury, worldgovbonds, investing.com, tradingeconomics, qui ont leurs propres conditions.')
ON CONFLICT (name) DO NOTHING;

-- Réponses brutes : contenu conservé seulement si le fournisseur autorise le stockage et si la réponse est
-- légère (1 Mo au plus, voir db/ingest/store.py) ; sinon l'empreinte SHA-256 suffit à tracer la récupération.
ALTER TABLE obs.raw_payload DROP CONSTRAINT payload_kept;
ALTER TABLE obs.raw_payload ADD CONSTRAINT content_needs_storage_right
  CHECK (content IS NULL OR storage_allowed = 'oui');
COMMENT ON COLUMN obs.raw_payload.content IS 'Contenu brut, conservé seulement si le stockage est autorisé (storage_allowed = oui) et la réponse légère ; sinon NULL et seule l''empreinte reste.';

CREATE TABLE catalog.series_source (
  series_id             integer PRIMARY KEY REFERENCES catalog.series ON DELETE CASCADE,
  access_status         text NOT NULL CHECK (access_status IN ('direct', 'substitut')),
  supplier_id           integer NOT NULL REFERENCES ref.supplier,
  adapter               text NOT NULL,
  source_key            text NOT NULL,
  source_url            text NOT NULL,
  substitute_label      text,
  value_unit_code       text NOT NULL REFERENCES ref.unit,
  quote_type            ref.quote_type NOT NULL,
  vintage_method        text NOT NULL CHECK (vintage_method IN ('alfred', 'per_period')),
  history_start         date NOT NULL,
  licence               text NOT NULL,
  remark                text,
  last_run_at           timestamptz,
  last_success_at       timestamptz,
  last_error            text,
  last_period           date,
  CONSTRAINT substitute_is_labelled CHECK (access_status = 'direct' OR substitute_label IS NOT NULL)
);
COMMENT ON TABLE  catalog.series_source IS 'Route d''ingestion retenue pour chaque série : fournisseur, clé chez le fournisseur, méthode de vintage, licence. Déclarée dans db/ingest/routes.py, recopiée à chaque ingestion.';
COMMENT ON COLUMN catalog.series_source.series_id        IS 'Série du catalogue alimentée par cette route.';
COMMENT ON COLUMN catalog.series_source.access_status    IS 'direct : la série du catalogue elle-même. substitut : la série gratuite la plus proche, qui n''est pas la même donnée.';
COMMENT ON COLUMN catalog.series_source.supplier_id      IS 'Fournisseur effectivement interrogé (peut différer du fournisseur déclaré dans catalog.series_supply).';
COMMENT ON COLUMN catalog.series_source.adapter          IS 'Adaptateur de db/ingest/sources.py (fred_alfred, fred, eurostat, ecb, bundesbank, nyfed_acm, bonds_spread).';
COMMENT ON COLUMN catalog.series_source.source_key       IS 'Identifiant de la série chez le fournisseur (ex. CPIAUCSL, prc_hicp_fpd FLS RCH_A, IT-DE 10Y).';
COMMENT ON COLUMN catalog.series_source.source_url       IS 'URL interrogée, sans clé d''API.';
COMMENT ON COLUMN catalog.series_source.substitute_label IS 'Pour un substitut : ce que la valeur stockée représente réellement.';
COMMENT ON COLUMN catalog.series_source.value_unit_code  IS 'Unité des valeurs stockées par cette route (peut différer de l''unité du catalogue pour un substitut).';
COMMENT ON COLUMN catalog.series_source.quote_type       IS 'Nature des valeurs stockées (valeur publiée, valeur calculée…).';
COMMENT ON COLUMN catalog.series_source.vintage_method   IS 'alfred : un vintage par date de publication ALFRED (révisions conservées). per_period : un vintage par période, daté par le calendrier de publication, plus un vintage de correction si la valeur change.';
COMMENT ON COLUMN catalog.series_source.history_start    IS 'Première période récupérée.';
COMMENT ON COLUMN catalog.series_source.licence          IS 'Conditions de réutilisation lues chez le fournisseur pour cette série.';
COMMENT ON COLUMN catalog.series_source.remark           IS 'Précisions (borne retenue, transformation, limites).';
COMMENT ON COLUMN catalog.series_source.last_run_at      IS 'Dernière tentative d''ingestion.';
COMMENT ON COLUMN catalog.series_source.last_success_at  IS 'Dernière ingestion réussie.';
COMMENT ON COLUMN catalog.series_source.last_error       IS 'Message de la dernière erreur, NULL après un succès.';
COMMENT ON COLUMN catalog.series_source.last_period      IS 'Dernière période de référence stockée.';

CREATE TABLE obs.ingest_run (
  run_id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  series_id          integer NOT NULL REFERENCES catalog.series ON DELETE CASCADE,
  started_at         timestamptz NOT NULL DEFAULT now(),
  finished_at        timestamptz,
  status             text NOT NULL CHECK (status IN ('ok', 'error', 'skipped')),
  vintages_added     integer NOT NULL DEFAULT 0,
  observations_added integer NOT NULL DEFAULT 0,
  payload_id         bigint REFERENCES obs.raw_payload,
  message            text
);
CREATE INDEX ingest_run_series_idx ON obs.ingest_run (series_id, started_at DESC);
COMMENT ON TABLE  obs.ingest_run IS 'Journal de l''ingestion : une ligne par série et par exécution.';
COMMENT ON COLUMN obs.ingest_run.run_id             IS 'Identifiant de l''exécution.';
COMMENT ON COLUMN obs.ingest_run.series_id          IS 'Série traitée.';
COMMENT ON COLUMN obs.ingest_run.started_at         IS 'Début du traitement de la série.';
COMMENT ON COLUMN obs.ingest_run.finished_at        IS 'Fin du traitement.';
COMMENT ON COLUMN obs.ingest_run.status             IS 'ok, error ou skipped (route pas encore due, clé absente).';
COMMENT ON COLUMN obs.ingest_run.vintages_added     IS 'Vintages créés.';
COMMENT ON COLUMN obs.ingest_run.observations_added IS 'Observations créées.';
COMMENT ON COLUMN obs.ingest_run.payload_id         IS 'Charge brute reçue (empreinte, sans contenu).';
COMMENT ON COLUMN obs.ingest_run.message            IS 'Détail ou message d''erreur (sans clé d''API).';

-- Avertissements : la route d'ingestion compte (substitut, unité différente, licence à vérifier).
CREATE OR REPLACE FUNCTION agent.series_warnings(p_series_id integer) RETURNS text[]
LANGUAGE sql STABLE AS $$
  SELECT array_remove(ARRAY[
    CASE WHEN su.storage_allowed IN ('non', 'avec_accord') THEN 'Stockage non autorisé sans accord du fournisseur (' || su.name || ').' END,
    CASE WHEN su.storage_allowed IN ('non_precise', 'a_verifier') THEN 'Droit de stockage non précisé ou à vérifier chez ' || su.name || '.' END,
    CASE WHEN su.ai_use_allowed <> 'oui' THEN 'Usage par une IA : ' || su.ai_use_allowed::text || ' chez ' || su.name || '.' END,
    CASE WHEN src.series_id IS NULL AND (su.name = 'No access' OR sp.value_retained ILIKE 'Aucun accès%') THEN 'Aucun accès aux valeurs pour l''instant.' END,
    CASE WHEN src.access_status = 'substitut' THEN 'Valeurs stockées = substitut, pas la série du catalogue : ' || src.substitute_label || '.' END,
    CASE WHEN src.value_unit_code IS DISTINCT FROM s.unit_code AND src.series_id IS NOT NULL THEN 'Unité des valeurs stockées : ' || src.value_unit_code || ' (catalogue : ' || s.unit_code || ').' END,
    CASE WHEN ssu.ai_use_allowed IS DISTINCT FROM 'oui' AND src.series_id IS NOT NULL THEN 'Valeurs récupérées chez ' || ssu.name || ' : usage par une IA ' || ssu.ai_use_allowed::text || '. Licence : ' || src.licence END,
    CASE WHEN src.last_error IS NOT NULL THEN 'Dernière ingestion en erreur : ' || left(src.last_error, 200) END,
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
  LEFT JOIN catalog.series_source src ON src.series_id = s.series_id
  LEFT JOIN ref.supplier ssu ON ssu.supplier_id = src.supplier_id
  WHERE s.series_id = p_series_id
$$;

-- La fiche série ajoute la route d'ingestion et l'état des valeurs stockées.
ALTER FUNCTION agent.describe_series(text) RENAME TO describe_series_catalog;
COMMENT ON FUNCTION agent.describe_series_catalog(text) IS 'Partie catalogue et revue de la fiche série (appelée par agent.describe_series).';

CREATE FUNCTION agent.describe_series(p_ref text) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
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
      'vintages', (SELECT count(*) FROM obs.vintage WHERE series_id = sid),
      'observations', (SELECT count(*) FROM obs.observation WHERE series_id = sid),
      'first_period', (SELECT min(period_start) FROM obs.observation WHERE series_id = sid),
      'last_period', (SELECT max(period_start) FROM obs.observation WHERE series_id = sid),
      'last_available_at', (SELECT max(available_at) FROM obs.vintage WHERE series_id = sid)));
END $$;
COMMENT ON FUNCTION agent.describe_series(text) IS 'Fiche complète d''une série en JSON : catalogue, révisions, fournisseur et droits, codes, liens, relations, cellules à vérifier, constats de revue, résultats liés, route d''ingestion et valeurs stockées.';

GRANT SELECT ON catalog.series_source, obs.ingest_run TO macro_agent_ro;
GRANT EXECUTE ON FUNCTION agent.describe_series(text), agent.describe_series_catalog(text) TO macro_agent_ro;
