# Base de données

PostgreSQL 18.7 dans Docker. Elle stocke le catalogue des séries du Rate Strategist, la revue quantitative complète et la note de revue, et elle est prête à recevoir les valeurs point-in-time des séries.

| Document | Contenu |
|---|---|
| [architecture.md](architecture.md) | Schémas, diagramme d'ensemble, choix de conception, migrations |
| [schema.md](schema.md) | Référence générée : chaque table, colonne, contrainte, index, type énuméré et fonction, et un diagramme par schéma |
| [loading.md](loading.md) | Chargement du classeur et de la note : correspondance feuille → table, règles de conversion, vérification |
| [ingestion.md](ingestion.md) | Récupération des valeurs depuis les API : routes, vintages, clés, quotas |
| [point-in-time.md](point-in-time.md) | Vintages, règles anti-fuite, recettes SQL, contrat d'ingestion et droits |
| [../agents.md](../agents.md) | Serveur MCP et interface SQL pour les agents |

## Démarrer

Prérequis : Docker, Node 24, Python 3.9 ou plus récent.

```sh
cp .env.example .env    # puis changez AGENT_DB_PASSWORD
npm run db:up           # démarre PostgreSQL sur 127.0.0.1:5433
npm run db:install      # crée .venv et installe psycopg, openpyxl, python-docx
```

Copiez les deux sources dans `data/local/sources/` (ignoré par git, à ne jamais commiter), sous les noms `CENTRALE_FINAL_QUANT_REVIEW.xlsx` et `Note_Quant_Centrale.docx`, puis :

```sh
npm run db:setup        # migrations, chargement, contrôle aller-retour
npm run db:agent-user   # login lecture seule pour les agents
npm run db:ingest       # valeurs depuis les API (FRED_API_KEY et BONDS_API_KEY dans .env)
```

## Commandes

| Commande | Effet |
|---|---|
| `npm run db:up` / `npm run db:down` | Démarrer ou arrêter le conteneur (les données restent dans le volume `pgdata`) |
| `npm run db:install` | Créer `.venv` et installer `db/requirements.txt` |
| `npm run db:setup` | `migrate`, puis `load`, puis `verify` |
| `npm run db:verify` | Comparer la base au classeur, cellule par cellule |
| `npm run db:agent-user` | Créer ou mettre à jour le login lecture seule `macro_agent` |
| `npm run db:test` | Tests d'intégration PostgreSQL |
| `npm run db:docs` | Régénérer [schema.md](schema.md) depuis la base |
| `npm run db:ingest` | Récupérer les valeurs depuis les API publiques ([ingestion.md](ingestion.md)) |
| `.venv/bin/python -m db status` | Migrations appliquées et volumes par table |
| `.venv/bin/python -m db catalogue` | Contrôler le catalogue actif : version, nomenclature, cohérence avec le projet ([loading.md](loading.md)) |
| `.venv/bin/python -m db load --xlsx … --docx …` | Charger d'autres fichiers |

Réinitialiser complètement la base : `docker compose down -v`, puis `npm run db:up` et `npm run db:setup`.

## Variables d'environnement

| Variable | Rôle | Défaut |
|---|---|---|
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_PORT` | Conteneur Docker | `macroadvisor`, `macro`, `macro_dev`, `5433` |
| `DATABASE_URL` | Connexion propriétaire (migrations, chargement) | `postgresql://macro:macro_dev@127.0.0.1:5433/macroadvisor` |
| `AGENT_DB_USER`, `AGENT_DB_PASSWORD` | Login lecture seule créé par `db:agent-user` | `macro_agent`, aucun |
| `AGENT_DATABASE_URL` | Connexion du serveur MCP et du chat | à défaut, `DATABASE_URL` |
| `FRED_API_KEY`, `BONDS_API_KEY` | Clés de l'ingestion | aucune |

Le mot de passe `macro_dev` sert uniquement au développement local : le port n'est ouvert que sur `127.0.0.1`. Ne réutilisez pas ces identifiants ailleurs.

## Code

| Fichier | Rôle |
|---|---|
| `docker-compose.yml` | Service PostgreSQL |
| `db/migrations/*.sql` | Schéma, appliqué dans l'ordre et contrôlé par somme SHA-256 |
| `db/__main__.py` | Interface en ligne de commande (`python -m db …`) |
| `db/connection.py` | Lecture de `.env` et connexion |
| `db/migrate.py` | Application des migrations |
| `db/mappings.py` | Conversions classeur → types de la base (bibliothèque standard uniquement) |
| `db/load.py` | Lecture du classeur et de la note, insertion |
| `db/verify.py` | Contrôle aller-retour |
| `db/docs.py` | Génération de `schema.md` |
| `db/ingest/` | Ingestion des API publiques ([ingestion.md](ingestion.md)) |
| `test/test_db_mappings.py`, `test/test_db_ingest.py` | Tests unitaires des conversions et de l'ingestion (lancés par `npm test`) |
| `test/test_db_integration.py` | Tests d'intégration (lancés par `npm run db:test` et par la CI) |
