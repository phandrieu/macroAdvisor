# Desk : dashboard personnalisable et live

Le **Desk** (`#dashboard`, page d'accueil du site) est un dashboard en grille. Chaque personne y place des courbes tirées de la base, des valeurs clés, un fil des publications, le régime macro du moteur et des widgets agent, où Claude répond en OpenUI. Les widgets se déplacent et se redimensionnent à la souris. La disposition est gardée dans des **cookies de session**. Les nouvelles valeurs arrivent en **live** : le serveur relève la base toutes les 1,5 s.

Le site a cinq vues : le Desk, le **régime macro** (`#regime`, voir [engine.md](engine.md#dans-le-site)), le **back-test** du moteur (`#backtest`, voir [engine.md](engine.md#back-test)), le **portefeuille** (`#portfolio`, voir [portfolio.md](portfolio.md)) et l'[Assistant](chatbot.md). Elles partagent une coque ([frontend/app/](../frontend/app/)) :

- un **rail d'icônes** à gauche : Desk, Regime, Back-test, Portfolio, Assistant, volet agent (⌘J), recherche ⌘K, invitations, compte (réinitialiser la disposition, se déconnecter). Sous 760 px, le rail devient une barre en haut, sans le bouton d'invitation (resté dans la palette) ;
- un **bandeau live** en haut : état du flux, heure UTC, puis toutes les séries de la base qui défilent avec leur dernière valeur et la variation depuis la valeur précédente ;
- le **volet agent** à droite, sur toutes les vues sauf l'Assistant : conversations avec Claude, enregistrées sur le compte (voir [chatbot.md](chatbot.md#volet-agent)). ⌘J (Ctrl+J) l'ouvre ou le ferme ;
- la **palette ⌘K** (Ctrl+K hors Mac), décrite plus bas.

```mermaid
flowchart LR
  subgraph Front["Front : frontend/app/ + frontend/dashboard/"]
    P["Palette ⌘K, rail,<br/>bandeau live"] -- "ajoute" --> G
    G["Grille<br/>react-grid-layout"] --> W["Widgets<br/>courbe, valeur, fil, régime, agent"]
    G -- "layout" --> K[("Cookies de session<br/>madash.v1.*")]
  end
  W -- "GET series, observations" --> S["server/dashboard.ts"]
  W -- "GET /api/chat/regime, /backtest" --> C
  W -- "POST /api/chat (AG-UI)" --> C["server/chat.ts"]
  S -- "SSE live : versions, tick" --> W
  S -- "lecture seule<br/>macro_agent_ro" --> DB[("PostgreSQL")]
  H["Relevé partagé<br/>toutes les 1,5 s"] --> S
  DB --> H
```

Le Desk demande un compte : voir [auth.md](auth.md). Son identité visuelle est décrite dans [design.md](design.md).

## Lancer en local

```sh
npm run db:up && npm run chat    # base, puis serveur du chat et du dashboard (port 4179)
npm run dev                      # front ; Vite transmet /api/chat* au port 4179
npm run auth -- invite           # premier compte : ouvrez le lien affiché
```

Sans `npm run chat`, la page de connexion indique que le serveur ne répond pas.

## Taux souverains

En haut du Desk, la section fixe **Sovereign yields** montre les taux de référence des États-Unis, de l'Allemagne, de la France, de l'Espagne et de l'Italie à 2, 5, 7, 10 et 30 ans. Elle lit `GET /api/chat/dashboard/yields`. Les données et leur collecte sont décrites dans [database/ingestion.md](database/ingestion.md#taux-souverains-du-desk).

- **Une courbe, un seul jour.** Les cinq points d'un pays viennent de la même clôture, dont la date est affichée. Sur les 14 derniers jours, le serveur retient le jour qui a le plus de maturités, puis le plus récent.
- **Interpolation linéaire.** Pour une autre maturité, la colonne « calc. » lit une ligne droite entre les deux maturités voisines. Par exemple, avec 3 % à 7 ans et 3,30 % à 10 ans, le taux calculé à 8 ans est 3,10 %. Ce n'est pas un prix de marché. Rien n'est calculé hors des maturités observées, et rien n'est enregistré.
- **Valeur absente.** Elle reste vide. Sans aucune donnée, la section le dit.
- **Couleurs.** Seule la courbe du pays choisi est en couleur, car un graphique n'a jamais plus de quatre couleurs de séries ([design.md](design.md)).

La section décrit la courbe. Elle ne donne ni signal ni vue de marché. Le calcul est dans [frontend/dashboard/yields.ts](../frontend/dashboard/yields.ts), un module sans DOM.

## Widgets

| Widget | Taille par défaut (colonnes × lignes) | Contenu |
|---|---|---|
| Courbe | 6 × 9 | Jusqu'à 4 séries, période de 1 mois à tout l'historique, valeurs ou variation depuis le début de la période, vue tableau. |
| Valeur | 3 × 5 | Dernière valeur d'une série, variation sur 1, 3 ou 12 mois, mini-courbe, date de publication et période de la valeur. |
| Fil | 4 × 9 | Dernières publications en base, par date de disponibilité. Se met à jour à chaque nouvelle valeur. |
| Régime macro | 4 × 11 | Quadrant de chaque zone (croissance et inflation, avec leur momentum) et vue de −4 à +4 par segment obligataire, du dernier calcul du moteur. Lien vers la vue Regime, bouton « Ask Claude ». |
| Agent | 6 × 11 | Une question à Claude, réponse rendue par OpenUI (cartes, tableaux, graphiques). |

La grille a 12 colonnes et des rangées de 36 px. Les widgets se touchent : un filet d'un pixel les sépare. La barre de titre de chaque widget sert de poignée ; ses actions apparaissent au survol ou au focus. Sous 760 px de large, les widgets s'empilent sur une colonne et ne se déplacent plus.

**Ajouter.** Le bouton **Add** de l'en-tête propose les cinq types. Une courbe ou une valeur passe d'abord par le sélecteur de séries. Le nouveau widget se place dans la première place libre, puis la page défile jusqu'à lui et lui donne le focus.

**Choisir une courbe.** Le sélecteur liste les séries du catalogue (`agent.series`). On cherche par code, identifiant, nom, unité ou zone (sans tenir compte des accents), et on filtre par zone et par régime. Chaque ligne montre l'unité, la fréquence, l'âge de la dernière valeur et une étiquette `proxy` quand la série est alimentée par un substitut. Une courbe accepte jusqu'à 4 séries.

**Unités.** Une courbe n'a jamais deux axes verticaux. Quand ses séries n'ont pas la même unité, elle affiche un panneau par unité, l'un sous l'autre, sur le même axe des dates. Les séries irrégulières, comme les taux directeurs, sont tracées en escalier.

**Lecture.** Le survol affiche un réticule et la valeur de chaque série à la date pointée. Au clavier : flèches, `Début`, `Fin`, `Échap`. Le bouton tableau remplace le graphique par les valeurs.

**Agent.** Le layout garde la question de départ et l'identifiant du fil. La conversation est un fil du compte (voir [chatbot.md](chatbot.md#fils-de-conversation)) : elle survit à la fermeture du navigateur et apparaît dans l'historique du volet agent. Le widget de la disposition par défaut écrit dans le fil `desk-a1` ; un widget ajouté, ou « New conversation », ouvre un fil neuf. Le widget appelle la même API que la vue Assistant (`POST /api/chat`, flux AG-UI) et affiche les appels d'outils au fil de l'eau. Un widget vide propose trois questions de départ. Chaque question coûte des jetons Opus : le widget ne pose rien tant qu'on n'a pas validé.

**Contexte d'écran.** Le Desk décrit ses widgets au volet agent en une ligne (« 6 widgets: chart … ; key figure … »), que le volet peut joindre à une question.

## Palette ⌘K

`⌘K` (ou `Ctrl+K`), le champ de recherche de l'en-tête ou l'icône loupe du rail ouvrent la palette, depuis n'importe quelle vue. La saisie cherche, sans tenir compte des accents, dans trois groupes :

| Groupe | Contenu | Entrée |
|---|---|---|
| Commands | Aller au Desk, au régime, au back-test ou à l'Assistant, ouvrir ou fermer le volet agent, demander à Claude d'expliquer le régime ou de juger le back-test, ajouter une courbe, une valeur, le fil, le régime ou un agent, inviter, réinitialiser la disposition, se déconnecter. | Lance la commande. |
| Series | Séries dont le code, l'identifiant, le nom, l'unité ou la zone contiennent tous les mots tapés. | `Entrée` ajoute une courbe de la série, `Maj+Entrée` une valeur clé. |
| Ask the agent | Dès deux caractères, la saisie telle quelle. | Ouvre le volet agent sur un nouveau fil et pose la question. |

Sur la vue Assistant, qui a sa propre saisie, les commandes du volet agent et la question libre sont masquées.

Les flèches déplacent la sélection, `Échap` ferme. Le champ reste focalisé : la liste suit le modèle combobox + listbox de l'ARIA. Si le Desk est plein (24 widgets), la palette le dit et reste ouverte. La recherche est dans [frontend/app/palette.ts](../frontend/app/palette.ts), un module pur.

## Bandeau live

Le bandeau montre toutes les séries du catalogue : d'abord les séries de marché (intraday, quotidiennes), puis les taux directeurs et les publications, par code. Chaque élément porte la zone, un libellé court tiré de l'identifiant (`US-UST-PAR10Y` devient `PAR10Y`), la dernière valeur et la variation depuis la valeur précédente, avec une flèche en plus de la couleur. Les valeurs viennent de la même plage `1Y` que les courbes, donc souvent du même cache. Une valeur qui arrive en direct s'allume.

Le bandeau défile en boucle. Il s'arrête au survol, au focus clavier ou avec le bouton pause. Si l'utilisateur réduit les animations dans son système, le bandeau ne bouge pas et se fait défiler à la main.

## Disposition dans les cookies

Le layout (widgets, positions, réglages) est sérialisé en JSON, encodé en base64url, puis découpé en morceaux de 3 000 caractères : `madash.v1.0`, `madash.v1.1`… Le cookie `madash.v1.n` donne le nombre de morceaux, 8 au plus. Les cookies n'ont pas de date d'expiration : le navigateur les efface à sa fermeture. Ils ont `Path=/` et `SameSite=Lax`, plus `Secure` en HTTPS. Ils ne sont pas `HttpOnly`, puisque le front les écrit, et le serveur ne les lit pas.

À la lecture, le layout est revalidé (`sanitizeLayout`) : un cookie abîmé ou trafiqué redonne la disposition par défaut, et un widget invalide est écarté. Au plus 24 widgets. Le menu du compte, en bas du rail, et la palette proposent **Reset the layout**.

Le code est dans [frontend/dashboard/layout.ts](../frontend/dashboard/layout.ts), un module sans DOM.

## Live

Le serveur tient **un seul relevé partagé** ([createLiveHub](../server/dashboard.ts)). Toutes les 1,5 s, il lit, pour chaque série, le nombre de vintages disponibles et le dernier `vintage_id`, par une seule requête légère sur la vue `agent.series_version` (une série dont la lecture est refusée en disparaît, et le graphique affiche « Values withheld »). Il lit aussi le nombre de calculs du moteur et le dernier `run_id` d'`engine.regime_run`, sous la clé `regime`, et le dernier back-test d'`engine.backtest_run`, sous la clé `backtest` (chacune absente si la base n'a pas la table ou aucune ligne). Il compare avec le relevé précédent et diffuse un événement à tous les dashboards ouverts :

| Événement | Quand | Contenu |
|---|---|---|
| `versions` | à la connexion, puis quand une série change | version de chaque série, codes changés |
| `tick` | à chaque relevé sans changement | heure du relevé |
| `error` | base injoignable | message ; le relevé continue |

Le relevé ne tourne que tant qu'un dashboard au moins est ouvert, et un relevé lent ne s'empile pas sur le suivant. Le flux est limité à 50 connexions. Le front lit le flux avec `fetch`, car `EventSource` n'envoie pas d'en-têtes. Il se reconnecte seul, avec une attente qui passe de 1 à 15 s.

Quand une série change, seuls les widgets qui l'affichent rechargent leurs points. Quand la clé `regime` change, le widget du régime et la vue Regime relisent le dernier calcul et leur tampon « Computed » s'allume ; quand la clé `backtest` change, l'onglet Back-test relit le back-test. La date de publication de la valeur s'allume quelques secondes : c'est le « tampon de vintage ». Le bandeau indique l'état du flux (`Live`, `Reconnecting`, `Offline`) et, au survol de l'heure, l'âge du dernier relevé. L'en-tête du Desk donne le vintage le plus récent de la base.

Les valeurs arrivent en base par l'ingestion (`npm run db:ingest`, toutes les 6 heures en production). Le live affiche une valeur **dès qu'elle est en base et disponible**, au sens point-in-time (`available_at <= now()`). Il ne rend pas les sources plus rapides.

## Points d'entrée

Sous `/api/chat/dashboard`, en `GET`, avec une session (voir [auth.md](auth.md)) :

| Chemin | Réponse |
|---|---|
| `/series` | `{ status, series }` : une ligne par série d'`agent.series`, avec `substitute` quand un avertissement signale un substitut. |
| `/observations?series=D-1015&range=1Y` (`US-UST-PAR10Y`) | Valeurs connues aujourd'hui, par `agent.get_observations` : `points` (`[date, valeur]`, du plus ancien au plus récent, 5 000 au plus), `last` (période, valeur, disponibilité, vintage), `status`, `warnings`. `range` : `1M`, `3M`, `6M`, `1Y`, `2Y`, `5Y`, `10Y`, `MAX`. |
| `/live` | Flux SSE décrit plus haut (`retry: 2000`). |

Toutes les lectures passent par `db.readOnly`, sous le rôle `macro_agent_ro`. Les routes sont sous `/api/chat` pour profiter de la règle Caddy existante, qui transmet sans mise en tampon (`flush_interval -1`).

## Code

| Fichier | Rôle |
|---|---|
| [server/dashboard.ts](../server/dashboard.ts) | Catalogue, courbes, versions, relevé partagé, routes. |
| [frontend/app/App.tsx](../frontend/app/App.tsx) | Connexion, coque (rail, bandeau, vue, volet agent), routes `#dashboard`, `#regime`, `#backtest`, `#portfolio` et `#assistant`, raccourcis ⌘K et ⌘J, catalogue et flux live ouverts une fois. |
| [frontend/app/Rail.tsx](../frontend/app/Rail.tsx), [Ticker.tsx](../frontend/app/Ticker.tsx), [CommandPalette.tsx](../frontend/app/CommandPalette.tsx) | Rail d'icônes et menu du compte ; bandeau live ; palette ⌘K. |
| [frontend/app/Auth.tsx](../frontend/app/Auth.tsx), [InviteDialog.tsx](../frontend/app/InviteDialog.tsx) | Connexion, création de compte par lien, invitations (voir [auth.md](auth.md)). |
| [frontend/dashboard/Desk.tsx](../frontend/dashboard/Desk.tsx) | En-tête du Desk (recherche, ajout), grille, pile mobile. |
| [frontend/dashboard/store.ts](../frontend/dashboard/store.ts) | État du Desk (widgets, sauvegarde différée dans les cookies, fil neuf pour un widget agent ajouté) et fenêtres ouvertes. |
| [frontend/dashboard/widgets.tsx](../frontend/dashboard/widgets.tsx) | Widgets courbe, valeur, fil ; cadre commun, pastille de variation et tampon de vintage. |
| [frontend/regime/RegimeCard.tsx](../frontend/regime/RegimeCard.tsx) | Widget du régime macro (voir [engine.md](engine.md#dans-le-site)). |
| [frontend/backtest/](../frontend/backtest/) | Onglet Back-test : vue, graphiques SVG, lecture de l'API, modèle pur (voir [engine.md](engine.md#back-test)). |
| [frontend/portfolio/](../frontend/portfolio/) | Vue Portfolio : saisie d'ISIN, aperçu, avis de l'agent, portefeuilles du compte (voir [portfolio.md](portfolio.md)). |
| [frontend/agent/](../frontend/agent/) | Volet agent, conversation partagée avec le widget agent, fils du compte, contexte d'écran (voir [chatbot.md](chatbot.md#volet-agent)). |
| [frontend/dashboard/AgentWidget.tsx](../frontend/dashboard/AgentWidget.tsx), [openuiTheme.ts](../frontend/dashboard/openuiTheme.ts) | Widget agent (conversation de `frontend/agent/`), chargé à la demande ; thème OpenUI partagé avec l'Assistant et le volet. |
| [frontend/dashboard/LineChart.tsx](../frontend/dashboard/LineChart.tsx) | Graphique SVG (d3-scale, d3-shape), un panneau par unité, réticule, clavier. |
| [frontend/dashboard/SeriesPicker.tsx](../frontend/dashboard/SeriesPicker.tsx) | Sélecteur de séries. |
| [frontend/dashboard/api.ts](../frontend/dashboard/api.ts) | Session, catalogue, cache des courbes, flux live. |
| [frontend/dashboard/layout.ts](../frontend/dashboard/layout.ts), [format.ts](../frontend/dashboard/format.ts), [sse.ts](../frontend/dashboard/sse.ts), [frontend/app/palette.ts](../frontend/app/palette.ts), [route.ts](../frontend/app/route.ts) | Modules purs : layout et cookies, formats (unités, points de base, dates UTC, libellés du bandeau), lecture SSE, recherche de la palette, routes. |

Dépendances ajoutées : `react-grid-layout`, `d3-scale`, `d3-shape`, `lucide-react` (icônes), `@fontsource-variable/geist` et `@fontsource-variable/geist-mono` (polices servies avec le site, sans appel externe).

## Tests

- [server/dashboard.test.ts](../server/dashboard.test.ts) : plages de dates, mise en forme des observations, détection des séries changées, relevé partagé (un seul relevé, arrêt sans client, panne de base), versions du régime et du back-test (avec ou sans table, avec ou sans ligne), routes protégées, flux SSE de bout en bout.
- [frontend/dashboard/layout.test.ts](../frontend/dashboard/layout.test.ts) : validation du layout, aller-retour par cookies, découpage en morceaux, cookies abîmés, création et placement des nouveaux widgets, widget du régime, fil du widget agent, résumé du Desk pour le contexte d'écran.
- [frontend/dashboard/format.test.ts](../frontend/dashboard/format.test.ts) : unités, décimales, variations en points de base, dates, libellés, ordre et variations du bandeau, codes de zone, et lecture d'un flux SSE coupé n'importe où.
- [frontend/app/palette.test.ts](../frontend/app/palette.test.ts) : recherche sans accents, tous les mots requis, ordre des groupes, question libre (absente sur l'Assistant), sélection qui boucle.
- [frontend/app/route.test.ts](../frontend/app/route.test.ts) : `#assistant`, `#regime` (avec ou sans date), `#backtest` (avec ou sans paramètres), `#portfolio` (avec ou sans identifiant) et le Desk ; les anciennes adresses (`#investment`, `#research`) mènent au Desk.
- [frontend/regime/model.test.ts](../frontend/regime/model.test.ts), [frontend/backtest/model.test.ts](../frontend/backtest/model.test.ts) : voir [engine.md](engine.md#tests).
- [frontend/agent/model.test.ts](../frontend/agent/model.test.ts) : voir [chatbot.md](chatbot.md#tests).
- [frontend/portfolio/model.test.ts](../frontend/portfolio/model.test.ts) : voir [portfolio.md](portfolio.md#tests).

`npm test` lance ces fichiers. La base et Claude y sont simulés.
