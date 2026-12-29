# MacroAdvisor

Projet d'atelier de Centrale Marseille, construit sur le kit de l'atelier. Il sert d'outil d'aide au **Rate Strategist** : catalogue des données macroéconomiques et de marché qui font bouger les taux, revue quantitative de ce catalogue, et base point-in-time interrogeable par des agents.

Le dépôt contient :

- **une base PostgreSQL** qui stocke le catalogue des séries (producteurs, fournisseurs, droits d'usage, calendriers, révisions), toute la revue quantitative et la note de revue, et qui accueillera les valeurs des séries avec leurs vintages. Voir [docs/database/](docs/database/README.md) ;
- **un serveur MCP** qui permet à un agent (Claude Code, Claude Desktop…) d'interroger cette base en lecture seule et point-in-time. Voir [docs/agents.md](docs/agents.md) ;
- **le Desk** (page d'accueil du site) : un dashboard personnalisable en glisser-déposer, avec les courbes de la base mises à jour en direct, un bandeau live de toutes les séries, une palette ⌘K et des widgets agent. Voir [docs/dashboard.md](docs/dashboard.md) ;
- **un moteur de régime macro** (vue Regime du site) : à partir des données point-in-time, il classe les États-Unis et la zone euro dans un régime, dit pourquoi et en déduit une vue de −4 à +4 par segment obligataire. Les règles sont écrites dans un fichier relisible. Voir [docs/engine.md](docs/engine.md) ;
- **un back-test du moteur** (onglet Back-test du site) : les règles rejouées à chaque fin de mois depuis 2016, avec la seule information connue à chaque date, et les points de base que leurs vues auraient captés, par période, région, segment, régime et règle. Voir [docs/engine.md](docs/engine.md#back-test) ;
- **un portefeuille** (vue Portfolio du site) : on saisit les ISIN auxquels on est exposé, l'aperçu les répartit par zone face au régime et aux vues du moteur, l'agent donne son avis à la demande, et les portefeuilles préférés s'enregistrent sur le compte. Voir [docs/portfolio.md](docs/portfolio.md) ;
- **un assistant** (vue Assistant et volet agent à droite de chaque vue) : Claude Opus répond aux questions sur la base, le régime et le back-test avec les mêmes outils, et OpenUI affiche ses réponses. Les conversations sont enregistrées sur chaque compte. Voir [docs/chatbot.md](docs/chatbot.md) ;
- **des comptes** sur invitation (identifiant et mot de passe) pour le Desk et l'Assistant, avec une ligne de commande pour créer les liens. Voir [docs/auth.md](docs/auth.md) ;
- **le kit de l'atelier** : une API Python sur un jeu de données de marché avec un portefeuille fictif. Le site n'affiche plus ses pages (Investment, Research) ; son export `api/workshop.json` reste publié, car le déploiement vérifie qu'il répond.

Toute la documentation est indexée dans [docs/README.md](docs/README.md). Les consignes de travail (tests et documentation obligatoires) sont dans [AGENTS.md](AGENTS.md).

## Schéma de la base

```mermaid
erDiagram
    ref_producer ||--o{ catalog_series : produit
    ref_supplier ||--o{ catalog_series_supply : fournit
    catalog_series ||--o{ catalog_series_supply : "fournie par"
    catalog_series ||--|| catalog_series_revision_policy : révisions
    catalog_series ||--o{ obs_vintage : publications
    obs_vintage ||--o{ obs_observation : valeurs
    catalog_series ||--o{ obs_consensus : consensus
    quant_outlook ||--o{ quant_outlook_series : ""
    catalog_series ||--o{ quant_outlook_series : rôle
    quant_outlook ||--o{ quant_model_spec : modèles
    quant_model_spec ||--o{ quant_run : exécutions
    quant_run ||--o{ quant_prediction : prédictions
    catalog_series ||--o{ review_series_review : revue
    catalog_series ||--o{ review_note_series_feedback : note
```

Détail : [architecture](docs/database/architecture.md), [référence complète](docs/database/schema.md).

## Démarrer

Clonez le fork de l'équipe et ouvrez le dossier dans Orca. Utilisez Node.js 24, npm et Python 3.9 ou supérieur (commande `python3`). Le backend du kit utilise la bibliothèque standard de Python. La base demande en plus Docker.

```sh
npm ci
npm run db:up && npm run chat    # base, puis serveur du chat, des comptes et du Desk (port 4179)
npm run dev                      # front ; Vite transmet /api/chat au port 4179
```

Ouvrez l’adresse locale affichée par Vite. Le site a quatre vues, le **Desk**, le **régime macro**, le **back-test** et l'**Assistant**, toutes derrière un compte (voir plus bas). Le rail d'icônes, à gauche, passe de l'une à l'autre ; `⌘J` (ou `Ctrl+J`) ouvre le volet agent à droite ; `⌘K` (ou `Ctrl+K`) ouvre la palette pour chercher une série, lancer une commande ou poser une question à l'agent.

| Dossier | Rôle |
| --- | --- |
| `frontend/` | Site (React) : coque, connexion, rail, bandeau live et palette ⌘K (`frontend/app/`), Desk et widgets (`frontend/dashboard/`), vues Regime (`frontend/regime/`), Back-test (`frontend/backtest/`) et Portfolio (`frontend/portfolio/`), volet agent (`frontend/agent/`), vue Assistant (`frontend/assistant/`, OpenUI) |
| `backend/` | API Python du kit, validation des CSV, calcul des expositions et export JSON publié avec le site |
| `data/research/` | Instantané CSV et dictionnaire |
| `db/` | Migrations PostgreSQL, chargeur du classeur et de la note, vérification, génération de la documentation |
| `engine/` | Moteur de régime : règles (`rules.toml`), signaux, évaluation, entrées publiques, stockage des calculs, back-test |
| `mcp/` | Serveur MCP pour les agents, outils de lecture partagés avec le chat, garde SQL |
| `server/` | Serveur Node du site : chat (Claude + outils de `mcp/tools.ts`), fils de conversation par compte, comptes et invitations, API live du Desk |
| `deploy/` | Production : Compose, Dockerfiles, Caddyfile, scripts serveur |
| `test/` | Tests Python (unitaires et intégration PostgreSQL) |
| `docs/` | Documentation |
| `data/local/` | Sources et exports à usage restreint, ignorés par git |

Pour lancer seulement l’API du kit, utilisez `npm run dev:backend`, puis ouvrez `http://127.0.0.1:4178/api/workshop.json`. Vite ne la démarre plus : le front ne la lit plus.

### Base de données et agents

```sh
cp .env.example .env      # puis changez AGENT_DB_PASSWORD
npm run db:up             # PostgreSQL dans Docker, 127.0.0.1:5433
npm run db:install        # .venv et dépendances du chargeur
npm run db:setup          # migrations, chargement des sources de data/local/sources/, vérification
npm run db:agent-user     # login lecture seule pour les agents
npm run mcp:smoke         # vérifie le serveur MCP
npm run db:ingest         # valeurs depuis FRED, Eurostat, BCE… (clés dans .env)
.venv/bin/python -m engine ingest   # entrées publiques du moteur (taux neutres, point mort…)
.venv/bin/python -m engine run      # régime du jour, enregistré dans engine.regime_run
.venv/bin/python -m engine backtest # back-test mensuel depuis 2016, enregistré dans engine.backtest_*
.venv/bin/python -m db yields       # taux souverains du Desk (BONDS_API_KEY), après leur ajout au catalogue
npm run chat              # serveur du Desk et de l'Assistant (ANTHROPIC_API_KEY dans .env)
npm run auth -- invite    # lien de création de compte (voir docs/auth.md)
```

Claude Code trouve le serveur MCP dans `.mcp.json`. Détails : [docs/database/README.md](docs/database/README.md) et [docs/agents.md](docs/agents.md).

### Desk, Assistant et comptes

Avec la base démarrée, lancez `npm run chat` à côté de `npm run dev`. Créez ensuite votre compte : `npm run auth -- invite` affiche un lien à usage unique (`http://localhost:5173/#join/…`). Ouvrez-le et choisissez un identifiant et un mot de passe de 12 caractères au moins. Une fois connecté, le menu **Invite** du Desk crée des liens pour d'autres personnes.

| Commande | Rôle |
| --- | --- |
| `npm run auth -- invite [--days 7] [--note …]` | Lien de création de compte |
| `npm run auth -- reset <identifiant>` | Lien de nouveau mot de passe |
| `npm run auth -- users` / `invitations` | Comptes, invitations et leur état |
| `npm run auth -- revoke <id>` | Annule une invitation |
| `npm run auth -- disable <identifiant>` / `enable` | Bloque ou débloque un compte |
| `npm run auth -- token` | Jeton pour le secret `AUTH_FIRST_INVITE` |

Les comptes sont dans `data/local/accounts.json` (variable `ACCOUNTS_FILE`) et les conversations de chaque compte avec l'agent dans `data/local/threads/` (variable `THREADS_DIR`), leurs portefeuilles dans `data/local/portfolios/` (variable `PORTFOLIOS_DIR`), jamais commités. Le Desk garde sa disposition dans des cookies de session. Détails : [docs/auth.md](docs/auth.md), [docs/dashboard.md](docs/dashboard.md).

## Tests

Les tests sont obligatoires pour tout changement et passent avant tout déploiement (voir [AGENTS.md](AGENTS.md)).

```sh
npm test            # tests unitaires Python et Node
npm run build       # typage et build
npm run db:test     # intégration PostgreSQL (base démarrée)
npm run db:verify   # base et classeur identiques, cellule par cellule
npm run mcp:smoke   # serveur MCP de bout en bout
```

La CI ([tests.yml](.github/workflows/tests.yml)) lance `npm test` et `npm run build`. Elle applique ensuite les migrations sur une base PostgreSQL vierge, lance les tests d'intégration et vérifie que [docs/database/schema.md](docs/database/schema.md) est à jour. Elle tourne sur chaque pull request et avant chaque déploiement sur macroadvisor.centrale.andrieu.pro.

## Travailler en équipe

1. Vérifiez le nom du fork avec `git remote get-url origin` et votre connexion GitHub avec `gh auth status`. Connectez-vous via `gh auth login --web --git-protocol https` si nécessaire.
2. Faites créer la première issue dans votre fork depuis Orca avec le skill `github-issues`. Si l’onglet Issues manque, le propriétaire l’active dans **Settings → General → Features**.
3. Travaillez sur une branche, ajoutez les tests et la documentation du changement, relisez le diff, puis utilisez le skill `git-commit`. Ouvrez la PR vers le `main` de votre fork. Le modèle de PR demande les résultats des tests et la liste des documents mis à jour. Une autre personne relit et teste le changement.
4. Si vous voulez visualiser les branches dans Orca, cherchez **Git Graph** dans **Settings → Plugins**. Les deux skills de travail sont versionnés dans le dépôt. Codex et OpenCode les trouvent sous `.agents/skills/`, Claude Code sous `.claude/skills/`.

## Données

Le catalogue de données (*Data Catalogue - Fixed Income*, anciennement *Data Table*) n'est pas dans ce dépôt public : voir [où le trouver et pourquoi](data/README.md).

Les [CSV de recherche](data/research/) sont inclus dans le clone. Ils donnent les indicateurs de synthèse des 209 émetteurs et les poids des 211 constituants du benchmark. Le fichier [positions.csv](data/research/positions.csv) contient 12 positions fictives. Le portefeuille est entièrement fictif. Le [dictionnaire](data/research/README.md) précise les colonnes, leurs unités et le traitement des données manquantes. Placez les exports dont l’usage est limité dans `data/local/`, en dehors du front public et selon les droits des sources. Gardez les clés d’API (modèles, fournisseurs de données) dans l’environnement de votre serveur ou de votre script local, jamais dans le code.

Pour un export ponctuel des taux souverains, `python3 -m backend.download_bonds --maturity 2Y 10Y --countries FR DE` télécharge un an de clôtures quotidiennes depuis Bonds API (pays US, FR, DE, GB, RU ; échéances de 1M à 50Y). Il écrit `data/local/bonds_api_<pays>_<échéance>.csv`, avec une colonne `Date` et le taux en %. La clé vient de `BONDS_API_KEY`, ou est demandée sans écho. `--show` relit les CSV déjà téléchargés sans appeler l'API. Ces fichiers restent locaux : ils ne sont pas chargés en base.

Le classeur de revue quantitative et la note de revue sont des pièces internes. Ils restent dans `data/local/sources/` et ne sont jamais commités. La base locale en est une copie : elle ne doit pas être exposée publiquement. La documentation décrit la structure, pas le contenu.

## Déploiement

Le seul déploiement est **Déployer sur macroadvisor.centrale.andrieu.pro** ([deploy-server.yml](.github/workflows/deploy-server.yml)). Il n'y a pas de déploiement sur GitHub Pages. Le workflow se lance à chaque push sur `main` ou à la main (**Actions → Run workflow**), et seulement si les tests passent.

Il met à jour, sur le serveur, quatre services Docker ([deploy/compose.prod.yml](deploy/compose.prod.yml)) : la base PostgreSQL, le serveur du Desk et de l'Assistant (chat, comptes, API live), l'ingestion des API et le moteur de régime, ces deux derniers relancés toutes les 6 heures. Il publie ensuite le front statique. Caddy sert le front, transmet `/api/chat*` au chat et gère seul les certificats HTTPS ([deploy/Caddyfile](deploy/Caddyfile)). Aucun port de la base ou du chat n'est public. Le Desk et l'Assistant demandent un compte, car la base contient la revue interne. Les comptes et les conversations de chaque compte avec l'agent sont dans un volume Docker dédié, hors de l'image. Le moteur recalcule aussi le back-test quand il est périmé.

Le site est servi sur <https://macroadvisor.centrale.andrieu.pro>. Les clés (FRED, Bonds API, Claude) et les mots de passe sont dans les secrets du dépôt et ne sont jamais versionnés. Le job se connecte avec l'utilisateur `deploy`, qui n'accepte que sa clé SSH dédiée (`DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS`). Le DNS de `macroadvisor.centrale.andrieu.pro` doit rester en « DNS only » chez Cloudflare.

Avant le premier déploiement de la pile Docker, une personne qui a l'accès root prépare le serveur avec [deploy/bootstrap-server.sh](deploy/bootstrap-server.sh) et y copie une fois les pièces internes. Le premier compte se crée avec le secret `AUTH_FIRST_INVITE` (jeton de `npm run auth -- token`), qui donne un lien d'invitation. Tout est détaillé dans [docs/deployment.md](docs/deployment.md).

## Soutenance de janvier

Présentez votre projet sur un cas concret : le problème choisi, ce que vous avez construit, comment vérifier un résultat important et quel choix a le plus compté. Pour la séance de démarrage, visez un premier parcours utilisable et une PR qui permet de reprendre le travail.
