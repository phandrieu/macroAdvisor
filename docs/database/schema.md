# Référence du schéma

> Fichier généré par `python3 -m db docs` à partir des migrations appliquées. Ne pas modifier à la main :
> changez les `COMMENT ON` dans une nouvelle migration, puis régénérez.

Légende des colonnes : **PK** clé primaire, **FK** clé étrangère, **NN** non nul, **gen** colonne générée.

## Sommaire

- [`ref` — Référentiels](#schéma-ref)
  - [`ref.geo_zone`](#refgeo_zone)
  - [`ref.producer`](#refproducer)
  - [`ref.regime`](#refregime)
  - [`ref.supplier`](#refsupplier)
  - [`ref.unit`](#refunit)
- [`catalog` — Catalogue des séries](#schéma-catalog)
  - [`catalog.code_change`](#catalogcode_change)
  - [`catalog.field_dictionary`](#catalogfield_dictionary)
  - [`catalog.series`](#catalogseries)
  - [`catalog.series_cell_to_verify`](#catalogseries_cell_to_verify)
  - [`catalog.series_link`](#catalogseries_link)
  - [`catalog.series_official_code`](#catalogseries_official_code)
  - [`catalog.series_regime`](#catalogseries_regime)
  - [`catalog.series_relation`](#catalogseries_relation)
  - [`catalog.series_revision_policy`](#catalogseries_revision_policy)
  - [`catalog.series_source`](#catalogseries_source)
  - [`catalog.series_supply`](#catalogseries_supply)
  - [`catalog.v_series_sheet`](#catalogv_series_sheet) (vue)
- [`obs` — Valeurs point-in-time](#schéma-obs)
  - [`obs.approved_gap`](#obsapproved_gap)
  - [`obs.consensus`](#obsconsensus)
  - [`obs.contract`](#obscontract)
  - [`obs.ingest_run`](#obsingest_run)
  - [`obs.observation`](#obsobservation)
  - [`obs.raw_payload`](#obsraw_payload)
  - [`obs.release`](#obsrelease)
  - [`obs.release_rule`](#obsrelease_rule)
  - [`obs.release_schedule`](#obsrelease_schedule)
  - [`obs.sovereign_yield`](#obssovereign_yield)
  - [`obs.vintage`](#obsvintage)
  - [`obs.v_active_vintage`](#obsv_active_vintage) (vue)
  - [`obs.v_first_release`](#obsv_first_release) (vue)
  - [`obs.v_latest`](#obsv_latest) (vue)
  - [`obs.v_surprise`](#obsv_surprise) (vue)
- [`quant` — Résultats d'outlook](#schéma-quant)
  - [`quant.evaluation`](#quantevaluation)
  - [`quant.model_spec`](#quantmodel_spec)
  - [`quant.outlook`](#quantoutlook)
  - [`quant.outlook_series`](#quantoutlook_series)
  - [`quant.prediction`](#quantprediction)
  - [`quant.run`](#quantrun)
- [`review` — Revue quantitative](#schéma-review)
  - [`review.additional_data`](#reviewadditional_data)
  - [`review.bibliography`](#reviewbibliography)
  - [`review.cell_ref`](#reviewcell_ref)
  - [`review.cell_review`](#reviewcell_review)
  - [`review.cell_review_link`](#reviewcell_review_link)
  - [`review.executive_summary`](#reviewexecutive_summary)
  - [`review.internal_evidence`](#reviewinternal_evidence)
  - [`review.issue`](#reviewissue)
  - [`review.math_counterreview`](#reviewmath_counterreview)
  - [`review.note`](#reviewnote)
  - [`review.note_correction`](#reviewnote_correction)
  - [`review.note_outcome_requirement`](#reviewnote_outcome_requirement)
  - [`review.note_paragraph`](#reviewnote_paragraph)
  - [`review.note_qa`](#reviewnote_qa)
  - [`review.note_reference_check`](#reviewnote_reference_check)
  - [`review.note_series_feedback`](#reviewnote_series_feedback)
  - [`review.open_question`](#reviewopen_question)
  - [`review.previous_conclusion`](#reviewprevious_conclusion)
  - [`review.previous_framework`](#reviewprevious_framework)
  - [`review.recommendation`](#reviewrecommendation)
  - [`review.review_validation`](#reviewreview_validation)
  - [`review.scientific_claim`](#reviewscientific_claim)
  - [`review.series_review`](#reviewseries_review)
  - [`review.source_document`](#reviewsource_document)
  - [`review.supplier_id_review`](#reviewsupplier_id_review)
  - [`review.validation_protocol`](#reviewvalidation_protocol)
- [`agent` — Interface agents](#schéma-agent)
  - [`agent.schema_guide`](#agentschema_guide) (vue)
  - [`agent.series`](#agentseries) (vue)
  - [`agent.series_version`](#agentseries_version) (vue)
  - [`agent.sovereign_yields`](#agentsovereign_yields) (vue)
- [`engine` — Moteur de régime](#schéma-engine)
  - [`engine.backtest_outcome`](#enginebacktest_outcome)
  - [`engine.backtest_point`](#enginebacktest_point)
  - [`engine.backtest_run`](#enginebacktest_run)
  - [`engine.input_observation`](#engineinput_observation)
  - [`engine.input_series`](#engineinput_series)
  - [`engine.reference_view`](#enginereference_view)
  - [`engine.regime_run`](#engineregime_run)
  - [`engine.regime_segment`](#engineregime_segment)
  - [`engine.v_reference_comparison`](#enginev_reference_comparison) (vue)
- [`exam` — Date imposée pendant un test](#schéma-exam)
  - [`exam.clock`](#examclock)
- [Types énumérés](#types-énumérés)
- [Fonctions](#fonctions)

## Schéma `ref`

Référentiels partagés : zones, unités, producteurs, fournisseurs, régimes.

```mermaid
erDiagram
  ref_geo_zone {
    text code PK
    text label
  }
  ref_producer {
    integer producer_id PK
    text name
    ref_producer_type producer_type
    ref_methodology_published methodology_published
    ref_tri_state calendar_published
    text control_framework
    text_array control_framework_urls
    text remark
    integer source_row
  }
  ref_regime {
    text code PK
    text label
  }
  ref_supplier {
    integer supplier_id PK
    text name
    ref_tri_state api_available
    text api_name
    text api_limits
    ref_student_access student_access
    text access_restriction
    ref_licence_type licence_type
    ref_permission storage_allowed
    ref_permission redistribution_allowed
    ref_permission commercial_use_allowed
    ref_permission ai_use_allowed
    ref_cost cost
    text pricing
    text_array terms_urls
    text remark
    integer source_row
  }
  ref_unit {
    text code PK
    text label
    text dimension
    text description
  }
```

### `ref.geo_zone`

Zones géographiques (Données, colonne « Périmètre géographique »).

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `code` | `text` | PK NN | Code de zone : US, EZ, DE, IT, GLOBAL… |
| `label` | `text` | NN | Libellé lisible. |

Contraintes et index :

- `CHECK ((code ~ '^[A-Z]{2,}$'::text))`
- `PRIMARY KEY (code)`

### `ref.producer`

Producteurs : qui construit la donnée (feuille Producteurs).

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `producer_id` | `integer` | PK NN | Clé technique. |
| `name` | `text` | NN | Nom exact, repris dans la colonne Producteur de la feuille Données. |
| `producer_type` | `ref.producer_type` | NN | Quel genre d'organisme fabrique la valeur ? |
| `methodology_published` | `ref.methodology_published` | NN | Le producteur publie-t-il comment la valeur est obtenue ? |
| `calendar_published` | `ref.tri_state` | NN | Le producteur annonce-t-il ses dates ou horaires à l'avance ? |
| `control_framework` | `text` |  | Règle ou autorité qui encadre le producteur, ou « Aucun cadre trouvé ». Une série peut la préciser (catalog.series.control_framework_override). |
| `control_framework_urls` | `text[]` | NN défaut `'{}'::text[]` | Liens vers ce cadre, un par élément. |
| `remark` | `text` |  | Remarque, deux phrases au plus. |
| `source_row` | `integer` |  | Ligne d'origine dans la feuille Producteurs. |

Contraintes et index :

- `PRIMARY KEY (producer_id)`
- `UNIQUE (name)`
- `CREATE UNIQUE INDEX producer_name_key ON ref.producer USING btree (name)`

### `ref.regime`

Régimes macro candidats. Ce sont des hypothèses à tester, pas des relations causales identifiées.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `code` | `text` | PK NN | Code technique. |
| `label` | `text` | NN | Libellé de la colonne « Régime(s) candidat(s) ». |

Contraintes et index :

- `CHECK ((code ~ '^[a-z_]+$'::text))`
- `PRIMARY KEY (code)`
- `UNIQUE (label)`
- `CREATE UNIQUE INDEX regime_label_key ON ref.regime USING btree (label)`

### `ref.supplier`

Fournisseurs : par quel canal on récupère la valeur, et avec quels droits (feuille Fournisseurs).

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `supplier_id` | `integer` | PK NN | Clé technique. |
| `name` | `text` | NN | Nom exact, repris dans la colonne Fournisseur de la feuille Données. |
| `api_available` | `ref.tri_state` | NN | Le fournisseur propose-t-il une API ? « Non » = aucune API trouvée à la date de vérification. |
| `api_name` | `text` |  | Nom de l'API ou autre moyen d'accès. |
| `api_limits` | `text` |  | Limites d'usage affichées. |
| `student_access` | `ref.student_access` | NN | Un étudiant sans licence payante peut-il récupérer la donnée ? |
| `access_restriction` | `text` |  | Ce qui limite l'accès, ou « Aucune ». |
| `licence_type` | `ref.licence_type` | NN | Type de licence de diffusion. |
| `storage_allowed` | `ref.permission` | NN | A-t-on le droit de stocker la série ? À contrôler avant toute écriture dans obs. |
| `redistribution_allowed` | `ref.permission` | NN | A-t-on le droit de redistribuer la série ? |
| `commercial_use_allowed` | `ref.permission` | NN | A-t-on le droit d'en faire un usage commercial ? |
| `ai_use_allowed` | `ref.permission` | NN | Les conditions autorisent-elles l'usage par un agent IA ? |
| `cost` | `ref.cost` | NN | L'accès est-il payant ? |
| `pricing` | `text` |  | Tarif publié avec devise et période, ou « Aucun ». |
| `terms_urls` | `text[]` | NN défaut `'{}'::text[]` | Liens vers les conditions d'utilisation, un par élément. |
| `remark` | `text` |  | Remarque, deux phrases au plus. |
| `source_row` | `integer` |  | Ligne d'origine dans la feuille Fournisseurs. |

Contraintes et index :

- `PRIMARY KEY (supplier_id)`
- `UNIQUE (name)`
- `CREATE UNIQUE INDEX supplier_name_key ON ref.supplier USING btree (name)`

### `ref.unit`

Unités de publication. Une observation porte sa propre unité, qui peut différer de l'unité native de la série (ex. TNX publié ×10).

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `code` | `text` | PK NN | Code technique stable. |
| `label` | `text` | NN | Libellé de la colonne « Unité » de la feuille Données, sans la précision éventuelle qui suit le premier point. |
| `dimension` | `text` | NN | Grandeur : index, rate (niveau de taux), change_rate (taux de variation), price, spread, count, score. |
| `description` | `text` |  | Convention à respecter pour lire la valeur. |

Contraintes et index :

- `CHECK ((code ~ '^[a-z0-9_]+$'::text))`
- `CHECK ((dimension = ANY (ARRAY['index'::text, 'rate'::text, 'change_rate'::text, 'price'::text, 'spread'::text, 'count'::text, 'score'::text])))`
- `PRIMARY KEY (code)`
- `UNIQUE (label)`
- `CREATE UNIQUE INDEX unit_label_key ON ref.unit USING btree (label)`

## Schéma `catalog`

Catalogue des séries du Rate Strategist : identité, calendrier, révisions, accès, pertinence.

```mermaid
erDiagram
  catalog_code_change {
    text old_code PK
    text new_code
    text identifier
  }
  catalog_field_dictionary {
    integer number PK
    text sheet
    text block
    text column_label
    text question
    text allowed_values
    text previous_column
    text remarks
    text target_table
    text target_column
  }
  catalog_series {
    integer series_id PK
    text code
    text identifier
    text name
    text description
    integer producer_id FK
    text geo_zone FK
    text sector_scope
    ref_nature nature
    ref_executability executability
    text tradable_instrument
    text unit_code FK
    text unit_label
    text market_transform
    ref_seasonal_adjustment seasonal_adjustment
    ref_frequency frequency
    ref_publication_mode publication_mode
    text date_rule
    time_without_time_zone release_time
    text release_time_text
    text release_timezone
    text release_timezone_label
    integer publication_lag_days
    ref_tri_state history_available
    text history_start_text
    ref_measurement_mode measurement_mode
    text published_error_margin
    text reality_vs_data
    text official_code_text
    text why_it_matters
    text documented_market_reaction
    text argument_source
    text regimes_text
    ref_priority priority
    text consensus_note
    text control_framework_override
    text remark
    ref_row_status status
    integer source_row
    tsvector search
  }
  catalog_series_cell_to_verify {
    integer series_id PK, FK
    text column_label
    text column_letter PK
    text original_text
  }
  catalog_series_link {
    integer series_id PK, FK
    ref_series_link_kind kind PK
    smallint position PK
    text url
    text label
  }
  catalog_series_official_code {
    integer series_id PK, FK
    text namespace PK
    text code PK
    text note
  }
  catalog_series_regime {
    integer series_id PK, FK
    text regime_code PK, FK
  }
  catalog_series_relation {
    integer series_id PK, FK
    text related_code PK
    integer related_series_id FK
    text kind PK
  }
  catalog_series_revision_policy {
    integer series_id PK, FK
    ref_publication_stage declared_stage
    ref_tri_state is_revised
    text revision_rules
    text revision_schedule
    text revision_depth
    ref_tri_state archives_available
    text archive_location
    text mean_revision
  }
  catalog_series_source {
    integer series_id PK, FK
    text access_status
    integer supplier_id FK
    text adapter
    text source_key
    text source_url
    text substitute_label
    text value_unit_code FK
    ref_quote_type quote_type
    text vintage_method
    date history_start
    text licence
    text remark
    timestamp_with_time_zone last_run_at
    timestamp_with_time_zone last_success_at
    text last_error
    date last_period
  }
  catalog_series_supply {
    integer series_id PK, FK
    integer supplier_id FK
    text obtained_frequency_text
    text value_retained
    ref_quote_type quote_type
    text supplier_delay_text
    integer supplier_delay_minutes
    text history_at_frequency
  }
  ref_geo_zone {
    external see_other_schema
  }
  ref_geo_zone ||--o{ catalog_series : "geo_zone"
  ref_producer {
    external see_other_schema
  }
  ref_producer ||--o{ catalog_series : "producer_id"
  ref_unit {
    external see_other_schema
  }
  ref_unit ||--o{ catalog_series : "unit_code"
  catalog_series ||--o{ catalog_series_revision_policy : "series_id"
  catalog_series ||--o{ catalog_series_supply : "series_id"
  ref_supplier {
    external see_other_schema
  }
  ref_supplier ||--o{ catalog_series_supply : "supplier_id"
  catalog_series ||--o{ catalog_series_official_code : "series_id"
  catalog_series ||--o{ catalog_series_link : "series_id"
  ref_regime {
    external see_other_schema
  }
  ref_regime ||--o{ catalog_series_regime : "regime_code"
  catalog_series ||--o{ catalog_series_regime : "series_id"
  catalog_series ||--o{ catalog_series_relation : "related_series_id"
  catalog_series ||--o{ catalog_series_relation : "series_id"
  catalog_series ||--o{ catalog_series_cell_to_verify : "series_id"
  catalog_series ||--o{ catalog_series_source : "series_id"
  ref_supplier ||--o{ catalog_series_source : "supplier_id"
  ref_unit ||--o{ catalog_series_source : "value_unit_code"
```

### `catalog.code_change`

Anciens codes du catalogue et codes actuels (renumérotation du 28/12/2026). Un ancien code n'est jamais réutilisé.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `old_code` | `text` | PK NN | Code utilisé avant le 28/12/2026. |
| `new_code` | `text` | NN | Code actuel, définitif. |
| `identifier` | `text` | NN | Identifiant de la série au moment de la renumérotation. |

Contraintes et index :

- `CHECK ((new_code ~ '^D-[0-9]{4}$'::text))`
- `CHECK ((old_code ~ '^D-[0-9]{4}$'::text))`
- `PRIMARY KEY (old_code)`
- `UNIQUE (identifier)`
- `UNIQUE (new_code)`
- `CREATE UNIQUE INDEX code_change_identifier_key ON catalog.code_change USING btree (identifier)`
- `CREATE UNIQUE INDEX code_change_new_code_key ON catalog.code_change USING btree (new_code)`

### `catalog.field_dictionary`

Dictionnaire des colonnes (feuille Variables) et colonne de la base qui stocke chaque champ.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `number` | `integer` | PK NN | N° du dictionnaire. |
| `sheet` | `text` | NN | Feuille d'origine : Données, Producteurs, Fournisseurs. |
| `block` | `text` |  | Bloc de colonnes. |
| `column_label` | `text` | NN | Intitulé de la colonne. |
| `question` | `text` |  | Question à laquelle la colonne répond. |
| `allowed_values` | `text` |  | Valeurs autorisées. |
| `previous_column` | `text` |  | Ancienne colonne (tableau précédent). |
| `remarks` | `text` |  | Remarques. |
| `target_table` | `text` |  | Table de la base qui stocke le champ (NULL = calculé). |
| `target_column` | `text` |  | Colonne de la base qui stocke le champ. |

Contraintes et index :

- `PRIMARY KEY (number)`
- `UNIQUE (sheet, column_label)`
- `CREATE UNIQUE INDEX field_dictionary_sheet_column_label_key ON catalog.field_dictionary USING btree (sheet, column_label)`

### `catalog.series`

Une série du Rate Strategist par ligne. Une ligne = une seule série (même valeur chez un autre fournisseur avec un autre délai : même ligne ; valeur différente : autre ligne).

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `series_id` | `integer` | PK NN | Clé technique, utilisée par les tables d'observations. |
| `code` | `text` | NN | Code court D-XXXX : clé de la donnée. |
| `identifier` | `text` | NN | Identifiant lisible GÉO-PRODUCTEUR-SÉRIE, puis périmètre (HEA, COR), correction (SA, NSA) ou stade (FLASH, FINAL, P1). Sans régime macro. |
| `name` | `text` | NN | Nom de la donnée (une seule série par ligne). |
| `description` | `text` |  | Ce que mesure la donnée, deux phrases au plus. |
| `producer_id` | `integer` | FK NN | Qui construit la donnée. |
| `geo_zone` | `text` | FK NN | Zone couverte. |
| `sector_scope` | `text` |  | Partie de l'économie ou du marché couverte. |
| `nature` | `ref.nature` | NN | Comment la valeur est obtenue. |
| `executability` | `ref.executability` | NN | Peut-on passer un ordre à cette valeur ? |
| `tradable_instrument` | `text` |  | Instrument(s) négociable(s) associé(s), ou « Aucun instrument direct ». Convention de marché à valider. |
| `unit_code` | `text` | FK NN | Unité de publication normalisée. |
| `unit_label` | `text` | NN | Texte exact de la colonne Unité, précisions comprises. |
| `market_transform` | `text` |  | Calcul que le marché regarde : niveau, variation mensuelle, variation annuelle, variation en bp… |
| `seasonal_adjustment` | `ref.seasonal_adjustment` | NN | Série corrigée des variations saisonnières ? |
| `frequency` | `ref.frequency` | NN | Rythme auquel une nouvelle valeur existe. |
| `publication_mode` | `ref.publication_mode` | NN | Date de sortie connue à l'avance ? |
| `date_rule` | `text` |  | Règle de date, puis prochaines dates connues. |
| `release_time` | `time without time zone` |  | Heure de publication quand elle est fixe (HH:MM). |
| `release_time_text` | `text` |  | Plage horaire ou précision quand l'heure n'est pas fixe (prix en continu, settlement…). |
| `release_timezone` | `text` |  | Fuseau IANA dérivé du libellé (America/New_York, Europe/Berlin, Europe/London, UTC). NULL = à vérifier. |
| `release_timezone_label` | `text` |  | Libellé d'origine du fuseau. |
| `publication_lag_days` | `integer` |  | Jours calendaires entre fin de période et publication, mesuré sur octobre 2026. 0 = pendant la période ou le jour même. NULL = à vérifier. |
| `history_available` | `ref.tri_state` | NN | Existe-t-il une série historique récupérable ? |
| `history_start_text` | `text` |  | Début de l'historique (date ou année, texte d'origine). |
| `measurement_mode` | `ref.measurement_mode` | NN | Sur quoi la valeur repose. |
| `published_error_margin` | `text` |  | Incertitude chiffrée par le producteur, ou « Aucune … ». Pour GDPNow, vérifier RMSE vs MSE (Données!AE21). |
| `reality_vs_data` | `text` |  | Colonne « Réalité vs donnée » (vide dans la version reçue). |
| `official_code_text` | `text` |  | Texte exact de la colonne Code officiel ; détail dans catalog.series_official_code. |
| `why_it_matters` | `text` |  | Pourquoi un gérant obligataire regarde la donnée. |
| `documented_market_reaction` | `text` |  | Réaction de marché mesurée dans la littérature, avec l'auteur. Conclusion rapportée, pas coefficient validé. |
| `argument_source` | `text` |  | Source des deux champs précédents (auteurs et année, ou notes datées). |
| `regimes_text` | `text` |  | Texte exact de la colonne Régime(s) candidat(s) ; détail dans catalog.series_regime. |
| `priority` | `ref.priority` | NN | Une surprise peut-elle fortement impacter le portefeuille ? Pas de rang universel : dépend du résultat choisi. |
| `consensus_note` | `text` |  | Colonne « Consensus (à remplir par Amundi) ». Les valeurs de consensus datées vont dans obs.consensus. |
| `control_framework_override` | `text` |  | Cadre de contrôle propre à la série quand il diffère de celui du producteur. |
| `remark` | `text` |  | Ce qu'il faut savoir avant d'utiliser la ligne. |
| `status` | `ref.row_status` | NN | Rempli : aucune cellule à vérifier. Partiel : il en reste. Validé : relu. |
| `source_row` | `integer` |  | Ligne d'origine dans la feuille Données. |
| `search` | `tsvector` |  | Index plein texte (français, sans accents) tenu à jour par trigger. |

Contraintes et index :

- `CHECK (((release_time IS NOT NULL) OR (release_time_text IS NOT NULL)))`
- `CHECK ((code ~ '^D-[0-9]{4}$'::text))`
- `CHECK ((identifier ~ '^[A-Z]+(-[A-Z0-9]+)+$'::text))`
- `CHECK ((publication_lag_days >= 0))`
- `FOREIGN KEY (geo_zone) REFERENCES ref.geo_zone(code)`
- `FOREIGN KEY (producer_id) REFERENCES ref.producer(producer_id)`
- `FOREIGN KEY (unit_code) REFERENCES ref.unit(code)`
- `PRIMARY KEY (series_id)`
- `UNIQUE (code)`
- `UNIQUE (identifier)`
- `CREATE INDEX series_producer_idx ON catalog.series USING btree (producer_id)`
- `CREATE INDEX series_search_idx ON catalog.series USING gin (search)`
- `CREATE UNIQUE INDEX series_code_key ON catalog.series USING btree (code)`
- `CREATE UNIQUE INDEX series_identifier_key ON catalog.series USING btree (identifier)`

### `catalog.series_cell_to_verify`

Cellules de la feuille Données qui contiennent « À vérifier ». Remplace la formule « Cellules à vérifier ».

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `series_id` | `integer` | PK FK NN | Série (catalog.series). |
| `column_label` | `text` | NN | Intitulé de la colonne. |
| `column_letter` | `text` | PK NN | Lettre de la colonne dans la feuille Données. |
| `original_text` | `text` | NN | Contenu exact de la cellule. |

Contraintes et index :

- `CHECK ((column_letter ~ '^[A-Z]{1,2}$'::text))`
- `FOREIGN KEY (series_id) REFERENCES catalog.series(series_id) ON DELETE CASCADE`
- `PRIMARY KEY (series_id, column_letter)`

### `catalog.series_link`

Liens d'une série, un par ligne de cellule : méthodologie, calendrier, source de l'argumentaire, archives.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `series_id` | `integer` | PK FK NN | Série (catalog.series). |
| `kind` | `ref.series_link_kind` | PK NN | Rôle du lien : methodology, calendar, argument_source, archive. |
| `position` | `smallint` | PK NN | Ordre dans la cellule d'origine (1 = premier). |
| `url` | `text` | NN | Adresse du lien. |
| `label` | `text` |  | Texte qui accompagne le lien dans la cellule, s'il y en a. |

Contraintes et index :

- `CHECK ((url ~ '^https?://'::text))`
- `FOREIGN KEY (series_id) REFERENCES catalog.series(series_id) ON DELETE CASCADE`
- `PRIMARY KEY (series_id, kind, "position")`

### `catalog.series_official_code`

Codes sous lesquels une base range la série (BLS, FRED, Eurostat, ECB Data Portal, CME Globex, Yahoo Finance, ISIN…).

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `series_id` | `integer` | PK FK NN | Série (catalog.series). |
| `namespace` | `text` | PK NN | Base ou système de codification. |
| `code` | `text` | PK NN | Code dans cette base. |
| `note` | `text` |  | Précision (borne haute, colonne d'un fichier…). |

Contraintes et index :

- `FOREIGN KEY (series_id) REFERENCES catalog.series(series_id) ON DELETE CASCADE`
- `PRIMARY KEY (series_id, namespace, code)`
- `CREATE INDEX series_official_code_lookup_idx ON catalog.series_official_code USING btree (lower(code))`

### `catalog.series_regime`

Régimes candidats d'une série. Hypothèses économiques à tester (colonne AM), pas des relations identifiées.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `series_id` | `integer` | PK FK NN | Série (catalog.series). |
| `regime_code` | `text` | PK FK NN | Régime candidat (ref.regime). |

Contraintes et index :

- `FOREIGN KEY (regime_code) REFERENCES ref.regime(code)`
- `FOREIGN KEY (series_id) REFERENCES catalog.series(series_id) ON DELETE CASCADE`
- `PRIMARY KEY (series_id, regime_code)`

### `catalog.series_relation`

Relations entre séries : entrées d'un calcul interne (écart BTP–Bund ← taux BTP et Bund 10 ans) ou série citée dans une remarque.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `series_id` | `integer` | PK FK NN | Série (catalog.series). |
| `related_code` | `text` | PK NN | Code de la série liée, même si elle n'est pas encore au catalogue (backlog). |
| `related_series_id` | `integer` | FK | Série liée quand elle est au catalogue. |
| `kind` | `text` | PK NN | input : entrée d'un calcul ; mentioned : citée dans la remarque. |

Contraintes et index :

- `CHECK ((kind = ANY (ARRAY['input'::text, 'mentioned'::text])))`
- `CHECK ((related_code ~ '^D-[0-9]{4}$'::text))`
- `FOREIGN KEY (related_series_id) REFERENCES catalog.series(series_id) ON DELETE SET NULL`
- `FOREIGN KEY (series_id) REFERENCES catalog.series(series_id) ON DELETE CASCADE`
- `PRIMARY KEY (series_id, related_code, kind)`

### `catalog.series_revision_policy`

Bloc Révisions. Le stade déclaré et la politique de révision sont séparés : un mois peut être « définitif » et la série révisée chaque année (constat F001).

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `series_id` | `integer` | PK FK NN | Série (catalog.series). |
| `declared_stage` | `ref.publication_stage` | NN | Stade de publication déclaré. |
| `is_revised` | `ref.tri_state` | NN | La valeur peut-elle changer après le jour de publication ? |
| `revision_rules` | `text` |  | Colonne « Règles de révision » (vide dans la version reçue). |
| `revision_schedule` | `text` |  | Quand la valeur est révisée, ou « Aucune révision ». |
| `revision_depth` | `text` |  | Jusqu'où une révision remonte. |
| `archives_available` | `ref.tri_state` | NN | Peut-on retrouver la première publication ? |
| `archive_location` | `text` |  | Où trouver les premières publications (texte d'origine ; liens aussi dans catalog.series_link). |
| `mean_revision` | `text` |  | Révision moyenne publiée avec sa période, ou « Aucune révision ». |

Contraintes et index :

- `FOREIGN KEY (series_id) REFERENCES catalog.series(series_id) ON DELETE CASCADE`
- `PRIMARY KEY (series_id)`

### `catalog.series_source`

Route d'ingestion retenue pour chaque série : fournisseur, clé chez le fournisseur, méthode de vintage, licence. Déclarée dans db/ingest/routes.py, recopiée à chaque ingestion.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `series_id` | `integer` | PK FK NN | Série du catalogue alimentée par cette route. |
| `access_status` | `text` | NN | direct : la série du catalogue elle-même. substitut : la série gratuite la plus proche, qui n'est pas la même donnée. |
| `supplier_id` | `integer` | FK NN | Fournisseur effectivement interrogé (peut différer du fournisseur déclaré dans catalog.series_supply). |
| `adapter` | `text` | NN | Adaptateur de db/ingest/sources.py (fred_alfred, fred, eurostat, ecb, bundesbank, nyfed_acm, bonds_spread). |
| `source_key` | `text` | NN | Identifiant de la série chez le fournisseur (ex. CPIAUCSL, prc_hicp_fpd FLS RCH_A, IT-DE 10Y). |
| `source_url` | `text` | NN | URL interrogée, sans clé d'API. |
| `substitute_label` | `text` |  | Pour un substitut : ce que la valeur stockée représente réellement. |
| `value_unit_code` | `text` | FK NN | Unité des valeurs stockées par cette route (peut différer de l'unité du catalogue pour un substitut). |
| `quote_type` | `ref.quote_type` | NN | Nature des valeurs stockées (valeur publiée, valeur calculée…). |
| `vintage_method` | `text` | NN | alfred : un vintage par date de publication ALFRED (révisions conservées). per_period : un vintage par période, daté par le calendrier de publication, plus un vintage de correction si la valeur change. |
| `history_start` | `date` | NN | Première période récupérée. |
| `licence` | `text` | NN | Conditions de réutilisation lues chez le fournisseur pour cette série. |
| `remark` | `text` |  | Précisions (borne retenue, transformation, limites). |
| `last_run_at` | `timestamp with time zone` |  | Dernière tentative d'ingestion. |
| `last_success_at` | `timestamp with time zone` |  | Dernière ingestion réussie. |
| `last_error` | `text` |  | Message de la dernière erreur, NULL après un succès. |
| `last_period` | `date` |  | Dernière période de référence stockée. |

Contraintes et index :

- `CHECK ((access_status = ANY (ARRAY['direct'::text, 'substitut'::text])))`
- `CHECK ((vintage_method = ANY (ARRAY['alfred'::text, 'per_period'::text])))`
- `CHECK (((access_status = 'direct'::text) OR (substitute_label IS NOT NULL)))`
- `FOREIGN KEY (series_id) REFERENCES catalog.series(series_id) ON DELETE CASCADE`
- `FOREIGN KEY (supplier_id) REFERENCES ref.supplier(supplier_id)`
- `FOREIGN KEY (value_unit_code) REFERENCES ref.unit(code)`
- `PRIMARY KEY (series_id)`

### `catalog.series_supply`

Bloc Fournisseur : un seul fournisseur par série.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `series_id` | `integer` | PK FK NN | Série (catalog.series). |
| `supplier_id` | `integer` | FK NN | Canal de récupération (peut être le producteur). |
| `obtained_frequency_text` | `text` |  | Rythme réellement obtenu chez ce fournisseur. |
| `value_retained` | `text` |  | Valeur donnée pour chaque période : valeur publiée, fixing, settlement, dernière valeur de séance… |
| `quote_type` | `ref.quote_type` |  | Nature normalisée de cette valeur. NULL = à vérifier ou pas d'accès. |
| `supplier_delay_text` | `text` |  | Délai chez le fournisseur, texte d'origine. |
| `supplier_delay_minutes` | `integer` |  | Délai en minutes quand il est chiffré ; 0 quand le fournisseur est le producteur. |
| `history_at_frequency` | `text` |  | Depuis quand on a l'historique à cette fréquence. |

Contraintes et index :

- `CHECK ((supplier_delay_minutes >= 0))`
- `FOREIGN KEY (series_id) REFERENCES catalog.series(series_id) ON DELETE CASCADE`
- `FOREIGN KEY (supplier_id) REFERENCES ref.supplier(supplier_id)`
- `PRIMARY KEY (series_id)`
- `CREATE INDEX series_supply_supplier_idx ON catalog.series_supply USING btree (supplier_id)`

### `catalog.v_series_sheet`

Vue. Feuille Données reconstituée, intitulés d'origine. Les enums apparaissent sous leur code. Sert au contrôle aller-retour du chargement.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `Code court` | `text` |  |  |
| `Identifiant` | `text` |  |  |
| `Donnée` | `text` |  |  |
| `Description` | `text` |  |  |
| `Producteur` | `text` |  |  |
| `Fournisseur` | `text` |  |  |
| `Périmètre géographique` | `text` |  |  |
| `Périmètre sectoriel` | `text` |  |  |
| `Nature` | `ref.nature` |  |  |
| `Exécutabilité` | `ref.executability` |  |  |
| `Instrument négociable associé` | `text` |  |  |
| `Unité` | `text` |  |  |
| `Suivi par le marché` | `text` |  |  |
| `Correction saisonnière` | `ref.seasonal_adjustment` |  |  |
| `Fréquence de la donnée` | `ref.frequency` |  |  |
| `Mode de publication` | `ref.publication_mode` |  |  |
| `Règle de date` | `text` |  |  |
| `Heure de publication` | `text` |  |  |
| `Fuseau horaire` | `text` |  |  |
| `Délai de publication (jours)` | `integer` |  |  |
| `Stade de publication` | `ref.publication_stage` |  |  |
| `Révisée` | `ref.tri_state` |  |  |
| `Règles de révision` | `text` |  |  |
| `Calendrier des révisions` | `text` |  |  |
| `Profondeur des révisions` | `text` |  |  |
| `Archives disponibles` | `ref.tri_state` |  |  |
| `Emplacement des archives` | `text` |  |  |
| `Historique disponible` | `ref.tri_state` |  |  |
| `Début de l'historique` | `text` |  |  |
| `Mode de mesure` | `ref.measurement_mode` |  |  |
| `Marge d'erreur publiée` | `text` |  |  |
| `Révision moyenne` | `text` |  |  |
| `Réalité vs donnée` | `text` |  |  |
| `Code officiel` | `text` |  |  |
| `Pourquoi la donnée compte` | `text` |  |  |
| `Réaction de marché documentée` | `text` |  |  |
| `Source de l'argumentaire` | `text` |  |  |
| `Lien de la source` | `text` |  |  |
| `Régime(s) candidat(s) (hypothèse à tester)` | `text` |  |  |
| `Priorité` | `ref.priority` |  |  |
| `Consensus (à remplir par Amundi)` | `text` |  |  |
| `Lien méthodologie` | `text` |  |  |
| `Lien calendrier ou horaires` | `text` |  |  |
| `Type de producteur` | `ref.producer_type` |  |  |
| `Méthodologie publiée` | `ref.methodology_published` |  |  |
| `Calendrier publié à l'avance` | `ref.tri_state` |  |  |
| `Cadre de contrôle` | `text` |  |  |
| `Fréquence obtenue` | `text` |  |  |
| `Valeur retenue` | `text` |  |  |
| `Délai chez le fournisseur` | `text` |  |  |
| `Historique à la fréquence obtenue` | `text` |  |  |
| `API disponible` | `ref.tri_state` |  |  |
| `Accès étudiants` | `ref.student_access` |  |  |
| `Type de licence` | `ref.licence_type` |  |  |
| `Stockage autorisé` | `ref.permission` |  |  |
| `Redistribution autorisée` | `ref.permission` |  |  |
| `Usage commercial autorisé` | `ref.permission` |  |  |
| `Usage par une IA autorisé` | `ref.permission` |  |  |
| `Coût` | `ref.cost` |  |  |
| `Remarque` | `text` |  |  |
| `Statut` | `ref.row_status` |  |  |
| `Cellules à vérifier` | `bigint` |  |  |

## Schéma `obs`

Valeurs point-in-time : publications (vintages), observations, consensus, calendrier, données brutes.

```mermaid
erDiagram
  obs_approved_gap {
    integer series_id PK, FK
    date period_start PK
    text reason
  }
  obs_consensus {
    bigint consensus_id PK
    integer series_id FK
    date period_start
    ref_release_stage release_stage
    numeric value
    text unit_code FK
    text transform
    text source
    timestamp_with_time_zone captured_at
    text note
  }
  obs_contract {
    integer contract_id PK
    integer series_id FK
    text root_symbol
    date contract_month
    date first_trade_date
    date last_trade_date
    date expiry_date
    numeric tick_size
    numeric tick_value
    character currency
    numeric notional
    text ctd_isin
    numeric conversion_factor
  }
  obs_ingest_run {
    bigint run_id PK
    integer series_id FK
    timestamp_with_time_zone started_at
    timestamp_with_time_zone finished_at
    text status
    integer vintages_added
    integer observations_added
    bigint payload_id FK
    text message
  }
  obs_observation {
    bigint observation_id PK
    bigint vintage_id FK
    integer series_id FK
    date period_start
    date period_end
    timestamp_with_time_zone observed_at
    numeric value
    text unit_code FK
    ref_quote_type quote_type
    ref_price_basis price_basis
    integer contract_id FK
    text missing_reason
  }
  obs_raw_payload {
    bigint payload_id PK
    integer supplier_id FK
    integer series_id FK
    text source_url
    timestamp_with_time_zone fetched_at
    smallint http_status
    text content_type
    bytea sha256
    bytea content
    text storage_path
    ref_permission storage_allowed
    text note
  }
  obs_release {
    bigint release_id PK
    bigint root_id FK
    bigint replaces_id FK
    text release_group
    date published_on
    timestamp_with_time_zone available_at
    text date_precision
    text kind
    boolean yearly_revision
    timestamp_with_time_zone loaded_at
    timestamp_with_time_zone verified_at
    text repair_reason
    text time_zone
    boolean is_rebuilt
    timestamp_with_time_zone cancelled_at
    text cancel_reason
    boolean never_existed
    bigint refiles_id FK
  }
  obs_release_rule {
    integer series_id PK, FK
    text release_group
    boolean numbered
    date history_start
  }
  obs_release_schedule {
    integer series_id PK, FK
    date period_start PK
    ref_release_stage release_stage PK
    timestamp_with_time_zone scheduled_at
    text source_url
    timestamp_with_time_zone captured_at PK
  }
  obs_sovereign_yield {
    text country PK
    smallint maturity_years PK
    date day PK
    numeric yield_pct
    timestamp_with_time_zone received_at PK
    text source
  }
  obs_vintage {
    bigint vintage_id PK
    integer series_id FK
    timestamp_with_time_zone available_at
    timestamp_with_time_zone scheduled_at
    ref_release_stage release_stage
    ref_publication_type publication_type
    integer supplier_id FK
    timestamp_with_time_zone retrieved_at
    bigint payload_id FK
    boolean is_reconstructed
    text note
    bigint release_id FK
  }
  catalog_series {
    external see_other_schema
  }
  catalog_series ||--o{ obs_raw_payload : "series_id"
  ref_supplier {
    external see_other_schema
  }
  ref_supplier ||--o{ obs_raw_payload : "supplier_id"
  obs_raw_payload ||--o{ obs_vintage : "payload_id"
  obs_release ||--o{ obs_vintage : "release_id"
  catalog_series ||--o{ obs_vintage : "series_id"
  ref_supplier ||--o{ obs_vintage : "supplier_id"
  catalog_series ||--o{ obs_contract : "series_id"
  obs_contract ||--o{ obs_observation : "contract_id"
  catalog_series ||--o{ obs_observation : "series_id"
  ref_unit {
    external see_other_schema
  }
  ref_unit ||--o{ obs_observation : "unit_code"
  obs_vintage ||--o{ obs_observation : "vintage_id"
  catalog_series ||--o{ obs_release_schedule : "series_id"
  catalog_series ||--o{ obs_consensus : "series_id"
  ref_unit ||--o{ obs_consensus : "unit_code"
  obs_raw_payload ||--o{ obs_ingest_run : "payload_id"
  catalog_series ||--o{ obs_ingest_run : "series_id"
  catalog_series ||--o{ obs_release_rule : "series_id"
  catalog_series ||--o{ obs_approved_gap : "series_id"
  obs_release ||--o{ obs_release : "refiles_id"
  obs_release ||--o{ obs_release : "replaces_id"
  obs_release ||--o{ obs_release : "root_id"
```

### `obs.approved_gap`

Mois jamais publiés par le producteur, approuvés par une personne.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `series_id` | `integer` | PK FK NN | Série concernée. |
| `period_start` | `date` | PK NN | Mois absent. |
| `reason` | `text` | NN | Raison de l'absence. |

Contraintes et index :

- `CHECK ((btrim(reason) <> ''::text))`
- `FOREIGN KEY (series_id) REFERENCES catalog.series(series_id)`
- `PRIMARY KEY (series_id, period_start)`

### `obs.consensus`

Consensus pré-annonce (à fournir par Amundi). La surprise vaut S = A − C⁻ ; ce n'est pas l'innovation probabiliste u = A − E[A | F⁻].

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `consensus_id` | `bigint` | PK NN | Clé technique. |
| `series_id` | `integer` | FK NN | Série (catalog.series). |
| `period_start` | `date` | NN | Période de référence visée. |
| `release_stage` | `ref.release_stage` | NN défaut `'unspecified'::ref.release_stage` | Stade visé (le consensus porte en général sur la première publication). |
| `value` | `numeric` | NN | Valeur du consensus. |
| `unit_code` | `text` | FK NN | Unité du consensus. |
| `transform` | `text` | NN | Grandeur visée : level, mom_pct, yoy_pct, change_thousands… Un consensus MoM SA ne se compare pas à un YoY NSA. |
| `source` | `text` | NN | Origine du consensus. |
| `captured_at` | `timestamp with time zone` | NN | Instant du relevé ; doit précéder la publication pour compter comme C⁻. |
| `note` | `text` |  | Remarque libre. |

Contraintes et index :

- `FOREIGN KEY (series_id) REFERENCES catalog.series(series_id)`
- `FOREIGN KEY (unit_code) REFERENCES ref.unit(code)`
- `PRIMARY KEY (consensus_id)`
- `UNIQUE (series_id, period_start, release_stage, source, captured_at)`
- `CREATE UNIQUE INDEX consensus_series_id_period_start_release_stage_source_captu_key ON obs.consensus USING btree (series_id, period_start, release_stage, source, captured_at)`

### `obs.contract`

Échéances des contrats à terme (FGBL, ZN, BZ, B). Sert à gérer le roll et, si besoin, CTD et facteur de conversion pour la DV01.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `contract_id` | `integer` | PK NN | Clé technique. |
| `series_id` | `integer` | FK NN | Série (catalog.series). |
| `root_symbol` | `text` | NN | Symbole racine du contrat. |
| `contract_month` | `date` | NN | Mois d'échéance (premier jour du mois). |
| `first_trade_date` | `date` |  | Premier jour de cotation. |
| `last_trade_date` | `date` |  | Dernier jour de cotation. |
| `expiry_date` | `date` |  | Date d'échéance ou de livraison. |
| `tick_size` | `numeric` |  | Pas de cotation, dans l'unité du prix. |
| `tick_value` | `numeric` |  | Valeur d'un tick dans la devise du contrat. |
| `currency` | `character(3)` |  | Devise ISO 4217. |
| `notional` | `numeric` |  | Nominal du contrat. |
| `ctd_isin` | `text` |  | ISIN du titre le moins cher à livrer, si connu. |
| `conversion_factor` | `numeric` |  | Facteur de conversion du CTD. |

Contraintes et index :

- `CHECK ((EXTRACT(day FROM contract_month) = (1)::numeric))`
- `FOREIGN KEY (series_id) REFERENCES catalog.series(series_id)`
- `PRIMARY KEY (contract_id)`
- `UNIQUE (series_id, root_symbol, contract_month)`
- `CREATE UNIQUE INDEX contract_series_id_root_symbol_contract_month_key ON obs.contract USING btree (series_id, root_symbol, contract_month)`

### `obs.ingest_run`

Journal de l'ingestion : une ligne par série et par exécution.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `run_id` | `bigint` | PK NN | Identifiant de l'exécution. |
| `series_id` | `integer` | FK NN | Série traitée. |
| `started_at` | `timestamp with time zone` | NN défaut `now()` | Début du traitement de la série. |
| `finished_at` | `timestamp with time zone` |  | Fin du traitement. |
| `status` | `text` | NN | ok, error ou skipped (route pas encore due, clé absente). |
| `vintages_added` | `integer` | NN défaut `0` | Vintages créés. |
| `observations_added` | `integer` | NN défaut `0` | Observations créées. |
| `payload_id` | `bigint` | FK | Charge brute reçue (empreinte, sans contenu). |
| `message` | `text` |  | Détail ou message d'erreur (sans clé d'API). |

Contraintes et index :

- `CHECK ((status = ANY (ARRAY['ok'::text, 'error'::text, 'skipped'::text])))`
- `FOREIGN KEY (payload_id) REFERENCES obs.raw_payload(payload_id)`
- `FOREIGN KEY (series_id) REFERENCES catalog.series(series_id) ON DELETE CASCADE`
- `PRIMARY KEY (run_id)`
- `CREATE INDEX ingest_run_series_idx ON obs.ingest_run USING btree (series_id, started_at DESC)`

### `obs.observation`

Valeur d'une période de référence dans une publication donnée. La même période apparaît une fois par vintage.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `observation_id` | `bigint` | PK NN | Clé technique. |
| `vintage_id` | `bigint` | FK NN | Publication qui contient la valeur. |
| `series_id` | `integer` | FK NN | Série (dupliquée depuis le vintage pour indexer directement). |
| `period_start` | `date` | NN | Début de la période de référence économique (premier jour du mois pour une série mensuelle, jour de séance pour une série quotidienne). |
| `period_end` | `date` | NN | Fin de la période de référence. |
| `observed_at` | `timestamp with time zone` |  | Horodatage précis pour un prix intraday ou un relevé de séance ; NULL pour une statistique. |
| `value` | `numeric` |  | Valeur dans l'unité unit_code. NULL si la valeur manque, avec missing_reason. |
| `unit_code` | `text` | FK NN | Unité de la valeur stockée. |
| `quote_type` | `ref.quote_type` | NN | Nature de la valeur : valeur publiée, fixing, settlement, mid… |
| `price_basis` | `ref.price_basis` | NN défaut `'not_applicable'::ref.price_basis` | clean, dirty, yield, ou not_applicable. |
| `contract_id` | `integer` | FK | Échéance cotée, pour un contrat à terme. |
| `missing_reason` | `text` |  | Pourquoi la valeur manque (ex. « indice d'octobre 2025 non publié par le BLS »). |

Contraintes et index :

- `CHECK ((period_end >= period_start))`
- `CHECK (((value IS NOT NULL) OR (missing_reason IS NOT NULL)))`
- `FOREIGN KEY (contract_id) REFERENCES obs.contract(contract_id)`
- `FOREIGN KEY (series_id) REFERENCES catalog.series(series_id)`
- `FOREIGN KEY (unit_code) REFERENCES ref.unit(code)`
- `FOREIGN KEY (vintage_id) REFERENCES obs.vintage(vintage_id) ON DELETE CASCADE`
- `PRIMARY KEY (observation_id)`
- `CREATE INDEX observation_observed_at_brin ON obs.observation USING brin (observed_at)`
- `CREATE INDEX observation_series_period_idx ON obs.observation USING btree (series_id, period_start, vintage_id)`
- `CREATE UNIQUE INDEX observation_unique_idx ON obs.observation USING btree (vintage_id, period_start, observed_at, contract_id) NULLS NOT DISTINCT`

### `obs.raw_payload`

Réponse brute d'un fournisseur, conservée pour reproduire les transformations.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `payload_id` | `bigint` | PK NN | Clé technique. |
| `supplier_id` | `integer` | FK NN | Fournisseur interrogé. |
| `series_id` | `integer` | FK | Série concernée, si la réponse n'en couvre qu'une. |
| `source_url` | `text` |  | URL ou requête exacte. |
| `fetched_at` | `timestamp with time zone` | NN défaut `now()` | Instant de récupération. |
| `http_status` | `smallint` |  | Code HTTP reçu. |
| `content_type` | `text` |  | Type MIME reçu. |
| `sha256` | `bytea` | NN | Empreinte SHA-256 du contenu : évite les doublons et prouve l'intégrité. |
| `content` | `bytea` |  | Contenu brut, conservé seulement si le stockage est autorisé (storage_allowed = oui) et la réponse légère ; sinon NULL et seule l'empreinte reste. |
| `storage_path` | `text` |  | Chemin hors base (data/local/…) quand le contenu n'est pas mis en base. |
| `storage_allowed` | `ref.permission` | NN | Droit de stockage du fournisseur au moment de la récupération (copie de ref.supplier.storage_allowed). |
| `note` | `text` |  | Remarque libre. |

Contraintes et index :

- `CHECK (((content IS NULL) OR (storage_allowed = 'oui'::ref.permission)))`
- `CHECK ((octet_length(sha256) = 32))`
- `FOREIGN KEY (series_id) REFERENCES catalog.series(series_id)`
- `FOREIGN KEY (supplier_id) REFERENCES ref.supplier(supplier_id)`
- `PRIMARY KEY (payload_id)`
- `UNIQUE (sha256)`
- `CREATE UNIQUE INDEX raw_payload_sha256_key ON obs.raw_payload USING btree (sha256)`

### `obs.release`

Une publication d'un groupe de séries. Une réparation est une nouvelle ligne.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `release_id` | `bigint` | PK NN | Identifiant. |
| `root_id` | `bigint` | FK | Première copie de cette publication, pour une réparation. |
| `replaces_id` | `bigint` | FK | Copie erronée remplacée par celle-ci. |
| `release_group` | `text` | NN | Groupe de séries publié. |
| `published_on` | `date` | NN | Jour de publication selon la source, donné à part de l'heure : un désaccord est refusé. |
| `available_at` | `timestamp with time zone` | NN | Instant où la publication est devenue publique. Inchangé par une réparation. |
| `date_precision` | `text` | NN | official_time : heure officielle. first_seen : instant où nous l'avons vue (collecte en direct). day_only : jour seul, visible à minuit suivant (historique seulement). Une date estimée est interdite. |
| `kind` | `text` | NN | baseline : historique de départ. regular : nouveau mois. interim : révision sans nouveau mois. |
| `yearly_revision` | `boolean` | NN défaut `false` | La publication contient la révision annuelle (déduite par db/ingest/releases.py ou saisie). |
| `loaded_at` | `timestamp with time zone` | NN défaut `clock_timestamp()` | Instant du chargement chez nous. |
| `verified_at` | `timestamp with time zone` |  | Instant où la copie a été trouvée égale à la source. NULL : invisible. |
| `repair_reason` | `text` |  | Raison de la réparation. |
| `time_zone` | `text` | NN | Fuseau du producteur. |
| `is_rebuilt` | `boolean` | NN défaut `false` | true si la publication est chargée après coup depuis une archive. |
| `cancelled_at` | `timestamp with time zone` |  | Instant de l'annulation : publication inexistante ou mal datée. |
| `cancel_reason` | `text` |  | Raison de l'annulation. |
| `never_existed` | `boolean` |  | Annulation : true si rien n'est à recharger ; false tant qu'une nouvelle copie est attendue, lecture refusée entre-temps. |
| `refiles_id` | `bigint` | FK | Publication annulée que celle-ci recharge correctement. |

Contraintes et index :

- `CHECK (((date_precision <> 'day_only'::text) OR is_rebuilt))`
- `CHECK (((date_precision <> 'first_seen'::text) OR (NOT is_rebuilt)))`
- `CHECK ((((cancelled_at IS NULL) = (cancel_reason IS NULL)) AND ((cancelled_at IS NULL) = (never_existed IS NULL))))`
- `CHECK (((replaces_id IS NULL) = (repair_reason IS NULL)))`
- `CHECK ((NOT ((kind = 'baseline'::text) AND yearly_revision)))`
- `CHECK ((date_precision = ANY (ARRAY['official_time'::text, 'first_seen'::text, 'day_only'::text])))`
- `CHECK ((kind = ANY (ARRAY['baseline'::text, 'regular'::text, 'interim'::text])))`
- `CHECK (((time_zone = 'UTC'::text) OR (time_zone ~ '^[A-Z][A-Za-z_]+/[A-Za-z_/]+$'::text)))`
- `FOREIGN KEY (refiles_id) REFERENCES obs.release(release_id)`
- `FOREIGN KEY (replaces_id) REFERENCES obs.release(release_id)`
- `FOREIGN KEY (root_id) REFERENCES obs.release(release_id)`
- `PRIMARY KEY (release_id)`
- `UNIQUE (refiles_id)`
- `UNIQUE (replaces_id)`
- `CREATE UNIQUE INDEX release_once ON obs.release USING btree (release_group, available_at) WHERE ((replaces_id IS NULL) AND (cancelled_at IS NULL))`
- `CREATE UNIQUE INDEX release_refiles_id_key ON obs.release USING btree (refiles_id)`
- `CREATE UNIQUE INDEX release_replaces_id_key ON obs.release USING btree (replaces_id)`

### `obs.release_rule`

Règle de stockage de chaque série révisable : groupe de publication et numérotation. Aucune ligne : la série garde l'ancien stockage.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `series_id` | `integer` | PK FK NN | Série concernée. |
| `release_group` | `text` | NN | Séries publiées ensemble : acceptées ou refusées ensemble. |
| `numbered` | `boolean` | NN défaut `false` | true si la 1re, 2e et 3e estimation ont un sens (emploi). |
| `history_start` | `date` | NN | Premier mois exigé dans chaque publication complète. |

Contraintes et index :

- `CHECK ((EXTRACT(day FROM history_start) = (1)::numeric))`
- `FOREIGN KEY (series_id) REFERENCES catalog.series(series_id)`
- `PRIMARY KEY (series_id)`

### `obs.release_schedule`

Calendrier annoncé des publications. Une date peut changer : chaque relevé du calendrier est gardé (captured_at).

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `series_id` | `integer` | PK FK NN | Série (catalog.series). |
| `period_start` | `date` | PK NN | Période de référence annoncée. |
| `release_stage` | `ref.release_stage` | PK NN défaut `'unspecified'::ref.release_stage` | Stade annoncé. |
| `scheduled_at` | `timestamp with time zone` | NN | Date et heure annoncées. |
| `source_url` | `text` |  | Page du calendrier lue. |
| `captured_at` | `timestamp with time zone` | PK NN défaut `now()` | Instant du relevé. |

Contraintes et index :

- `FOREIGN KEY (series_id) REFERENCES catalog.series(series_id)`
- `PRIMARY KEY (series_id, period_start, release_stage, captured_at)`

### `obs.sovereign_yield`

Taux souverains de référence en clôture journalière, tels que reçus de Bonds API. Ajout seul : une valeur corrigée par le fournisseur est une nouvelle ligne. Droits de réutilisation à vérifier.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `country` | `text` | PK NN | Émetteur souverain : US, FR, DE, IT ou ES. |
| `maturity_years` | `smallint` | PK NN | Maturité de référence en années : 2, 5, 7, 10 ou 30. |
| `day` | `date` | PK NN | Jour de clôture indiqué par le fournisseur. Un jour absent reste absent. |
| `yield_pct` | `numeric` | NN | Taux en % par an, sans conversion ni arrondi. |
| `received_at` | `timestamp with time zone` | PK NN défaut `now()` | Instant où nous avons reçu cette valeur. Ce n'est pas l'heure de publication, que le fournisseur ne donne pas. |
| `source` | `text` | NN défaut `'Bonds API'::text` | Fournisseur de la valeur. |

Contraintes et index :

- `CHECK ((country = ANY (ARRAY['US'::text, 'FR'::text, 'DE'::text, 'IT'::text, 'ES'::text])))`
- `CHECK ((maturity_years = ANY (ARRAY[2, 5, 7, 10, 30])))`
- `CHECK (((yield_pct >= ('-10'::integer)::numeric) AND (yield_pct <= (50)::numeric)))`
- `PRIMARY KEY (country, maturity_years, day, received_at)`

### `obs.vintage`

Une publication d'une série : l'ensemble des valeurs connues à un instant donné.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `vintage_id` | `bigint` | PK NN | Clé technique d'une publication. |
| `series_id` | `integer` | FK NN | Série (catalog.series). |
| `available_at` | `timestamp with time zone` | NN | Instant où l'information devient disponible (heure de publication, ou heure d'arrivée chez le fournisseur si elle est plus tardive). Clé de toute requête point-in-time. |
| `scheduled_at` | `timestamp with time zone` |  | Instant annoncé au calendrier, s'il existe. |
| `release_stage` | `ref.release_stage` | NN défaut `'unspecified'::ref.release_stage` | Stade de cette publication : flash, p1, final, révision saisonnière, mise à jour de nowcast… |
| `publication_type` | `ref.publication_type` | NN défaut `'standard'::ref.publication_type` | standard, republication (€STR republiée à 09:00 CET) ou correction. |
| `supplier_id` | `integer` | FK NN | Fournisseur qui a livré les valeurs. |
| `retrieved_at` | `timestamp with time zone` | NN défaut `now()` | Instant où nous avons récupéré la publication. |
| `payload_id` | `bigint` | FK | Données brutes d'origine. |
| `is_reconstructed` | `boolean` | NN défaut `false` | true si le vintage est reconstitué après coup (ex. archive ALFRED, archive GDPNow avant T2 2014) et non capté en direct. |
| `note` | `text` |  | Remarque libre. |
| `release_id` | `bigint` | FK | Publication d'origine. NULL pour les lignes de l'ancienne collecte. |

Contraintes et index :

- `FOREIGN KEY (payload_id) REFERENCES obs.raw_payload(payload_id)`
- `FOREIGN KEY (release_id) REFERENCES obs.release(release_id)`
- `FOREIGN KEY (series_id) REFERENCES catalog.series(series_id)`
- `FOREIGN KEY (supplier_id) REFERENCES ref.supplier(supplier_id)`
- `PRIMARY KEY (vintage_id)`
- `UNIQUE NULLS NOT DISTINCT (series_id, available_at, release_stage, publication_type, release_id)`
- `CREATE INDEX vintage_series_available_idx ON obs.vintage USING btree (series_id, available_at DESC)`
- `CREATE UNIQUE INDEX vintage_once ON obs.vintage USING btree (series_id, available_at, release_stage, publication_type, release_id) NULLS NOT DISTINCT`

### `obs.v_active_vintage`

Vue. Vintages visibles : publications vérifiées et non remplacées, plus les vintages des séries sans règle de publication complète.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `vintage_id` | `bigint` |  |  |
| `series_id` | `integer` |  |  |
| `available_at` | `timestamp with time zone` |  |  |
| `scheduled_at` | `timestamp with time zone` |  |  |
| `release_stage` | `ref.release_stage` |  |  |
| `publication_type` | `ref.publication_type` |  |  |
| `supplier_id` | `integer` |  |  |
| `retrieved_at` | `timestamp with time zone` |  |  |
| `payload_id` | `bigint` |  |  |
| `is_reconstructed` | `boolean` |  |  |
| `note` | `text` |  |  |
| `release_id` | `bigint` |  |  |

### `obs.v_first_release`

Vue. Première valeur publiée de chaque période (valeur initialement calculable, utile pour définir des labels sans révision).

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `series_id` | `integer` |  |  |
| `period_start` | `date` |  |  |
| `period_end` | `date` |  |  |
| `observed_at` | `timestamp with time zone` |  |  |
| `contract_id` | `integer` |  |  |
| `value` | `numeric` |  |  |
| `unit_code` | `text` |  |  |
| `quote_type` | `ref.quote_type` |  |  |
| `vintage_id` | `bigint` |  |  |
| `available_at` | `timestamp with time zone` |  |  |
| `release_stage` | `ref.release_stage` |  |  |

### `obs.v_latest`

Vue. Dernière valeur connue de chaque période (historique révisé). Pour un exercice rétrospectif explicitement nommé, pas pour une validation point-in-time.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `series_id` | `integer` |  |  |
| `period_start` | `date` |  |  |
| `period_end` | `date` |  |  |
| `observed_at` | `timestamp with time zone` |  |  |
| `contract_id` | `integer` |  |  |
| `value` | `numeric` |  |  |
| `unit_code` | `text` |  |  |
| `quote_type` | `ref.quote_type` |  |  |
| `vintage_id` | `bigint` |  |  |
| `available_at` | `timestamp with time zone` |  |  |
| `release_stage` | `ref.release_stage` |  |  |

### `obs.v_surprise`

Vue. Surprise S = A − C⁻ : première publication moins dernier consensus relevé avant la publication. Ne compare que des unités identiques : vérifier unit_code = consensus_unit_code et transform.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `series_id` | `integer` |  |  |
| `period_start` | `date` |  |  |
| `release_stage` | `ref.release_stage` |  |  |
| `available_at` | `timestamp with time zone` |  |  |
| `actual` | `numeric` |  |  |
| `consensus` | `numeric` |  |  |
| `surprise` | `numeric` |  |  |
| `unit_code` | `text` |  |  |
| `consensus_unit_code` | `text` |  |  |
| `transform` | `text` |  |  |
| `source` | `text` |  |  |
| `captured_at` | `timestamp with time zone` |  |  |

## Schéma `quant`

Résultats d'outlook : définitions, modèles, exécutions, prédictions et évaluations.

```mermaid
erDiagram
  quant_evaluation {
    bigint run_id PK, FK
    text metric PK
    text bucket PK
    numeric value
    integer n
    bigint baseline_run_id FK
    text inference
    jsonb details
  }
  quant_model_spec {
    integer model_id PK
    text outlook_code FK
    text name
    text formula
    boolean is_baseline
    jsonb parameters
  }
  quant_outlook {
    text outlook_code PK
    text label
    text question
    text target_definition
    text event_definition
    text horizon
    text status
    text note
  }
  quant_outlook_series {
    text outlook_code PK, FK
    integer series_id PK, FK
    text role PK
  }
  quant_prediction {
    bigint run_id PK, FK
    timestamp_with_time_zone decision_at PK
    date period_start
    numeric probability
    boolean abstained
    text abstention_reason
    jsonb features
    bigint_array feature_vintage_ids
    smallint label
    timestamp_with_time_zone label_observable_at
  }
  quant_run {
    bigint run_id PK
    integer model_id FK
    text data_policy
    timestamp_with_time_zone started_at
    date test_start
    date test_end
    text code_version
    text note
  }
  quant_outlook ||--o{ quant_outlook_series : "outlook_code"
  catalog_series {
    external see_other_schema
  }
  catalog_series ||--o{ quant_outlook_series : "series_id"
  quant_outlook ||--o{ quant_model_spec : "outlook_code"
  quant_model_spec ||--o{ quant_run : "model_id"
  quant_run ||--o{ quant_prediction : "run_id"
  quant_run ||--o{ quant_evaluation : "baseline_run_id"
  quant_run ||--o{ quant_evaluation : "run_id"
```

### `quant.evaluation`

Métriques fixées avant le test : Brier, gain = Brier_baseline − Brier_modèle, log-loss, calibration par classe avec effectifs.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `run_id` | `bigint` | PK FK NN | Exécution évaluée. |
| `metric` | `text` | PK NN | Métrique : brier, brier_gain, log_loss, calibration_bin, coverage, other. |
| `bucket` | `text` | PK NN défaut `''::text` | Classe de probabilité pour la calibration, vide sinon. |
| `value` | `numeric` |  | Valeur de la métrique. |
| `n` | `integer` |  | Effectif. |
| `baseline_run_id` | `bigint` | FK | Baseline de comparaison pour un gain. |
| `inference` | `text` |  | Méthode d'inférence (blocs temporels, HAC…) : les fenêtres chevauchantes créent de la dépendance. |
| `details` | `jsonb` | NN défaut `'{}'::jsonb` | Détails complémentaires. |

Contraintes et index :

- `CHECK ((metric = ANY (ARRAY['brier'::text, 'brier_gain'::text, 'log_loss'::text, 'calibration_bin'::text, 'coverage'::text, 'other'::text])))`
- `FOREIGN KEY (baseline_run_id) REFERENCES quant.run(run_id)`
- `FOREIGN KEY (run_id) REFERENCES quant.run(run_id) ON DELETE CASCADE`
- `PRIMARY KEY (run_id, metric, bucket)`

### `quant.model_spec`

Spécifications comparées : modèle et baselines (fréquence historique lissée (k+1)/(n+2), logistique momentum seul, intercept seul).

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `model_id` | `integer` | PK NN | Clé technique. |
| `outlook_code` | `text` | FK NN | Résultat visé. |
| `name` | `text` | NN | Nom court. |
| `formula` | `text` | NN | Formule. |
| `is_baseline` | `boolean` | NN défaut `false` | true pour une baseline. |
| `parameters` | `jsonb` | NN défaut `'{}'::jsonb` | Hyperparamètres fixés avant le test (pénalité, normalisation…). |

Contraintes et index :

- `FOREIGN KEY (outlook_code) REFERENCES quant.outlook(outlook_code)`
- `PRIMARY KEY (model_id)`
- `UNIQUE (outlook_code, name)`
- `CREATE UNIQUE INDEX model_spec_outlook_code_name_key ON quant.model_spec USING btree (outlook_code, name)`

### `quant.outlook`

Résultats envisagés (codes C01…, X02…, C12). Le choix du résultat conditionne les données à compléter.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `outlook_code` | `text` | PK NN | Code du résultat, tel que cité dans le classeur. |
| `label` | `text` |  | Intitulé court. |
| `question` | `text` |  | Question posée, en une phrase. |
| `target_definition` | `text` |  | Grandeur mesurée, avec unité et vintage (ex. m_t = 400 ln[I_t(v_t)/I_{t-3}(v_t)]). |
| `event_definition` | `text` |  | Événement prévu (ex. Y_t = 1{m_{t+3} > m_t}, égalité = 0). |
| `horizon` | `text` |  | Horizon, en mois économiques ou calendaires (le préciser). |
| `status` | `text` | NN défaut `'propose'::text` | propose, retenu ou abandonne. |
| `note` | `text` |  | Limites et hypothèses. |

Contraintes et index :

- `CHECK ((outlook_code ~ '^[A-Z0-9][A-Za-z0-9_-]*$'::text))`
- `CHECK ((status = ANY (ARRAY['propose'::text, 'retenu'::text, 'abandonne'::text])))`
- `PRIMARY KEY (outlook_code)`

### `quant.outlook_series`

Séries utilisées par un résultat.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `outlook_code` | `text` | PK FK NN | Résultat. |
| `series_id` | `integer` | PK FK NN | Série (catalog.series). |
| `role` | `text` | PK NN | target (cible), feature (variable explicative), benchmark, candidate (usage potentiel cité par la revue). |

Contraintes et index :

- `CHECK ((role = ANY (ARRAY['target'::text, 'feature'::text, 'benchmark'::text, 'candidate'::text])))`
- `FOREIGN KEY (outlook_code) REFERENCES quant.outlook(outlook_code) ON DELETE CASCADE`
- `FOREIGN KEY (series_id) REFERENCES catalog.series(series_id)`
- `PRIMARY KEY (outlook_code, series_id, role)`

### `quant.prediction`

Prédiction faite à τ_t, ou abstention justifiée quand une donnée manque.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `run_id` | `bigint` | PK FK NN | Exécution qui a produit la prédiction. |
| `decision_at` | `timestamp with time zone` | PK NN | Instant τ_t de la décision (juste après la publication). |
| `period_start` | `date` | NN | Mois économique t. |
| `probability` | `numeric` |  | p_t, entre 0 et 1. |
| `abstained` | `boolean` | NN défaut `false` | true si l'agent s'abstient. |
| `abstention_reason` | `text` |  | Raison de l'abstention. |
| `features` | `jsonb` | NN défaut `'{}'::jsonb` | Valeurs des variables utilisées. |
| `feature_vintage_ids` | `bigint[]` | NN défaut `'{}'::bigint[]` | Vintages lus pour construire les variables. |
| `label` | `smallint` |  | Y_t, connu seulement après label_observable_at. |
| `label_observable_at` | `timestamp with time zone` |  | Instant τ_{t+3} où le label devient observable. Une observation n'entre dans l'apprentissage que si ce moment précède la décision. |

Contraintes et index :

- `CHECK (((NOT abstained) OR (abstention_reason IS NOT NULL)))`
- `CHECK ((label = ANY (ARRAY[0, 1])))`
- `CHECK (((probability >= (0)::numeric) AND (probability <= (1)::numeric)))`
- `CHECK (((probability IS NULL) = abstained))`
- `FOREIGN KEY (run_id) REFERENCES quant.run(run_id) ON DELETE CASCADE`
- `PRIMARY KEY (run_id, decision_at)`

### `quant.run`

Une exécution walk-forward. Sans vintages, data_policy = retrospective_revised : exercice rétrospectif, pas validation point-in-time.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `run_id` | `bigint` | PK NN | Clé technique. |
| `model_id` | `integer` | FK NN | Spécification exécutée. |
| `data_policy` | `text` | NN | point_in_time (features du vintage d'origine) ou retrospective_revised (historique révisé, à nommer comme tel). |
| `started_at` | `timestamp with time zone` | NN défaut `now()` | Début de l'exécution. |
| `test_start` | `date` |  | Début de l'échantillon de test. |
| `test_end` | `date` |  | Fin de l'échantillon de test. |
| `code_version` | `text` |  | Commit git du code qui a produit l'exécution. |
| `note` | `text` |  | Remarque libre. |

Contraintes et index :

- `CHECK ((data_policy = ANY (ARRAY['point_in_time'::text, 'retrospective_revised'::text])))`
- `FOREIGN KEY (model_id) REFERENCES quant.model_spec(model_id)`
- `PRIMARY KEY (run_id)`

## Schéma `review`

Revue quantitative : constats, contre-revues, preuves et note de revue.

```mermaid
erDiagram
  review_additional_data {
    text proposal_id PK
    text name
    text definition
    text nature
    text geography
    text unit_conventions
    text target_frequency
    text dedicated_status
    text relation_cells
    text decision
    text conditional_use
    text necessity
    text current_priority
    text primary_source
    text history_access_pit
    text internal_locator
    text sharing_rights
    text minimal_validation
    tsvector search
  }
  review_bibliography {
    smallint ref_number PK
    text citation
    text url
  }
  review_cell_ref {
    text owner_kind PK
    text owner_id PK
    text sheet PK
    text cell PK
    text column_letter
    integer row_number
    integer series_id FK
  }
  review_cell_review {
    text sheet PK
    text cell PK
    text object_code
    integer series_id FK
    text field
    text original_content
    text original_type
    text review_state
    text field_control
    text series_reading
    text new_findings
    text old_critiques
    text evidence
    text limit_note
  }
  review_cell_review_link {
    text sheet FK
    text cell FK
    text issue_id FK
    text old_issue_id FK
  }
  review_executive_summary {
    smallint position PK
    text topic
    text conclusion
    tsvector search
  }
  review_internal_evidence {
    text proposal_id PK
    text additional_data_id FK
    text proposed_data
    text access_conclusion
    text prior_locator
    text verification_now
    text scope_limits
    text centrale_rights
    text report_evidence
    text reverification_status
    text provenance
    text updated_decision
    text inference_correction
  }
  review_issue {
    text issue_id PK
    text finding_nature
    text sheet
    text cell
    text original_content
    text exact_refs
    text linked_contents
    text problem
    text justification
    text consequence
    text proposed_correction
    text proposed_validation
    text domain_proportionality
    text evidence
    boolean is_certain_error
    tsvector search
  }
  review_math_counterreview {
    smallint position PK
    text source
    text formulation
    text verdict
    text correction
  }
  review_note {
    smallint note_id PK
    text title
    date note_date
    text doc_code FK
  }
  review_note_correction {
    smallint note_id PK, FK
    smallint position PK
    text reference
    text comment
  }
  review_note_outcome_requirement {
    smallint note_id PK, FK
    smallint position PK
    text outcome
    text complement
    text tbc_amundi
  }
  review_note_paragraph {
    smallint note_id PK, FK
    smallint position PK
    text style
    text section
    text text
    tsvector search
  }
  review_note_qa {
    smallint note_id PK, FK
    smallint position PK
    text question
    text answer
  }
  review_note_reference_check {
    smallint note_id PK, FK
    smallint position PK
    text reference
    smallint ref_number FK
    text cells
    text result
  }
  review_note_series_feedback {
    smallint note_id PK, FK
    integer series_id PK, FK
    text label
    text comment
  }
  review_open_question {
    smallint position PK
    text question
    text owner
    text reason
  }
  review_previous_conclusion {
    text old_issue_id PK
    text old_classification
    text old_assertion
    text old_consequence
    text counterreview_decision
    text justification
    text control_cells
    text current_values
    text evidence
    text remaining_hypothesis
    tsvector search
  }
  review_previous_framework {
    text criterion_id PK
    text subject
    text statement
    text hypotheses
    text decision
    text evidence
    text test
  }
  review_recommendation {
    text reassessment_id PK
    text version_table
    text old_id
    text title
    text old_priority
    jsonb original_object
    text decision
    text minimal_necessity
    text conditional_result
    text correction
    text availability
    text locator
    text topic_key
    tsvector search
  }
  review_review_validation {
    smallint position PK
    text control
    text status
  }
  review_scientific_claim {
    integer series_id PK, FK
    text claim_cell
    text claim
    text citation
    text links
    text verification
    text factual_accuracy
    text objection
    text test_if_used
    text consequence
    text evidence
    tsvector search
  }
  review_series_review {
    integer series_id PK, FK
    integer source_row
    text scientific_nature
    text original_unit
    text original_tracking
    text representation_judgement
    text declared_native_frequency
    text declared_obtained_frequency
    text declared_history
    text original_revisions
    text point_in_time_status
    text potential_use
    text limitation
    text original_priority
    jsonb old_priorities
    text updated_priority
    text original_regime
    text regime_validity
    text demonstrated_availability
    text evidence
    tsvector search
  }
  review_source_document {
    text doc_code PK
    text file_name
    text sha256
    text nature
    text control
    text scope
    text confidentiality
    timestamp_with_time_zone loaded_at
  }
  review_supplier_id_review {
    integer series_id PK, FK
    text exact_reference
    text original_ids
    text producer_channel
    text unit_content
    text code_evidence_status
    text specific_check
    text collection_test
    text first_poc_impact
    text evidence
  }
  review_validation_protocol {
    text protocol_id PK
    text subject
    text rule
    text proportionality
    text empirical_state
  }
  catalog_series {
    external see_other_schema
  }
  catalog_series ||--o{ review_cell_review : "series_id"
  review_issue ||--o{ review_cell_review_link : "issue_id"
  review_previous_conclusion ||--o{ review_cell_review_link : "old_issue_id"
  review_cell_review ||--o{ review_cell_review_link : "cell, sheet"
  catalog_series ||--o{ review_cell_ref : "series_id"
  catalog_series ||--o{ review_series_review : "series_id"
  catalog_series ||--o{ review_scientific_claim : "series_id"
  catalog_series ||--o{ review_supplier_id_review : "series_id"
  review_additional_data ||--o{ review_internal_evidence : "additional_data_id"
  review_source_document ||--o{ review_note : "doc_code"
  review_note ||--o{ review_note_paragraph : "note_id"
  review_note ||--o{ review_note_qa : "note_id"
  review_note ||--o{ review_note_correction : "note_id"
  review_note ||--o{ review_note_series_feedback : "note_id"
  catalog_series ||--o{ review_note_series_feedback : "series_id"
  review_note ||--o{ review_note_outcome_requirement : "note_id"
  review_note ||--o{ review_note_reference_check : "note_id"
  review_bibliography ||--o{ review_note_reference_check : "ref_number"
```

### `review.additional_data`

Feuille Additional Data Rescoped : données supplémentaires AD01…AD30, conditionnelles au résultat choisi.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `proposal_id` | `text` | PK NN | Identifiant AD01…AD30. |
| `name` | `text` | NN | Donnée proposée. |
| `definition` | `text` |  | Définition. |
| `nature` | `text` |  | Nature. |
| `geography` | `text` |  | Géographie. |
| `unit_conventions` | `text` |  | Unité et conventions. |
| `target_frequency` | `text` |  | Fréquence cible, non vérifiée. |
| `dedicated_status` | `text` |  | Série dédiée, mention ou nouvelle. |
| `relation_cells` | `text` |  | Cellules prouvant la relation au catalogue (détail dans review.cell_ref). |
| `decision` | `text` |  | Décision au mandat confirmé. |
| `conditional_use` | `text` |  | Usage conditionnel (codes de résultat). |
| `necessity` | `text` |  | Nécessité et corrections. |
| `current_priority` | `text` |  | Priorité actuelle. |
| `primary_source` | `text` |  | Source primaire ou identifiant exact. |
| `history_access_pit` | `text` |  | Historique, accès, point-in-time. |
| `internal_locator` | `text` |  | Localisateur interne antérieur. |
| `sharing_rights` | `text` |  | Droits de partage. |
| `minimal_validation` | `text` |  | Validation minimale. |
| `search` | `tsvector` | gen | Index plein texte généré (configuration fr_unaccent). |

Contraintes et index :

- `CHECK ((proposal_id ~ '^AD[0-9]{2}$'::text))`
- `PRIMARY KEY (proposal_id)`
- `CREATE INDEX additional_data_search_idx ON review.additional_data USING gin (search)`

### `review.bibliography`

Références numérotées [1]…[13] de la note.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `ref_number` | `smallint` | PK NN | Numéro entre crochets dans la note. |
| `citation` | `text` | NN | Auteurs, titre et revue. |
| `url` | `text` |  | Lien de la référence. |

Contraintes et index :

- `PRIMARY KEY (ref_number)`

### `review.cell_ref`

Références de cellules éclatées (Données!U3 → feuille Données, colonne U, ligne 3, série D-1001).

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `owner_kind` | `text` | PK NN | Type de l'objet qui cite la cellule. |
| `owner_id` | `text` | PK NN | Identifiant de cet objet (F001, Q006, AD03…). |
| `sheet` | `text` | PK NN | Feuille du catalogue d'origine. |
| `cell` | `text` | PK NN | Cellule (A1). |
| `column_letter` | `text` | NN | Colonne. |
| `row_number` | `integer` | NN | Ligne. |
| `series_id` | `integer` | FK | Série de la ligne, pour une cellule de la feuille Données. |

Contraintes et index :

- `CHECK ((owner_kind = ANY (ARRAY['issue'::text, 'previous_conclusion'::text, 'note_correction'::text, 'scientific_claim'::text, 'additional_data'::text])))`
- `FOREIGN KEY (series_id) REFERENCES catalog.series(series_id)`
- `PRIMARY KEY (owner_kind, owner_id, sheet, cell)`
- `CREATE INDEX cell_ref_series_idx ON review.cell_ref USING btree (series_id)`

### `review.cell_review`

Feuille Cell Review Ledger : revue de chaque cellule des feuilles Données, Variables, Producteurs et Fournisseurs du catalogue d'origine.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `sheet` | `text` | PK NN | Feuille d'origine. |
| `cell` | `text` | PK NN | Cellule (A1). |
| `object_code` | `text` | NN | Code ou objet : D-XXXX, nom de producteur ou fournisseur, Transversal, Structure. |
| `series_id` | `integer` | FK | Série, quand object_code est un code D-XXXX. |
| `field` | `text` |  | Champ (intitulé de colonne). |
| `original_content` | `text` |  | Contenu original ([VIDE] pour une cellule vide). |
| `original_type` | `text` |  | Type de cellule : s texte, n nombre, f formule, d date, vide. |
| `review_state` | `text` | NN | État de revue. |
| `field_control` | `text` |  | Contrôle du champ ou du domaine. |
| `series_reading` | `text` |  | Lecture spécifique de série ou de mandat. |
| `new_findings` | `text` |  | Nouveaux constats (codes F ; détail dans review.cell_review_link). |
| `old_critiques` | `text` |  | Anciennes critiques à reconsidérer (codes Q). |
| `evidence` | `text` |  | Preuve. |
| `limit_note` | `text` |  | Limite. |

Contraintes et index :

- `CHECK ((cell ~ '^[A-Z]{1,3}[0-9]+$'::text))`
- `CHECK ((original_type = ANY (ARRAY['s'::text, 'n'::text, 'f'::text, 'd'::text, 'vide'::text])))`
- `FOREIGN KEY (series_id) REFERENCES catalog.series(series_id)`
- `PRIMARY KEY (sheet, cell)`
- `CREATE INDEX cell_review_series_idx ON review.cell_review USING btree (series_id)`

### `review.cell_review_link`

Lien entre une cellule revue et un constat F ou une ancienne critique Q.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `sheet` | `text` | FK NN | Feuille de la cellule revue. |
| `cell` | `text` | FK NN | Cellule revue. |
| `issue_id` | `text` | FK | Constat F lié. |
| `old_issue_id` | `text` | FK | Ancienne critique Q liée. |

Contraintes et index :

- `CHECK (((issue_id IS NULL) <> (old_issue_id IS NULL)))`
- `FOREIGN KEY (issue_id) REFERENCES review.issue(issue_id)`
- `FOREIGN KEY (old_issue_id) REFERENCES review.previous_conclusion(old_issue_id)`
- `FOREIGN KEY (sheet, cell) REFERENCES review.cell_review(sheet, cell) ON DELETE CASCADE`
- `UNIQUE NULLS NOT DISTINCT (sheet, cell, issue_id, old_issue_id)`
- `CREATE UNIQUE INDEX cell_review_link_sheet_cell_issue_id_old_issue_id_key ON review.cell_review_link USING btree (sheet, cell, issue_id, old_issue_id) NULLS NOT DISTINCT`

### `review.executive_summary`

Feuille Executive Summary : sujet et conclusion.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `position` | `smallint` | PK NN | Ordre dans la feuille. |
| `topic` | `text` | NN | Sujet. |
| `conclusion` | `text` | NN | Conclusion. |
| `search` | `tsvector` | gen | Index plein texte généré (configuration fr_unaccent). |

Contraintes et index :

- `PRIMARY KEY ("position")`

### `review.internal_evidence`

Feuille Internal Evidence : preuves internes d'accès et de qualité pour chaque donnée proposée (AD…) ou système (SYST-…). Droits Centrale non établis.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `proposal_id` | `text` | PK NN | Identifiant AD… ou SYST-…. |
| `additional_data_id` | `text` | FK | Donnée supplémentaire correspondante, pour un identifiant AD. |
| `proposed_data` | `text` | NN | Donnée proposée. |
| `access_conclusion` | `text` |  | Conclusion d'accès et de qualité. |
| `prior_locator` | `text` |  | Localisateur de la preuve antérieure. |
| `verification_now` | `text` |  | Vérification exécutée lors de la revue. |
| `scope_limits` | `text` |  | Portée et limites. |
| `centrale_rights` | `text` |  | Droits de Centrale sur la donnée. |
| `report_evidence` | `text` |  | Preuve de rapport. |
| `reverification_status` | `text` |  | Statut de re-vérification. |
| `provenance` | `text` |  | Provenance. |
| `updated_decision` | `text` |  | Décision actualisée. |
| `inference_correction` | `text` |  | Correction des inférences. |

Contraintes et index :

- `FOREIGN KEY (additional_data_id) REFERENCES review.additional_data(proposal_id)`
- `PRIMARY KEY (proposal_id)`

### `review.issue`

Feuille Cell-by-Cell Issues : constats F001…F032 sur le catalogue d'origine. Les corrections sont proposées, non appliquées.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `issue_id` | `text` | PK NN | Identifiant F001…F032. |
| `finding_nature` | `text` | NN | Nature du constat (ERREUR CERTAINE, INFORMATION MANQUANTE, AMBIGUÏTÉ…). |
| `sheet` | `text` | NN | Feuille principale visée. |
| `cell` | `text` | NN | Cellule principale visée. |
| `original_content` | `text` |  | Contenu original de la cellule. |
| `exact_refs` | `text` |  | Références exactes (texte d'origine ; détail dans review.cell_ref). |
| `linked_contents` | `text` |  | Contenus originaux liés. |
| `problem` | `text` |  | Problème ou limite. |
| `justification` | `text` |  | Justification mathématique ou financière. |
| `consequence` | `text` |  | Conséquence. |
| `proposed_correction` | `text` |  | Correction proposée, non appliquée. |
| `proposed_validation` | `text` |  | Validation proposée, non exécutée sur séries. |
| `domain_proportionality` | `text` |  | Domaine et proportionnalité. |
| `evidence` | `text` |  | Preuve. |
| `is_certain_error` | `boolean` | gen | true pour les erreurs certaines. |
| `search` | `tsvector` | gen | Index plein texte généré (configuration fr_unaccent). |

Contraintes et index :

- `CHECK ((issue_id ~ '^F[0-9]{3}$'::text))`
- `PRIMARY KEY (issue_id)`
- `CREATE INDEX issue_search_idx ON review.issue USING gin (search)`

### `review.math_counterreview`

Feuille Mathematical Counterreview : formules des audits antérieurs et verdict.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `position` | `smallint` | PK NN | Ordre dans la feuille. |
| `source` | `text` | NN | Source (version et identifiant de la formule). |
| `formulation` | `text` | NN | Formulation originale. |
| `verdict` | `text` | NN | Verdict. |
| `correction` | `text` |  | Correction ou limite. |

Contraintes et index :

- `PRIMARY KEY ("position")`

### `review.note`

Note de revue quantitative.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `note_id` | `smallint` | PK NN | Clé technique. |
| `title` | `text` | NN | Titre. |
| `note_date` | `date` |  | Date de la note. |
| `doc_code` | `text` | FK | Fichier source (review.source_document). |

Contraintes et index :

- `FOREIGN KEY (doc_code) REFERENCES review.source_document(doc_code)`
- `PRIMARY KEY (note_id)`

### `review.note_correction`

Tableau « Ce qui me paraît à corriger dans la table » : référence de cellules et correction proposée.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `note_id` | `smallint` | PK FK NN | Note (review.note). |
| `position` | `smallint` | PK NN | Ordre dans le tableau. |
| `reference` | `text` | NN | Cellules visées (texte d'origine ; détail dans review.cell_ref, owner_id N1-position). |
| `comment` | `text` | NN | Ce que la note relève et corrigerait. |

Contraintes et index :

- `FOREIGN KEY (note_id) REFERENCES review.note(note_id) ON DELETE CASCADE`
- `PRIMARY KEY (note_id, "position")`

### `review.note_outcome_requirement`

Tableau « Les données que je compléterais selon le POC » : résultat envisagé, complément réellement nécessaire, à confirmer par Amundi.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `note_id` | `smallint` | PK FK NN | Note (review.note). |
| `position` | `smallint` | PK NN | Ordre dans le tableau. |
| `outcome` | `text` | NN | Résultat envisagé. |
| `complement` | `text` | NN | Complément réellement nécessaire. |
| `tbc_amundi` | `text` |  | À confirmer par Amundi (vide si rien). |

Contraintes et index :

- `FOREIGN KEY (note_id) REFERENCES review.note(note_id) ON DELETE CASCADE`
- `PRIMARY KEY (note_id, "position")`

### `review.note_paragraph`

Texte intégral de la note, paragraphe par paragraphe, dans l'ordre.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `note_id` | `smallint` | PK FK NN | Note (review.note). |
| `position` | `smallint` | PK NN | Ordre dans la note. |
| `style` | `text` | NN | Style Word (Title, Heading 1, Heading 2, Normal). |
| `section` | `text` |  | Dernier titre de niveau 1 ou 2 qui précède. |
| `text` | `text` | NN | Texte du paragraphe. |
| `search` | `tsvector` | gen | Index plein texte généré (configuration fr_unaccent). |

Contraintes et index :

- `FOREIGN KEY (note_id) REFERENCES review.note(note_id) ON DELETE CASCADE`
- `PRIMARY KEY (note_id, "position")`
- `CREATE INDEX note_paragraph_search_idx ON review.note_paragraph USING gin (search)`

### `review.note_qa`

Tableau « Question / Mon retour » de la note.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `note_id` | `smallint` | PK FK NN | Note (review.note). |
| `position` | `smallint` | PK NN | Ordre dans le tableau. |
| `question` | `text` | NN | Question. |
| `answer` | `text` | NN | Réponse de la note. |

Contraintes et index :

- `FOREIGN KEY (note_id) REFERENCES review.note(note_id) ON DELETE CASCADE`
- `PRIMARY KEY (note_id, "position")`

### `review.note_reference_check`

Tableau « Mon retour sur les références scientifiques » : résultat vérifié et limite.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `note_id` | `smallint` | PK FK NN | Note (review.note). |
| `position` | `smallint` | PK NN | Ordre dans le tableau. |
| `reference` | `text` | NN | Référence et cellules, texte d'origine. |
| `ref_number` | `smallint` | FK | Référence de la bibliographie. |
| `cells` | `text` |  | Cellules du catalogue qui citent la référence (AJ3–6…). |
| `result` | `text` | NN | Résultat vérifié et limite. |

Contraintes et index :

- `FOREIGN KEY (note_id) REFERENCES review.note(note_id) ON DELETE CASCADE`
- `FOREIGN KEY (ref_number) REFERENCES review.bibliography(ref_number)`
- `PRIMARY KEY (note_id, "position")`

### `review.note_series_feedback`

Tableau « Mon retour série par série » : pertinence et point de vigilance.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `note_id` | `smallint` | PK FK NN | Note (review.note). |
| `series_id` | `integer` | PK FK NN | Série (catalog.series). |
| `label` | `text` | NN | Libellé de la série dans la note. |
| `comment` | `text` | NN | Pertinence et point de vigilance. |

Contraintes et index :

- `FOREIGN KEY (note_id) REFERENCES review.note(note_id) ON DELETE CASCADE`
- `FOREIGN KEY (series_id) REFERENCES catalog.series(series_id)`
- `PRIMARY KEY (note_id, series_id)`

### `review.open_question`

Feuille Open Questions : question, qui doit répondre, pourquoi.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `position` | `smallint` | PK NN | Ordre dans la feuille. |
| `question` | `text` | NN | Question. |
| `owner` | `text` |  | Qui doit répondre. |
| `reason` | `text` |  | Pourquoi la question compte. |

Contraintes et index :

- `PRIMARY KEY ("position")`

### `review.previous_conclusion`

Feuille Previous Conclusions : anciennes critiques Q001…Q050 et décision de contre-revue.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `old_issue_id` | `text` | PK NN | Identifiant Q001…Q050. |
| `old_classification` | `text` |  | Ancienne classification. |
| `old_assertion` | `text` |  | Ancienne assertion exacte. |
| `old_consequence` | `text` |  | Ancienne conséquence ou proposition. |
| `counterreview_decision` | `text` |  | Décision de contre-revue (CONFIRMÉ, CRITIQUE TROP FORTE RETIRÉE…). |
| `justification` | `text` |  | Justification ou correction. |
| `control_cells` | `text` |  | Cellules originales de contrôle (détail dans review.cell_ref). |
| `current_values` | `text` |  | Valeurs originales actuelles de ces cellules. |
| `evidence` | `text` |  | Preuve. |
| `remaining_hypothesis` | `text` |  | Hypothèse restante. |
| `search` | `tsvector` | gen | Index plein texte généré (configuration fr_unaccent). |

Contraintes et index :

- `CHECK ((old_issue_id ~ '^Q[0-9]{3}$'::text))`
- `PRIMARY KEY (old_issue_id)`
- `CREATE INDEX previous_conclusion_search_idx ON review.previous_conclusion USING gin (search)`

### `review.previous_framework`

Feuille Previous Framework : anciens critères V01…V14 (à ne pas confondre avec les protocoles de review.validation_protocol).

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `criterion_id` | `text` | PK NN | Identifiant V01…V14. |
| `subject` | `text` |  | Ancien sujet. |
| `statement` | `text` |  | Ancien énoncé exact. |
| `hypotheses` | `text` |  | Anciennes hypothèses. |
| `decision` | `text` |  | Décision ou correction au mandat. |
| `evidence` | `text` |  | Preuve. |
| `test` | `text` |  | Test. |

Contraintes et index :

- `CHECK ((criterion_id ~ '^V[0-9]{2}$'::text))`
- `PRIMARY KEY (criterion_id)`

### `review.recommendation`

Feuille Recommendation Counterreview : 144 recommandations, variables et blocs de recherche réévalués.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `reassessment_id` | `text` | PK NN | Identifiant RR001…RR144. |
| `version_table` | `text` | NN | Version et table d'origine (V1/recommended, V2/extra…). |
| `old_id` | `text` | NN | Ancien identifiant (R01, AD01…). |
| `title` | `text` |  | Intitulé original. |
| `old_priority` | `text` |  | Ancienne priorité. |
| `original_object` | `jsonb` | NN | Objet original complet (JSON d'origine). |
| `decision` | `text` |  | Décision au mandat confirmé. |
| `minimal_necessity` | `text` |  | Nécessité minimale et hypothèses. |
| `conditional_result` | `text` |  | Résultat qui rendrait la donnée nécessaire. |
| `correction` | `text` |  | Correction de la recommandation. |
| `availability` | `text` |  | Disponibilité actuelle. |
| `locator` | `text` |  | Preuve ou localisateur exact. |
| `topic_key` | `text` |  | Clé de sujet (ois, ff, zero, nominal…). |
| `search` | `tsvector` | gen | Index plein texte généré (configuration fr_unaccent). |

Contraintes et index :

- `CHECK ((reassessment_id ~ '^RR[0-9]{3}$'::text))`
- `PRIMARY KEY (reassessment_id)`
- `CREATE INDEX recommendation_search_idx ON review.recommendation USING gin (search)`
- `CREATE INDEX recommendation_topic_idx ON review.recommendation USING btree (topic_key)`

### `review.review_validation`

Feuille Review Validation : contrôles de la revue et leur statut.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `position` | `smallint` | PK NN | Ordre dans la feuille. |
| `control` | `text` | NN | Contrôle. |
| `status` | `text` | NN | Statut du contrôle. |

Contraintes et index :

- `PRIMARY KEY ("position")`

### `review.scientific_claim`

Feuille Scientific Claims : réaction de marché citée pour chaque série, et vérification. Un coefficient non vérifié ne doit pas devenir un paramètre de l'agent.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `series_id` | `integer` | PK FK NN | Série (catalog.series). |
| `claim_cell` | `text` | NN | Cellule de la revendication (Données!AJn). |
| `claim` | `text` |  | Revendication originale exacte. |
| `citation` | `text` |  | Citation originale. |
| `links` | `text` |  | Liens originaux exacts. |
| `verification` | `text` |  | Vérification effectuée. |
| `factual_accuracy` | `text` |  | Exactitude factuelle de l'article. |
| `objection` | `text` |  | Objection proportionnée. |
| `test_if_used` | `text` |  | Test requis si la revendication est utilisée. |
| `consequence` | `text` |  | Conséquence. |
| `evidence` | `text` |  | Preuve. |
| `search` | `tsvector` | gen | Index plein texte généré (configuration fr_unaccent). |

Contraintes et index :

- `FOREIGN KEY (series_id) REFERENCES catalog.series(series_id)`
- `PRIMARY KEY (series_id)`

### `review.series_review`

Feuille Series Review : jugement série par série.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `series_id` | `integer` | PK FK NN | Série (catalog.series). |
| `source_row` | `integer` |  | Ligne de la série dans la feuille Données d'origine. |
| `scientific_nature` | `text` |  | Nature scientifique. |
| `original_unit` | `text` |  | Unité originale. |
| `original_tracking` | `text` |  | Suivi original. |
| `representation_judgement` | `text` |  | Jugement sur la représentation et la définition. |
| `declared_native_frequency` | `text` |  | Fréquence native déclarée. |
| `declared_obtained_frequency` | `text` |  | Fréquence obtenue déclarée. |
| `declared_history` | `text` |  | Historique déclaré \| obtenu. |
| `original_revisions` | `text` |  | Révisions et archive originales. |
| `point_in_time_status` | `text` |  | État point-in-time actuel. |
| `potential_use` | `text` |  | Usage potentiel sous mandat (codes de résultat). |
| `limitation` | `text` |  | Limite ou donnée conditionnelle. |
| `original_priority` | `text` |  | Priorité originale. |
| `old_priorities` | `jsonb` |  | Anciennes priorités par usage : {"description": "P0", "attribution": "P1", "événement": "P0", "prévision": "P1"}. |
| `updated_priority` | `text` |  | Priorité actualisée. |
| `original_regime` | `text` |  | Régime candidat original. |
| `regime_validity` | `text` |  | Validité des régimes. |
| `demonstrated_availability` | `text` |  | Disponibilité démontrée. |
| `evidence` | `text` |  | Preuve. |
| `search` | `tsvector` | gen | Index plein texte généré (configuration fr_unaccent). |

Contraintes et index :

- `FOREIGN KEY (series_id) REFERENCES catalog.series(series_id)`
- `PRIMARY KEY (series_id)`

### `review.source_document`

Registre des preuves (feuille Evidence Registry) et fichiers chargés dans la base (XLSX_REVIEW, DOCX_NOTE).

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `doc_code` | `text` | PK NN | Identifiant de la preuve (SRC01, V1, OLD_REVIEW…). |
| `file_name` | `text` | NN | Fichier exact. |
| `sha256` | `text` |  | Empreinte SHA-256 (avant revue pour le registre, au chargement pour les fichiers chargés). |
| `nature` | `text` |  | Nature de la pièce. |
| `control` | `text` |  | Contrôle effectué. |
| `scope` | `text` |  | Portée et limites. |
| `confidentiality` | `text` |  | Confidentialité. Les pièces « Interne » ne se transmettent pas sans validation. |
| `loaded_at` | `timestamp with time zone` |  | Instant du chargement, pour les fichiers chargés. |

Contraintes et index :

- `CHECK (((sha256 IS NULL) OR (sha256 ~ '^[0-9a-f]{64}$'::text)))`
- `PRIMARY KEY (doc_code)`

### `review.supplier_id_review`

Feuille Supplier ID Review : contrôle des codes fournisseur de chaque série.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `series_id` | `integer` | PK FK NN | Série (catalog.series). |
| `exact_reference` | `text` |  | Référence exacte (Données!AHn). |
| `original_ids` | `text` |  | Identifiants originaux. |
| `producer_channel` | `text` |  | Producteur \| canal original. |
| `unit_content` | `text` |  | Unité → contenu visé. |
| `code_evidence_status` | `text` |  | Statut de preuve du code. |
| `specific_check` | `text` |  | Contrôle spécifique. |
| `collection_test` | `text` |  | Test à faire lors de la collecte. |
| `first_poc_impact` | `text` |  | Impact sur le premier POC. |
| `evidence` | `text` |  | Preuve. |

Contraintes et index :

- `FOREIGN KEY (series_id) REFERENCES catalog.series(series_id)`
- `PRIMARY KEY (series_id)`

### `review.validation_protocol`

Feuille Validation Framework : protocoles proposés V01…V12, non exécutés.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `protocol_id` | `text` | PK NN | Identifiant V01…V12. |
| `subject` | `text` | NN | Objet. |
| `rule` | `text` |  | Règle scientifique et hypothèses. |
| `proportionality` | `text` |  | Proportionnalité et usage. |
| `empirical_state` | `text` |  | État empirique. |

Contraintes et index :

- `CHECK ((protocol_id ~ '^V[0-9]{2}$'::text))`
- `PRIMARY KEY (protocol_id)`

## Schéma `agent`

Interface stable pour les agents : vues lisibles et fonctions JSON (recherche, fiche série, observations point-in-time, revue).

### `agent.schema_guide`

Vue. Tables, colonnes et commentaires de la base : permet à un agent de découvrir la structure.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `schema_name` | `information_schema.sql_identifier` |  |  |
| `table_name` | `information_schema.sql_identifier` |  |  |
| `table_comment` | `text` |  |  |
| `column_name` | `information_schema.sql_identifier` |  |  |
| `data_type` | `information_schema.character_data` |  |  |
| `udt_name` | `information_schema.sql_identifier` |  |  |
| `column_comment` | `text` |  |  |

### `agent.series`

Vue. Une ligne par série, colonnes utiles à un agent : identité, unité, calendrier, révisions, droits, données disponibles, avertissements.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `code` | `text` |  |  |
| `identifier` | `text` |  |  |
| `name` | `text` |  |  |
| `description` | `text` |  |  |
| `geo_zone` | `text` |  |  |
| `producer` | `text` |  |  |
| `supplier` | `text` |  |  |
| `nature` | `ref.nature` |  |  |
| `executability` | `ref.executability` |  |  |
| `quote_type` | `ref.quote_type` |  |  |
| `unit_code` | `text` |  |  |
| `unit_label` | `text` |  |  |
| `market_transform` | `text` |  |  |
| `seasonal_adjustment` | `ref.seasonal_adjustment` |  |  |
| `frequency` | `ref.frequency` |  |  |
| `publication_mode` | `ref.publication_mode` |  |  |
| `release_time` | `time without time zone` |  |  |
| `release_timezone` | `text` |  |  |
| `publication_lag_days` | `integer` |  |  |
| `declared_stage` | `ref.publication_stage` |  |  |
| `is_revised` | `ref.tri_state` |  |  |
| `archives_available` | `ref.tri_state` |  |  |
| `priority` | `ref.priority` |  |  |
| `status` | `ref.row_status` |  |  |
| `regimes` | `text[]` |  |  |
| `licence_type` | `ref.licence_type` |  |  |
| `storage_allowed` | `ref.permission` |  |  |
| `redistribution_allowed` | `ref.permission` |  |  |
| `commercial_use_allowed` | `ref.permission` |  |  |
| `ai_use_allowed` | `ref.permission` |  |  |
| `cost` | `ref.cost` |  |  |
| `cells_to_verify` | `bigint` |  |  |
| `vintage_count` | `bigint` |  |  |
| `last_available_at` | `timestamp with time zone` |  |  |
| `warnings` | `text[]` |  |  |

### `agent.series_version`

Vue. Nombre de vintages visibles et dernier vintage de chaque série : change dès qu'une valeur arrive.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `code` | `text` |  |  |
| `n` | `bigint` |  |  |
| `last_vintage` | `bigint` |  |  |
| `last_available_at` | `timestamp with time zone` |  |  |

### `agent.sovereign_yields`

Vue. Dernière valeur reçue de chaque taux souverain, par pays, maturité et jour. Taux observés uniquement, aucune interpolation. Affichage du Desk : ces taux ne sont pas encore au catalogue.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `country` | `text` |  | Émetteur souverain : US, FR, DE, IT ou ES. |
| `maturity_years` | `smallint` |  | Maturité de référence en années. |
| `day` | `date` |  | Jour de clôture indiqué par le fournisseur. |
| `yield_pct` | `numeric` |  | Taux en % par an. |
| `received_at` | `timestamp with time zone` |  | Instant où nous avons reçu cette valeur. |
| `source` | `text` |  | Fournisseur de la valeur. |

## Schéma `engine`

Moteur de régime macro : entrées publiques hors catalogue, régimes calculés, vues par segment, vues de référence.

```mermaid
erDiagram
  engine_backtest_outcome {
    bigint backtest_id PK, FK
    date as_of PK, FK
    text segment PK
    text zone
    text label
    smallint score
    text status
    text market
    smallint direction
    numeric level
    numeric next_level
    numeric move_bp
    numeric pnl_bp
    jsonb applied
  }
  engine_backtest_point {
    bigint backtest_id PK, FK
    date as_of PK
    text label_us
    text label_ez
    jsonb summary
    jsonb result
  }
  engine_backtest_run {
    bigint backtest_id PK
    timestamp_with_time_zone computed_at
    text rules_version
    text code_version
    text step
    date first_as_of
    date last_as_of
    jsonb method
  }
  engine_input_observation {
    text input_code PK, FK
    date period_start PK
    date period_end
    numeric value
    timestamp_with_time_zone available_at PK
    ref_publication_type publication_type
    boolean is_reconstructed
    timestamp_with_time_zone retrieved_at
    text note
  }
  engine_input_series {
    text input_code PK
    text label
    text zone FK
    text unit
    text producer
    text source_url
    text licence
    boolean model_based
    text purpose
    timestamp_with_time_zone last_run_at
    timestamp_with_time_zone last_success_at
    text last_error
  }
  engine_reference_view {
    text source PK
    date as_of PK
    text segment PK
    text horizon PK
    numeric score
    text note
    timestamp_with_time_zone loaded_at
  }
  engine_regime_run {
    bigint run_id PK
    timestamp_with_time_zone as_of
    timestamp_with_time_zone computed_at
    text rules_version
    text code_version
    text label_us
    text label_ez
    jsonb result
  }
  engine_regime_segment {
    bigint run_id PK, FK
    text segment PK
    text zone
    smallint score
    text status
    jsonb applied
  }
  ref_geo_zone {
    external see_other_schema
  }
  ref_geo_zone ||--o{ engine_input_series : "zone"
  engine_input_series ||--o{ engine_input_observation : "input_code"
  engine_regime_run ||--o{ engine_regime_segment : "run_id"
  engine_backtest_run ||--o{ engine_backtest_point : "backtest_id"
  engine_backtest_point ||--o{ engine_backtest_outcome : "as_of, backtest_id"
```

### `engine.backtest_outcome`

Vue d'un segment évalué à une date du back-test et ce qu'elle aurait capté jusqu'à la date suivante. Ni portage, ni roulement, ni coûts.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `backtest_id` | `bigint` | PK FK NN | Back-test concerné. |
| `as_of` | `date` | PK FK NN | Date de la vue. |
| `segment` | `text` | PK NN | Segment évalué (us_duration, us_curve, eu_duration, eu_curve, eu_periphery). |
| `zone` | `text` | NN | Zone du segment. |
| `label` | `text` | NN | Libellé du segment. |
| `score` | `smallint` |  | Vue de −4 à +4 à cette date ; NULL si le moteur s'abstient. |
| `status` | `text` | NN | ok, partial (une règle indéterminée) ou abstain. |
| `market` | `text` | NN | Proxy de marché de l'issue (ex. UST 10y yield, BTP–Bund 10y spread). |
| `direction` | `smallint` | NN | Sens : −1 si la vue gagne quand le proxy baisse (duration, spread), +1 s'il monte (pentification). |
| `level` | `numeric` |  | Niveau du proxy à la date de la vue (en %, ou en pb pour un spread), valeur connue aujourd'hui. |
| `next_level` | `numeric` |  | Niveau du proxy à la date suivante de la grille ; NULL pour la dernière date. |
| `move_bp` | `numeric` |  | Variation du proxy jusqu'à la date suivante, en points de base. |
| `pnl_bp` | `numeric` |  | Points de base captés : score / 4 × sens × variation. NULL si pas de vue ou pas encore d'issue. |
| `applied` | `jsonb` | NN défaut `'[]'::jsonb` | Règles retenues pour la vue et leur effet ([{rule, score}]), pour attribuer les points de base captés. |

Contraintes et index :

- `CHECK ((direction = ANY (ARRAY['-1'::integer, 1])))`
- `CHECK (((score >= '-4'::integer) AND (score <= 4)))`
- `CHECK ((status = ANY (ARRAY['ok'::text, 'partial'::text, 'abstain'::text])))`
- `CHECK (((pnl_bp IS NULL) OR ((score IS NOT NULL) AND (move_bp IS NOT NULL))))`
- `FOREIGN KEY (backtest_id, as_of) REFERENCES engine.backtest_point(backtest_id, as_of) ON DELETE CASCADE`
- `PRIMARY KEY (backtest_id, as_of, segment)`

### `engine.backtest_point`

Régime calculé à une date de la grille d'un back-test, avec la seule information disponible ce jour-là.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `backtest_id` | `bigint` | PK FK NN | Back-test concerné. |
| `as_of` | `date` | PK NN | Date de décision (fin de mois) ; le calcul lit l'état connu à 23:59:59 UTC ce jour-là. |
| `label_us` | `text` |  | Étiquette composite des États-Unis à cette date. |
| `label_ez` | `text` |  | Étiquette composite de la zone euro à cette date. |
| `summary` | `jsonb` | NN | Résumé : quadrant, tags, états et tendances de croissance et d'inflation par zone, règles déclenchées, nombre d'avertissements, présence de valeurs reconstituées. |
| `result` | `jsonb` | NN | Résultat complet du moteur à cette date, au même format que engine.regime_run.result. |

Contraintes et index :

- `FOREIGN KEY (backtest_id) REFERENCES engine.backtest_run(backtest_id) ON DELETE CASCADE`
- `PRIMARY KEY (backtest_id, as_of)`

### `engine.backtest_run`

Un back-test du moteur : le régime recalculé point-in-time à chaque date de la grille, avec les mêmes règles.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `backtest_id` | `bigint` | PK NN | Identifiant du back-test. |
| `computed_at` | `timestamp with time zone` | NN défaut `now()` | Instant du calcul. |
| `rules_version` | `text` | NN | Version de engine/rules.toml utilisée pour toutes les dates. |
| `code_version` | `text` |  | Commit git du code, s'il est connu. |
| `step` | `text` | NN défaut `'month'::text` | Pas de la grille : month (dernier jour du mois, 23:59:59 UTC). |
| `first_as_of` | `date` | NN | Première date de la grille. |
| `last_as_of` | `date` | NN | Dernière date de la grille (sans issue mesurable : le mois suivant n'est pas fini). |
| `method` | `jsonb` | NN | Méthode : proxys de marché par segment (séries, unité, sens), règle de position, zones de chaque règle, mises en garde. |

Contraintes et index :

- `CHECK ((step = 'month'::text))`
- `CHECK ((last_as_of >= first_as_of))`
- `PRIMARY KEY (backtest_id)`
- `CREATE INDEX backtest_run_computed_idx ON engine.backtest_run USING btree (computed_at DESC)`

### `engine.input_observation`

Valeur d'une entrée publique pour une période, avec l'instant où elle est devenue disponible. Une révision ajoute une ligne : rien n'est écrasé.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `input_code` | `text` | PK FK NN | Entrée concernée. |
| `period_start` | `date` | PK NN | Début de la période de référence (trimestre pour un taux neutre, date de réunion pour une projection du FOMC). |
| `period_end` | `date` | NN | Fin de la période de référence. |
| `value` | `numeric` | NN | Valeur, dans l'unité de engine.input_series.unit. |
| `available_at` | `timestamp with time zone` | PK NN | Instant où la valeur est devenue publique (date ALFRED, calendrier de publication, ou heure de récupération pour une correction). |
| `publication_type` | `ref.publication_type` | NN défaut `'standard'::ref.publication_type` | standard, ou correction quand la valeur a changé chez le producteur. |
| `is_reconstructed` | `boolean` | NN défaut `false` | true si la date de disponibilité est reconstituée (historique chargé après coup), pas captée en direct. |
| `retrieved_at` | `timestamp with time zone` | NN défaut `now()` | Instant de récupération. |
| `note` | `text` |  | Remarque (ancienne valeur en cas de correction…). |

Contraintes et index :

- `CHECK ((period_end >= period_start))`
- `FOREIGN KEY (input_code) REFERENCES engine.input_series(input_code) ON DELETE CASCADE`
- `PRIMARY KEY (input_code, period_start, available_at)`

### `engine.input_series`

Entrée publique du moteur hors catalogue des 22 séries. Déclarée dans engine/inputs.py, recopiée à chaque ingestion.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `input_code` | `text` | PK NN | Code de l'entrée, tel qu'il apparaît dans engine/rules.toml après « input: » (ex. T10YIE, HLW_RSTAR_US). |
| `label` | `text` | NN | Ce que mesure l'entrée. |
| `zone` | `text` | FK NN | Zone couverte. |
| `unit` | `text` | NN | Unité des valeurs stockées. |
| `producer` | `text` | NN | Producteur de la donnée (BLS, FOMC, Fed de New York…). |
| `source_url` | `text` | NN | URL interrogée, sans clé d'API. |
| `licence` | `text` | NN | Conditions de réutilisation lues chez le producteur. |
| `model_based` | `boolean` | NN | true si la valeur est l'estimation d'un modèle (taux neutre, croissance potentielle) plutôt qu'une observation. |
| `purpose` | `text` | NN | Rôle dans le moteur (seuil, signal…). |
| `last_run_at` | `timestamp with time zone` |  | Dernière tentative d'ingestion. |
| `last_success_at` | `timestamp with time zone` |  | Dernière ingestion réussie. |
| `last_error` | `text` |  | Message de la dernière erreur, NULL après un succès. |

Contraintes et index :

- `CHECK ((input_code ~ '^[A-Z0-9_]+$'::text))`
- `FOREIGN KEY (zone) REFERENCES ref.geo_zone(code)`
- `PRIMARY KEY (input_code)`

### `engine.reference_view`

Vue publiée par un tiers (ex. Amundi, 17 juin 2026), chargée depuis data/local/ pour comparer le moteur. Jamais utilisée comme résultat.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `source` | `text` | PK NN | Auteur et document de la vue. |
| `as_of` | `date` | PK NN | Date des données de la vue de référence. |
| `segment` | `text` | PK NN | Segment du moteur correspondant. |
| `horizon` | `text` | PK NN défaut `'actuelle'::text` | actuelle, ou horizon annoncé (ex. S2 2026). |
| `score` | `numeric` | NN | Vue de −4 à +4. |
| `note` | `text` |  | Libellé d'origine ou précision. |
| `loaded_at` | `timestamp with time zone` | NN défaut `now()` | Instant du chargement. |

Contraintes et index :

- `CHECK (((score >= ('-4'::integer)::numeric) AND (score <= (4)::numeric)))`
- `PRIMARY KEY (source, as_of, segment, horizon)`

### `engine.regime_run`

Un calcul du régime à une date de décision as_of, avec toute l'information connue à cette date.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `run_id` | `bigint` | PK NN | Identifiant du calcul. |
| `as_of` | `timestamp with time zone` | NN | Date de décision : seules les valeurs disponibles à cet instant sont lues. |
| `computed_at` | `timestamp with time zone` | NN défaut `now()` | Instant du calcul. |
| `rules_version` | `text` | NN | Version de engine/rules.toml utilisée. |
| `code_version` | `text` |  | Commit git du code, s'il est connu. |
| `label_us` | `text` |  | Étiquette composite des États-Unis (quadrant, tags, dimensions abstenues). |
| `label_ez` | `text` |  | Étiquette composite de la zone euro. |
| `result` | `jsonb` | NN | Résultat complet : signaux (valeur, unité, source, disponibilité), dimensions, règles évaluées, segments, avertissements. |

Contraintes et index :

- `PRIMARY KEY (run_id)`
- `CREATE INDEX regime_run_as_of_idx ON engine.regime_run USING btree (as_of DESC, computed_at DESC)`

### `engine.regime_segment`

Vue d'un segment obligataire pour un calcul, sur l'échelle −4..+4 d'Amundi.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `run_id` | `bigint` | PK FK NN | Calcul concerné. |
| `segment` | `text` | PK NN | Segment (us_duration, eu_periphery…), défini dans engine/rules.toml. |
| `zone` | `text` | NN | Zone du segment. |
| `score` | `smallint` |  | Vue de −4 à +4 ; NULL si le moteur s'abstient ou si le segment n'a pas encore de données. |
| `status` | `text` | NN | ok, partial (une règle indéterminée), abstain (aucune règle calculable) ou blank (données à ajouter). |
| `applied` | `jsonb` | NN défaut `'[]'::jsonb` | Règles retenues avec leur effet, leur chaîne causale et leur justification. |

Contraintes et index :

- `CHECK (((score >= '-4'::integer) AND (score <= 4)))`
- `CHECK ((status = ANY (ARRAY['ok'::text, 'partial'::text, 'abstain'::text, 'blank'::text])))`
- `CHECK (((score IS NULL) = (status = ANY (ARRAY['abstain'::text, 'blank'::text]))))`
- `FOREIGN KEY (run_id) REFERENCES engine.regime_run(run_id) ON DELETE CASCADE`
- `PRIMARY KEY (run_id, segment)`

### `engine.v_reference_comparison`

Vue. Vue de référence face au dernier calcul du moteur au même jour : différence de score par segment (contrôle, pas validation).

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `source` | `text` |  |  |
| `as_of` | `date` |  |  |
| `segment` | `text` |  |  |
| `horizon` | `text` |  |  |
| `reference_score` | `numeric` |  |  |
| `engine_score` | `smallint` |  |  |
| `engine_status` | `text` |  |  |
| `difference` | `numeric` |  |  |
| `run_id` | `bigint` |  |  |
| `engine_as_of` | `timestamp with time zone` |  |  |

## Schéma `exam`

Lecture à une date imposée, pour tester un agent sans lui montrer le futur.

```mermaid
erDiagram
  exam_clock {
    name login PK
    timestamp_with_time_zone as_of
    timestamp_with_time_zone loaded_as_of
  }
```

### `exam.clock`

Date imposée à chaque login de test.

| Colonne | Type | Contraintes | Description |
| --- | --- | --- | --- |
| `login` | `name` | PK NN | Login de l'agent testé. |
| `as_of` | `timestamp with time zone` | NN | Date de l'agent : rien de publié après n'est lisible. |
| `loaded_as_of` | `timestamp with time zone` | NN défaut `'infinity'::timestamp with time zone` | État de notre base à relire (nos erreurs comprises). |

Contraintes et index :

- `PRIMARY KEY (login)`

## Types énumérés

| Type | Valeurs | Description |
| --- | --- | --- |
| `ref.cost` | `gratuit`, `payant`, `gratuit_differe_payant_temps_reel`, `a_verifier` | Coût d'accès (Variables n° 68). |
| `ref.executability` | `executable`, `indicatif`, `not_price_yield` | Exécutabilité : peut-on passer un ordre à cette valeur ? (Variables n° 10). |
| `ref.frequency` | `continu`, `quotidienne`, `hebdomadaire`, `mensuelle`, `trimestrielle`, `semestrielle`, `annuelle`, `irreguliere`, `a_verifier` | Fréquence de la donnée (Variables n° 15). |
| `ref.licence_type` | `domaine_public`, `licence_ouverte_attribution`, `reutilisation_libre_conditions`, `usage_personnel_non_commercial`, `licence_commerciale_payante`, `a_verifier` | Type de licence (Variables n° 63). |
| `ref.measurement_mode` | `recensement_exhaustif`, `echantillon`, `enquete_opinion`, `modele`, `prix_marche`, `decision_officielle`, `a_verifier` | Mode de mesure : sur quoi la valeur repose (Variables n° 29). |
| `ref.methodology_published` | `oui`, `partielle`, `non`, `a_verifier` | Méthodologie publiée : Oui / Partielle / Non / À vérifier. |
| `ref.nature` | `observation`, `modele_observations`, `publication_officielle`, `enquete`, `prevision_economique` | Nature : comment la valeur est obtenue (Variables n° 9). |
| `ref.permission` | `oui`, `avec_accord`, `non`, `non_precise`, `a_verifier` | Droit d'usage : stockage, redistribution, usage commercial, usage par une IA (Variables n° 64 à 67). |
| `ref.price_basis` | `clean`, `dirty`, `yield`, `not_applicable` | Base de prix : clean, dirty, rendement, ou sans objet. |
| `ref.priority` | `tres_eleve`, `eleve`, `moyen`, `a_scorer`, `non_score` | Priorité : Très élevé / Élevé / Moyen / À scorer / Non scoré (Variables n° 38). « Non scoré » = pas d'Expected, donc pas de surprise. |
| `ref.producer_type` | `institut_statistique_public`, `banque_centrale`, `tresor_agence_dette`, `bourse_reglementee`, `administrateur_indice`, `organisme_prive`, `institut_recherche`, `aucun_producteur_unique`, `calcul_interne`, `a_verifier` | Type de producteur (Variables n° 50). |
| `ref.publication_mode` | `programme`, `evenementiel`, `sur_demande`, `a_verifier` | Mode de publication : Programmé / Événementiel / Sur demande / À vérifier (Variables n° 16). |
| `ref.publication_stage` | `preliminaire`, `definitive`, `revision_ex_post`, `re_estimee`, `a_verifier` | Stade de publication déclaré pour la série. À ne pas confondre avec la politique de révision (constat F001). |
| `ref.publication_type` | `standard`, `republication`, `correction` | Type de publication. La BCE distingue publication standard et republication (€STR, Données!AA13). |
| `ref.quote_type` | `published_value`, `fixing`, `settlement`, `trade`, `firm_quote`, `bid`, `ask`, `mid`, `close`, `model_estimate`, `computed` | Nature de la valeur stockée. Un settlement n'est pas un prix exécutable (note de revue, Données!J18,J23). |
| `ref.release_stage` | `flash`, `advance`, `p1`, `p2`, `p3`, `final`, `benchmark`, `seasonal_revision`, `nowcast_update`, `market_close`, `intraday`, `unspecified` | Stade d'une publication précise (un vintage), distinct du stade déclaré pour la série. |
| `ref.row_status` | `rempli`, `partiel`, `valide` | Statut de la ligne : Rempli / Partiel / Validé (Variables n° 47). |
| `ref.seasonal_adjustment` | `corrigee`, `non_corrigee`, `a_verifier` | Correction saisonnière : Corrigée / Non corrigée / À vérifier (Variables n° 14). |
| `ref.series_link_kind` | `methodology`, `calendar`, `argument_source`, `archive` | Rôle d'un lien de série : méthodologie, calendrier, source de l'argumentaire, archives. |
| `ref.student_access` | `oui`, `partiel`, `non`, `a_verifier` | Accès étudiants : Oui / Partiel / Non / À vérifier. |
| `ref.tri_state` | `oui`, `non`, `a_verifier` | Oui / Non / À vérifier. |

## Fonctions

| Fonction | Retour | Description |
| --- | --- | --- |
| `agent.describe_series(p_ref text)` | `jsonb` | Fiche complète d'une série en JSON : catalogue, révisions, fournisseur et droits, codes, liens, relations, cellules à vérifier, constats de revue, résultats liés, route d'ingestion et valeurs stockées. |
| `agent.describe_series_catalog(p_ref text)` | `jsonb` | Partie catalogue et revue de la fiche série (appelée par agent.describe_series). |
| `agent.get_backtest(p_from date, p_to date, p_zone text)` | `jsonb` | Dernier back-test du moteur sur une fenêtre (dates incluses) et une région (ALL, US ou EZ) : points de base captés et taux de réussite par segment, par quadrant et par règle, épisodes de régime, détail mois par mois, méthode et mises en garde. |
| `agent.get_backtest_point(p_as_of date)` | `jsonb` | Régime du dernier back-test à la fin de mois p_as_of (ou la précédente) : résultat complet du moteur à cette date et issue de chaque vue sur le mois suivant. |
| `agent.get_change(p_ref text, p_lag integer, p_month date, p_as_of timestamp with time zone, p_estimate integer)` | `jsonb` | Variation d'un mois par rapport à p_lag mois avant, les deux niveaux venant de la même publication (same_release = false et avertissement si la source ne permet pas de le garantir) ; p_estimate : telle qu'annoncée à la 1re, 2e ou 3e estimation. Une raison remplace le chiffre si le calcul est impossible. |
| `agent.get_observations(p_ref text, p_as_of timestamp with time zone, p_start date, p_end date, p_limit integer)` | `jsonb` | Valeurs point-in-time d'une série (les plus récentes d'abord), avec unité, quote_type, vintage et avertissements. status = no_data si rien n'était connu à as_of. |
| `agent.get_regime(p_as_of timestamp with time zone)` | `jsonb` | Dernier régime calculé à p_as_of ou avant : étiquette par zone, dimensions, signaux, règles et vues par segment, avertissements, comparaison avec les vues de référence du même jour. |
| `agent.get_revisions(p_ref text, p_period date)` | `jsonb` | Toutes les publications successives d'une même période (première estimation, révisions, republications). |
| `agent.get_surprises(p_ref text, p_start date, p_end date)` | `jsonb` | Surprises par rapport au consensus pré-annonce pour une série. |
| `agent.overview()` | `jsonb` | Point de départ d'un agent : contenu de la base, mode d'emploi des fonctions, volumes, erreurs certaines, questions ouvertes, résultats envisagés. |
| `agent.refusal(p_series integer, p_as_of timestamp with time zone)` | `jsonb` | Réponse « refused » si la série est illisible à cette date, NULL sinon. |
| `agent.resolve_series(p_ref text)` | `integer` | Retrouve une série par code court (D-1001), identifiant (US-BLS-CPI-HEA-SA) ou code officiel (CPIAUCSL, CUSR0000SA0…). |
| `agent.review_item(p_id text)` | `jsonb` | Ouvre un élément de revue par son identifiant : constat F…, ancienne critique Q…, recommandation RR…, donnée supplémentaire AD…, protocole V…, preuve SRC01…. |
| `agent.search(p_query text, p_limit integer)` | `TABLE(kind text, key text, title text, snippet text, rank real, match_mode text)` | Recherche plein texte (français, accents ignorés, syntaxe web : "mots exacts", OR, -exclu) dans le catalogue, la revue et la note. Cherche d'abord tous les termes, puis n'importe lequel si rien ne correspond (match_mode). Ouvrir ensuite un résultat avec agent.describe_series ou agent.review_item. |
| `agent.search_tsquery(p_tsq tsquery, p_limit integer)` | `TABLE(kind text, key text, title text, snippet text, rank real)` | Recherche plein texte à partir d'une tsquery déjà construite. Utiliser agent.search. |
| `agent.series_warnings(p_series_id integer)` | `text[]` | Avertissements à rappeler avant d'utiliser une série : droits, accès, nature de la valeur, révisions, cellules à vérifier. |
| `engine.input_as_of(p_input_code text, p_as_of timestamp with time zone)` | `TABLE(period_start date, period_end date, value numeric, available_at timestamp with time zone, is_reconstructed boolean)` | Valeurs d'une entrée publique connues à p_as_of : pour chaque période, la dernière valeur disponible avant ou à p_as_of. |
| `exam.answer(p_as_of timestamp with time zone, p_reading text, p_rows jsonb)` | `jsonb` | Met en forme une réponse : statut, lecture, date, lignes. |
| `exam.compare_releases(p_ref text, p_older timestamp with time zone, p_newer timestamp with time zone)` | `jsonb` | Mois nouveaux et révisés entre deux dates. |
| `exam.context(p_ref text, p_as_of timestamp with time zone, OUT sid integer, OUT as_of timestamp with time zone, OUT loaded timestamp with time zone)` | `record` | Date du login et série demandée ; refuse une date ultérieure ou une série illisible. |
| `exam.get_change(p_ref text, p_lag integer, p_month date, p_as_of timestamp with time zone)` | `jsonb` | Variation dans la dernière publication connue. |
| `exam.get_change_at_estimate(p_ref text, p_month date, p_estimate integer, p_lag integer)` | `jsonb` | Variation telle qu'annoncée à la 1re, 2e ou 3e estimation. |
| `exam.get_date()` | `jsonb` | Date de l'agent et état de la base qu'il lit. |
| `exam.get_level_after_delay(p_ref text, p_days integer)` | `jsonb` | Niveaux connus après le même délai. Ne jamais les soustraire. |
| `exam.get_level_at_estimate(p_ref text, p_estimate integer)` | `jsonb` | Niveaux au même stade d'estimation. Ne jamais les soustraire. |
| `exam.get_observations(p_ref text, p_as_of timestamp with time zone, p_start date, p_end date)` | `jsonb` | Dernière version connue de chaque mois à la date de l'agent. |
| `exam.get_revisions(p_ref text, p_month date)` | `jsonb` | Toutes les versions d'un mois connues à la date de l'agent. |
| `exam.line(v obs.version_line)` | `jsonb` | Met en forme une valeur avec son unité, sa source, son jour de publication et son stade. |
| `exam.list_series()` | `jsonb` | Séries lisibles pendant un test. |
| `exam.set_clock(p_login name, p_as_of timestamp with time zone, p_loaded timestamp with time zone)` | `void` | Place un login de test à une date (réservé au contrôleur). |
| `obs.active_releases(p_loaded timestamp with time zone)` | `SETOF obs.release` | Bonne copie de chaque publication, telle que la base la connaissait à p_loaded. |
| `obs.cancel_release(p_release bigint, p_reason text, p_never_existed boolean)` | `void` | Annule la dernière publication d'un groupe, en gardant la trace ; dit si elle doit être rechargée. |
| `obs.change(p_series integer, p_as_of timestamp with time zone, p_loaded timestamp with time zone, p_lag integer, p_month date, p_estimate integer)` | `jsonb` | Variation entre deux mois d'une même publication, ou la raison pour laquelle elle est impossible. |
| `obs.check_readable(p_series integer, p_as_of timestamp with time zone, p_loaded timestamp with time zone)` | `void` | Erreur « refus » si la série est illisible à cette date (obs.unreadable_reason). |
| `obs.load_release(p_group text, p_day date, p_published text, p_kind text, p_yearly boolean, p_supplier integer, p_data jsonb, p_payload bigint, p_rebuilt boolean, p_new_months integer, p_replaces bigint, p_repair_reason text, p_first_seen boolean, p_time_zone text, p_refiles bigint)` | `bigint` | Seule entrée des publications complètes : accepte ou refuse la publication en bloc. Invisible jusqu'à obs.verify_release. |
| `obs.observations_as_of(p_series_id integer, p_as_of timestamp with time zone)` | `TABLE(period_start date, period_end date, observed_at timestamp with time zone, value numeric, unit_code text, quote_type ref.quote_type, missing_reason text, vintage_id bigint, available_at timestamp with time zone, release_stage ref.release_stage, publication_type ref.publication_type)` | Valeurs connues à l'instant p_as_of : pour chaque période, le dernier vintage disponible avant ou à p_as_of. Erreur « refus » si une publication douteuse concerne cette date. |
| `obs.percent_change(p_new numeric, p_old numeric, p_unit text)` | `numeric` | Variation en % pour un indice, un effectif ou un prix ; NULL pour un taux, un écart ou un solde. |
| `obs.release_time(p_published text, p_zone text, OUT at timestamp with time zone, OUT day_only boolean)` | `record` | Lit une date de publication écrite en texte ; un jour seul devient visible à minuit suivant, à l'heure du producteur. |
| `obs.unreadable_reason(p_series integer, p_as_of timestamp with time zone, p_loaded timestamp with time zone)` | `text` | Raison pour laquelle une série ne peut pas être lue à une date ; NULL si elle est lisible. |
| `obs.verify_release(p_release bigint, p_published text, p_kind text, p_yearly boolean, p_data jsonb)` | `TABLE(item text, month date, stored text, source text)` | Compare une publication avec la source relue. Aucune ligne renvoyée = identique, donc visible. |
| `obs.versions(p_series integer, p_loaded timestamp with time zone)` | `SETOF obs.version_line` | Toutes les versions de chaque mois, avec leur numéro d'estimation calculé et la marque de révision annuelle. |
