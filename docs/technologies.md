# Technologies utilisées

Une ligne par technologie importante, avec son rôle et son état. Les versions exactes restent dans les fichiers cités, pour ne pas les recopier ici.

**États** : *en service* (on peut s'appuyer dessus), *prototype*, *à l'étude*, *abandonné* (on garde la ligne, avec un lien vers la décision).

## Données et calcul

| Technologie | Rôle | Où | État | Licence ou limite |
|---|---|---|---|---|
| PostgreSQL | Base commune : valeurs datées, catalogue, revue, résultats du moteur | [docker-compose.yml](../docker-compose.yml), `db/` | en service | PostgreSQL License (libre) |
| Python | Ingestion, chargement, moteur de régime | `db/`, `engine/`, `backend/` | en service | PSF License (libre) |
| psycopg | Connexion de Python à PostgreSQL | [db/requirements.txt](../db/requirements.txt) | en service | LGPL v3 (libre) |
| openpyxl, xlrd, python-docx | Lecture des fichiers Excel et Word | [db/requirements.txt](../db/requirements.txt) | en service | MIT, BSD, MIT (libres) |
| Fichiers CSV | Export manuel des taux de Bonds API, hors base | `backend/download_bonds.py`, `data/local/` | en service | Locaux, jamais commités |
| Notebook Jupyter | Agent de surprise BCE et Fed | [agent_surprise_V0.ipynb](../agent_surprise_V0.ipynb) | prototype | Paquet `surprise` absent du dépôt |

## Agents

| Technologie | Rôle | Où | État | Licence ou limite |
|---|---|---|---|---|
| API Claude (Anthropic) | Modèle de l'Assistant | [server/chat.ts](../server/chat.ts) | en service | Service payant à l'usage |
| MCP | Donne à Claude Code un accès en lecture à la base | [.mcp.json](../.mcp.json), `mcp/` | en service | SDK sous licence MIT |
| OpenUI | Affiche les réponses en cartes, tableaux et graphiques | `frontend/assistant/` | en service | MIT |
| Documents de la Fed (`fed-documents`) | Recherche dans les textes de la Fed | hors du dépôt | à l'étude | Usage non commercial pour certaines Fed régionales, à vérifier |

## Site et déploiement

| Technologie | Rôle | Où | État | Licence ou limite |
|---|---|---|---|---|
| Node.js, TypeScript | Serveur du site et serveur MCP | `server/`, `mcp/`, [package.json](../package.json) | en service | MIT, Apache 2.0 |
| React, Vite | Interface du site | `frontend/`, [package.json](../package.json) | en service | MIT |
| Docker | Lance la base en local et les services en production | [docker-compose.yml](../docker-compose.yml), `deploy/` | en service | Moteur libre ; Docker Desktop a ses propres conditions |
| Caddy | Serveur web et certificats HTTPS | [deploy/Caddyfile](../deploy/Caddyfile) | en service | Apache 2.0 |
| GitHub Actions | Tests et déploiement automatiques | `.github/workflows/` | en service | Service de GitHub |

Les sources de données (FRED, Eurostat, BCE…) sont décrites dans [database/ingestion.md](database/ingestion.md).

## Tenir la liste à jour

Ajouter ou modifier la ligne dans le commit qui introduit, change ou retire la technologie. Si le choix entre plusieurs options compte, noter aussi la raison dans [decisions.md](decisions.md).
