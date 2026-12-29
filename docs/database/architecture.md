# Architecture de la base

La base PostgreSQL (18.7) stocke deux choses :

1. **Le classeur de revue quantitative** (`CENTRALE_FINAL_QUANT_REVIEW.xlsx`). Il contient le catalogue des séries du Rate Strategist, leurs producteurs, leurs fournisseurs et leurs droits, ainsi que la contre-revue complète.
2. **La note de revue** (`Note_Quant_Centrale.docx`) : le texte, les questions-réponses, les corrections, les retours par série, les exigences par résultat envisagé et la bibliographie.

Elle stocke aussi les **valeurs** des séries, récupérées auprès des API publiques par `python -m db ingest` ([ingestion.md](ingestion.md)). Elles sont stockées point-in-time, avec chaque publication et chaque révision, à côté des consensus, des modèles et de leurs prédictions (voir [point-in-time.md](point-in-time.md)).

La référence exhaustive (chaque table, colonne, contrainte, index, type énuméré et fonction) est générée depuis la base : [schema.md](schema.md).

## Schémas

| Schéma | Contenu | Rempli par |
|---|---|---|
| `ref` | Référentiels : zones géographiques, unités, régimes de marché, producteurs (feuille *Producteurs*), fournisseurs et leurs droits d'usage (feuille *Fournisseurs*) | migrations et chargeur |
| `catalog` | Catalogue des séries (feuille *Données*, une ligne par série) et ses tables filles : politique de révision, fourniture, codes officiels, liens, régimes, séries liées, cellules « À vérifier », dictionnaire des champs (feuille *Variables*), route d'ingestion de chaque série (`catalog.series_source`) | chargeur et ingestion |
| `obs` | Valeurs point-in-time : charges brutes, vintages (publications), observations, contrats à terme, calendrier de publication, consensus, journal d'ingestion. Vues : première publication, dernière valeur, surprise | ingestion ([ingestion.md](ingestion.md)) |
| `quant` | Résultats envisagés (C01, C11…), séries rattachées, spécifications de modèle, exécutions, prédictions, évaluations | chargeur (résultats envisagés) et modèles |
| `review` | Toutes les feuilles de revue du classeur et toute la note de revue | chargeur |
| `agent` | Interface de lecture pour les agents : vues et fonctions qui renvoient du JSON avec un statut. Rôle `macro_agent_ro` en lecture seule | migrations |
| `exam` | Lecture à une date imposée, pour tester un agent sans lui montrer le futur. Voir [../agents.md](../agents.md) | contrôleur du test |
| `engine` | Moteur de régime : entrées publiques hors catalogue et leurs valeurs point-in-time, calculs de régime (`regime_run`, `regime_segment`), vues de référence pour comparaison. Voir [../engine.md](../engine.md) | `python -m engine` |

## Vue d'ensemble

```mermaid
erDiagram
    ref_producer ||--o{ catalog_series : "produit"
    ref_geo_zone ||--o{ catalog_series : "zone"
    ref_unit ||--o{ catalog_series : "unité"
    catalog_series ||--|| catalog_series_revision_policy : "révisions"
    catalog_series ||--o{ catalog_series_supply : "fournie par"
    ref_supplier ||--o{ catalog_series_supply : "fournit"
    catalog_series ||--o{ catalog_series_official_code : "codes"
    catalog_series ||--o{ catalog_series_link : "liens"
    catalog_series ||--o{ catalog_series_regime : "régimes"
    ref_regime ||--o{ catalog_series_regime : ""
    catalog_series ||--o{ catalog_series_relation : "séries liées"
    catalog_series ||--o{ catalog_series_cell_to_verify : "à vérifier"

    catalog_series ||--o| obs_release_rule : "publications complètes"
    obs_release |o--o{ obs_vintage : "une série du groupe"
    catalog_series ||--o{ obs_vintage : "publications"
    ref_supplier ||--o{ obs_vintage : "récupérée chez"
    obs_raw_payload |o--o{ obs_vintage : "charge brute"
    obs_vintage ||--o{ obs_observation : "valeurs"
    obs_contract |o--o{ obs_observation : "contrat"
    catalog_series ||--o{ obs_release_schedule : "calendrier"
    catalog_series ||--o{ obs_consensus : "consensus"

    quant_outlook ||--o{ quant_outlook_series : ""
    catalog_series ||--o{ quant_outlook_series : "rôle"
    quant_outlook ||--o{ quant_model_spec : "modèles"
    quant_model_spec ||--o{ quant_run : "exécutions"
    quant_run ||--o{ quant_prediction : "prédictions"
    quant_run ||--o{ quant_evaluation : "métriques"

    catalog_series ||--o{ review_series_review : "revue"
    review_issue ||--o{ review_cell_review_link : ""
    review_cell_review ||--o{ review_cell_review_link : ""
    review_note ||--o{ review_note_paragraph : ""
    review_note ||--o{ review_note_series_feedback : ""
    catalog_series ||--o{ review_note_series_feedback : ""

    catalog_series {
        int series_id PK
        text code UK "D-1001"
        text identifier UK "US-BLS-…"
        int producer_id FK
        text unit_code FK
        enum frequency
        time release_time
        text release_timezone "IANA"
    }
    obs_vintage {
        bigint vintage_id PK
        int series_id FK
        timestamptz available_at "connue à partir de"
        enum release_stage "p1, p2, final…"
        enum publication_type
        int supplier_id FK
    }
    obs_observation {
        bigint observation_id PK
        bigint vintage_id FK
        date period_start "période de référence"
        timestamptz observed_at "marché"
        numeric value
        text missing_reason
        enum quote_type
    }
    quant_prediction {
        int run_id FK
        timestamptz decision_at
        numeric probability "NULL si abstention"
        bool abstained
        bigint_array feature_vintage_ids
    }
```

Chaque schéma a son diagramme détaillé dans [schema.md](schema.md).

## Choix de conception

**Le classeur est la source, la base en est une image fidèle.** Chaque ligne chargée garde son numéro de ligne source (`source_row`). `npm run db:verify` reconstruit la feuille *Données* depuis la base (vue `catalog.v_series_sheet`, avec les en-têtes français d'origine) et la compare cellule par cellule au classeur. Le chargement est idempotent : on peut le relancer après chaque nouvelle version du classeur.

**Une valeur se rattache toujours à une publication.** `obs.observation` ne référence pas directement la série : elle référence un `obs.vintage`, c'est-à-dire une publication datée (`available_at`). Une révision crée un nouveau vintage et ne réécrit jamais l'ancien. Les questions « que savait-on à telle date ? » ont donc une réponse exacte (voir [point-in-time.md](point-in-time.md)).

**Les séries révisées peuvent être stockées par publications complètes.** `obs.release` représente ce qu'un producteur publie en une fois pour un groupe de séries, tous les mois compris, même inchangés. Le groupe est accepté ou refusé en bloc, puis comparé à la source avant d'être visible. C'est plus de lignes que de ne garder que les changements, mais une variation se lit alors dans une seule publication et un mois oublié se voit. Une série sans ligne dans `obs.release_rule` garde l'ancien stockage.

**Les catégories sont des types énumérés.** Les libellés français du classeur (« Oui », « Partiel », « Publication officielle »…) sont convertis en codes ASCII stables (`oui`, `partiel`, `publication_officielle`) par `db/mappings.py`. Une valeur inconnue fait échouer le chargement au lieu d'entrer silencieusement en base. La correspondance complète est dans [loading.md](loading.md).

**Rien n'est perdu.** Une cellule qui ne rentre pas dans un type strict garde son texte d'origine dans une colonne `*_text` à côté de la valeur typée (par exemple `release_time_text` à côté de `release_time`). Une cellule marquée « À vérifier » devient une ligne de `catalog.series_cell_to_verify`, qui rend visibles les trous du catalogue.

**Les droits d'usage sont des données.** Les colonnes `storage_allowed`, `redistribution_allowed`, `commercial_use_allowed` et `ai_use_allowed` de `ref.supplier` sont exposées dans chaque fiche série. `agent.series_warnings()` signale à l'agent les séries dont l'usage est restreint.

**Recherche en français.** La configuration plein texte `public.fr_unaccent` (racinisation française, accents ignorés) indexe les séries, les constats, les recommandations, la revue par série et la note. Les index GIN reposent sur des colonnes `tsvector` générées.

**Interface agent séparée du stockage.** Les agents ne lisent que par le schéma `agent` (fonctions qui renvoient un JSON avec un `status` : `ok`, `not_found`, `no_data`, `no_result`, `refused`) et par `run_sql` en lecture seule, sans accès aux tables brutes des valeurs. Le stockage peut ainsi évoluer sans casser les agents (voir [../agents.md](../agents.md)).

## Migrations

| Fichier | Contenu |
|---|---|
| `0001_foundation.sql` | Schémas et types énumérés |
| `0002_ref.sql` | Référentiels, producteurs, fournisseurs |
| `0003_catalog.sql` | Catalogue des séries, tables filles, dictionnaire, recherche plein texte |
| `0004_observations.sql` | Stockage point-in-time, fonction `obs.observations_as_of`, vues de première publication, dernière valeur et surprise |
| `0005_quant.sql` | Résultats envisagés, modèles, exécutions, prédictions, évaluations |
| `0006_review.sql` | Revue quantitative et note |
| `0007_catalog_sheet_view.sql` | Vue `catalog.v_series_sheet` (feuille *Données* reconstruite) |
| `0008_agent.sql` | Schéma `agent`, fonctions et rôle lecture seule |
| `0009_column_comments.sql` | Commentaires des colonnes restantes : chaque colonne est documentée |
| `0010_ingestion.sql` | Fournisseurs de l'ingestion, route de chaque série (`catalog.series_source`), journal (`obs.ingest_run`), avertissements et fiche série enrichis |
| `0011_engine.sql` | Moteur de régime : entrées publiques, calculs, vues de référence |
| `0012_backtest.sql` | Back-test du moteur |
| `0013_renumbering.sql` | Nouveaux codes du catalogue (`D-1001`…) |
| `0014_releases.sql` | Publications complètes, vérification, réparation et annulation ; variation à publication commune ; tables brutes fermées à l'agent |
| `0015_exam.sql` | Schéma `exam` : date imposée à un agent testé |
| `0016_sovereign_yields.sql` | Taux souverains du Desk : table `obs.sovereign_yield` en ajout seul, vue `agent.sovereign_yields` |

`python -m db migrate` applique les fichiers dans l'ordre et enregistre leur somme SHA-256 dans `public.schema_migration`. Une migration déjà appliquée ne doit jamais être modifiée : ajoutez un nouveau fichier numéroté, avec un `COMMENT ON` pour chaque objet créé. Le test `test_every_column_is_documented` et le contrôle de fraîcheur de `schema.md` en CI le vérifient (voir [AGENTS.md](../../AGENTS.md)).
