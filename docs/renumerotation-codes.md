# Renuméroter les codes `D-XXXX` : fichiers concernés

**Statut : inventaire du 28/12/2026. Rien n'a encore été renuméroté.**

Les 22 codes actuels ont été attribués à titre d'exemple. Ce document liste tout ce qui les contient, pour les remplacer sans en oublier. Le format `D-XXXX` ne change pas, seuls les numéros changent. Si le format devait changer un jour, voir la section 8.

Dans le dépôt : **33 fichiers, 270 mentions** (sans compter ce document).

## 1. Fichiers qui font fonctionner le projet (5)

Un code oublié ici donne une donnée absente ou fausse.

| Fichier | Mentions | Rôle des codes |
|---|---|---|
| `engine/rules.toml` | 38 | Séries lues par chaque signal du moteur de régime |
| `engine/backtest.py` | 7 | Séries qui mesurent le résultat du back-test |
| `db/ingest/routes.py` | 23 | Où récupérer chaque série |
| `data/sources/api_sources.json` | 31 | Accès API de chaque série |
| `frontend/dashboard/layout.ts` | 8 | Widgets affichés par défaut sur le Desk |

## 2. Exemples et commentaires dans le code (3)

| Fichier | Mentions | Contenu |
|---|---|---|
| `mcp/tools.ts` | 1 | Exemple montré à l'agent dans la description d'un outil |
| `db/__main__.py` | 2 | Exemple dans l'aide des commandes |
| `db/mappings.py` | 2 | Exemple dans un commentaire (deux codes sans ligne au catalogue) |

## 3. Tests (12)

| Fichier | Mentions |
|---|---|
| `server/dashboard.test.ts` | 26 |
| `test/test_engine.py` | 14 |
| `frontend/dashboard/format.test.ts` | 13 |
| `test/test_db_integration.py` | 12 (dont 11 fois le code fictif `D-9999`) |
| `test/test_db_catalogue.py` | 11 (codes fictifs) |
| `test/test_db_mappings.py` | 7 |
| `frontend/app/palette.test.ts` | 6 |
| `frontend/dashboard/layout.test.ts` | 5 |
| `mcp/smoke.ts` | 5 |
| `test/test_engine_backtest.py` | 5 |
| `mcp/tools.test.ts` | 3 |
| `test/test_db_ingest.py` | 2 |

## 4. Documentation (9)

| Fichier | Mentions |
|---|---|
| `docs/database/ingestion.md` | 23 |
| `docs/engine.md` | 7 |
| `docs/database/schema.md` | 4 (généré : `npm run db:docs`) |
| `docs/agents.md` | 2 |
| `docs/dashboard.md` | 1 |
| `docs/deployment.md` | 1 |
| `docs/database/architecture.md` | 1 |
| `docs/database/loading.md` | 1 |
| `docs/database/point-in-time.md` | 1 |

## 5. À ne pas modifier (3)

`db/migrations/0003_catalog.sql` (2), `0006_review.sql` (1) et `0008_agent.sql` (2). Une migration déjà appliquée ne se modifie jamais. Une **nouvelle migration** remplacera les codes dans la base et corrigera ces textes d'exemple.

## 6. Autres fichiers à modifier

**Notebook**

`agent_surprise_V0.ipynb` (3 mentions, 1 fichier) : codes cités dans le code d'une cellule. À voir avec son auteur.

**Version du catalogue** : `db/catalogue_active.toml` ne contient aucun code, mais il désigne la v5. Il doit passer à la v6 en même temps, sinon `python -m db catalogue` compare les nouveaux codes à l'ancien catalogue.

## 7. En dehors du dépôt

| Où | Ce qui contient les codes | Conséquence |
|---|---|---|
| Base PostgreSQL | Codes des séries et de leurs relations | Nouvelle migration. Les valeurs restent attachées : elles utilisent une clé interne, pas le code |
| Base PostgreSQL | Revue (`review.cell_review.object_code`) et textes des remarques | À traduire aussi dans la migration |
| Base PostgreSQL | Résultats enregistrés du moteur et du back-test | À recalculer |
| Catalogue v5 | *Données* : 30 mentions ; *Bibliographie* : 40 | À changer dans la v6, jamais dans la v5 |
| Classeur de revue | Environ 1 640 mentions | Document historique, à ne pas modifier. Le chargement devra traduire les anciens codes |
| Note de revue | 1 mention | Document historique, à ne pas modifier |
| Navigateur | Widgets personnalisés du Desk (cookie de session) | Peuvent afficher une erreur jusqu'à la fermeture du navigateur |
| Conversations enregistrées avec l'Assistant | Codes cités dans les anciennes réponses | Resteront avec les anciens codes |

## 8. Seulement si le format change

`db/catalogue.py`, `db/mappings.py`, les contraintes de la base (par une nouvelle migration), `server/chat.ts`, et les textes qui citent `D-XXXX` : `docs/database/loading.md`, `docs/engine.md`, `docs/agent-superviseur.md`, `db/load.py`, `engine/rules.toml`, `engine/store.py`, `data/sources/api_sources.json`.

## Risques

1. **Le chargement lit encore les anciens codes**, dans le classeur de revue. Dans une base vide, il les recréerait. Dans une base déjà renumérotée, il échouerait, car l'*Identifiant* existe déjà. Il faut une table de correspondance ancien code → nouveau code avant toute renumérotation. Un code non traduit dans la revue perdrait son lien avec la série, sans message d'erreur.
2. **Changement partiel.** Le code, les tests et la migration doivent changer dans le même commit.
3. **Confusion entre ancien et nouveau.** Les nouveaux codes commencent à `D-1001`, ce qui évite qu'un ancien code désigne une autre donnée.

## Non vérifié

- La base PostgreSQL du site et la base locale : contenu déduit du code, non consulté.
- Le coffre Obsidian et le projet de recherche sur claude.ai, qui citent peut-être ces codes.
