# Desk : dashboard personnalisable et live

L'onglet **Desk** (`#dashboard`, page d'accueil du site) est un dashboard en grille. Chaque personne y place des courbes tirées de la base, des valeurs clés, un fil des publications et des widgets agent, où Claude répond en OpenUI. Les widgets se déplacent et se redimensionnent à la souris. La disposition est gardée dans des **cookies de session**. Les nouvelles valeurs arrivent en **live** : le serveur relève la base toutes les 1,5 s.

```mermaid
flowchart LR
  subgraph Front["Front : frontend/dashboard/"]
    G["Grille<br/>react-grid-layout"] --> W["Widgets<br/>courbe, valeur, fil, agent"]
    G -- "layout" --> K[("Cookies de session<br/>madash.v1.*")]
  end
  W -- "GET series, observations" --> S["server/dashboard.ts"]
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

## Widgets

| Widget | Taille par défaut (colonnes × lignes) | Contenu |
|---|---|---|
| Courbe | 6 × 9 | Jusqu'à 4 séries, période de 1 mois à tout l'historique, valeurs ou variation depuis le début de la période, vue tableau. |
| Valeur | 3 × 5 | Dernière valeur d'une série, variation sur 1, 3 ou 12 mois, mini-courbe, date de publication et période de la valeur. |
| Fil | 4 × 9 | Dernières publications en base, par date de disponibilité. Se met à jour à chaque nouvelle valeur. |
| Agent | 6 × 11 | Une question à Claude, réponse rendue par OpenUI (cartes, tableaux, graphiques). |

La grille a 12 colonnes. Sous 760 px de large, les widgets s'empilent sur une colonne et ne se déplacent plus.

**Choisir une courbe.** Le sélecteur liste les séries du catalogue (`agent.series`). On cherche par code, identifiant, nom, unité ou zone (sans tenir compte des accents), et on filtre par zone et par régime. Chaque ligne montre l'unité, la fréquence, l'âge de la dernière valeur et une étiquette `proxy` quand la série est alimentée par un substitut. Une courbe accepte jusqu'à 4 séries.

**Unités.** Une courbe n'a jamais deux axes verticaux. Quand ses séries n'ont pas la même unité, elle affiche un panneau par unité, l'un sous l'autre, sur le même axe des dates. Les séries irrégulières, comme les taux directeurs, sont tracées en escalier.

**Lecture.** Le survol affiche un réticule et la valeur de chaque série à la date pointée. Au clavier : flèches, `Début`, `Fin`, `Échap`. Le bouton tableau remplace le graphique par les valeurs.

**Agent.** La question de départ est gardée dans le layout. Le fil de la conversation reste dans `sessionStorage`, par widget, et se limite aux 12 derniers messages. Le widget appelle la même API que l'onglet Assistant (`POST /api/chat`, flux AG-UI) et affiche les appels d'outils au fil de l'eau. Chaque question coûte des jetons Opus : le widget ne pose rien tant qu'on n'a pas validé.

## Disposition dans les cookies

Le layout (widgets, positions, réglages) est sérialisé en JSON, encodé en base64url, puis découpé en morceaux de 3 000 caractères : `madash.v1.0`, `madash.v1.1`… Le cookie `madash.v1.n` donne le nombre de morceaux, 8 au plus. Les cookies n'ont pas de date d'expiration : le navigateur les efface à sa fermeture. Ils ont `Path=/` et `SameSite=Lax`, plus `Secure` en HTTPS. Ils ne sont pas `HttpOnly`, puisque le front les écrit, et le serveur ne les lit pas.

À la lecture, le layout est revalidé (`sanitizeLayout`) : un cookie abîmé ou trafiqué redonne la disposition par défaut, et un widget invalide est écarté. Au plus 24 widgets. Le menu du compte propose **Reset layout**.

Le code est dans [frontend/dashboard/layout.ts](../frontend/dashboard/layout.ts), un module sans DOM.

## Live

Le serveur tient **un seul relevé partagé** ([createLiveHub](../server/dashboard.ts)). Toutes les 1,5 s, il lit, pour chaque série, le nombre de vintages disponibles et le dernier `vintage_id`, par une seule requête légère sur `obs.vintage`. Il compare avec le relevé précédent et diffuse un événement à tous les dashboards ouverts :

| Événement | Quand | Contenu |
|---|---|---|
| `versions` | à la connexion, puis quand une série change | version de chaque série, codes changés |
| `tick` | à chaque relevé sans changement | heure du relevé |
| `error` | base injoignable | message ; le relevé continue |

Le relevé ne tourne que tant qu'un dashboard au moins est ouvert, et un relevé lent ne s'empile pas sur le suivant. Le flux est limité à 50 connexions. Le front lit le flux avec `fetch`, car `EventSource` n'envoie pas d'en-têtes. Il se reconnecte seul, avec une attente qui passe de 1 à 15 s.

Quand une série change, seuls les widgets qui l'affichent rechargent leurs points. La date de publication de la valeur s'allume quelques secondes : c'est le « tampon de vintage ». L'en-tête du Desk indique l'état du flux, l'âge du dernier relevé et celui de la dernière publication reçue.

Les valeurs arrivent en base par l'ingestion (`npm run db:ingest`, toutes les 6 heures en production). Le live affiche une valeur **dès qu'elle est en base et disponible**, au sens point-in-time (`available_at <= now()`). Il ne rend pas les sources plus rapides.

## Points d'entrée

Sous `/api/chat/dashboard`, en `GET`, avec une session (voir [auth.md](auth.md)) :

| Chemin | Réponse |
|---|---|
| `/series` | `{ status, series }` : une ligne par série d'`agent.series`, avec `substitute` quand un avertissement signale un substitut. |
| `/observations?series=D-0397&range=1Y` | Valeurs connues aujourd'hui, par `agent.get_observations` : `points` (`[date, valeur]`, du plus ancien au plus récent, 5 000 au plus), `last` (période, valeur, disponibilité, vintage), `status`, `warnings`. `range` : `1M`, `3M`, `6M`, `1Y`, `2Y`, `5Y`, `10Y`, `MAX`. |
| `/live` | Flux SSE décrit plus haut (`retry: 2000`). |

Toutes les lectures passent par `db.readOnly`, sous le rôle `macro_agent_ro`. Les routes sont sous `/api/chat` pour profiter de la règle Caddy existante, qui transmet sans mise en tampon (`flush_interval -1`).

## Code

| Fichier | Rôle |
|---|---|
| [server/dashboard.ts](../server/dashboard.ts) | Catalogue, courbes, versions, relevé partagé, routes. |
| [frontend/dashboard/App.tsx](../frontend/dashboard/App.tsx) | En-tête (live, ajout, invitations, compte), grille, sauvegarde du layout. |
| [frontend/dashboard/widgets.tsx](../frontend/dashboard/widgets.tsx) | Widgets courbe, valeur, fil ; cadre commun et tampon de vintage. |
| [frontend/dashboard/AgentWidget.tsx](../frontend/dashboard/AgentWidget.tsx) | Widget agent (AG-UI + rendu OpenUI). Chargé à la demande. |
| [frontend/dashboard/LineChart.tsx](../frontend/dashboard/LineChart.tsx) | Graphique SVG (d3-scale, d3-shape), un panneau par unité, réticule, clavier. |
| [frontend/dashboard/SeriesPicker.tsx](../frontend/dashboard/SeriesPicker.tsx) | Sélecteur de séries. |
| [frontend/dashboard/api.ts](../frontend/dashboard/api.ts) | Session, catalogue, cache des courbes, flux live. |
| [frontend/dashboard/layout.ts](../frontend/dashboard/layout.ts), [format.ts](../frontend/dashboard/format.ts), [sse.ts](../frontend/dashboard/sse.ts) | Modules purs : layout et cookies, formats (unités, points de base, dates UTC), lecture SSE. |

Dépendances ajoutées : `react-grid-layout`, `d3-scale`, `d3-shape`, `lucide-react` (icônes), `@fontsource-variable/geist` et `@fontsource-variable/geist-mono` (polices servies avec le site, sans appel externe).

## Tests

- [server/dashboard.test.ts](../server/dashboard.test.ts) : plages de dates, mise en forme des observations, détection des séries changées, relevé partagé (un seul relevé, arrêt sans client, panne de base), routes protégées, flux SSE de bout en bout.
- [frontend/dashboard/layout.test.ts](../frontend/dashboard/layout.test.ts) : validation du layout, aller-retour par cookies, découpage en morceaux, cookies abîmés, placement des nouveaux widgets.
- [frontend/dashboard/format.test.ts](../frontend/dashboard/format.test.ts) : unités, décimales, variations en points de base, dates, et lecture d'un flux SSE coupé n'importe où.

`npm test` lance ces fichiers. La base et Claude y sont simulés.
