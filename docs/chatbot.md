# Assistant : chat Claude sur la base

L'onglet **Assistant** du site permet de poser une question en langage courant sur les séries stockées en base. Claude Opus 5.5 appelle les mêmes outils en lecture seule que le serveur MCP (voir [agents.md](agents.md)). Il répond en **OpenUI Lang**, que le front affiche sous forme de cartes, tableaux et graphiques.

```mermaid
flowchart LR
  UI["Front (onglet Assistant)<br/>React + @openuidev/react-ui"] -- "POST /api/chat<br/>Basic auth" --> S["server/chat.ts<br/>(Node)"]
  S -- "flux SSE AG-UI" --> UI
  S -- "Messages API, streaming" --> C["Claude Opus 5.5"]
  S -- "outils de mcp/tools.ts<br/>READ ONLY, rôle macro_agent_ro" --> DB[("PostgreSQL")]
```

## Lancer en local

Prérequis : la base est démarrée et chargée (voir [database/README.md](database/README.md)), et `.env` contient :

| Variable | Rôle |
|---|---|
| `ANTHROPIC_API_KEY` | Clé de l'API Claude. Sans elle, le SDK cherche un profil `ant auth login`. |
| `CHAT_BASIC_AUTH_USER`, `CHAT_BASIC_AUTH_PASSWORD` | Identifiant demandé par l'onglet. Le mot de passe fait 12 caractères au moins, sinon le serveur refuse de démarrer. |
| `AGENT_DATABASE_URL` | Connexion lecture seule (sinon `DATABASE_URL`, puis la base de développement). |
| `CHAT_PORT`, `CHAT_HOST` | Facultatifs : `4179` et `127.0.0.1` par défaut. |

```sh
npm run chat     # serveur de chat, lit .env
npm run dev      # front ; Vite transmet /api/chat au port 4179
```

Ouvrez l'onglet **Assistant**, connectez-vous, posez une question. Le serveur de chat ne sert que l'API : le front reste servi par Vite en local et par Caddy en production.

## Points d'entrée

| Méthode et chemin | Authentification | Rôle |
|---|---|---|
| `GET /api/health` | aucune | Supervision : `{"status":"ok"}`. |
| `GET /api/chat/session` | Basic | Vérifie l'identifiant. Le formulaire de l'onglet l'appelle avant d'ouvrir le chat. |
| `POST /api/chat` | Basic | Corps AG-UI `{ threadId, runId, messages }`, messages au format OpenAI. Réponse en flux SSE AG-UI. |
| `GET /api/chat/regime?as_of=AAAA-MM-JJ` | Basic | Dernier régime calculé par le moteur à cette date ou avant (outil `get_regime`, détail complet). Une date seule vaut fin de journée UTC ; sans `as_of`, maintenant. Sert l'onglet **Regime**. |

Le 401 n'envoie pas d'en-tête `WWW-Authenticate`, pour que le navigateur n'ouvre pas sa propre fenêtre de connexion. L'identifiant est gardé dans `sessionStorage` : il disparaît à la fermeture de l'onglet. La comparaison se fait en temps constant.

## Déroulé d'une question

1. Le front envoie tout l'historique visible. Le serveur ne garde que le texte des tours utilisateur et assistant (24 tours au plus, 8 000 caractères par message). Il ne renvoie pas les appels d'outils des tours précédents : Claude les refait si besoin.
2. Le serveur appelle Claude en streaming avec les outils de `mcp/tools.ts`. Leurs noms, descriptions et schémas zod sont convertis en JSON Schema. Leurs arguments arrivent en flux (`eager_input_streaming`), et `runTool` les revalide avant toute requête.
3. À chaque appel d'outil, le serveur exécute la requête en lecture seule et émet `TOOL_CALL_START`, `TOOL_CALL_ARGS`, `TOOL_CALL_END` puis `TOOL_CALL_RESULT`. Tous les résultats d'un tour repartent dans un seul message. La boucle s'arrête à 10 tours de modèle.
4. Le texte de la réponse finale est transmis au fil de l'eau (`TEXT_MESSAGE_CONTENT`). Le flux se termine par `RUN_FINISHED`, ou `RUN_ERROR` avec un message lisible : refus, réponse trop longue, limite de débit, Claude indisponible.

Au plus 3 questions sont traitées en même temps ; au-delà, le serveur répond 429.

## Réglages du modèle

| Réglage | Valeur | Pourquoi |
|---|---|---|
| Modèle | `claude-opus-5-5` | Modèle par défaut du projet. |
| `output_config.effort` | `medium` | Questions courtes avec quelques appels d'outils. Écrit explicitement : sa valeur par défaut a changé entre versions. |
| `max_tokens` | 32 000 | Suffisant pour une réponse OpenUI, borne le coût d'une réponse. |
| Repli serveur | `fallbacks: "default"` (bêta `server-side-fallback-2026-07-01`) | Si Opus refuse une demande, l'API la rejoue sur le modèle de repli prévu pour ce motif. Un refus restant est signalé à l'utilisateur. |
| Cache de prompt | `cache_control` sur le prompt système | Le prompt système (consignes et bibliothèque OpenUI) pèse environ 14 000 jetons et ne change qu'avec la date du jour. Il est mis en cache. |

Le prompt système réunit trois parties : `INSTRUCTIONS` de `mcp/tools.ts`, communes avec le serveur MCP (dont la consigne de passer par `get_regime` pour le régime et de ne jamais en modifier un score), puis les règles du chat (`CHAT_RULES` dans `server/chat.ts` : citer série, période, date de publication et unité, recopier les avertissements, ne rien inventer), puis la grammaire OpenUI générée par `openuiChatLibrary.prompt()`. La date du jour est ajoutée dans un bloc séparé, après le point de cache.

## Front

- `frontend/assistant/Assistant.tsx` : formulaire de connexion, puis `<AgentInterface>` d'OpenUI, avec `fetchLLM`, `agUIAdapter` et `openAIMessageFormat`, et la bibliothèque de composants `openuiChatLibrary`. Si un appel renvoie 401, l'identifiant est oublié et le formulaire revient.
- `frontend/assistant/mount.tsx` : monte et démonte React dans `#content`.
- `frontend/regime.ts` : onglet **Regime**. Il lit `api/chat/regime` avec l'identifiant gardé par l'onglet Assistant (sinon, il invite à s'y connecter) et affiche les étiquettes, dimensions, vues par segment, règles, abstentions et avertissements, sans aucun calcul. Testé par `frontend/regime.test.ts`.
- `frontend/main.ts` charge ce module par `import()` à l'ouverture de `#assistant`. React et OpenUI (environ 770 ko compressés) ne pèsent donc pas sur les onglets Investment et Research.

OpenUI (`@openuidev/*`, licence MIT) fonctionne ici sans le service Thesys : aucune donnée ne part vers Thesys. Le script `postinstall` de `@openuidev/lang-core` envoie de la télémétrie. Il n'est pas autorisé dans `allowScripts`, donc npm ne le lance pas. Pour une installation sans ce garde-fou, exportez `OPENUI_TELEMETRY_DISABLED=1`.

`npm audit` signale des avis dans les dépendances d'OpenUI : `katex` (rendu des formules) et la copie de `zod` 3 embarquée par `@ag-ui/core`. Ces deux paquets tournent dans le navigateur, sur des réponses de notre propre serveur. À revoir lors d'une mise à jour d'OpenUI.

## Tests

`server/chat.test.ts` (lancé par `npm test`) simule Claude et la base : authentification, corps invalide, suite exacte des événements AG-UI pour une question avec appel d'outil, historique renvoyé à Claude, refus, nettoyage de l'historique, conversion des outils. Aucun appel réel n'est fait. Pour un essai réel, lancez `npm run chat` et posez une question courte : chaque question coûte des jetons Opus.

## Production

En production, le serveur de chat tourne dans Docker à côté de la base (service `chat` de `deploy/compose.prod.yml`). Il écoute sur `127.0.0.1:4179`, derrière Caddy, qui lui transmet `/api/chat*` et `/api/health` sans mise en tampon. Il se connecte avec le login lecture seule `macro_agent`. Voir [deployment.md](deployment.md).
