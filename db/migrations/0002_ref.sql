-- 0002 — Référentiels : zones, unités, régimes, producteurs, fournisseurs.

CREATE TABLE ref.geo_zone (
  code  text PRIMARY KEY CHECK (code ~ '^[A-Z]{2,}$'),
  label text NOT NULL
);
COMMENT ON TABLE  ref.geo_zone IS 'Zones géographiques (Données, colonne « Périmètre géographique »).';
COMMENT ON COLUMN ref.geo_zone.code  IS 'Code de zone : US, EZ, DE, IT, GLOBAL…';
COMMENT ON COLUMN ref.geo_zone.label IS 'Libellé lisible.';

INSERT INTO ref.geo_zone (code, label) VALUES
  ('US', 'États-Unis'),
  ('EZ', 'Zone euro'),
  ('DE', 'Allemagne'),
  ('IT', 'Italie'),
  ('GLOBAL', 'Mondial');

CREATE TABLE ref.unit (
  code        text PRIMARY KEY CHECK (code ~ '^[a-z0-9_]+$'),
  label       text NOT NULL UNIQUE,
  dimension   text NOT NULL CHECK (dimension IN ('index', 'rate', 'change_rate', 'price', 'spread', 'count', 'score')),
  description text
);
COMMENT ON TABLE  ref.unit IS 'Unités de publication. Une observation porte sa propre unité, qui peut différer de l''unité native de la série (ex. TNX publié ×10).';
COMMENT ON COLUMN ref.unit.code        IS 'Code technique stable.';
COMMENT ON COLUMN ref.unit.label       IS 'Libellé de la colonne « Unité » de la feuille Données, sans la précision éventuelle qui suit le premier point.';
COMMENT ON COLUMN ref.unit.dimension   IS 'Grandeur : index, rate (niveau de taux), change_rate (taux de variation), price, spread, count, score.';
COMMENT ON COLUMN ref.unit.description IS 'Convention à respecter pour lire la valeur.';

INSERT INTO ref.unit (code, label, dimension, description) VALUES
  ('index_1982_84',      'Indice (1982-84 = 100)',  'index',       'Indice base 100 en moyenne 1982-1984 (CPI-U).'),
  ('index_2025',         'Indice (2025 = 100)',     'index',       'Indice base 100 en moyenne 2025 (HICP).'),
  ('pct',                '%',                       'rate',        'Pourcentage, sans autre précision.'),
  ('pct_yield',          '% (rendement)',           'rate',        'Rendement en pourcentage annuel.'),
  ('pct_yield_x10',      '% (rendement) × 10',      'rate',        'Dix fois le rendement en pourcentage (convention Cboe du TNX).'),
  ('pct_yoy',            '% (taux de variation annuel)', 'change_rate', 'Variation sur douze mois en pourcentage.'),
  ('pct_qoq_saar',       '% (variation trimestrielle annualisée du PIB réel)', 'change_rate', 'Variation trimestrielle annualisée en pourcentage.'),
  ('pct_of_nominal',     '% du nominal',            'price',       'Prix en pourcentage du nominal du contrat.'),
  ('pct_per_year',       '% par an',                'rate',        'Taux administré en pourcentage annuel.'),
  ('diffusion_index_pct','Indice de diffusion, en %', 'score',     'Indice de diffusion : 50 sépare expansion et contraction.'),
  ('thousand_jobs',      'Milliers d''emplois',     'count',       'Effectif en milliers d''emplois.'),
  ('points',             'Points',                  'score',       'Solde d''opinion en points.'),
  ('bp',                 'Points de base',          'spread',      '1 point de pourcentage = 100 points de base.'),
  ('usd_per_bbl',        'USD par baril',           'price',       'Prix en dollars US par baril.'),
  ('log_pct_annualized', '% annualisé logarithmique', 'change_rate', 'Taux annualisé logarithmique en pourcentage : 400 ln(I_t / I_{t-3}) pour un pas de trois mois.');

CREATE TABLE ref.regime (
  code  text PRIMARY KEY CHECK (code ~ '^[a-z_]+$'),
  label text NOT NULL UNIQUE
);
COMMENT ON TABLE  ref.regime IS 'Régimes macro candidats. Ce sont des hypothèses à tester, pas des relations causales identifiées.';
COMMENT ON COLUMN ref.regime.code  IS 'Code technique.';
COMMENT ON COLUMN ref.regime.label IS 'Libellé de la colonne « Régime(s) candidat(s) ».';

INSERT INTO ref.regime (code, label) VALUES
  ('inflation',              'Inflation'),
  ('croissance',             'Croissance'),
  ('credibilite_monetaire',  'Crédibilité monétaire'),
  ('credibilite_fiscale',    'Crédibilité fiscale'),
  ('liquidite_systeme',      'Liquidité système'),
  ('risk_on_risk_off',       'Risk-on / risk-off'),
  ('tous_benchmark',         'Tous (benchmark de la matrice de surprises)');

CREATE TABLE ref.producer (
  producer_id           integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name                  text NOT NULL UNIQUE,
  producer_type         ref.producer_type NOT NULL,
  methodology_published ref.methodology_published NOT NULL,
  calendar_published    ref.tri_state NOT NULL,
  control_framework     text,
  control_framework_urls text[] NOT NULL DEFAULT '{}',
  remark                text,
  source_row            integer
);
COMMENT ON TABLE  ref.producer IS 'Producteurs : qui construit la donnée (feuille Producteurs).';
COMMENT ON COLUMN ref.producer.producer_id            IS 'Clé technique.';
COMMENT ON COLUMN ref.producer.name                   IS 'Nom exact, repris dans la colonne Producteur de la feuille Données.';
COMMENT ON COLUMN ref.producer.producer_type          IS 'Quel genre d''organisme fabrique la valeur ?';
COMMENT ON COLUMN ref.producer.methodology_published  IS 'Le producteur publie-t-il comment la valeur est obtenue ?';
COMMENT ON COLUMN ref.producer.calendar_published     IS 'Le producteur annonce-t-il ses dates ou horaires à l''avance ?';
COMMENT ON COLUMN ref.producer.control_framework      IS 'Règle ou autorité qui encadre le producteur, ou « Aucun cadre trouvé ». Une série peut la préciser (catalog.series.control_framework_override).';
COMMENT ON COLUMN ref.producer.control_framework_urls IS 'Liens vers ce cadre, un par élément.';
COMMENT ON COLUMN ref.producer.remark                 IS 'Remarque, deux phrases au plus.';
COMMENT ON COLUMN ref.producer.source_row             IS 'Ligne d''origine dans la feuille Producteurs.';

CREATE TABLE ref.supplier (
  supplier_id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name                   text NOT NULL UNIQUE,
  api_available          ref.tri_state NOT NULL,
  api_name               text,
  api_limits             text,
  student_access         ref.student_access NOT NULL,
  access_restriction     text,
  licence_type           ref.licence_type NOT NULL,
  storage_allowed        ref.permission NOT NULL,
  redistribution_allowed ref.permission NOT NULL,
  commercial_use_allowed ref.permission NOT NULL,
  ai_use_allowed         ref.permission NOT NULL,
  cost                   ref.cost NOT NULL,
  pricing                text,
  terms_urls             text[] NOT NULL DEFAULT '{}',
  remark                 text,
  source_row             integer
);
COMMENT ON TABLE  ref.supplier IS 'Fournisseurs : par quel canal on récupère la valeur, et avec quels droits (feuille Fournisseurs).';
COMMENT ON COLUMN ref.supplier.supplier_id            IS 'Clé technique.';
COMMENT ON COLUMN ref.supplier.name                   IS 'Nom exact, repris dans la colonne Fournisseur de la feuille Données.';
COMMENT ON COLUMN ref.supplier.api_available          IS 'Le fournisseur propose-t-il une API ? « Non » = aucune API trouvée à la date de vérification.';
COMMENT ON COLUMN ref.supplier.api_name               IS 'Nom de l''API ou autre moyen d''accès.';
COMMENT ON COLUMN ref.supplier.api_limits             IS 'Limites d''usage affichées.';
COMMENT ON COLUMN ref.supplier.student_access         IS 'Un étudiant sans licence payante peut-il récupérer la donnée ?';
COMMENT ON COLUMN ref.supplier.access_restriction     IS 'Ce qui limite l''accès, ou « Aucune ».';
COMMENT ON COLUMN ref.supplier.licence_type           IS 'Type de licence de diffusion.';
COMMENT ON COLUMN ref.supplier.storage_allowed        IS 'A-t-on le droit de stocker la série ? À contrôler avant toute écriture dans obs.';
COMMENT ON COLUMN ref.supplier.redistribution_allowed IS 'A-t-on le droit de redistribuer la série ?';
COMMENT ON COLUMN ref.supplier.commercial_use_allowed IS 'A-t-on le droit d''en faire un usage commercial ?';
COMMENT ON COLUMN ref.supplier.ai_use_allowed         IS 'Les conditions autorisent-elles l''usage par un agent IA ?';
COMMENT ON COLUMN ref.supplier.cost                   IS 'L''accès est-il payant ?';
COMMENT ON COLUMN ref.supplier.pricing                IS 'Tarif publié avec devise et période, ou « Aucun ».';
COMMENT ON COLUMN ref.supplier.terms_urls             IS 'Liens vers les conditions d''utilisation, un par élément.';
COMMENT ON COLUMN ref.supplier.remark                 IS 'Remarque, deux phrases au plus.';
COMMENT ON COLUMN ref.supplier.source_row             IS 'Ligne d''origine dans la feuille Fournisseurs.';
