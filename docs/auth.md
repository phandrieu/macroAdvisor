# Comptes : identifiant, mot de passe et invitations

Le site (Desk et Assistant) demande un compte. Il n'y a pas d'inscription libre : un compte se crée par un **lien d'invitation à usage unique**. Le premier lien sort de la ligne de commande. Ensuite, toute personne connectée peut inviter quelqu'un depuis le menu **Invite** du Desk.

```mermaid
flowchart LR
  CLI["npm run auth -- invite<br/>(ou AUTH_FIRST_INVITE)"] -- "lien #join/&lt;jeton&gt;" --> P["Personne invitée"]
  P -- "choisit identifiant<br/>et mot de passe" --> S["server/auth.ts"]
  S -- "cookie madv_session" --> D["Desk, Assistant"]
  D -- "Invite : nouveau lien" --> P2["Personne suivante"]
  S <--> F[("accounts.json<br/>ACCOUNTS_FILE")]
```

Le code est dans [server/auth.ts](../server/auth.ts) (stockage, routes) et [server/auth-cli.ts](../server/auth-cli.ts) (ligne de commande). Le front est dans [frontend/app/Auth.tsx](../frontend/app/Auth.tsx) et [InviteDialog.tsx](../frontend/app/InviteDialog.tsx).

## Stockage

Les comptes ne sont pas dans PostgreSQL : le serveur n'y accède qu'en lecture seule, sous le rôle `macro_agent_ro`, et ce rôle doit le rester. Ils vivent dans un fichier JSON :

| Emplacement | Fichier |
|---|---|
| Local | `data/local/accounts.json` (ignoré par git) |
| Production | volume Docker `accounts`, monté sur `/app/data/accounts/accounts.json` dans le service `chat` |

Le fichier est réécrit de façon atomique (fichier temporaire, puis renommage), avec les droits `0600`. Il contient, pour chaque compte, l'identifiant, l'empreinte du mot de passe, qui l'a invité, la date de création, l'état (actif ou désactivé) et une version de session. Pour chaque invitation, il ne garde que l'empreinte SHA-256 du jeton, jamais le jeton lui-même.

À côté, le dossier `threads/` (ou `THREADS_DIR`) garde les conversations de chaque compte avec l'agent, un fichier `<identifiant>.json` par compte, avec les mêmes règles d'écriture (voir [chatbot.md](chatbot.md#fils-de-conversation)). Un compte ne lit que ses propres fils. Désactiver un compte ne supprime pas ses fils.

De même, le dossier `portfolios/` (ou `PORTFOLIOS_DIR`) garde les portefeuilles d'ISIN enregistrés par chaque compte, un fichier `<identifiant>.json` par compte, mêmes règles (voir [portfolio.md](portfolio.md#portefeuilles-enregistrés)).

## Règles de sécurité

| Élément | Règle |
|---|---|
| Identifiant | 3 à 32 caractères : minuscules, chiffres, `.`, `_`, `-`, en commençant par une lettre ou un chiffre. Mis en minuscules. |
| Mot de passe | 12 caractères au moins. Empreinte scrypt (N = 32 768, r = 8, p = 1, sel aléatoire de 16 octets), comparaison en temps constant. |
| Jeton d'invitation | 32 octets aléatoires (base64url) dans le lien `#join/<jeton>`. Le fragment `#` n'est jamais envoyé au serveur web ni écrit dans ses journaux. |
| Invitation | Usage unique. Valable 7 jours par défaut, de 1 à 30 jours. Révocable. Un compte a au plus 20 invitations en attente ; la CLI n'a pas cette limite. |
| Session | Cookie `madv_session` : `HttpOnly`, `SameSite=Lax`, `Path=/`, 7 jours, `Secure` derrière HTTPS. Signé en HMAC-SHA256 avec une clé tirée au hasard et gardée dans le fichier des comptes. |
| Révocation des sessions | Changer de mot de passe ou désactiver un compte incrémente sa version de session : tous ses anciens cookies cessent de valoir. |
| Essais | Au plus 8 échecs en 15 minutes par adresse et par identifiant (connexion), et par adresse (liens d'invitation). Au-delà, réponse 429 sans vérifier le mot de passe. |
| Origine | Toute requête `POST` dont l'en-tête `Origin` ne correspond pas à l'hôte est refusée (403), en plus de `SameSite=Lax`. |

Le compteur d'essais est en mémoire : il repart à zéro au redémarrage du serveur. En production, Caddy remplace l'en-tête `X-Forwarded-For` envoyé par le client, donc l'adresse lue est bien celle du client.

## Ligne de commande

La CLI lit et écrit le même fichier que le serveur (`ACCOUNTS_FILE`). Le serveur relit le fichier à chaque requête : il n'a pas besoin d'être redémarré.

```sh
npm run auth -- invite [--days 7] [--note "desk taux"] [--base https://…]   # lien de création de compte
npm run auth -- reset <identifiant> [--days 2]                              # lien de nouveau mot de passe
npm run auth -- users                                                        # comptes, qui a invité qui
npm run auth -- invitations                                                  # toutes les invitations et leur état
npm run auth -- revoke <id>                                                  # annule une invitation (id de 12 caractères)
npm run auth -- disable <identifiant>                                        # bloque un compte et ses sessions
npm run auth -- enable <identifiant>
npm run auth -- token                                                        # jeton aléatoire pour AUTH_FIRST_INVITE
```

Le lien commence par `PUBLIC_URL` (`http://localhost:5173` par défaut), ou par `--base`. Il est affiché une seule fois : seule son empreinte est gardée.

En production, lancez la CLI dans le conteneur du chat, en `deploy` sur le serveur :

```sh
cd /srv/macroadvisor/app
docker compose -f deploy/compose.prod.yml --env-file /srv/macroadvisor/.env exec chat node server/auth-cli.ts invite --note "…"
```

## Premier compte en production

Personne ne peut encore inviter quand le volume `accounts` est vide. Deux façons de créer le premier compte :

1. **Secret `AUTH_FIRST_INVITE`** (recommandé, aucun accès au serveur nécessaire). Générez un jeton avec `npm run auth -- token`, enregistrez-le dans le secret du dépôt `AUTH_FIRST_INVITE`, puis déployez. Au démarrage, si aucun compte n'existe, le serveur enregistre une invitation de 30 jours pour ce jeton. Ouvrez ensuite `https://macroadvisor.centrale.andrieu.pro/#join/<jeton>`. Une fois le compte créé, le secret ne sert plus : le serveur l'ignore dès qu'un compte existe. Vous pouvez alors le supprimer.
2. **CLI dans le conteneur**, avec la commande `exec chat node server/auth-cli.ts invite` ci-dessus.

Tant qu'aucun compte n'existe, le serveur le signale dans ses journaux au démarrage.

## Points d'entrée

Toutes les routes sont sous `/api/chat/auth`. Elles passent ainsi par la règle Caddy existante, sans changer le Caddyfile.

| Méthode et chemin | Session | Rôle |
|---|---|---|
| `POST /api/chat/auth/login` | non | `{ username, password }` → cookie de session et `{ user }`. |
| `POST /api/chat/auth/logout` | non | Efface le cookie. |
| `GET /api/chat/auth/invite?token=` | non | Décrit une invitation (création ou nouveau mot de passe, qui invite, expiration). 404 si le lien a servi, a expiré ou a été révoqué. |
| `POST /api/chat/auth/redeem` | non | `{ token, username?, password }` : crée le compte ou change le mot de passe, puis ouvre la session. |
| `GET /api/chat/auth/invitations` | oui | Invitations créées par le compte connecté, avec leur état (en attente, utilisée, expirée, révoquée). |
| `POST /api/chat/auth/invitations` | oui | `{ days?, note? }` → nouveau lien. Le jeton n'est renvoyé qu'à ce moment. |
| `POST /api/chat/auth/invitations/<id>/revoke` | oui | Révoque une invitation du compte connecté. |
| `GET /api/chat/session` | oui | `{ status, model, user }` ; 401 sans session. Le front l'appelle au chargement. |

Toutes les autres routes `/api/chat*` (chat, dashboard) répondent 401 sans session valide. Seul `/api/health` reste ouvert.

## Front

`AuthGate` ([Auth.tsx](../frontend/app/Auth.tsx)) entoure toute l’application : le Desk, l’Assistant, le rail et le bandeau. Il appelle `GET /api/chat/session`. Sans session, il affiche la page de connexion. Sur `#join/<jeton>`, il affiche la page d'invitation : formulaire de création de compte, ou de nouveau mot de passe pour un lien `reset`. Après validation, l'adresse redevient `#dashboard` et le jeton disparaît de l'historique.

Si le serveur ne répond pas, par exemple quand `npm run chat` n'est pas lancé en local, la page d'invitation le dit et propose de réessayer. Elle ne déclare pas le lien invalide.

## Tests

- [server/auth.test.ts](../server/auth.test.ts) : empreinte et vérification du mot de passe, signature et expiration des sessions, invitations (usage unique, expiration, révocation, limite par compte), réinitialisation, désactivation, limitation des essais, contrôle d'origine, routes HTTP de bout en bout.
- [server/auth-cli.test.ts](../server/auth-cli.test.ts) : chaque commande de la CLI sur un fichier temporaire.
- [server/testing.ts](../server/testing.ts) crée un compte de test et son cookie pour les tests du chat et du dashboard.
