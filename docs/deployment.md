# Déploiement

Un seul workflow publie le projet : **Déployer sur macroadvisor.centrale.andrieu.pro** ([deploy-server.yml](../.github/workflows/deploy-server.yml)). Il se lance à chaque push sur `main` ou à la main, et seulement si les tests passent (`needs: tests`, voir [AGENTS.md](../AGENTS.md)).

```mermaid
flowchart LR
  Web((Internet)) -- HTTPS --> Caddy
  subgraph Serveur
    Caddy -- "/api/chat*, /api/health" --> Chat["chat<br/>127.0.0.1:4179"]
    Caddy -- "le reste" --> Static["/var/www/macroadvisor/current<br/>(front + api/workshop.json)"]
    subgraph Docker["Docker : deploy/compose.prod.yml"]
      Chat -- "macro_agent<br/>lecture seule" --> DB[("db<br/>PostgreSQL 18")]
      Ingest["ingest<br/>toutes les 6 h"] -- "macro" --> DB
      Engine["engine<br/>toutes les 6 h"] -- "macro" --> DB
    end
  end
  Ingest -- HTTPS --> APIs["FRED, Eurostat, BCE,<br/>Bundesbank, NY Fed, Bonds API"]
  Engine -- HTTPS --> APIs
  Chat -- HTTPS --> Claude["API Claude"]
```

## Ce que fait le workflow

1. Job `tests` ([tests.yml](../.github/workflows/tests.yml)) : application, base, documentation.
2. Job `deploy` :
   1. `npm ci`, puis `npm run build` : construit `dist/`.
   2. Envoie par rsync le code serveur (`db/`, `engine/`, `mcp/`, `server/`, `deploy/`, `package*.json`, `.dockerignore`) dans `/srv/macroadvisor/app/`.
   3. Écrit `/srv/macroadvisor/.env` (mode 600) à partir des secrets du dépôt. Les valeurs passent par l'entrée standard de SSH : elles n'apparaissent ni dans les journaux, ni dans la ligne de commande sur le serveur.
   4. Lance [deploy/server-update.sh](../deploy/server-update.sh) sur le serveur. Le script construit les images, démarre la base, applique les migrations et met à jour le login lecture seule. Il charge les pièces internes si elles ont changé, puis démarre `chat`, `ingest` et `engine` et vérifie `/api/health`.
   5. Publie le front dans `/var/www/macroadvisor/releases/` et bascule le lien `current`. Le serveur garde les cinq dernières versions.
   6. Vérifie le site en HTTPS. `/api/workshop.json` et `/api/health` doivent répondre, et `/api/chat/session` doit renvoyer 401 sans mot de passe.

Le front n'est publié qu'après le démarrage du chat : l'onglet Assistant n'apparaît jamais sans son API.

## Services Docker

| Service | Image | Rôle |
|---|---|---|
| `db` | `postgres:18.7` | Base de production, volume `pgdata`. Aucun port publié. |
| `chat` | [deploy/chat.Dockerfile](../deploy/chat.Dockerfile) | [server/chat.ts](../server/chat.ts), sur `127.0.0.1:4179` seulement. Se connecte en `macro_agent` (lecture seule). |
| `ingest` | [deploy/db-tools.Dockerfile](../deploy/db-tools.Dockerfile) | `python -m db ingest --every 6` : une passe au démarrage, puis toutes les 6 heures. Les routes à quota (Bonds API, ACM) ont leur propre intervalle minimal (voir [database/ingestion.md](database/ingestion.md)). |
| `engine` | même image | `python -m engine cycle --every 6` : entrées publiques du moteur (taux neutres, point mort, population active), puis calcul du régime du jour dans `engine.regime_run`, toutes les 6 heures. Voir [engine.md](engine.md). |
| `tools` | même image | Commandes ponctuelles (`migrate`, `load`, `verify`, `agent-user`), lancées par `server-update.sh`. |

Les images ne contiennent ni secret ni pièce interne : [.dockerignore](../.dockerignore) exclut `.env`, `data/local/`, `node_modules/` et `.venv/`. Les pièces internes sont montées en lecture seule dans `tools`, uniquement pour le chargement. L'image du chat installe ses dépendances avec `--ignore-scripts`, ce qui empêche la télémétrie d'OpenUI.

## Secrets

Dans **Settings → Secrets and variables → Actions** du dépôt :

| Secret | Usage |
|---|---|
| `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS` | Connexion SSH de l'utilisateur `deploy`. |
| `POSTGRES_PASSWORD` | Mot de passe du propriétaire `macro` de la base de production. Il n'est lu qu'à la création du volume : pour le changer ensuite, faites un `ALTER ROLE` dans la base, puis modifiez le secret. |
| `AGENT_DB_PASSWORD` | Login lecture seule `macro_agent`, mis à jour à chaque déploiement. |
| `FRED_API_KEY`, `BONDS_API_KEY` | Ingestion. |
| `ANTHROPIC_API_KEY` | Chat. |
| `CHAT_BASIC_AUTH_USER`, `CHAT_BASIC_AUTH_PASSWORD` | Identifiant de l'onglet Assistant (12 caractères au moins). |

Les deux mots de passe de base sont insérés dans des URL de connexion : n'utilisez que des lettres, des chiffres, `-` et `_`.

## Préparation unique du serveur

Le serveur doit déjà servir le site avec Caddy et avoir l'utilisateur `deploy`. Une personne qui a l'accès root lance une fois [deploy/bootstrap-server.sh](../deploy/bootstrap-server.sh) :

```sh
scp deploy/bootstrap-server.sh deploy/Caddyfile root@commercial.nuptialogos.fr:/tmp/
ssh root@commercial.nuptialogos.fr bash /tmp/bootstrap-server.sh                # affiche la différence de Caddyfile
ssh root@commercial.nuptialogos.fr bash /tmp/bootstrap-server.sh --write-caddy  # l'installe (avec sauvegarde)
```

Le script :

- installe Docker et Compose v2 depuis les paquets de la distribution, s'ils manquent ;
- ajoute `deploy` au groupe `docker`. Ce groupe donne en pratique un accès root : la clé `DEPLOY_SSH_KEY` doit être protégée en conséquence ;
- crée `/srv/macroadvisor/{app,sources,state}` pour `deploy` ;
- avec `--write-caddy`, installe [deploy/Caddyfile](../deploy/Caddyfile) après l'avoir validé, garde l'ancien fichier dans `/etc/caddy/Caddyfile.<date>.bak` et recharge Caddy. Sans l'option, il affiche seulement la différence. Si le Caddyfile du serveur contient d'autres sites, reportez à la main les blocs `handle /api/chat*` et `handle /api/health`.

Copiez ensuite les pièces internes, une seule fois et à chaque nouvelle version du classeur :

```sh
scp data/local/sources/CENTRALE_FINAL_QUANT_REVIEW.xlsx data/local/sources/Note_Quant_Centrale.docx \
    root@commercial.nuptialogos.fr:/srv/macroadvisor/sources/
ssh root@commercial.nuptialogos.fr chown deploy: /srv/macroadvisor/sources/*
```

Relancez enfin le workflow. Sans ces fichiers, la base reste vide : le chat répond qu'il n'a pas de données, et l'ingestion n'a aucune série à remplir. `server-update.sh` garde l'empreinte SHA-256 des pièces chargées dans `/srv/macroadvisor/state/` et ne recharge que si elles changent.

## Exploitation

Commandes à lancer en `deploy` sur le serveur :

```sh
cd /srv/macroadvisor/app
c="docker compose -f deploy/compose.prod.yml --env-file /srv/macroadvisor/.env"
$c ps                                   # état des services
$c logs -f --tail 100 chat              # journaux du chat
$c logs --tail 50 ingest                # dernière passe d'ingestion
$c run --rm tools python -m db status   # migrations et volumes
$c run --rm tools python -m db ingest --series D-0154 --force   # forcer une série
$c logs --tail 50 engine                # dernier régime calculé
$c run --rm tools python -m engine run --as-of 2026-06-17       # régime à une date passée
bash deploy/server-update.sh            # rejouer la mise à jour
```

Sauvegarde de la base : `$c exec -T db pg_dump -U macro -Fc macroadvisor > macroadvisor.dump`. Ce fichier contient des pièces internes : ne le sortez pas du serveur sans accord.

## Répétition en local

`server-update.sh` se rejoue sur un poste avec Docker, sous un autre nom de projet Compose pour ne pas toucher la base de développement (projet `macroadvisor`) :

```sh
mkdir -p /tmp/rehearsal/sources && cp data/local/sources/* /tmp/rehearsal/sources/
# /tmp/rehearsal/.env : mêmes variables que les secrets ci-dessus
COMPOSE_PROJECT_NAME=macroadvisor-rehearsal BASE_DIR=/tmp/rehearsal bash deploy/server-update.sh
COMPOSE_PROJECT_NAME=macroadvisor-rehearsal docker compose -f deploy/compose.prod.yml --env-file /tmp/rehearsal/.env down -v
```
