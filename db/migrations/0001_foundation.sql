-- 0001 — Schémas et types énumérés.
--
-- Cinq schémas séparent les responsabilités :
--   ref      référentiels partagés : zones, unités, producteurs, fournisseurs ;
--   catalog  catalogue des séries (feuille « Données » et dictionnaire « Variables ») ;
--   obs      valeurs observées, point-in-time : vintages, observations, consensus, calendrier ;
--   quant    résultats d'outlook : définitions, modèles, prédictions, évaluations ;
--   review   revue quantitative : feuilles de revue du classeur et note de revue.
--
-- Les types énumérés reprennent les « Valeurs autorisées » de la feuille Variables.
-- Les libellés français d'origine sont rappelés en commentaire de chaque type ;
-- la correspondance exacte libellé → code est dans db/mappings.py.

CREATE SCHEMA IF NOT EXISTS ref;
CREATE SCHEMA IF NOT EXISTS catalog;
CREATE SCHEMA IF NOT EXISTS obs;
CREATE SCHEMA IF NOT EXISTS quant;
CREATE SCHEMA IF NOT EXISTS review;

COMMENT ON SCHEMA ref     IS 'Référentiels partagés : zones, unités, producteurs, fournisseurs, régimes.';
COMMENT ON SCHEMA catalog IS 'Catalogue des séries du Rate Strategist : identité, calendrier, révisions, accès, pertinence.';
COMMENT ON SCHEMA obs     IS 'Valeurs point-in-time : publications (vintages), observations, consensus, calendrier, données brutes.';
COMMENT ON SCHEMA quant   IS 'Résultats d''outlook : définitions, modèles, exécutions, prédictions et évaluations.';
COMMENT ON SCHEMA review  IS 'Revue quantitative : constats, contre-revues, preuves et note de revue.';

-- Oui / Non / À vérifier (Révisée, Archives disponibles, Historique disponible, API disponible, Calendrier publié à l'avance).
CREATE TYPE ref.tri_state AS ENUM ('oui', 'non', 'a_verifier');
COMMENT ON TYPE ref.tri_state IS 'Oui / Non / À vérifier.';

-- Oui / Partielle / Non / À vérifier (Méthodologie publiée).
CREATE TYPE ref.methodology_published AS ENUM ('oui', 'partielle', 'non', 'a_verifier');
COMMENT ON TYPE ref.methodology_published IS 'Méthodologie publiée : Oui / Partielle / Non / À vérifier.';

-- Oui / Partiel / Non / À vérifier (Accès étudiants).
CREATE TYPE ref.student_access AS ENUM ('oui', 'partiel', 'non', 'a_verifier');
COMMENT ON TYPE ref.student_access IS 'Accès étudiants : Oui / Partiel / Non / À vérifier.';

CREATE TYPE ref.producer_type AS ENUM (
  'institut_statistique_public',  -- Institut statistique public
  'banque_centrale',              -- Banque centrale
  'tresor_agence_dette',          -- Trésor ou agence de dette
  'bourse_reglementee',           -- Bourse réglementée
  'administrateur_indice',        -- Administrateur d'indice
  'organisme_prive',              -- Organisme privé
  'institut_recherche',           -- Institut de recherche
  'aucun_producteur_unique',      -- Aucun producteur unique
  'calcul_interne',               -- Calcul interne
  'a_verifier'                    -- À vérifier
);
COMMENT ON TYPE ref.producer_type IS 'Type de producteur (Variables n° 50).';

CREATE TYPE ref.licence_type AS ENUM (
  'domaine_public',                   -- Domaine public
  'licence_ouverte_attribution',      -- Licence ouverte avec attribution
  'reutilisation_libre_conditions',   -- Réutilisation libre sous conditions
  'usage_personnel_non_commercial',   -- Usage personnel non commercial
  'licence_commerciale_payante',      -- Licence commerciale payante
  'a_verifier'                        -- À vérifier
);
COMMENT ON TYPE ref.licence_type IS 'Type de licence (Variables n° 63).';

CREATE TYPE ref.permission AS ENUM (
  'oui',          -- Oui
  'avec_accord',  -- Avec accord du fournisseur
  'non',          -- Non
  'non_precise',  -- Non précisé : les conditions lues ne le disent pas explicitement
  'a_verifier'    -- À vérifier
);
COMMENT ON TYPE ref.permission IS 'Droit d''usage : stockage, redistribution, usage commercial, usage par une IA (Variables n° 64 à 67).';

CREATE TYPE ref.cost AS ENUM (
  'gratuit',                            -- Gratuit
  'payant',                             -- Payant
  'gratuit_differe_payant_temps_reel',  -- Gratuit en différé et payant en temps réel
  'a_verifier'                          -- À vérifier
);
COMMENT ON TYPE ref.cost IS 'Coût d''accès (Variables n° 68).';

CREATE TYPE ref.nature AS ENUM (
  'observation',              -- Observation
  'modele_observations',      -- Modèle issu d'observations
  'publication_officielle',   -- Publication officielle
  'enquete',                  -- Enquête
  'prevision_economique'      -- Prévision économique
);
COMMENT ON TYPE ref.nature IS 'Nature : comment la valeur est obtenue (Variables n° 9).';

CREATE TYPE ref.executability AS ENUM (
  'executable',       -- Exécutable : prix de carnet d'ordres
  'indicatif',        -- Indicatif : prix ou taux de marché, pas une offre ferme
  'not_price_yield'   -- Not a price/yield : statistique, enquête, décision, modèle
);
COMMENT ON TYPE ref.executability IS 'Exécutabilité : peut-on passer un ordre à cette valeur ? (Variables n° 10).';

CREATE TYPE ref.seasonal_adjustment AS ENUM ('corrigee', 'non_corrigee', 'a_verifier');
COMMENT ON TYPE ref.seasonal_adjustment IS 'Correction saisonnière : Corrigée / Non corrigée / À vérifier (Variables n° 14).';

CREATE TYPE ref.frequency AS ENUM (
  'continu', 'quotidienne', 'hebdomadaire', 'mensuelle', 'trimestrielle',
  'semestrielle', 'annuelle', 'irreguliere', 'a_verifier'
);
COMMENT ON TYPE ref.frequency IS 'Fréquence de la donnée (Variables n° 15).';

CREATE TYPE ref.publication_mode AS ENUM ('programme', 'evenementiel', 'sur_demande', 'a_verifier');
COMMENT ON TYPE ref.publication_mode IS 'Mode de publication : Programmé / Événementiel / Sur demande / À vérifier (Variables n° 16).';

-- Stade déclaré au niveau de la série (Variables n° 21).
CREATE TYPE ref.publication_stage AS ENUM (
  'preliminaire',      -- Préliminaire : une estimation plus complète suivra
  'definitive',        -- Définitive : ne change plus, sauf erreur
  'revision_ex_post',  -- Révision ex post : remplace une valeur déjà publiée
  're_estimee',        -- Ré-estimée : modèle ou prévision recalculé à chaque mise à jour
  'a_verifier'
);
COMMENT ON TYPE ref.publication_stage IS 'Stade de publication déclaré pour la série. À ne pas confondre avec la politique de révision (constat F001).';

CREATE TYPE ref.measurement_mode AS ENUM (
  'recensement_exhaustif', 'echantillon', 'enquete_opinion', 'modele',
  'prix_marche', 'decision_officielle', 'a_verifier'
);
COMMENT ON TYPE ref.measurement_mode IS 'Mode de mesure : sur quoi la valeur repose (Variables n° 29).';

CREATE TYPE ref.priority AS ENUM ('tres_eleve', 'eleve', 'moyen', 'a_scorer', 'non_score');
COMMENT ON TYPE ref.priority IS 'Priorité : Très élevé / Élevé / Moyen / À scorer / Non scoré (Variables n° 38). « Non scoré » = pas d''Expected, donc pas de surprise.';

CREATE TYPE ref.row_status AS ENUM ('rempli', 'partiel', 'valide');
COMMENT ON TYPE ref.row_status IS 'Statut de la ligne : Rempli / Partiel / Validé (Variables n° 47).';

-- Types propres au stockage point-in-time (demandés par la note de revue).

CREATE TYPE ref.quote_type AS ENUM (
  'published_value',  -- valeur publiée par un producteur statistique ou une banque centrale
  'fixing',           -- fixing calculé (ex. €STR)
  'settlement',       -- prix de settlement d'un contrat
  'trade',            -- prix de transaction
  'firm_quote',       -- prix ferme de carnet d'ordres
  'bid',
  'ask',
  'mid',              -- milieu de fourchette indicatif
  'close',            -- dernière valeur de séance retenue par le fournisseur
  'model_estimate',   -- estimation de modèle ou nowcast
  'computed'          -- calcul interne à partir d'autres séries
);
COMMENT ON TYPE ref.quote_type IS 'Nature de la valeur stockée. Un settlement n''est pas un prix exécutable (note de revue, Données!J18,J23).';

CREATE TYPE ref.price_basis AS ENUM ('clean', 'dirty', 'yield', 'not_applicable');
COMMENT ON TYPE ref.price_basis IS 'Base de prix : clean, dirty, rendement, ou sans objet.';

CREATE TYPE ref.release_stage AS ENUM (
  'flash',          -- estimation rapide (HICP flash)
  'advance',        -- première estimation (PIB advance)
  'p1', 'p2', 'p3', -- 1re, 2e, 3e estimation (NFP)
  'final',          -- chiffre définitif
  'benchmark',      -- révision de benchmark (NFP BMK)
  'seasonal_revision', -- recalcul annuel des coefficients saisonniers
  'nowcast_update', -- mise à jour d'un nowcast (GDPNow)
  'market_close',   -- relevé de marché quotidien
  'intraday',       -- relevé intraday
  'unspecified'
);
COMMENT ON TYPE ref.release_stage IS 'Stade d''une publication précise (un vintage), distinct du stade déclaré pour la série.';

CREATE TYPE ref.publication_type AS ENUM ('standard', 'republication', 'correction');
COMMENT ON TYPE ref.publication_type IS 'Type de publication. La BCE distingue publication standard et republication (€STR, Données!AA13).';

CREATE TYPE ref.series_link_kind AS ENUM ('methodology', 'calendar', 'argument_source', 'archive');
COMMENT ON TYPE ref.series_link_kind IS 'Rôle d''un lien de série : méthodologie, calendrier, source de l''argumentaire, archives.';
