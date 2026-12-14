-- 0007 — Vue de contrôle du catalogue.
--
-- catalog.v_series_sheet reconstitue la feuille « Données » telle qu'elle a été reçue, avec ses
-- intitulés de colonnes, à partir des tables normalisées. « python3 -m db verify » la compare
-- au classeur cellule par cellule.

-- Vue « feuille Données » reconstituée, avec les intitulés d'origine.
CREATE VIEW catalog.v_series_sheet AS
SELECT
  s.code                       AS "Code court",
  s.identifier                 AS "Identifiant",
  s.name                       AS "Donnée",
  s.description                AS "Description",
  p.name                       AS "Producteur",
  su.name                      AS "Fournisseur",
  s.geo_zone                   AS "Périmètre géographique",
  s.sector_scope               AS "Périmètre sectoriel",
  s.nature                     AS "Nature",
  s.executability              AS "Exécutabilité",
  s.tradable_instrument        AS "Instrument négociable associé",
  s.unit_label                 AS "Unité",
  s.market_transform           AS "Suivi par le marché",
  s.seasonal_adjustment        AS "Correction saisonnière",
  s.frequency                  AS "Fréquence de la donnée",
  s.publication_mode           AS "Mode de publication",
  s.date_rule                  AS "Règle de date",
  coalesce(to_char(s.release_time, 'HH24:MI:SS'), s.release_time_text) AS "Heure de publication",
  s.release_timezone_label     AS "Fuseau horaire",
  s.publication_lag_days       AS "Délai de publication (jours)",
  r.declared_stage             AS "Stade de publication",
  r.is_revised                 AS "Révisée",
  r.revision_rules             AS "Règles de révision",
  r.revision_schedule          AS "Calendrier des révisions",
  r.revision_depth             AS "Profondeur des révisions",
  r.archives_available         AS "Archives disponibles",
  r.archive_location           AS "Emplacement des archives",
  s.history_available          AS "Historique disponible",
  s.history_start_text         AS "Début de l'historique",
  s.measurement_mode           AS "Mode de mesure",
  s.published_error_margin     AS "Marge d'erreur publiée",
  r.mean_revision              AS "Révision moyenne",
  s.reality_vs_data            AS "Réalité vs donnée",
  s.official_code_text         AS "Code officiel",
  s.why_it_matters             AS "Pourquoi la donnée compte",
  s.documented_market_reaction AS "Réaction de marché documentée",
  s.argument_source            AS "Source de l'argumentaire",
  (SELECT string_agg(url, E'\n' ORDER BY position) FROM catalog.series_link l WHERE l.series_id = s.series_id AND l.kind = 'argument_source') AS "Lien de la source",
  s.regimes_text               AS "Régime(s) candidat(s) (hypothèse à tester)",
  s.priority                   AS "Priorité",
  s.consensus_note             AS "Consensus (à remplir par Amundi)",
  (SELECT string_agg(url, E'\n' ORDER BY position) FROM catalog.series_link l WHERE l.series_id = s.series_id AND l.kind = 'methodology') AS "Lien méthodologie",
  (SELECT string_agg(url, E'\n' ORDER BY position) FROM catalog.series_link l WHERE l.series_id = s.series_id AND l.kind = 'calendar') AS "Lien calendrier ou horaires",
  p.producer_type              AS "Type de producteur",
  p.methodology_published      AS "Méthodologie publiée",
  p.calendar_published         AS "Calendrier publié à l'avance",
  coalesce(s.control_framework_override, p.control_framework) AS "Cadre de contrôle",
  sp.obtained_frequency_text   AS "Fréquence obtenue",
  sp.value_retained            AS "Valeur retenue",
  sp.supplier_delay_text       AS "Délai chez le fournisseur",
  sp.history_at_frequency      AS "Historique à la fréquence obtenue",
  su.api_available             AS "API disponible",
  su.student_access            AS "Accès étudiants",
  su.licence_type              AS "Type de licence",
  su.storage_allowed           AS "Stockage autorisé",
  su.redistribution_allowed    AS "Redistribution autorisée",
  su.commercial_use_allowed    AS "Usage commercial autorisé",
  su.ai_use_allowed            AS "Usage par une IA autorisé",
  su.cost                      AS "Coût",
  s.remark                     AS "Remarque",
  s.status                     AS "Statut",
  (SELECT count(*) FROM catalog.series_cell_to_verify v WHERE v.series_id = s.series_id) AS "Cellules à vérifier"
FROM catalog.series s
JOIN ref.producer p USING (producer_id)
JOIN catalog.series_revision_policy r USING (series_id)
JOIN catalog.series_supply sp USING (series_id)
JOIN ref.supplier su ON su.supplier_id = sp.supplier_id;
COMMENT ON VIEW catalog.v_series_sheet IS 'Feuille Données reconstituée, intitulés d''origine. Les enums apparaissent sous leur code. Sert au contrôle aller-retour du chargement.';
