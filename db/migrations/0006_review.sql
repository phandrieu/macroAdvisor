-- 0006 — Revue quantitative.
--
-- Une table par feuille de revue du classeur, plus la note de revue (docx).
-- Les identifiants d'origine (F001, Q001, RR001, AD01, V01, SRC01…) sont gardés comme clés.
-- Les références de cellules (« Données!U3 ») sont éclatées dans review.cell_ref pour
-- relier un constat à une série et à une colonne.
-- Chaque table porte une colonne `search` (tsvector généré) pour la recherche plein texte.

CREATE TABLE review.source_document (
  doc_code        text PRIMARY KEY,
  file_name       text NOT NULL,
  sha256          text CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$'),
  nature          text,
  control         text,
  scope           text,
  confidentiality text,
  loaded_at       timestamptz
);
COMMENT ON TABLE  review.source_document IS 'Registre des preuves (feuille Evidence Registry) et fichiers chargés dans la base (XLSX_REVIEW, DOCX_NOTE).';
COMMENT ON COLUMN review.source_document.doc_code        IS 'Identifiant de la preuve (SRC01, V1, OLD_REVIEW…).';
COMMENT ON COLUMN review.source_document.file_name       IS 'Fichier exact.';
COMMENT ON COLUMN review.source_document.sha256          IS 'Empreinte SHA-256 (avant revue pour le registre, au chargement pour les fichiers chargés).';
COMMENT ON COLUMN review.source_document.nature          IS 'Nature de la pièce.';
COMMENT ON COLUMN review.source_document.control         IS 'Contrôle effectué.';
COMMENT ON COLUMN review.source_document.scope           IS 'Portée et limites.';
COMMENT ON COLUMN review.source_document.confidentiality IS 'Confidentialité. Les pièces « Interne » ne se transmettent pas sans validation.';
COMMENT ON COLUMN review.source_document.loaded_at       IS 'Instant du chargement, pour les fichiers chargés.';

CREATE TABLE review.executive_summary (
  position   smallint PRIMARY KEY,
  topic      text NOT NULL,
  conclusion text NOT NULL,
  search     tsvector GENERATED ALWAYS AS (to_tsvector('public.fr_unaccent', topic || ' ' || conclusion)) STORED
);
COMMENT ON TABLE review.executive_summary IS 'Feuille Executive Summary : sujet et conclusion.';

CREATE TABLE review.issue (
  issue_id              text PRIMARY KEY CHECK (issue_id ~ '^F[0-9]{3}$'),
  finding_nature        text NOT NULL,
  sheet                 text NOT NULL,
  cell                  text NOT NULL,
  original_content      text,
  exact_refs            text,
  linked_contents       text,
  problem               text,
  justification         text,
  consequence           text,
  proposed_correction   text,
  proposed_validation   text,
  domain_proportionality text,
  evidence              text,
  is_certain_error      boolean GENERATED ALWAYS AS (finding_nature LIKE 'ERREUR CERTAINE%') STORED,
  search tsvector GENERATED ALWAYS AS (to_tsvector('public.fr_unaccent',
    issue_id || ' ' || finding_nature || ' ' || coalesce(problem, '') || ' ' || coalesce(justification, '') || ' ' ||
    coalesce(consequence, '') || ' ' || coalesce(proposed_correction, ''))) STORED
);
COMMENT ON TABLE  review.issue IS 'Feuille Cell-by-Cell Issues : constats F001…F032 sur le catalogue d''origine. Les corrections sont proposées, non appliquées.';
COMMENT ON COLUMN review.issue.finding_nature         IS 'Nature du constat (ERREUR CERTAINE, INFORMATION MANQUANTE, AMBIGUÏTÉ…).';
COMMENT ON COLUMN review.issue.sheet                  IS 'Feuille principale visée.';
COMMENT ON COLUMN review.issue.cell                   IS 'Cellule principale visée.';
COMMENT ON COLUMN review.issue.original_content       IS 'Contenu original de la cellule.';
COMMENT ON COLUMN review.issue.exact_refs             IS 'Références exactes (texte d''origine ; détail dans review.cell_ref).';
COMMENT ON COLUMN review.issue.linked_contents        IS 'Contenus originaux liés.';
COMMENT ON COLUMN review.issue.problem                IS 'Problème ou limite.';
COMMENT ON COLUMN review.issue.justification          IS 'Justification mathématique ou financière.';
COMMENT ON COLUMN review.issue.consequence            IS 'Conséquence.';
COMMENT ON COLUMN review.issue.proposed_correction    IS 'Correction proposée, non appliquée.';
COMMENT ON COLUMN review.issue.proposed_validation    IS 'Validation proposée, non exécutée sur séries.';
COMMENT ON COLUMN review.issue.domain_proportionality IS 'Domaine et proportionnalité.';
COMMENT ON COLUMN review.issue.evidence               IS 'Preuve.';
COMMENT ON COLUMN review.issue.is_certain_error       IS 'true pour les erreurs certaines.';
CREATE INDEX issue_search_idx ON review.issue USING gin (search);

CREATE TABLE review.previous_conclusion (
  old_issue_id        text PRIMARY KEY CHECK (old_issue_id ~ '^Q[0-9]{3}$'),
  old_classification  text,
  old_assertion       text,
  old_consequence     text,
  counterreview_decision text,
  justification       text,
  control_cells       text,
  current_values      text,
  evidence            text,
  remaining_hypothesis text,
  search tsvector GENERATED ALWAYS AS (to_tsvector('public.fr_unaccent',
    old_issue_id || ' ' || coalesce(old_classification, '') || ' ' || coalesce(old_assertion, '') || ' ' ||
    coalesce(counterreview_decision, '') || ' ' || coalesce(justification, ''))) STORED
);
COMMENT ON TABLE  review.previous_conclusion IS 'Feuille Previous Conclusions : anciennes critiques Q001…Q050 et décision de contre-revue.';
COMMENT ON COLUMN review.previous_conclusion.old_classification     IS 'Ancienne classification.';
COMMENT ON COLUMN review.previous_conclusion.old_assertion          IS 'Ancienne assertion exacte.';
COMMENT ON COLUMN review.previous_conclusion.old_consequence        IS 'Ancienne conséquence ou proposition.';
COMMENT ON COLUMN review.previous_conclusion.counterreview_decision  IS 'Décision de contre-revue (CONFIRMÉ, CRITIQUE TROP FORTE RETIRÉE…).';
COMMENT ON COLUMN review.previous_conclusion.justification          IS 'Justification ou correction.';
COMMENT ON COLUMN review.previous_conclusion.control_cells          IS 'Cellules originales de contrôle (détail dans review.cell_ref).';
COMMENT ON COLUMN review.previous_conclusion.current_values         IS 'Valeurs originales actuelles de ces cellules.';
COMMENT ON COLUMN review.previous_conclusion.evidence               IS 'Preuve.';
COMMENT ON COLUMN review.previous_conclusion.remaining_hypothesis   IS 'Hypothèse restante.';
CREATE INDEX previous_conclusion_search_idx ON review.previous_conclusion USING gin (search);

CREATE TABLE review.cell_review (
  sheet              text NOT NULL,
  cell               text NOT NULL CHECK (cell ~ '^[A-Z]{1,3}[0-9]+$'),
  object_code        text NOT NULL,
  series_id          integer REFERENCES catalog.series,
  field              text,
  original_content   text,
  original_type      text CHECK (original_type IN ('s', 'n', 'f', 'd', 'vide')),
  review_state       text NOT NULL,
  field_control      text,
  series_reading     text,
  new_findings       text,
  old_critiques      text,
  evidence           text,
  limit_note         text,
  PRIMARY KEY (sheet, cell)
);
COMMENT ON TABLE  review.cell_review IS 'Feuille Cell Review Ledger : revue de chaque cellule des feuilles Données, Variables, Producteurs et Fournisseurs du catalogue d''origine.';
COMMENT ON COLUMN review.cell_review.sheet            IS 'Feuille d''origine.';
COMMENT ON COLUMN review.cell_review.cell             IS 'Cellule (A1).';
COMMENT ON COLUMN review.cell_review.object_code      IS 'Code ou objet : D-XXXX, nom de producteur ou fournisseur, Transversal, Structure.';
COMMENT ON COLUMN review.cell_review.series_id        IS 'Série, quand object_code est un code D-XXXX.';
COMMENT ON COLUMN review.cell_review.field            IS 'Champ (intitulé de colonne).';
COMMENT ON COLUMN review.cell_review.original_content IS 'Contenu original ([VIDE] pour une cellule vide).';
COMMENT ON COLUMN review.cell_review.original_type    IS 'Type de cellule : s texte, n nombre, f formule, d date, vide.';
COMMENT ON COLUMN review.cell_review.review_state     IS 'État de revue.';
COMMENT ON COLUMN review.cell_review.field_control    IS 'Contrôle du champ ou du domaine.';
COMMENT ON COLUMN review.cell_review.series_reading   IS 'Lecture spécifique de série ou de mandat.';
COMMENT ON COLUMN review.cell_review.new_findings     IS 'Nouveaux constats (codes F ; détail dans review.cell_review_link).';
COMMENT ON COLUMN review.cell_review.old_critiques    IS 'Anciennes critiques à reconsidérer (codes Q).';
COMMENT ON COLUMN review.cell_review.evidence         IS 'Preuve.';
COMMENT ON COLUMN review.cell_review.limit_note        IS 'Limite.';
CREATE INDEX cell_review_series_idx ON review.cell_review (series_id);

CREATE TABLE review.cell_review_link (
  sheet        text NOT NULL,
  cell         text NOT NULL,
  issue_id     text REFERENCES review.issue,
  old_issue_id text REFERENCES review.previous_conclusion,
  FOREIGN KEY (sheet, cell) REFERENCES review.cell_review ON DELETE CASCADE,
  CHECK ((issue_id IS NULL) <> (old_issue_id IS NULL)),
  UNIQUE NULLS NOT DISTINCT (sheet, cell, issue_id, old_issue_id)
);
COMMENT ON TABLE review.cell_review_link IS 'Lien entre une cellule revue et un constat F ou une ancienne critique Q.';

CREATE TABLE review.cell_ref (
  owner_kind   text NOT NULL CHECK (owner_kind IN ('issue', 'previous_conclusion', 'note_correction', 'scientific_claim', 'additional_data')),
  owner_id     text NOT NULL,
  sheet        text NOT NULL,
  cell         text NOT NULL,
  column_letter text NOT NULL,
  row_number   integer NOT NULL,
  series_id    integer REFERENCES catalog.series,
  PRIMARY KEY (owner_kind, owner_id, sheet, cell)
);
COMMENT ON TABLE  review.cell_ref IS 'Références de cellules éclatées (Données!U3 → feuille Données, colonne U, ligne 3, série D-0001).';
COMMENT ON COLUMN review.cell_ref.owner_kind    IS 'Type de l''objet qui cite la cellule.';
COMMENT ON COLUMN review.cell_ref.owner_id      IS 'Identifiant de cet objet (F001, Q006, AD03…).';
COMMENT ON COLUMN review.cell_ref.column_letter IS 'Colonne.';
COMMENT ON COLUMN review.cell_ref.row_number    IS 'Ligne.';
COMMENT ON COLUMN review.cell_ref.series_id     IS 'Série de la ligne, pour une cellule de la feuille Données.';
CREATE INDEX cell_ref_series_idx ON review.cell_ref (series_id);

CREATE TABLE review.series_review (
  series_id             integer PRIMARY KEY REFERENCES catalog.series,
  source_row            integer,
  scientific_nature     text,
  original_unit         text,
  original_tracking     text,
  representation_judgement text,
  declared_native_frequency text,
  declared_obtained_frequency text,
  declared_history      text,
  original_revisions    text,
  point_in_time_status  text,
  potential_use         text,
  limitation            text,
  original_priority     text,
  old_priorities        jsonb,
  updated_priority      text,
  original_regime       text,
  regime_validity       text,
  demonstrated_availability text,
  evidence              text,
  search tsvector GENERATED ALWAYS AS (to_tsvector('public.fr_unaccent',
    coalesce(scientific_nature, '') || ' ' || coalesce(representation_judgement, '') || ' ' || coalesce(limitation, ''))) STORED
);
COMMENT ON TABLE  review.series_review IS 'Feuille Series Review : jugement série par série.';
COMMENT ON COLUMN review.series_review.source_row                  IS 'Ligne de la série dans la feuille Données d''origine.';
COMMENT ON COLUMN review.series_review.scientific_nature           IS 'Nature scientifique.';
COMMENT ON COLUMN review.series_review.original_unit               IS 'Unité originale.';
COMMENT ON COLUMN review.series_review.original_tracking           IS 'Suivi original.';
COMMENT ON COLUMN review.series_review.representation_judgement    IS 'Jugement sur la représentation et la définition.';
COMMENT ON COLUMN review.series_review.declared_native_frequency   IS 'Fréquence native déclarée.';
COMMENT ON COLUMN review.series_review.declared_obtained_frequency IS 'Fréquence obtenue déclarée.';
COMMENT ON COLUMN review.series_review.declared_history            IS 'Historique déclaré | obtenu.';
COMMENT ON COLUMN review.series_review.original_revisions          IS 'Révisions et archive originales.';
COMMENT ON COLUMN review.series_review.point_in_time_status        IS 'État point-in-time actuel.';
COMMENT ON COLUMN review.series_review.potential_use               IS 'Usage potentiel sous mandat (codes de résultat).';
COMMENT ON COLUMN review.series_review.limitation                  IS 'Limite ou donnée conditionnelle.';
COMMENT ON COLUMN review.series_review.original_priority           IS 'Priorité originale.';
COMMENT ON COLUMN review.series_review.old_priorities              IS 'Anciennes priorités par usage : {"description": "P0", "attribution": "P1", "événement": "P0", "prévision": "P1"}.';
COMMENT ON COLUMN review.series_review.updated_priority            IS 'Priorité actualisée.';
COMMENT ON COLUMN review.series_review.original_regime             IS 'Régime candidat original.';
COMMENT ON COLUMN review.series_review.regime_validity             IS 'Validité des régimes.';
COMMENT ON COLUMN review.series_review.demonstrated_availability   IS 'Disponibilité démontrée.';
COMMENT ON COLUMN review.series_review.evidence                    IS 'Preuve.';

CREATE TABLE review.scientific_claim (
  series_id          integer PRIMARY KEY REFERENCES catalog.series,
  claim_cell         text NOT NULL,
  claim              text,
  citation           text,
  links              text,
  verification       text,
  factual_accuracy   text,
  objection          text,
  test_if_used       text,
  consequence        text,
  evidence           text,
  search tsvector GENERATED ALWAYS AS (to_tsvector('public.fr_unaccent',
    coalesce(claim, '') || ' ' || coalesce(citation, '') || ' ' || coalesce(objection, ''))) STORED
);
COMMENT ON TABLE  review.scientific_claim IS 'Feuille Scientific Claims : réaction de marché citée pour chaque série, et vérification. Un coefficient non vérifié ne doit pas devenir un paramètre de l''agent.';
COMMENT ON COLUMN review.scientific_claim.claim_cell       IS 'Cellule de la revendication (Données!AJn).';
COMMENT ON COLUMN review.scientific_claim.claim            IS 'Revendication originale exacte.';
COMMENT ON COLUMN review.scientific_claim.citation         IS 'Citation originale.';
COMMENT ON COLUMN review.scientific_claim.links            IS 'Liens originaux exacts.';
COMMENT ON COLUMN review.scientific_claim.verification     IS 'Vérification effectuée.';
COMMENT ON COLUMN review.scientific_claim.factual_accuracy IS 'Exactitude factuelle de l''article.';
COMMENT ON COLUMN review.scientific_claim.objection        IS 'Objection proportionnée.';
COMMENT ON COLUMN review.scientific_claim.test_if_used     IS 'Test requis si la revendication est utilisée.';
COMMENT ON COLUMN review.scientific_claim.consequence      IS 'Conséquence.';
COMMENT ON COLUMN review.scientific_claim.evidence         IS 'Preuve.';

CREATE TABLE review.supplier_id_review (
  series_id          integer PRIMARY KEY REFERENCES catalog.series,
  exact_reference    text,
  original_ids       text,
  producer_channel   text,
  unit_content       text,
  code_evidence_status text,
  specific_check     text,
  collection_test    text,
  first_poc_impact   text,
  evidence           text
);
COMMENT ON TABLE  review.supplier_id_review IS 'Feuille Supplier ID Review : contrôle des codes fournisseur de chaque série.';
COMMENT ON COLUMN review.supplier_id_review.exact_reference      IS 'Référence exacte (Données!AHn).';
COMMENT ON COLUMN review.supplier_id_review.original_ids         IS 'Identifiants originaux.';
COMMENT ON COLUMN review.supplier_id_review.producer_channel     IS 'Producteur | canal original.';
COMMENT ON COLUMN review.supplier_id_review.unit_content         IS 'Unité → contenu visé.';
COMMENT ON COLUMN review.supplier_id_review.code_evidence_status IS 'Statut de preuve du code.';
COMMENT ON COLUMN review.supplier_id_review.specific_check       IS 'Contrôle spécifique.';
COMMENT ON COLUMN review.supplier_id_review.collection_test      IS 'Test à faire lors de la collecte.';
COMMENT ON COLUMN review.supplier_id_review.first_poc_impact     IS 'Impact sur le premier POC.';
COMMENT ON COLUMN review.supplier_id_review.evidence             IS 'Preuve.';

CREATE TABLE review.recommendation (
  reassessment_id    text PRIMARY KEY CHECK (reassessment_id ~ '^RR[0-9]{3}$'),
  version_table      text NOT NULL,
  old_id             text NOT NULL,
  title              text,
  old_priority       text,
  original_object    jsonb NOT NULL,
  decision           text,
  minimal_necessity  text,
  conditional_result text,
  correction         text,
  availability       text,
  locator            text,
  topic_key          text,
  search tsvector GENERATED ALWAYS AS (to_tsvector('public.fr_unaccent',
    reassessment_id || ' ' || old_id || ' ' || coalesce(title, '') || ' ' || coalesce(decision, '') || ' ' ||
    coalesce(minimal_necessity, '') || ' ' || coalesce(correction, ''))) STORED
);
COMMENT ON TABLE  review.recommendation IS 'Feuille Recommendation Counterreview : 144 recommandations, variables et blocs de recherche réévalués.';
COMMENT ON COLUMN review.recommendation.version_table      IS 'Version et table d''origine (V1/recommended, V2/extra…).';
COMMENT ON COLUMN review.recommendation.old_id             IS 'Ancien identifiant (R01, AD01…).';
COMMENT ON COLUMN review.recommendation.title              IS 'Intitulé original.';
COMMENT ON COLUMN review.recommendation.old_priority       IS 'Ancienne priorité.';
COMMENT ON COLUMN review.recommendation.original_object    IS 'Objet original complet (JSON d''origine).';
COMMENT ON COLUMN review.recommendation.decision           IS 'Décision au mandat confirmé.';
COMMENT ON COLUMN review.recommendation.minimal_necessity  IS 'Nécessité minimale et hypothèses.';
COMMENT ON COLUMN review.recommendation.conditional_result IS 'Résultat qui rendrait la donnée nécessaire.';
COMMENT ON COLUMN review.recommendation.correction         IS 'Correction de la recommandation.';
COMMENT ON COLUMN review.recommendation.availability       IS 'Disponibilité actuelle.';
COMMENT ON COLUMN review.recommendation.locator            IS 'Preuve ou localisateur exact.';
COMMENT ON COLUMN review.recommendation.topic_key          IS 'Clé de sujet (ois, ff, zero, nominal…).';
CREATE INDEX recommendation_search_idx ON review.recommendation USING gin (search);
CREATE INDEX recommendation_topic_idx  ON review.recommendation (topic_key);

CREATE TABLE review.math_counterreview (
  position    smallint PRIMARY KEY,
  source      text NOT NULL,
  formulation text NOT NULL,
  verdict     text NOT NULL,
  correction  text
);
COMMENT ON TABLE  review.math_counterreview IS 'Feuille Mathematical Counterreview : formules des audits antérieurs et verdict.';
COMMENT ON COLUMN review.math_counterreview.source      IS 'Source (version et identifiant de la formule).';
COMMENT ON COLUMN review.math_counterreview.formulation IS 'Formulation originale.';
COMMENT ON COLUMN review.math_counterreview.verdict     IS 'Verdict.';
COMMENT ON COLUMN review.math_counterreview.correction  IS 'Correction ou limite.';

CREATE TABLE review.previous_framework (
  criterion_id text PRIMARY KEY CHECK (criterion_id ~ '^V[0-9]{2}$'),
  subject      text,
  statement    text,
  hypotheses   text,
  decision     text,
  evidence     text,
  test         text
);
COMMENT ON TABLE  review.previous_framework IS 'Feuille Previous Framework : anciens critères V01…V14 (à ne pas confondre avec les protocoles de review.validation_protocol).';

CREATE TABLE review.validation_protocol (
  protocol_id     text PRIMARY KEY CHECK (protocol_id ~ '^V[0-9]{2}$'),
  subject         text NOT NULL,
  rule            text,
  proportionality text,
  empirical_state text
);
COMMENT ON TABLE  review.validation_protocol IS 'Feuille Validation Framework : protocoles proposés V01…V12, non exécutés.';

CREATE TABLE review.additional_data (
  proposal_id        text PRIMARY KEY CHECK (proposal_id ~ '^AD[0-9]{2}$'),
  name               text NOT NULL,
  definition         text,
  nature             text,
  geography          text,
  unit_conventions   text,
  target_frequency   text,
  dedicated_status   text,
  relation_cells     text,
  decision           text,
  conditional_use    text,
  necessity          text,
  current_priority   text,
  primary_source     text,
  history_access_pit text,
  internal_locator   text,
  sharing_rights     text,
  minimal_validation text,
  search tsvector GENERATED ALWAYS AS (to_tsvector('public.fr_unaccent',
    proposal_id || ' ' || name || ' ' || coalesce(definition, '') || ' ' || coalesce(decision, '') || ' ' || coalesce(necessity, ''))) STORED
);
COMMENT ON TABLE  review.additional_data IS 'Feuille Additional Data Rescoped : données supplémentaires AD01…AD30, conditionnelles au résultat choisi.';
COMMENT ON COLUMN review.additional_data.name               IS 'Donnée proposée.';
COMMENT ON COLUMN review.additional_data.definition         IS 'Définition.';
COMMENT ON COLUMN review.additional_data.nature             IS 'Nature.';
COMMENT ON COLUMN review.additional_data.geography          IS 'Géographie.';
COMMENT ON COLUMN review.additional_data.unit_conventions   IS 'Unité et conventions.';
COMMENT ON COLUMN review.additional_data.target_frequency   IS 'Fréquence cible, non vérifiée.';
COMMENT ON COLUMN review.additional_data.dedicated_status   IS 'Série dédiée, mention ou nouvelle.';
COMMENT ON COLUMN review.additional_data.relation_cells     IS 'Cellules prouvant la relation au catalogue (détail dans review.cell_ref).';
COMMENT ON COLUMN review.additional_data.decision           IS 'Décision au mandat confirmé.';
COMMENT ON COLUMN review.additional_data.conditional_use    IS 'Usage conditionnel (codes de résultat).';
COMMENT ON COLUMN review.additional_data.necessity          IS 'Nécessité et corrections.';
COMMENT ON COLUMN review.additional_data.current_priority   IS 'Priorité actuelle.';
COMMENT ON COLUMN review.additional_data.primary_source     IS 'Source primaire ou identifiant exact.';
COMMENT ON COLUMN review.additional_data.history_access_pit IS 'Historique, accès, point-in-time.';
COMMENT ON COLUMN review.additional_data.internal_locator   IS 'Localisateur interne antérieur.';
COMMENT ON COLUMN review.additional_data.sharing_rights     IS 'Droits de partage.';
COMMENT ON COLUMN review.additional_data.minimal_validation IS 'Validation minimale.';
CREATE INDEX additional_data_search_idx ON review.additional_data USING gin (search);

CREATE TABLE review.internal_evidence (
  proposal_id          text PRIMARY KEY,
  additional_data_id   text REFERENCES review.additional_data,
  proposed_data        text NOT NULL,
  access_conclusion    text,
  prior_locator        text,
  verification_now     text,
  scope_limits         text,
  centrale_rights      text,
  report_evidence      text,
  reverification_status text,
  provenance           text,
  updated_decision     text,
  inference_correction text
);
COMMENT ON TABLE  review.internal_evidence IS 'Feuille Internal Evidence : preuves internes d''accès et de qualité pour chaque donnée proposée (AD…) ou système (SYST-…). Droits Centrale non établis.';
COMMENT ON COLUMN review.internal_evidence.additional_data_id IS 'Donnée supplémentaire correspondante, pour un identifiant AD.';

CREATE TABLE review.open_question (
  position smallint PRIMARY KEY,
  question text NOT NULL,
  owner    text,
  reason   text
);
COMMENT ON TABLE review.open_question IS 'Feuille Open Questions : question, qui doit répondre, pourquoi.';

CREATE TABLE review.review_validation (
  position smallint PRIMARY KEY,
  control  text NOT NULL,
  status   text NOT NULL
);
COMMENT ON TABLE review.review_validation IS 'Feuille Review Validation : contrôles de la revue et leur statut.';

-- Note de revue (Note_Quant_Centrale.docx).

CREATE TABLE review.note (
  note_id     smallint PRIMARY KEY,
  title       text NOT NULL,
  note_date   date,
  doc_code    text REFERENCES review.source_document
);
COMMENT ON TABLE review.note IS 'Note de revue quantitative.';

CREATE TABLE review.note_paragraph (
  note_id   smallint NOT NULL REFERENCES review.note ON DELETE CASCADE,
  position  smallint NOT NULL,
  style     text NOT NULL,
  section   text,
  text      text NOT NULL,
  search    tsvector GENERATED ALWAYS AS (to_tsvector('public.fr_unaccent', coalesce(section, '') || ' ' || text)) STORED,
  PRIMARY KEY (note_id, position)
);
COMMENT ON TABLE  review.note_paragraph IS 'Texte intégral de la note, paragraphe par paragraphe, dans l''ordre.';
COMMENT ON COLUMN review.note_paragraph.style   IS 'Style Word (Title, Heading 1, Heading 2, Normal).';
COMMENT ON COLUMN review.note_paragraph.section IS 'Dernier titre de niveau 1 ou 2 qui précède.';
CREATE INDEX note_paragraph_search_idx ON review.note_paragraph USING gin (search);

CREATE TABLE review.note_qa (
  note_id  smallint NOT NULL REFERENCES review.note ON DELETE CASCADE,
  position smallint NOT NULL,
  question text NOT NULL,
  answer   text NOT NULL,
  PRIMARY KEY (note_id, position)
);
COMMENT ON TABLE review.note_qa IS 'Tableau « Question / Mon retour » de la note.';

CREATE TABLE review.note_correction (
  note_id   smallint NOT NULL REFERENCES review.note ON DELETE CASCADE,
  position  smallint NOT NULL,
  reference text NOT NULL,
  comment   text NOT NULL,
  PRIMARY KEY (note_id, position)
);
COMMENT ON TABLE review.note_correction IS 'Tableau « Ce qui me paraît à corriger dans la table » : référence de cellules et correction proposée.';

CREATE TABLE review.note_series_feedback (
  note_id   smallint NOT NULL REFERENCES review.note ON DELETE CASCADE,
  series_id integer NOT NULL REFERENCES catalog.series,
  label     text NOT NULL,
  comment   text NOT NULL,
  PRIMARY KEY (note_id, series_id)
);
COMMENT ON TABLE review.note_series_feedback IS 'Tableau « Mon retour série par série » : pertinence et point de vigilance.';

CREATE TABLE review.note_outcome_requirement (
  note_id    smallint NOT NULL REFERENCES review.note ON DELETE CASCADE,
  position   smallint NOT NULL,
  outcome    text NOT NULL,
  complement text NOT NULL,
  tbc_amundi text,
  PRIMARY KEY (note_id, position)
);
COMMENT ON TABLE review.note_outcome_requirement IS 'Tableau « Les données que je compléterais selon le POC » : résultat envisagé, complément réellement nécessaire, à confirmer par Amundi.';

CREATE TABLE review.bibliography (
  ref_number smallint PRIMARY KEY,
  citation   text NOT NULL,
  url        text
);
COMMENT ON TABLE review.bibliography IS 'Références numérotées [1]…[13] de la note.';

CREATE TABLE review.note_reference_check (
  note_id    smallint NOT NULL REFERENCES review.note ON DELETE CASCADE,
  position   smallint NOT NULL,
  reference  text NOT NULL,
  ref_number smallint REFERENCES review.bibliography,
  cells      text,
  result     text NOT NULL,
  PRIMARY KEY (note_id, position)
);
COMMENT ON TABLE  review.note_reference_check IS 'Tableau « Mon retour sur les références scientifiques » : résultat vérifié et limite.';
COMMENT ON COLUMN review.note_reference_check.cells IS 'Cellules du catalogue qui citent la référence (AJ3–6…).';
