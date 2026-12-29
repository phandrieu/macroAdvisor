# Moteur de régime macro

Le moteur répond à trois questions pour les États-Unis et la zone euro, à une date de décision `as_of` :

1. **Quel est le régime macro ?** Un quadrant croissance × inflation, complété par l'état de la politique monétaire, de la crédibilité budgétaire et de la liquidité.
2. **Pourquoi ?** Les signaux qui fondent chaque état, avec leur valeur, leur unité, leur source et leur date de disponibilité.
3. **Qu'est-ce que cela implique pour l'investissement ?** Une vue de −4 à +4 par segment obligataire (échelle d'Amundi), avec les règles qui l'ont produite.

Le calcul est **déterministe** : tout le raisonnement est écrit dans [`engine/rules.toml`](../engine/rules.toml), et le code de [`engine/`](../engine/) ne fait que l'appliquer. Claude n'intervient qu'en aval : le volet agent, l'Assistant, les widgets agent du Desk et les agents MCP lisent le résultat par les outils `get_regime` et `get_backtest`, l'expliquent et donnent les arguments contraires, sans modifier un score (voir [agents.md](agents.md)). C'est la séparation entre calcul et interprétation que demande la note de revue.

Le [back-test](#back-test) rejoue ces règles à chaque fin de mois depuis 2016, avec la seule information connue à chaque date, et mesure ce que les vues auraient capté le mois suivant.

```mermaid
flowchart LR
  Cat[("obs.observations_as_of<br/>22 séries du catalogue")] --> Sig
  Inp[("engine.input_as_of<br/>entrées publiques")] --> Sig
  Sig["Signaux<br/>(transformation, réduction)"] --> Dim["États des dimensions<br/>+ momentum"]
  Sig --> Neu["Zone neutre<br/>(taux neutres publics)"] --> Dim
  Dim --> Lab["Étiquette par zone"]
  Dim --> Rul["Règles d'implication"]
  Sig --> Rul
  Rul --> Seg["Vues par segment<br/>−4 … +4"]
  Seg --> Run[("engine.regime_run<br/>engine.regime_segment")]
  Run --> Tool["get_regime (MCP, chat)<br/>vue Regime, widget du Desk"]
```

## Le fichier de règles

`engine/rules.toml` contient, dans l'ordre :

| Bloc | Rôle |
|---|---|
| `[params]` | Percentiles, fenêtres, historique minimal, demi-largeur minimale de la zone neutre. |
| `[[signal]]` | Une série (code `D-XXXX` du catalogue ou `input:XXX`) → une série transformée → une valeur à `as_of`. |
| `[[state]]` | État de chaque dimension par zone. Testés dans l'ordre, le premier vrai l'emporte. |
| `[[trend]]` | Flèche de momentum : hausse, baisse ou stable par rapport à l'écart habituel du signal. |
| `[[neutral]]` | Estimations publiques du taux neutre réel qui forment la zone neutre de chaque zone. |
| `[quadrant]` | Libellés du quadrant croissance × inflation. |
| `[segments]` | Segments actifs, et segments vides (`blank`) avec les données qui leur manquent. |
| `[[rule]]` | Règles d'implication : conditions, effets par segment, groupe, statut, chaîne causale, justification. |

`python -m engine check` valide le fichier (références, transformations, statuts). Le moteur refuse de tourner sur un fichier invalide, et `test/test_engine.py` vérifie qu'il est valide.

### Signaux

| Champ | Valeurs |
|---|---|
| `source`, `sources`, `combine` | Une série ; plusieurs séries fusionnées par date (la première qui a une valeur l'emporte, ex. HICP final puis flash) ; ou la différence de deux autres signaux (`combine = { op = "sub", of = [a, b] }`), b étant pris à sa dernière valeur connue à chaque date de a. |
| `transform`, `then` | `level`, `yoy` (glissement annuel), `ann3m_log` (400 ln(I_t / I_{t−3})), `diff_mean3` (moyenne des 3 dernières variations mensuelles), `mean3`, `change_n`, `logchange_n`. `then` enchaîne une seconde transformation. |
| `reduce` | `last` ; `pct_rank` (rang percentile de la dernière valeur dans la fenêtre) ; `median_abs` (écart habituel). |
| `window`, `min_obs` | Fenêtre et historique minimal des réductions `pct_rank` et `median_abs`. |
| `max_age_days` | Au-delà, la dernière valeur est périmée et le signal s'abstient. |

Pour une série mensuelle, les décalages se comptent en mois de calendrier : un mois manquant rend la valeur indéfinie, au lieu de comparer deux mois qui ne sont pas à trois mois d'écart.

### Origine des seuils

Décision de l'équipe du 14/12/2026 :

- **Séries observées** (Nature « Observation », « Publication officielle » ou « Enquête » dans le classeur) : le seuil est un **percentile de l'historique propre** de la série, calculé point-in-time (ex. écart BTP–Bund dans ses 10 % les plus hauts sur 10 ans). Les percentiles 84 et 16 correspondent à ±1 écart-type pour une loi normale, 93 à +1,5.
- **Grandeurs qui demandent un modèle** : elles sont lues chez un **producteur public**, datées, et non fixées à la main (tableau ci-dessous).
- **Seuils de définition** : bandes de l'Inflation Phazer d'Amundi (2, 3 et 6 %, intervalles [a ; b[), 0 pour un solde d'enquête, 100 pour l'ESI (moyenne de long terme par construction).
- **Seul paramètre encore fixé à la main** : `neutral_min_halfwidth_pp`, la demi-largeur minimale de la zone neutre quand une seule estimation existe (zone euro). Il est marqué `a_valider`.

### Entrées publiques hors catalogue

Déclarées dans [`engine/inputs.py`](../engine/inputs.py), récupérées par `python -m engine ingest`, stockées dans `engine.input_observation` avec leur date de disponibilité.

| Code | Producteur | Modèle ? | Usage |
|---|---|---|---|
| `T10YIE` | Federal Reserve Board (H.15), via FRED | non | Chaîne 2 : point mort d'inflation 10 ans, niveau et variation en percentile |
| `CLF16OV` | BLS, via ALFRED (vintages) | non | Seuil d'emplois neutre = croissance de la population active sur 12 mois, ramenée au mois |
| `GDPC1MDLR` | FOMC (projections, médiane de longue période), via FRED | oui | Croissance potentielle US, seuil de GDPNow |
| `FEDTARMDLR`, `PCECTPIMDLR` | FOMC, via FRED | oui | Taux neutre réel implicite du FOMC = taux de longue période − inflation de longue période |
| `HLW_RSTAR_US`, `HLW_RSTAR_EA` | Fed de New York (Holston, Laubach, Williams), fichier Excel | oui | Taux neutre réel US et zone euro |

Les projections du FOMC sont datées du jour de la réunion à 14 h (New York). Un trimestre HLW est réputé public 75 jours après sa fin, une hypothèse prudente au vu du calendrier de la Fed de New York. Les valeurs historiques chargées après coup sont marquées `is_reconstructed`, et le résultat le signale.

### Zone neutre

Pour chaque zone, la zone neutre va du minimum au maximum des estimations publiques disponibles. Elle est élargie autour de son centre à ± `neutral_min_halfwidth_pp` au moins. Aux États-Unis, elle combine HLW et le taux implicite du FOMC. En zone euro, HLW est la seule estimation (confiance faible). Le taux réel compare la borne haute des fed funds (décision de l'équipe) au CPI sous-jacent, et le DFR au HICP total, faute de sous-jacent dans le catalogue.

## Évaluation

### Abstention et logique à trois valeurs

Un signal s'abstient si sa source est vide, illisible, trop courte pour la fenêtre ou périmée. Une condition qui en dépend vaut « inconnu ». Un état ou une règle n'est retenu que si son issue ne dépend d'aucune inconnue : avec `min_true = 2` sur trois conditions, deux vraies suffisent même si la troisième est inconnue. En revanche, une vraie et une inconnue laissent l'état indéterminé, et la dimension s'abstient en donnant la raison. Rien n'est estimé à la place d'une donnée manquante. Une série dont une publication n'est pas vérifiée est refusée par `obs.unreadable_reason` : `engine/store.py` le demande avant de lire, le signal s'abstient avec cette raison et les autres séries restent lisibles.

### Dimensions et étiquette

Six dimensions par zone : inflation, croissance, crédibilité monétaire, crédibilité budgétaire, liquidité du système, risk-on/risk-off. Une dimension sans série dans le catalogue (liquidité US, risk-on/risk-off) s'abstient toujours. L'étiquette réunit :

- le **quadrant** : croissance solide ou faible × inflation haute (Phazer inflationniste ou au-delà), normale ou basse ;
- les **tags** des états qui en portent un (« Fed en retard », « fragmentation »…) ;
- la liste des **dimensions abstenues**.

Si la croissance ou l'inflation s'abstient, l'étiquette est « Indéterminé ». La croissance de la zone euro ne repose que sur l'ESI allemand : elle est marquée « confiance faible ».

### Vues par segment

Chaque règle déclenchée ajoute un effet aux segments qu'elle vise. Dans un même `group`, seul l'effet le plus fort en valeur absolue compte, pour ne pas compter deux fois la même idée (ex. « CPI ≥ 3 % » et « stagflation »). La vue est la somme sur les groupes, bornée à [−4 ; +4]. Statut du segment :

| Statut | Sens |
|---|---|
| `ok` | Toutes les règles qui le visent sont calculables. |
| `partial` | Au moins une règle est indéterminée : le score pourrait changer avec la donnée manquante. |
| `abstain` | Aucune règle calculable : pas de score. |
| `blank` | Segment prévu mais sans données (IG, HY, indexées, USD/EUR) : il liste ce qui manque. |

Les règles `pending_data` (chaînes 7 et 8) sont écrites mais désactivées. Elles apparaissent avec leurs données manquantes. Une règle `proxy` est calculée, mais signalée comme une approximation.

## Commandes

```sh
python3 -m engine check                                   # valide engine/rules.toml
python3 -m engine ingest [--inputs T10YIE] [--force]      # entrées publiques (FRED_API_KEY dans .env)
python3 -m engine run --as-of 2026-06-17 [--dry-run] [--json]
python3 -m engine compare --reference data/local/reference/<fichier>.toml
python3 -m engine backtest [--from 2016-01] [--to 2026-11] [--dry-run] [--keep 3]
python3 -m engine cycle --every 6                         # service de production : ingest, run, back-test si périmé
```

Une date seule (`AAAA-MM-JJ`) vaut fin de journée UTC. En local, utilisez l'interpréteur de `.venv` (`npm run db:install`).

## Stockage et lecture

- `engine.regime_run` : un calcul par exécution, avec le résultat JSON complet (signaux, dimensions, règles évaluées, segments, avertissements). `engine.regime_segment` : une ligne par segment.
- `agent.get_regime(as_of)` : dernier calcul à `as_of` ou avant, avec un avertissement si ce calcul est plus ancien de deux jours ou plus. `status = no_data` s'il n'existe aucun calcul.
- Outil MCP `get_regime` (serveur MCP, Assistant et widgets agent du Desk), en version résumée par défaut ou complète (`detail = "full"`).
- `GET /api/chat/regime?as_of=AAAA-MM-JJ` : résultat complet, protégé par le cookie de session partagé avec le Desk et l'Assistant (voir [chatbot.md](chatbot.md)).

## Dans le site

Le front ne calcule rien : il affiche le calcul stocké, dans le vocabulaire anglais du site (quadrants, états, tags traduits ; justifications et avertissements tels que le moteur les écrit).

- **Vue Regime** (`#regime`, icône boussole du rail, [frontend/regime/RegimeView.tsx](../frontend/regime/RegimeView.tsx)). Elle suit les trois questions : le quadrant de chaque zone, avec croissance et inflation et leur momentum ; le **pourquoi** de chaque dimension (chaque état testé dans l'ordre jusqu'au premier vrai, avec ses conditions ✓/✗/?, la valeur observée, le seuil et son origine, le signal, sa source et ses dates) ; les vues par segment sur une barre divergente −4…+4, avec les règles appliquées, écartées, indéterminées ou en attente de données. Suivent toutes les règles (déclenchées ou toutes), tous les signaux (par zone), la comparaison avec des vues de référence, les avertissements et la mise en garde. Le champ **As of** affiche le calcul d'une date passée (`#regime?as_of=AAAA-MM-JJ`).
- **Widget « Macro regime » du Desk** ([RegimeCard.tsx](../frontend/regime/RegimeCard.tsx)) : quadrant par zone et vues par segment, dans la disposition par défaut et dans le menu **Add**.
- **Live** : le relevé du Desk suit aussi `engine.regime_run` (clé `regime`, voir [dashboard.md](dashboard.md#live)). Dès que le moteur stocke un calcul, la vue et le widget le relisent, sans recharger la page.
- **Agent** : le bouton **Ask Claude** de la vue (et du widget), « Ask Claude why » sur chaque segment, et la commande « Ask Claude to explain the regime » de la palette ⌘K ouvrent le volet agent sur un nouveau fil avec une question préparée ([model.ts](../frontend/regime/model.ts)) : l'agent appelle `get_regime`, explique les règles et les signaux datés, donne les arguments contraires et ne modifie aucun score. La vue déclare au volet la date affichée (contexte d'écran, voir [chatbot.md](chatbot.md#volet-agent)).
- **Back-test** : onglet dédié, décrit dans la section [Back-test](#back-test).

## Back-test

Le back-test répond à la question qui donne son sens au moteur : **ses vues auraient-elles été les bonnes ?** Il rejoue les règles telles qu'elles sont écrites aujourd'hui, fin de mois par fin de mois, et compare chaque vue au mouvement du marché qui a suivi. Le code est dans [`engine/backtest.py`](../engine/backtest.py).

### Méthode

- **Dates de décision** : chaque fin de mois à 23:59:59 UTC, de janvier 2016 (le catalogue de marché commence en 2015 et les percentiles demandent un historique) à la dernière fin de mois écoulée. Chaque date est un calcul complet du moteur (`compute`) avec la seule information connue à cette heure-là (`obs.observations_as_of`, `engine.input_as_of`).
- **Position** : score / 4, de −1 (−4, sous-pondérer) à +1 (+4, surpondérer). Un score nul ou une abstention ne tient rien.
- **Issue** : variation du proxy de marché jusqu'à la fin de mois suivante, en points de base (les niveaux en % sont multipliés par 100), avec le sens du segment : −1 pour la duration et la périphérie (une vue + gagne quand le rendement ou l'écart baisse), +1 pour les pentes (une vue + gagne quand la pente se pentifie).
- **Points de base captés** = position × sens × variation. Ni portage, ni roulement, ni coûts, ni capitalisation. La dernière fin de mois n'a pas encore d'issue.
- **Référence** : une vue constante +4 sur les mêmes segments et les mêmes mois.
- **Attribution par règle** : effet de la règle / 4 × sens × variation, calculé **avant** le plafonnement à ±4. La somme des parts ne fait donc pas le total.

| Segment | Proxy | Unité |
|---|---|---|
| `us_duration` | `D-1015` `US-UST-PAR10Y` (UST 10 ans) | % |
| `us_curve` | `D-1015` `US-UST-PAR10Y` − `D-1009` `US-FED-FFR` (10 ans − borne haute des fed funds) | % |
| `eu_duration` | `D-1012` `DE-EUREX-FGBL` (Bund 10 ans, courbe Bundesbank, substitut) | % |
| `eu_curve` | `D-1012` `DE-EUREX-FGBL` − `D-1010` `EZ-ECB-DFR` (10 ans − taux de dépôt BCE) | % |
| `eu_periphery` | `D-1017` `IT-CALC-BTPBUND10Y` (écart BTP–Bund 10 ans) | pb |

Seuls les segments actifs du fichier de règles sont mesurés ; les segments laissés vides (crédit, indexées, change) n'ont pas de vue.

### Limites

- L'issue est mesurée avec les valeurs connues aujourd'hui ; les vues, elles, n'utilisent que ce qui était connu à la date.
- Plusieurs entrées publiques (taux neutres HLW, projections du FOMC, point mort) ont un historique reconstitué après coup : les mois concernés sont marqués `reconstructed`, et la réponse le compte dans ses avertissements.
- Les règles ont été écrites en 2026, après la période testée : le back-test mesure leur **cohérence** sur le passé, pas une performance hors échantillon. Ce n'est ni une performance d'investissement ni un conseil.

### Calcul, stockage et lecture

- `python -m engine backtest` calcule toute la grille (environ 130 dates, une trentaine de secondes) et l'enregistre ; `--dry-run` affiche le résumé sans écrire, `--keep` fixe le nombre de back-tests gardés (3 par défaut, les plus anciens sont supprimés).
- En production, `engine cycle` relance le back-test après chaque calcul du régime s'il est périmé : aucun back-test, version des règles changée, nouvelle fin de mois écoulée ou back-test de plus de 24 h. Un échec est écrit dans le journal et n'arrête pas le service.
- Tables (migration [`0012_backtest.sql`](../db/migrations/0012_backtest.sql)) : `engine.backtest_run` (un back-test, avec sa méthode et la description des règles), `engine.backtest_point` (une fin de mois : quadrant par zone, règles déclenchées, résultat complet du moteur), `engine.backtest_outcome` (une vue par segment et par mois, son issue et les règles appliquées).
- `agent.get_backtest(from, to, zone)` : dernier back-test sur une fenêtre et une région (`ALL`, `US`, `EZ`) ; totaux, statistiques par segment (taux de réussite, pire repli, corrélation vue / variation, meilleur et pire mois, référence +4), par quadrant, épisodes de régime, attribution par règle, et la série mois par mois avec les cumuls. `agent.get_backtest_point(as_of)` : une fin de mois en détail (résultat complet du moteur et issues). Les deux sont lisibles par `macro_agent_ro`.
- Outil MCP et chat `get_backtest` (fenêtre, région, ou `month` pour un mois ; `detail` = `summary`, `months` ou `full`).
- `GET /api/chat/backtest?from=AAAA-MM-JJ&to=AAAA-MM-JJ&zone=US` et `GET /api/chat/backtest/point?as_of=AAAA-MM-JJ`, protégés par le cookie de session.
- **Live** : le flux du Desk porte la clé `backtest` (dernier back-test stocké). Quand le moteur en enregistre un nouveau, l'onglet le relit sans recharger la page.

### Onglet Back-test

`#backtest` (icône d'horloge du rail, [frontend/backtest/BacktestView.tsx](../frontend/backtest/BacktestView.tsx)). L'adresse garde la fenêtre, la région et le mois ouvert : `#backtest?from=2021-01&to=2026-11&zone=EZ&month=2022-07-31`.

- **Période et région** : All, US ou Euro area ; fenêtres 1Y, 3Y, 5Y, All, ou deux mois au choix.
- **Chiffres clés** : points de base captés, taux de réussite, mois actifs, pire repli, référence +4.
- **Cumul et régimes** : cumul des points de base captés, avec en dessous le quadrant de chaque zone mois par mois (épisodes nommés, variantes désinflationnistes hachurées). Une vue tableau donne le même contenu mois par mois.
- **Un mois** : clic (ou Entrée) sur n'importe quel graphique. Quadrants, vue de chaque segment, niveau du proxy à la date et à la fin de mois suivante, variation, points captés, règles appliquées, puis le résultat complet du moteur ce jour-là (le même affichage que la vue Regime).
- **Segments** : petits multiples par segment, trois pistes sur le même axe des mois : le marché, la vue −4…+4, le cumul capté. Survol et flèches ←/→ déplacent un réticule commun à tous les graphiques.
- **Par régime, par règle, méthode** : ce que les segments ont capté dans chaque quadrant, l'attribution par règle, la méthode, les proxies et les limites.
- **Ask Claude** (en-tête ou mois ouvert) : ouvre le volet agent sur un nouveau fil ; l'agent appelle `get_backtest` sur la même fenêtre et ne modifie aucun chiffre.

## Comparaison avec des vues de référence

En production, déposez le fichier dans `/srv/macroadvisor/sources/` (monté en lecture seule dans `tools` sous `data/local/sources/`), puis lancez `$c run --rm tools python -m engine compare --reference data/local/sources/<fichier>.toml` (voir [deployment.md](deployment.md)).

`python -m engine compare` charge un fichier TOML de vues publiées par un tiers (ex. les vues Fixed Income d'Amundi au 17 juin 2026), calcule le régime à la même date et affiche les écarts. Le résultat est aussi stocké dans `engine.reference_view`, avec la vue `engine.v_reference_comparison`. Le fichier reprend une publication d'un tiers : il reste dans `data/local/` (ignoré par git). Son format est décrit dans [`engine/compare.py`](../engine/compare.py). La comparaison est un **contrôle**, pas une validation : la vue d'Amundi n'est jamais présentée comme le résultat du moteur.

## Limites connues

- Plusieurs séries sont des substituts (enquête de Philadelphie au lieu de l'ISM, ESI allemand au lieu du ZEW, rendement Bund au lieu du future, Brent spot EIA). Le résultat les signale dans `warnings`.
- La pente US est approchée par 10 ans − borne haute des fed funds, faute de 2 ans dans le catalogue.
- La zone euro n'a ni inflation sous-jacente ni indice HICP corrigé des variations saisonnières. Le momentum y est la variation du glissement annuel sur 3 mois. Les bandes du Phazer, calibrées sur le CPI US, y sont extrapolées.
- Le seuil d'emplois neutre vient de l'enquête auprès des ménages (population active). Ses ajustements de population en janvier créent des sauts.
- Le fichier HLW « current estimates » est révisé à chaque publication. Avant la première ingestion, son historique n'est pas celui connu à l'époque (marqué reconstitué).
- Les chaînes causales sont des hypothèses d'Amundi (indicators.md § 3). Aucune performance prédictive n'est démontrée : le [back-test](#back-test) mesure la cohérence des règles sur le passé, pas leur performance hors échantillon.

## Tests

- [`test/test_engine.py`](../test/test_engine.py) : validité du fichier de règles, formules de transformation (calculées à la main), mois manquant, percentiles, logique à trois valeurs, bandes semi-ouvertes, double comptage, bornes de l'échelle, zone neutre, abstention (donnée périmée, source en erreur), calcul de bout en bout sur des séries fabriquées.
- [`test/test_engine_inputs.py`](../test/test_engine_inputs.py) : lecture du fichier HLW, entrées déclarées, fichier de référence.
- [`test/test_db_integration.py`](../test/test_db_integration.py) (`EngineTests`) : entrées publiques point-in-time et idempotentes, correction sans écrasement, lecture du catalogue à `as_of`, stockage d'un calcul, `agent.get_regime` sous le rôle lecture seule, comparaison.
- [`test/test_engine_backtest.py`](../test/test_engine_backtest.py) : grille des fins de mois, niveaux à une date, jambes des pentes, proxies ⇔ segments actifs, calcul des points captés (à la main), dernier mois sans issue, abstention, point-in-time du rejeu, péremption.
- `test/test_db_integration.py` (`EngineTests`) : un back-test fabriqué stocké puis lu par `agent.get_backtest` (totaux, repli, cumuls, régimes, épisodes, attribution, filtre de région, fenêtre vide, région inconnue) et `agent.get_backtest_point`, sous le rôle lecture seule.
- `mcp/tools.test.ts`, `server/chat.test.ts`, `server/dashboard.test.ts` : outils, points d'entrée, versions du régime et du back-test dans le flux live.
- [frontend/regime/model.test.ts](../frontend/regime/model.test.ts) : vocabulaire, barre divergente, conditions et test décisif, regroupements, adresses `#regime?as_of=`, questions préparées pour l'agent.
- [frontend/backtest/model.test.ts](../frontend/backtest/model.test.ts) : adresses `#backtest?…`, fenêtres prédéfinies, mise en forme des points de base, quadrants, repli, questions pour l'agent et contexte d'écran.
