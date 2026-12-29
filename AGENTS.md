# Consignes de travail

Ces règles s'appliquent à toute personne et à tout agent (Claude Code, Codex…) qui modifie ce dépôt. `CLAUDE.md` renvoie ici : c'est la seule source des consignes.

Lisez le [README](README.md) et la [documentation](docs/README.md) avant de proposer un changement. Ouvrez les issues et les pull requests dans le fork de l'équipe, avec son nom GitHub explicite.

## Périmètre

- Ce dépôt contient le code, les skills et les réglages de l'agent. Il indique aussi quelle version du catalogue (anciennement « data table ») est la bonne. Le fichier lui-même est sur le drive privé de l'équipe : voir [data/README.md](data/README.md).
- La recherche, la bibliographie et la relecture des brouillons se font en dehors de ce dépôt. Un contenu collé depuis cet autre projet est un texte approuvé : intégrez-le sans le réécrire et signalez tout conflit avec l'existant.
- Le cadre macro est rédigé en dehors de ce dépôt. Ne remplacez jamais une version par l'autre : montrez les différences et demandez.

## Démarrage

- Application : `npm ci`, puis `npm run dev`.
- Base de données : `npm run db:up`, `npm run db:install`, puis `npm run db:setup` (voir [docs/database/README.md](docs/database/README.md)).
- Serveur MCP pour les agents : voir [docs/agents.md](docs/agents.md).
- Desk et Assistant : `npm run chat`, puis un compte avec `npm run auth -- invite`. Voir [docs/dashboard.md](docs/dashboard.md), [docs/chatbot.md](docs/chatbot.md) et [docs/auth.md](docs/auth.md).

## Tests : obligatoires, avant tout commit et tout déploiement

Aucun changement n'est terminé sans test.

1. **Chaque changement apporte ou adapte ses tests, dans le même commit.**
   - Calcul, parseur ou règle de correspondance : test unitaire dans `test/` (Python, `unittest`) ou `mcp/*.test.ts` (`node:test`).
   - Schéma, fonction SQL, vue, droit d'accès : test d'intégration dans `test/test_db_integration.py`. Les tests créent leurs propres données dans une transaction annulée. Ils ne dépendent jamais du classeur confidentiel, puisque la CI ne l'a pas.
   - Outil ou garde-fou du serveur MCP : test dans `mcp/*.test.ts`, et contrôle de bout en bout dans `mcp/smoke.ts`.
   - Serveur du site (`server/` : chat, comptes, API du Desk) : test dans `server/*.test.ts`, avec Claude et la base simulés. Les tests ne font jamais d'appel réel payant, et les comptes de test vivent dans un fichier temporaire (`server/testing.ts`).
   - Logique du Desk sans DOM (`frontend/dashboard/layout.ts`, `format.ts`, `sse.ts`) : test dans `frontend/dashboard/*.test.ts`.
   - Fichiers de production (`deploy/`) : garde-fous dans `test/test_deploy.py`. Répétez `deploy/server-update.sh` en local avant de changer la pile (voir [docs/deployment.md](docs/deployment.md)).
   - Correction de bug : d'abord un test qui échoue et reproduit le bug, ensuite la correction.
   - Tout calcul qui influence une réponse (valeur, surprise, révision, probabilité) a un test.
2. **Avant chaque commit**, lancez et faites passer :
   ```sh
   npm test            # tests unitaires Python et Node
   npm run build       # typage TypeScript et build
   ```
   Si le changement touche `db/`, `mcp/`, `server/` ou `test/test_db_integration.py`, lancez aussi, base démarrée :
   ```sh
   npm run db:test     # intégration PostgreSQL
   npm run db:verify   # aller-retour cellule par cellule avec le classeur (si chargé)
   npm run mcp:smoke   # serveur MCP de bout en bout (si la base est chargée)
   ```
   Recopiez les résultats dans la section « Résultats des tests » de la pull request.
3. **Avant chaque déploiement**, la CI rejoue tout. Le seul workflow de déploiement, `deploy-server.yml` (« Déployer sur macroadvisor.centrale.andrieu.pro »), appelle `.github/workflows/tests.yml`, et son job `deploy` dépend du job `tests` (`needs: tests`). Il n'y a pas de déploiement sur GitHub Pages. Ce workflow lance `npm test` et `npm run build`, puis, sur une base PostgreSQL vierge, les migrations (deux fois, pour vérifier qu'elles sont idempotentes), les tests d'intégration et le contrôle de fraîcheur de `docs/database/schema.md`.
   - Ne déployez jamais à la main et ne contournez pas la CI. On ne déploie que depuis `main`, après fusion d'une PR dont la vérification est verte.
   - Ne supprimez pas `needs: tests`, ne désactivez pas un test et ne marquez pas un test « skip » pour faire passer un déploiement. Si un test est faux, corrigez-le dans la même PR et expliquez pourquoi.
   - Tout nouveau workflow de déploiement appelle aussi `tests.yml` et en dépend.
4. Un test ignoré en local, par exemple faute de base, n'est pas un test réussi. Dites-le explicitement dans la PR.

## Documentation : toujours à jour, dans le même commit

Un changement sans documentation n'est pas terminé. Mettez à jour les documents concernés dans le commit qui change le code :

| Vous modifiez… | Mettez à jour… |
|---|---|
| le schéma (nouvelle migration) | `COMMENT ON` sur **chaque** table, colonne, vue et fonction ajoutée (le test `test_every_column_is_documented` échoue sinon), puis `npm run db:docs` pour régénérer [docs/database/schema.md](docs/database/schema.md) (la CI échoue s'il est périmé), puis [docs/database/architecture.md](docs/database/architecture.md) si la structure change |
| le chargement du classeur ou de la note (`db/load.py`, `db/mappings.py`) | [docs/database/loading.md](docs/database/loading.md) (correspondance feuille → table, règles de conversion) |
| les règles point-in-time | [docs/database/point-in-time.md](docs/database/point-in-time.md) |
| l'ingestion (`db/ingest/`), une route, une source, une clé d'API | [docs/database/ingestion.md](docs/database/ingestion.md) et `.env.example` |
| le serveur MCP, les fonctions `agent.*`, les droits du rôle agent | [docs/agents.md](docs/agents.md) |
| le moteur de régime (`engine/`, `engine/rules.toml`, `frontend/regime/`), une entrée publique, un seuil, le back-test (`engine/backtest.py`, `frontend/backtest/`) | [docs/engine.md](docs/engine.md) ; tout changement de règle passe `python -m engine check` et `test/test_engine.py` |
| le chat (`server/chat.ts`, `frontend/assistant/`), le modèle, le prompt système, le volet agent et les fils de conversation (`frontend/agent/`, `server/threads.ts`) | [docs/chatbot.md](docs/chatbot.md) |
| la vue Portfolio (`frontend/portfolio/`), le stockage des portefeuilles (`server/portfolios.ts`), la validation des ISIN | [docs/portfolio.md](docs/portfolio.md) |
| les comptes, les invitations, la session (`server/auth.ts`, `server/auth-cli.ts`, `frontend/app/Auth.tsx`) | [docs/auth.md](docs/auth.md) |
| le Desk (`server/dashboard.ts`, `frontend/dashboard/`), ses widgets, le flux live | [docs/dashboard.md](docs/dashboard.md) |
| les couleurs, polices ou composants visuels | [docs/design.md](docs/design.md) |
| le déploiement (`deploy/`, `deploy-server.yml`), un service Docker, un secret | [docs/deployment.md](docs/deployment.md) et la section Déploiement du [README](README.md) |
| une commande, un script npm, une variable d'environnement | [README.md](README.md) et `.env.example` |
| ces consignes de travail | ce fichier |

Règles d'écriture :

- La documentation est en français et décrit la structure et le fonctionnement. Elle ne recopie jamais de données du fournisseur ou du classeur (valeurs, chemins de fichiers internes, noms de personnes).
- Chaque fonction, module ou script a une docstring ou un commentaire d'en-tête qui dit à quoi il sert.
- Ne modifiez jamais une migration déjà appliquée (`db/migrations/*.sql`) : ajoutez-en une nouvelle, numérotée. Le contrôle de somme de `python -m db migrate` refuse une migration modifiée.
- La section « Documentation mise à jour » de la PR liste les documents modifiés, ou explique pourquoi aucun ne l'est.

## Récupération des données : au plus simple

- Allez droit au but : une source et une route par série, avec le moins de code possible.
- Réutilisez d'abord une route existante (`db/ingest/routes.py`). Pour les séries américaines qu'elle couvre, prenez FRED ; prenez ALFRED, son archive, quand il faut les versions passées et leurs dates de publication.
- N'ajoutez une autre source que si la route existante ne fournit pas la donnée. Expliquez pourquoi et demandez l'accord de l'équipe avant.

## Chiffres révisés : une variation se lit dans une seule publication

- Une variation se calcule entre deux niveaux issus de la **même publication**, jamais entre un chiffre nouveau et l'ancienne version du mois précédent. Utilisez `get_change` ou `obs.change`.
- Une valeur stockée n'est jamais modifiée ni effacée. Une révision du producteur est une nouvelle publication ; une erreur de chargement est une réparation.
- Si une publication n'est pas vérifiée, la base refuse la lecture : on s'abstient et on donne la raison. Si la dernière collecte a échoué, la réponse le signale : on le dit, car une publication récente peut manquer.
- Règles complètes : [docs/vintages-et-revisions.md](docs/vintages-et-revisions.md).

## Données et secrets

- Gardez les données du fournisseur et les secrets hors du dossier public. Les sources (classeur, note) restent dans `data/local/` (ignoré par git). Ne commitez jamais `.env`, ni le fichier des comptes (`data/local/accounts.json`).
- Le rôle agent (`macro_agent`) est en lecture seule. N'élargissez pas ses droits sans test qui le couvre.
- Indiquez les unités et la provenance (série, millésime, date de disponibilité) dans les résultats.

## Commits et revue

- Commits réguliers et ciblés, messages en français (`feat(db): …`, `fix(mcp): …`, `docs: …`, `test: …`).
- Demandez à l'équipe de relire le diff avant de préparer un commit. Le push et la pull request sont des demandes distinctes.
