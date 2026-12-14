# Portefeuille : ISIN, aperçu et avis de l'agent

La vue **Portfolio** (`#portfolio`, `#portfolio?id=<identifiant>`) sert à saisir les ISIN auxquels on est exposé, à voir un aperçu de ce portefeuille face au régime macro du moteur, à demander l'avis de l'agent, et à enregistrer ses portefeuilles préférés sur son compte.

La base ne contient **aucune donnée sur les titres** (ni émetteur, ni échéance, ni prix). La vue et l'agent ne s'appuient que sur ce que l'ISIN dit (son préfixe pays), sur ce que l'utilisateur saisit (poids, libellé) et sur le moteur de régime ([engine.md](engine.md)). Rien n'est écrit dans la base.

## Saisie

Le champ « Add ISINs » accepte une ligne par position : l'ISIN, puis un poids et un libellé facultatifs. On peut coller depuis un tableur (tabulations), un CSV (`;`, `, `, `|`) ou taper avec des espaces ; ⌘↵ ajoute les lignes.

- L'ISIN est cherché n'importe où sur la ligne, en majuscules, sans espaces ni tirets. Il doit avoir la forme ISO 6166 (2 lettres, 9 caractères alphanumériques, 1 chiffre) et une **clé de contrôle juste** (Luhn sur les chiffres obtenus en remplaçant chaque lettre par 10 à 35). Une ligne fautive est signalée et reste dans le champ pour être corrigée.
- Le poids est le premier nombre de la ligne (`12,5`, `12.5 %`, `1 000 000`). Pourcentage ou montant, au choix : seules les proportions comptent. Avec des cellules séparées (tabulation, `;`…), un libellé comme « OAT 2030 » reste entier ; sur une ligne tapée avec des espaces seulement, son nombre serait pris pour le poids.
- Une première ligne contenant « ISIN » est un en-tête, ignorée. Un ISIN répété est fusionné (poids additionnés) ; ajouter un ISIN déjà présent remplace son poids. 200 lignes au plus.

Le poids et le libellé se modifient ensuite dans le tableau des lignes.

## Aperçu

- **Chiffres clés** : nombre de lignes, part des États-Unis, de la zone euro, des émissions internationales (`XS`, `EU`) et des autres pays. Sans aucun poids, les lignes ont des parts égales ; une ligne sans poids parmi des lignes pondérées compte pour 0, et l'aperçu le signale.
- **Lignes** : ISIN, libellé, pays et zone, poids saisi, part, quadrant du moteur pour la zone (US ou zone euro). Les préfixes `IE` et `LU` portent l'étiquette « fund? » : ce sont des domiciles de fonds courants, et l'exposition réelle peut être ailleurs.
- **Exposition aux vues du moteur** : pour les États-Unis et la zone euro, la part du portefeuille, le quadrant et les vues par segment calculées (échelle −4…+4, barre divergente du régime), lues sur `api/chat/regime` comme la vue Regime.

La zone est celle du **pays d'enregistrement** de l'ISIN, pas l'exposition économique du titre : l'aperçu le rappelle.

## Avis de l'agent

Le bouton **Generate advice** pose à l'agent une question préparée (`advicePrompt`, [frontend/portfolio/model.ts](../frontend/portfolio/model.ts)) : le tableau des lignes (ISIN, zone, part, libellé), puis la consigne d'appeler `get_regime`, de rattacher chaque ligne aux régions et segments du moteur quand c'est possible et de dire quand ce ne l'est pas, de ne rien inventer sur les titres, de garder les scores du moteur et de donner les arguments contraires. Le prompt système du chat ([server/chat.ts](../server/chat.ts)) porte la même règle pour toute question sur un portefeuille.

La réponse (OpenUI) s'affiche dans la vue, en direct ; on peut poser des questions de suivi en dessous. Elle est enregistrée comme tout fil de l'agent, avec l'origine `portfolio` ([chatbot.md](chatbot.md#fils-de-conversation)) : on la retrouve dans l'historique du volet agent et de l'Assistant. Le portefeuille garde l'identifiant de ce fil et la **signature** de ses lignes au moment de l'avis : si les lignes changent ensuite, la vue indique « Positions changed since this advice ». **Regenerate** ouvre un nouveau fil plutôt que de mélanger deux avis.

« Ask Claude », dans l'en-tête, pose la même question dans le volet agent de droite. Le volet reçoit aussi le portefeuille ouvert comme contexte d'écran (nom, nombre de lignes, zones, premiers ISIN).

L'avis est une lecture du moteur macro, pas un conseil en investissement personnalisé ; la vue et la consigne le disent.

## Portefeuilles enregistrés

« Save to account » enregistre le portefeuille sur le compte ; l'adresse devient `#portfolio?id=…`. L'étoile marque un **favori** : les favoris viennent en tête de la liste « Saved portfolios », puis les plus récemment modifiés. Sur un portefeuille enregistré, l'étoile et le fil d'avis s'enregistrent aussitôt ; le nom et les lignes attendent « Save ». Changer de portefeuille avec des modifications non enregistrées demande confirmation.

Stockage ([server/portfolios.ts](../server/portfolios.ts)) : un fichier JSON par compte, `<PORTFOLIOS_DIR>/<identifiant>.json`. `PORTFOLIOS_DIR` vaut par défaut le dossier `portfolios/` à côté de `ACCOUNTS_FILE` (`data/local/portfolios/` en local, ignoré par git ; le volume `accounts` en production). Écriture atomique, droits 0600, mêmes règles que les fils de conversation. Le serveur revérifie chaque ISIN (même module, [frontend/portfolio/isin.ts](../frontend/portfolio/isin.ts)) et refuse un ISIN en double. Limites : 50 portefeuilles par compte, 200 lignes, nom et libellés de 80 caractères.

Un portefeuille : `{ id, name, favorite, positions: [{ isin, weight, label }], adviceThreadId, adviceSignature, createdAt, updatedAt }`.

## Points d'entrée

Tous exigent la session ; les écritures exigent la même origine (comme le reste de `/api/chat`).

| Route | Rôle |
|---|---|
| `GET /api/chat/portfolios` | Résumés du compte (nombre de lignes, six premiers ISIN), favoris d'abord. |
| `POST /api/chat/portfolios` | Enregistre `{ id?, name, favorite?, positions, adviceThreadId?, adviceSignature? }`. Avec un `id` déjà présent pour ce compte, le remplace. 400 si un ISIN est invalide (le message donne le chemin, par exemple `positions.2.isin`), 409 au-delà de 50 portefeuilles. |
| `GET /api/chat/portfolios/<id>` | Portefeuille complet. 404 s'il n'est pas celui du compte. |
| `PATCH /api/chat/portfolios/<id>` | Modifie les champs donnés (nom, favori, lignes, fil d'avis). |
| `DELETE /api/chat/portfolios/<id>` | Supprime le portefeuille (pas le fil d'avis, qui reste dans l'historique). |

## Code

| Fichier | Rôle |
|---|---|
| [frontend/portfolio/isin.ts](../frontend/portfolio/isin.ts) | Forme et clé de contrôle des ISIN, zone du préfixe. Partagé par le front et le serveur. |
| [frontend/portfolio/model.ts](../frontend/portfolio/model.ts) | Lecture de la saisie, fusion, parts, répartition par zone, signature, question à l'agent, contexte d'écran, adresse. Module pur. |
| [frontend/portfolio/api.ts](../frontend/portfolio/api.ts) | Appels à `api/chat/portfolios` et liste du compte (zustand). |
| [frontend/portfolio/PortfolioView.tsx](../frontend/portfolio/PortfolioView.tsx) | La vue : en-tête, saisie, portefeuilles enregistrés, aperçu. |
| [frontend/portfolio/PortfolioAdvice.tsx](../frontend/portfolio/PortfolioAdvice.tsx) | Avis de l'agent, chargé à la demande (OpenUI). Réutilise la conversation du volet agent ([frontend/agent/Conversation.tsx](../frontend/agent/Conversation.tsx)). |
| [server/portfolios.ts](../server/portfolios.ts) | Stockage par compte, validation, routes. |

## Tests

- [frontend/portfolio/model.test.ts](../frontend/portfolio/model.test.ts) : clé de contrôle sur des ISIN connus et fautifs, zones, lecture d'une saisie (séparateurs, en-tête, doublons, lignes fautives, limite), fusion, parts, signature, question à l'agent, adresse, tri des favoris.
- [server/portfolios.test.ts](../server/portfolios.test.ts) : validation (ISIN normalisés et vérifiés, doublons), stockage (remplacement, favoris, droits 0600, limite de 50), routes (session, 400, 404, 405) et isolement de deux comptes.
- [server/chat.test.ts](../server/chat.test.ts) : un avis est enregistré dans un fil d'origine `portfolio`, et le prompt système porte la règle des portefeuilles.
