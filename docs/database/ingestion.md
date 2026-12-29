# Ingestion des valeurs

`python -m db ingest` récupère les valeurs des 22 séries du catalogue auprès des API publiques et les stocke point-in-time dans `obs.*`.

```sh
npm run db:ingest                                    # toutes les routes
.venv/bin/python -m db ingest --series D-1001,D-1007 # quelques séries (US-BLS-CPI-HEA-SA, US-BLS-NFP-P1)
.venv/bin/python -m db ingest --force                # ignore les intervalles minimaux
.venv/bin/python -m db ingest --every 6              # boucle (service de production)
```

En production, le service Docker `ingest` lance cette boucle toutes les 6 heures : voir [deployment.md](../deployment.md).

Le moteur de régime a quelques entrées publiques hors catalogue (taux neutres, projections du FOMC, population active, point mort). Elles passent par `python -m engine ingest`, qui réutilise les adaptateurs et la planification des vintages décrits ici, mais écrit dans `engine.input_observation` : voir [../engine.md](../engine.md).

Les routes d'accès ont été établies et testées sur la branche `data-table-fixed-income` ([data/sources/README.md](../../data/sources/README.md) et `api_sources.json`). Le code est dans [`db/ingest/`](../../db/ingest/).

| Fichier | Rôle |
|---|---|
| `routes.py` | Une route par série : fournisseur, clé chez le fournisseur, méthode de vintage, calendrier, licence |
| `sources.py` | Adaptateurs : construction de l'appel et lecture de la réponse (fonctions pures) |
| `plan.py` | Date de disponibilité, stade et type de chaque vintage (fonctions pures) |
| `releases.py` | Publications complètes : reconstitution depuis ALFRED (fonctions pures), chargement et vérification d'un groupe |
| `yields.py` | Taux souverains du Desk : lecture de Bonds API et ajout des valeurs nouvelles |
| `store.py` | Écriture idempotente dans `obs.*`, journal, état de la route |
| `__init__.py` | Boucle sur les routes, appels HTTP avec reprises, une transaction par série |

## Clés d'API

| Variable | Fournisseur | Utilisée pour |
|---|---|---|
| `FRED_API_KEY` | FRED / ALFRED (Fed de St. Louis) | CPI, NFP, Philadelphie, GDPNow (vintages), DGS10, fourchette des Fed funds, Brent ; et les entrées publiques du moteur de régime (`python -m engine ingest` : point mort, population active, projections du FOMC) |
| `BONDS_API_KEY` | Bonds API (bonds-api.com) | Écart BTP-Bund 10 ans quotidien (D-1017 `IT-CALC-BTPBUND10Y`) et taux souverains du Desk |

Eurostat, la BCE, la Bundesbank et la Fed de New York ne demandent pas de clé. Les clés vivent dans `.env` en local et dans les secrets GitHub du dépôt pour le déploiement. Elles n'apparaissent ni dans la base, ni dans les journaux : `source_url` et les messages d'erreur remplacent `api_key` par `***`, ce que vérifie un test. Une clé absente met la série en erreur avec un message explicite, et les autres séries continuent.

## Routes

Une seule route par série : mélanger deux fournisseurs dans les mêmes périodes fausserait les vintages.

| Série | Fournisseur, clé | Accès | Méthode | Depuis |
|---|---|---|---|---|
| D-1001 à D-1004 (`US-BLS-CPI-HEA-SA`, `-HEA-NSA`, `-COR-SA`, `-COR-NSA`) | ALFRED `CPIAUCSL`, `CPIAUCNS`, `CPILFESL`, `CPILFENS` | direct | alfred | 2000 |
| D-1005 `EZ-ESTAT-HICP-FLASH` (HICP flash, taux annuel) | Eurostat `prc_hicp_fpd`, release FLS, RCH_A | direct | per_period | 2026 (table ECOICOP 2) |
| D-1006 `EZ-ESTAT-HICP-FINAL` (HICP définitif, indice) | Eurostat `prc_hicp_fpd`, release FIN, I25 | direct | per_period | 2000 |
| D-1007 `US-BLS-NFP-P1` (NFP) | ALFRED `PAYEMS` | direct | alfred | 2000 |
| D-1008 `US-ISM-PMIMFG` (ISM manufacturier) | ALFRED `GACDFSA066MSFRBPHI` | substitut : enquête de la Fed de Philadelphie | alfred | 2000 |
| D-1009 `US-FED-FFR` (Fed funds) | FRED `DFEDTARU` (borne haute) | direct | per_period | 2008-12-16 |
| D-1010 `EZ-ECB-DFR` (taux de dépôt BCE) | BCE `FM/D.U2.EUR.4F.KR.DFR.LEV` | direct | per_period | 2015 |
| D-1011 `EZ-ECB-ESTR` (€STR) | BCE `EST/B.EU000A2X2A25.WT` | direct | per_period | 2019-10 |
| D-1012 `DE-EUREX-FGBL` (future Bund) | Bundesbank, rendement 10 ans de la courbe | substitut | per_period | 2015 |
| D-1013 `US-OTC-UST10Y`, D-1014 `US-CBOE-TNX`, D-1016 `US-CBOT-ZN` (UST 10 ans OTC, TNX, future T-Note) | FRED `DGS10` | substitut | per_period | 2015 |
| D-1015 `US-UST-PAR10Y` (UST 10 ans par) | FRED `DGS10` | direct | per_period | 2015 |
| D-1017 `IT-CALC-BTPBUND10Y` (écart BTP-Bund) | Bonds API `/spread` IT-DE 10Y | direct | per_period | 2015 |
| D-1018 `US-NYFED-ACMTP10Y` (prime de terme ACM) | Fed de New York, `ACMTermPremium.xls`, colonne `ACMTP10` | direct | per_period | 2015 |
| D-1019 `US-ATLFED-GDPNOW` (GDPNow) | ALFRED `GDPNOW` | direct | alfred | 2011 |
| D-1020 `GLOBAL-ICE-BRENT`, D-1021 `GLOBAL-NYMEX-BRENT` (Brent ICE, NYMEX) | FRED `DCOILBRENTEU` (spot EIA) | substitut | per_period | 2015 |
| D-1022 `DE-ZEW-SENTIMENT` (ZEW) | Eurostat `ei_bssi_m_r2`, ESI Allemagne | substitut | per_period | 2000 |

Deux écarts avec `api_sources.json` :

- les CPI passent par ALFRED plutôt que par l'API BLS v1, pour avoir les vintages et éviter la limite de 25 requêtes par jour ;
- l'écart BTP-Bund passe par Bonds API, qui le donne au jour le jour alors que la BCE ne le donne que par mois.

La route de chaque série est recopiée dans `catalog.series_source` à chaque ingestion, avec son état : dernière tentative, dernier succès, dernière erreur et dernière période. Un **substitut** n'est pas la série du catalogue. `agent.series_warnings` le rappelle à chaque lecture, avec l'unité réellement stockée et la licence du fournisseur interrogé.

## Taux souverains du Desk

`python -m db yields` récupère les taux de cinq pays (US, FR, DE, IT, ES) à cinq maturités (2, 5, 7, 10, 30 ans) auprès de Bonds API : un appel par maturité, donc 5 appels par passe, sur les 365 derniers jours. La commande se lance à la main ; aucun service ne l'appelle.

| Étape | Règle |
|---|---|
| Lire | Une réponse illisible, un pays ou une maturité inattendus font échouer la maturité entière. Les autres continuent |
| Trier | La journée en cours est écartée : ce n'est pas encore une clôture |
| Écrire | Une valeur entre dans `obs.sovereign_yield` si elle est nouvelle ou différente de la dernière reçue. La base refuse toute modification et tout effacement |
| Dater | `day` est le jour de clôture. `received_at` est l'instant où nous avons reçu la valeur : Bonds API ne donne pas d'heure de publication |
| Servir | La vue `agent.sovereign_yields` donne la dernière valeur reçue. L'interpolation se fait à l'affichage et n'est jamais stockée |

**Pourquoi une table à part ?** Une valeur de `obs.observation` doit appartenir à une série du catalogue, et ces taux n'y sont pas encore tous. **Ne lancez pas cette collecte avant leur ajout au catalogue** : tout ce que l'agent peut lire doit y être décrit.

**À vérifier** : les droits de stockage et de réutilisation, que Bonds API ne publie pas, et la réponse du fournisseur pour l'Espagne, jamais testée.

**Limite** : l'historique chargé la première fois porte la date de réception du jour. Il décrit la courbe, mais ne convient pas à un back-test point-in-time.

## Vintages

**alfred** : ALFRED donne, pour chaque valeur, la date à partir de laquelle elle était publiée (`realtime_start`).

- Un vintage est créé par date, à l'heure de publication du catalogue, par exemple 8 h 30 à New York pour les NFP.
- Un vintage qui publie une nouvelle période prend le stade `first_stage` (`p1`, `final`, `nowcast_update`). Un vintage qui ne fait que réviser prend le stade `revision_stage` (`benchmark`, `seasonal_revision`).
- Chaque vintage ne stocke que les valeurs qu'il publie ou révise. `obs.observations_as_of` reconstitue l'état complet.
- L'historique complet est relu à chaque passe (quelques centaines de Ko par série), car le stade d'un vintage ne se calcule bien qu'avec tout l'historique.
- Quand ALFRED charge en bloc de nombreuses périodes d'un coup (série ajoutée après coup, par exemple GDPNow en mai 2016), ce premier vintage est marqué `is_reconstructed` : les vraies dates de publication antérieures sont inconnues.

**per_period** : séries non révisées, ou dont le fournisseur ne garde pas les versions.

- La valeur d'une période devient publique à la fin de la période, plus le délai `timing` de la route. À défaut, on prend le calendrier du catalogue (`publication_lag_days`, `release_time`, `release_timezone`).
- Le rattrapage d'historique est marqué `is_reconstructed` : il a été récupéré plus de 3 jours après la publication estimée.
- Une valeur déjà stockée qui change chez le fournisseur crée un vintage de **correction**, daté de l'heure de récupération, avec l'ancienne valeur en note. C'est le cas d'une republication €STR ou d'un fichier ACM remplacé.
- Chaque passe redemande depuis la dernière période stockée moins 45 jours, pour voir les corrections récentes.

Dans tous les cas, `available_at` n'est jamais postérieur à l'heure de récupération : une valeur qu'on a vue était publique.

Contrôles sur les données réelles (14/12/2026) :

- l'indice CPI SA de juin 2025 vaut 321,500 au 31/01/2026 et 321,435 au 15/03/2026 ;
- la variation P1 des NFP de novembre 2026 vaut −6 milliers à vintage commun.

Ces deux résultats sont ceux trouvés sur la branche `data-table-fixed-income`.

## Publications complètes

`RELEASE_GROUPS` (`routes.py`) déclare les séries publiées ensemble : `us_jobs` pour D-1007 (`US-BLS-NFP-P1`), `us_cpi` pour D-1001 à D-1004 (`US-BLS-CPI-HEA-SA`, `-HEA-NSA`, `-COR-SA`, `-COR-NSA`). **Ces deux groupes sont inactifs (`active=False`)** : la collecte garde la méthode `alfred` ci-dessus. Les activer est une décision de l'équipe, prise après vérification des droits de stockage de FRED et un essai sur données réelles.

Pour un groupe actif, `releases.py` :

1. télécharge toutes les séries du groupe deux fois, avec les dates de début et de fin de validité d'ALFRED ;
2. reconstitue chaque publication, tous les mois compris, à partir de la dernière parue avant `first_release` ;
3. charge seulement celles qui suivent la dernière en base, puis compare chacune au second téléchargement ;
4. annule tout au moindre doute et le journalise. La série garde alors ses anciennes publications, et chaque réponse porte l'avertissement « Dernière ingestion en erreur ».

La collecte s'arrête si un mois manque sans raison approuvée, si les séries du groupe ne finissent pas au même mois, si les dates des publications passées ne sont plus celles de l'archive, si les valeurs de la dernière ont changé, ou si une publication annulée attend une personne.

- **Date** : le jour même, l'instant où nous l'avons vue. Ensuite, le jour ALFRED seul, donc visible à minuit suivant à New York.
- **Mois jamais publié** : l'ajouter dans `gaps` avec sa raison. C'est l'approbation, relue dans la pull request.
- **Révision annuelle** : ALFRED ne la signale pas. Elle est **déduite** quand une publication de janvier à mars modifie des mois plus anciens que les trois derniers.
- **Réponses brutes** : une archive compressée par groupe et par passe utile. Le chargement est refusé si le fournisseur n'autorise pas son stockage.

## Idempotence et réponses brutes

- L'écriture se fait en trois requêtes par série : COPY dans une table temporaire, insertion des vintages manquants, insertion des observations manquantes. Les clés uniques de `obs.vintage` et `obs.observation` rendent une relance sans effet.
- Chaque réponse est tracée dans `obs.raw_payload` par son empreinte SHA-256. Son contenu n'est conservé que si le fournisseur autorise le stockage (`storage_allowed = oui`) et si elle pèse 1 Mo au plus.
- Chaque série et chaque passe laissent une ligne dans `obs.ingest_run` : statut, volumes ajoutés, message.

## Quotas

| Fournisseur | Limite | Usage par passe |
|---|---|---|
| FRED | 120 requêtes par minute | 13 appels |
| Bonds API (Starter) | 1 000 requêtes par mois | 1 appel par jour au plus (`min_interval_hours = 20`), plus un appel par année d'historique au premier chargement |
| Fed de New York | aucune | 1 fichier de 10 Mo par jour au plus (`min_interval_hours = 20`) |
| Eurostat, BCE, Bundesbank | aucune publiée | 1 appel par série |

## Ajouter une série ou une source

1. Ajouter la route dans `db/ingest/routes.py`. Pour une nouvelle source, ajouter un adaptateur `request` / `parse` dans `sources.py`, et son fournisseur dans `ref.supplier` par une migration, avec les droits lus chez lui.
2. Ajouter un test de lecture sur un extrait de réponse réelle dans `test/test_db_ingest.py`.
3. Lancer `npm test`, `npm run db:test` et `npm run db:ingest -- --series CODE --force`. Contrôler une valeur connue avec `obs.observations_as_of`.
4. Mettre à jour le tableau des routes ci-dessus.
