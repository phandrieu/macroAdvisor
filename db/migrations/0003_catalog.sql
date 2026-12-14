-- 0003 — Catalogue des séries (feuille « Données » du classeur de revue).
--
-- Une ligne de la feuille Données devient :
--   catalog.series                  identité, nature, mesure, calendrier, historique, fiabilité, pertinence, suivi ;
--   catalog.series_revision_policy  stade déclaré et politique de révision, séparés (constat F001) ;
--   catalog.series_supply           bloc « Fournisseur » : ce qu'on obtient réellement et avec quel délai ;
--   catalog.series_official_code    codes officiels, un par base (BLS, FRED, ECB Data Portal…) ;
--   catalog.series_link             liens, un par ligne de cellule ;
--   catalog.series_regime           régimes candidats (hypothèses) ;
--   catalog.series_relation         séries d'entrée et séries liées citées dans les remarques ;
--   catalog.series_cell_to_verify   chaque cellule qui contient « À vérifier ».
-- Les colonnes « reprises » des feuilles Producteurs et Fournisseurs ne sont pas dupliquées :
-- la vue catalog.v_series_sheet les reconstitue.

CREATE TABLE catalog.series (
  series_id                  integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code                       text NOT NULL UNIQUE CHECK (code ~ '^D-[0-9]{4}$'),
  identifier                 text NOT NULL UNIQUE CHECK (identifier ~ '^[A-Z]+(-[A-Z0-9]+)+$'),
  name                       text NOT NULL,
  description                text,
  producer_id                integer NOT NULL REFERENCES ref.producer,
  geo_zone                   text NOT NULL REFERENCES ref.geo_zone,
  sector_scope               text,
  -- Nature et marché
  nature                     ref.nature NOT NULL,
  executability              ref.executability NOT NULL,
  tradable_instrument        text,
  -- Mesure
  unit_code                  text NOT NULL REFERENCES ref.unit,
  unit_label                 text NOT NULL,
  market_transform           text,
  seasonal_adjustment        ref.seasonal_adjustment NOT NULL,
  -- Calendrier
  frequency                  ref.frequency NOT NULL,
  publication_mode           ref.publication_mode NOT NULL,
  date_rule                  text,
  release_time               time,
  release_time_text          text,
  release_timezone           text,
  release_timezone_label     text,
  publication_lag_days       integer CHECK (publication_lag_days >= 0),
  -- Historique
  history_available          ref.tri_state NOT NULL,
  history_start_text         text,
  -- Fiabilité de la valeur
  measurement_mode           ref.measurement_mode NOT NULL,
  published_error_margin     text,
  reality_vs_data            text,
  -- Référence
  official_code_text         text,
  -- Pertinence
  why_it_matters             text,
  documented_market_reaction text,
  argument_source            text,
  regimes_text               text,
  priority                   ref.priority NOT NULL,
  consensus_note             text,
  -- Producteur : précision propre à la série
  control_framework_override text,
  -- Suivi
  remark                     text,
  status                     ref.row_status NOT NULL,
  source_row                 integer,
  search                     tsvector,
  CONSTRAINT release_time_known CHECK (release_time IS NOT NULL OR release_time_text IS NOT NULL)
);
COMMENT ON TABLE  catalog.series IS 'Une série du Rate Strategist par ligne. Une ligne = une seule série (même valeur chez un autre fournisseur avec un autre délai : même ligne ; valeur différente : autre ligne).';
COMMENT ON COLUMN catalog.series.series_id                  IS 'Clé technique, utilisée par les tables d''observations.';
COMMENT ON COLUMN catalog.series.code                       IS 'Code court D-XXXX : clé de la donnée.';
COMMENT ON COLUMN catalog.series.identifier                 IS 'Identifiant lisible GÉO-PRODUCTEUR-SÉRIE, puis périmètre (HEA, COR), correction (SA, NSA) ou stade (FLASH, FINAL, P1). Sans régime macro.';
COMMENT ON COLUMN catalog.series.name                       IS 'Nom de la donnée (une seule série par ligne).';
COMMENT ON COLUMN catalog.series.description                IS 'Ce que mesure la donnée, deux phrases au plus.';
COMMENT ON COLUMN catalog.series.producer_id                IS 'Qui construit la donnée.';
COMMENT ON COLUMN catalog.series.geo_zone                   IS 'Zone couverte.';
COMMENT ON COLUMN catalog.series.sector_scope               IS 'Partie de l''économie ou du marché couverte.';
COMMENT ON COLUMN catalog.series.nature                     IS 'Comment la valeur est obtenue.';
COMMENT ON COLUMN catalog.series.executability              IS 'Peut-on passer un ordre à cette valeur ?';
COMMENT ON COLUMN catalog.series.tradable_instrument        IS 'Instrument(s) négociable(s) associé(s), ou « Aucun instrument direct ». Convention de marché à valider.';
COMMENT ON COLUMN catalog.series.unit_code                  IS 'Unité de publication normalisée.';
COMMENT ON COLUMN catalog.series.unit_label                 IS 'Texte exact de la colonne Unité, précisions comprises.';
COMMENT ON COLUMN catalog.series.market_transform           IS 'Calcul que le marché regarde : niveau, variation mensuelle, variation annuelle, variation en bp…';
COMMENT ON COLUMN catalog.series.seasonal_adjustment        IS 'Série corrigée des variations saisonnières ?';
COMMENT ON COLUMN catalog.series.frequency                  IS 'Rythme auquel une nouvelle valeur existe.';
COMMENT ON COLUMN catalog.series.publication_mode           IS 'Date de sortie connue à l''avance ?';
COMMENT ON COLUMN catalog.series.date_rule                  IS 'Règle de date, puis prochaines dates connues.';
COMMENT ON COLUMN catalog.series.release_time               IS 'Heure de publication quand elle est fixe (HH:MM).';
COMMENT ON COLUMN catalog.series.release_time_text          IS 'Plage horaire ou précision quand l''heure n''est pas fixe (prix en continu, settlement…).';
COMMENT ON COLUMN catalog.series.release_timezone           IS 'Fuseau IANA dérivé du libellé (America/New_York, Europe/Berlin, Europe/London, UTC). NULL = à vérifier.';
COMMENT ON COLUMN catalog.series.release_timezone_label     IS 'Libellé d''origine du fuseau.';
COMMENT ON COLUMN catalog.series.publication_lag_days       IS 'Jours calendaires entre fin de période et publication, mesuré sur octobre 2026. 0 = pendant la période ou le jour même. NULL = à vérifier.';
COMMENT ON COLUMN catalog.series.history_available          IS 'Existe-t-il une série historique récupérable ?';
COMMENT ON COLUMN catalog.series.history_start_text         IS 'Début de l''historique (date ou année, texte d''origine).';
COMMENT ON COLUMN catalog.series.measurement_mode           IS 'Sur quoi la valeur repose.';
COMMENT ON COLUMN catalog.series.published_error_margin     IS 'Incertitude chiffrée par le producteur, ou « Aucune … ». Pour GDPNow, vérifier RMSE vs MSE (Données!AE21).';
COMMENT ON COLUMN catalog.series.reality_vs_data            IS 'Colonne « Réalité vs donnée » (vide dans la version reçue).';
COMMENT ON COLUMN catalog.series.official_code_text         IS 'Texte exact de la colonne Code officiel ; détail dans catalog.series_official_code.';
COMMENT ON COLUMN catalog.series.why_it_matters             IS 'Pourquoi un gérant obligataire regarde la donnée.';
COMMENT ON COLUMN catalog.series.documented_market_reaction IS 'Réaction de marché mesurée dans la littérature, avec l''auteur. Conclusion rapportée, pas coefficient validé.';
COMMENT ON COLUMN catalog.series.argument_source            IS 'Source des deux champs précédents (auteurs et année, ou notes datées).';
COMMENT ON COLUMN catalog.series.regimes_text               IS 'Texte exact de la colonne Régime(s) candidat(s) ; détail dans catalog.series_regime.';
COMMENT ON COLUMN catalog.series.priority                   IS 'Une surprise peut-elle fortement impacter le portefeuille ? Pas de rang universel : dépend du résultat choisi.';
COMMENT ON COLUMN catalog.series.consensus_note             IS 'Colonne « Consensus (à remplir par Amundi) ». Les valeurs de consensus datées vont dans obs.consensus.';
COMMENT ON COLUMN catalog.series.control_framework_override IS 'Cadre de contrôle propre à la série quand il diffère de celui du producteur.';
COMMENT ON COLUMN catalog.series.remark                     IS 'Ce qu''il faut savoir avant d''utiliser la ligne.';
COMMENT ON COLUMN catalog.series.status                     IS 'Rempli : aucune cellule à vérifier. Partiel : il en reste. Validé : relu.';
COMMENT ON COLUMN catalog.series.source_row                 IS 'Ligne d''origine dans la feuille Données.';
COMMENT ON COLUMN catalog.series.search                     IS 'Index plein texte (français, sans accents) tenu à jour par trigger.';

CREATE INDEX series_producer_idx ON catalog.series (producer_id);
CREATE INDEX series_search_idx   ON catalog.series USING gin (search);

CREATE TABLE catalog.series_revision_policy (
  series_id           integer PRIMARY KEY REFERENCES catalog.series ON DELETE CASCADE,
  declared_stage      ref.publication_stage NOT NULL,
  is_revised          ref.tri_state NOT NULL,
  revision_rules      text,
  revision_schedule   text,
  revision_depth      text,
  archives_available  ref.tri_state NOT NULL,
  archive_location    text,
  mean_revision       text
);
COMMENT ON TABLE  catalog.series_revision_policy IS 'Bloc Révisions. Le stade déclaré et la politique de révision sont séparés : un mois peut être « définitif » et la série révisée chaque année (constat F001).';
COMMENT ON COLUMN catalog.series_revision_policy.declared_stage     IS 'Stade de publication déclaré.';
COMMENT ON COLUMN catalog.series_revision_policy.is_revised         IS 'La valeur peut-elle changer après le jour de publication ?';
COMMENT ON COLUMN catalog.series_revision_policy.revision_rules     IS 'Colonne « Règles de révision » (vide dans la version reçue).';
COMMENT ON COLUMN catalog.series_revision_policy.revision_schedule  IS 'Quand la valeur est révisée, ou « Aucune révision ».';
COMMENT ON COLUMN catalog.series_revision_policy.revision_depth     IS 'Jusqu''où une révision remonte.';
COMMENT ON COLUMN catalog.series_revision_policy.archives_available IS 'Peut-on retrouver la première publication ?';
COMMENT ON COLUMN catalog.series_revision_policy.archive_location   IS 'Où trouver les premières publications (texte d''origine ; liens aussi dans catalog.series_link).';
COMMENT ON COLUMN catalog.series_revision_policy.mean_revision      IS 'Révision moyenne publiée avec sa période, ou « Aucune révision ».';

CREATE TABLE catalog.series_supply (
  series_id               integer PRIMARY KEY REFERENCES catalog.series ON DELETE CASCADE,
  supplier_id             integer NOT NULL REFERENCES ref.supplier,
  obtained_frequency_text text,
  value_retained          text,
  quote_type              ref.quote_type,
  supplier_delay_text     text,
  supplier_delay_minutes  integer CHECK (supplier_delay_minutes >= 0),
  history_at_frequency    text
);
COMMENT ON TABLE  catalog.series_supply IS 'Bloc Fournisseur : un seul fournisseur par série.';
COMMENT ON COLUMN catalog.series_supply.supplier_id             IS 'Canal de récupération (peut être le producteur).';
COMMENT ON COLUMN catalog.series_supply.obtained_frequency_text IS 'Rythme réellement obtenu chez ce fournisseur.';
COMMENT ON COLUMN catalog.series_supply.value_retained          IS 'Valeur donnée pour chaque période : valeur publiée, fixing, settlement, dernière valeur de séance…';
COMMENT ON COLUMN catalog.series_supply.quote_type              IS 'Nature normalisée de cette valeur. NULL = à vérifier ou pas d''accès.';
COMMENT ON COLUMN catalog.series_supply.supplier_delay_text     IS 'Délai chez le fournisseur, texte d''origine.';
COMMENT ON COLUMN catalog.series_supply.supplier_delay_minutes  IS 'Délai en minutes quand il est chiffré ; 0 quand le fournisseur est le producteur.';
COMMENT ON COLUMN catalog.series_supply.history_at_frequency    IS 'Depuis quand on a l''historique à cette fréquence.';

CREATE INDEX series_supply_supplier_idx ON catalog.series_supply (supplier_id);

CREATE TABLE catalog.series_official_code (
  series_id integer NOT NULL REFERENCES catalog.series ON DELETE CASCADE,
  namespace text NOT NULL,
  code      text NOT NULL,
  note      text,
  PRIMARY KEY (series_id, namespace, code)
);
COMMENT ON TABLE  catalog.series_official_code IS 'Codes sous lesquels une base range la série (BLS, FRED, Eurostat, ECB Data Portal, CME Globex, Yahoo Finance, ISIN…).';
COMMENT ON COLUMN catalog.series_official_code.namespace IS 'Base ou système de codification.';
COMMENT ON COLUMN catalog.series_official_code.code      IS 'Code dans cette base.';
COMMENT ON COLUMN catalog.series_official_code.note      IS 'Précision (borne haute, colonne d''un fichier…).';
CREATE INDEX series_official_code_lookup_idx ON catalog.series_official_code (lower(code));

CREATE TABLE catalog.series_link (
  series_id integer NOT NULL REFERENCES catalog.series ON DELETE CASCADE,
  kind      ref.series_link_kind NOT NULL,
  position  smallint NOT NULL,
  url       text NOT NULL CHECK (url ~ '^https?://'),
  label     text,
  PRIMARY KEY (series_id, kind, position)
);
COMMENT ON TABLE  catalog.series_link IS 'Liens d''une série, un par ligne de cellule : méthodologie, calendrier, source de l''argumentaire, archives.';
COMMENT ON COLUMN catalog.series_link.position IS 'Ordre dans la cellule d''origine (1 = premier).';
COMMENT ON COLUMN catalog.series_link.label    IS 'Texte qui accompagne le lien dans la cellule, s''il y en a.';

CREATE TABLE catalog.series_regime (
  series_id   integer NOT NULL REFERENCES catalog.series ON DELETE CASCADE,
  regime_code text NOT NULL REFERENCES ref.regime,
  PRIMARY KEY (series_id, regime_code)
);
COMMENT ON TABLE catalog.series_regime IS 'Régimes candidats d''une série. Hypothèses économiques à tester (colonne AM), pas des relations identifiées.';

CREATE TABLE catalog.series_relation (
  series_id         integer NOT NULL REFERENCES catalog.series ON DELETE CASCADE,
  related_code      text NOT NULL CHECK (related_code ~ '^D-[0-9]{4}$'),
  related_series_id integer REFERENCES catalog.series ON DELETE SET NULL,
  kind              text NOT NULL CHECK (kind IN ('input', 'mentioned')),
  PRIMARY KEY (series_id, related_code, kind)
);
COMMENT ON TABLE  catalog.series_relation IS 'Relations entre séries : entrées d''un calcul interne (BTP–Bund ← D-0361, D-0355) ou série citée dans une remarque.';
COMMENT ON COLUMN catalog.series_relation.related_code      IS 'Code de la série liée, même si elle n''est pas encore au catalogue (backlog).';
COMMENT ON COLUMN catalog.series_relation.related_series_id IS 'Série liée quand elle est au catalogue.';
COMMENT ON COLUMN catalog.series_relation.kind              IS 'input : entrée d''un calcul ; mentioned : citée dans la remarque.';

CREATE TABLE catalog.series_cell_to_verify (
  series_id    integer NOT NULL REFERENCES catalog.series ON DELETE CASCADE,
  column_label text NOT NULL,
  column_letter text NOT NULL CHECK (column_letter ~ '^[A-Z]{1,2}$'),
  original_text text NOT NULL,
  PRIMARY KEY (series_id, column_letter)
);
COMMENT ON TABLE  catalog.series_cell_to_verify IS 'Cellules de la feuille Données qui contiennent « À vérifier ». Remplace la formule « Cellules à vérifier ».';
COMMENT ON COLUMN catalog.series_cell_to_verify.column_label  IS 'Intitulé de la colonne.';
COMMENT ON COLUMN catalog.series_cell_to_verify.column_letter IS 'Lettre de la colonne dans la feuille Données.';
COMMENT ON COLUMN catalog.series_cell_to_verify.original_text IS 'Contenu exact de la cellule.';

CREATE TABLE catalog.field_dictionary (
  number         integer PRIMARY KEY,
  sheet          text NOT NULL,
  block          text,
  column_label   text NOT NULL,
  question       text,
  allowed_values text,
  previous_column text,
  remarks        text,
  target_table   text,
  target_column  text,
  UNIQUE (sheet, column_label)
);
COMMENT ON TABLE  catalog.field_dictionary IS 'Dictionnaire des colonnes (feuille Variables) et colonne de la base qui stocke chaque champ.';
COMMENT ON COLUMN catalog.field_dictionary.number          IS 'N° du dictionnaire.';
COMMENT ON COLUMN catalog.field_dictionary.sheet           IS 'Feuille d''origine : Données, Producteurs, Fournisseurs.';
COMMENT ON COLUMN catalog.field_dictionary.block           IS 'Bloc de colonnes.';
COMMENT ON COLUMN catalog.field_dictionary.column_label    IS 'Intitulé de la colonne.';
COMMENT ON COLUMN catalog.field_dictionary.question        IS 'Question à laquelle la colonne répond.';
COMMENT ON COLUMN catalog.field_dictionary.allowed_values  IS 'Valeurs autorisées.';
COMMENT ON COLUMN catalog.field_dictionary.previous_column IS 'Ancienne colonne (tableau précédent).';
COMMENT ON COLUMN catalog.field_dictionary.remarks         IS 'Remarques.';
COMMENT ON COLUMN catalog.field_dictionary.target_table    IS 'Table de la base qui stocke le champ (NULL = calculé).';
COMMENT ON COLUMN catalog.field_dictionary.target_column   IS 'Colonne de la base qui stocke le champ.';

-- Index plein texte : configuration française sans accents.
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE TEXT SEARCH CONFIGURATION public.fr_unaccent (COPY = pg_catalog.french);
ALTER TEXT SEARCH CONFIGURATION public.fr_unaccent
  ALTER MAPPING FOR hword, hword_part, word WITH unaccent, french_stem;
COMMENT ON TEXT SEARCH CONFIGURATION public.fr_unaccent IS 'Français, insensible aux accents : « revision » trouve « révision ».';

CREATE FUNCTION catalog.series_search_refresh() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.search :=
    setweight(to_tsvector('public.fr_unaccent', coalesce(NEW.code, '') || ' ' || coalesce(NEW.identifier, '') || ' ' || coalesce(NEW.name, '')), 'A') ||
    setweight(to_tsvector('public.fr_unaccent', coalesce(NEW.description, '') || ' ' || coalesce(NEW.sector_scope, '') || ' ' || coalesce(NEW.tradable_instrument, '')), 'B') ||
    setweight(to_tsvector('public.fr_unaccent', coalesce(NEW.why_it_matters, '') || ' ' || coalesce(NEW.documented_market_reaction, '') || ' ' || coalesce(NEW.regimes_text, '')), 'C') ||
    setweight(to_tsvector('public.fr_unaccent', coalesce(NEW.remark, '') || ' ' || coalesce(NEW.official_code_text, '')), 'D');
  RETURN NEW;
END $$;

CREATE TRIGGER series_search_refresh
  BEFORE INSERT OR UPDATE ON catalog.series
  FOR EACH ROW EXECUTE FUNCTION catalog.series_search_refresh();
