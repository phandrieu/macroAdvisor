# Données point-in-time

La revue quantitative insiste sur un point : un modèle validé sur l'historique révisé utilise des informations qu'aucun investisseur n'avait à la date de décision. La base rend cette erreur difficile. Chaque valeur est rattachée à la publication qui l'a rendue disponible.

## Modèle

```
obs.raw_payload   charge brute récupérée (sha256, droit de stockage)
      │
obs.vintage       une publication : série, available_at, release_stage (p1, p2, final…),
      │           publication_type (standard, republication, correction), fournisseur
      │
obs.observation   les valeurs de cette publication : period_start (période de référence)
                  ou observed_at (horodatage de marché), value, unité, quote_type,
                  contract_id (contrats à terme), missing_reason
```

- `available_at` est l'instant à partir duquel la valeur était **connue** : l'heure officielle de publication, ou l'heure de récupération si elle est plus tardive. Ce n'est ni la période de référence ni la date de chargement.
- Une révision crée un **nouveau vintage**. Aucune valeur n'est jamais réécrite.
- Un vintage ne contient que les valeurs qu'il publie ou révise. `obs.observations_as_of` reconstitue l'état complet connu à n'importe quelle date.
- Une valeur manquante est une ligne avec `value IS NULL` et un `missing_reason` obligatoire (contrainte `CHECK`). On distingue ainsi « pas publié » de « pas récupéré ».
- Un trigger vérifie que la série d'une observation est celle de son vintage.
- Un index unique empêche deux valeurs pour la même clé (vintage, période, horodatage, contrat) dans une publication.
- `is_reconstructed = true` marque un vintage reconstitué après coup, par exemple depuis ALFRED. Il ne compte pas comme une observation en temps réel.

Pour les marchés (`frequency` intrajournalière ou quotidienne), `quote_type` dit ce que la valeur représente (`settlement`, `close`, `bid`, `ask`, `mid`, `trade`, `fixing`…) et `price_basis` le prix ou le rendement. Les contrats à terme sont décrits dans `obs.contract` (échéance, tick, CTD, facteur de conversion).

## Règles

1. **Validation et backtest : toujours `obs.observations_as_of(series_id, as_of)`** ou `agent.get_observations(ref, as_of)`. Ces fonctions renvoient, pour chaque période, la dernière valeur publiée **avant ou à** `as_of`.
2. **Différences dans un même vintage.** Une variation se calcule à partir d'un seul vintage : ΔL_t = L_t(v_t) − L_{t−1}(v_t). Mélanger la première estimation de t avec la valeur révisée de t−1 crée une fausse surprise.
3. **Labels sans révision** : `obs.v_first_release` donne la première valeur publiée de chaque période.
4. **Historique révisé** : `obs.v_latest`. À réserver à un exercice rétrospectif explicitement nommé (`quant.run.data_policy = 'retrospective_revised'`), jamais à une validation.
5. **Surprise** : `obs.v_surprise` calcule S = A − C⁻, où A est la première publication et C⁻ le dernier consensus relevé **strictement avant** `available_at`. La vue ne convertit pas les unités : vérifiez que `unit_code = consensus_unit_code` et que `transform` est identique.
6. **Prédictions** : `quant.prediction` enregistre `decision_at`, les `feature_vintage_ids` utilisés et `label_observable_at`. Un test peut ainsi vérifier qu'aucune donnée utilisée n'était postérieure à la décision. `probability` est `NULL` si et seulement si le modèle s'abstient, et l'abstention exige une raison (contraintes `CHECK`).

## Recettes SQL

Valeurs connues le 15 octobre 2026 à 14 h (heure de Paris) :

```sql
SELECT period_start, value, unit_code, release_stage, available_at
FROM obs.observations_as_of(
  (SELECT series_id FROM catalog.series WHERE identifier = 'US-BLS-NFP-P1'),
  '2026-10-15 14:00 Europe/Paris')
ORDER BY period_start DESC;
```

Variation dans un même vintage (P1 des NFP de novembre 2026). Un vintage ne stocke que les valeurs nouvelles ou révisées : l'état complet à la date de publication se lit avec `observations_as_of`.

```sql
WITH s AS (SELECT series_id FROM catalog.series WHERE code = 'D-1007'),  -- US-BLS-NFP-P1
     v AS (SELECT min(v.available_at) AS published          -- première publication de novembre
           FROM obs.vintage v JOIN obs.observation o USING (vintage_id), s
           WHERE v.series_id = s.series_id AND o.period_start = date '2026-11-01')
SELECT max(value) FILTER (WHERE period_start = date '2026-11-01')
     - max(value) FILTER (WHERE period_start = date '2026-10-01') AS p1_change,   -- −6 milliers
     (SELECT published FROM v) AS published
FROM s, v, obs.observations_as_of(s.series_id, v.published);
```

Toutes les publications d'une période : `SELECT agent.get_revisions('US-BLS-NFP-P1', '2026-09-01');`

Ces comportements sont couverts par `test/test_db_integration.py` (`PointInTimeTests`), sur une série fictive.

## Contrat d'ingestion

Le classeur décrit les séries mais ne contient pas leurs valeurs : elles viennent des API publiques par `python -m db ingest` ([ingestion.md](ingestion.md)), qui respecte ce contrat. Toute nouvelle source doit le respecter aussi.

1. **Vérifier les droits** avant de stocker. Il faut `ref.supplier.storage_allowed` égal à `oui` (ou `partiel`, avec une justification dans `note`). Sinon, ne rien stocker en base et ne garder que la référence (`source_url`). Pour un usage par un agent ou un modèle, il faut aussi `ai_use_allowed`.
2. Enregistrer la charge brute dans `obs.raw_payload` (`sha256` unique : une charge déjà vue n'est pas réinsérée), avec `storage_allowed` recopié.
3. Créer un `obs.vintage` par publication, avec `available_at` en UTC (`timestamptz`), `release_stage` et `publication_type`. Pour une heure officielle, partir de `catalog.series.release_time` et de `release_timezone` (fuseau IANA).
4. Insérer les `obs.observation` du vintage dans **la même transaction**, avec `unit_code` égal à l'unité de la série, sauf transformation documentée.
5. Alimenter `obs.release_schedule` (calendrier annoncé) et `obs.consensus` (avec `captured_at`), qui servent au calcul des surprises.
6. Ajouter un test d'intégration pour chaque nouvelle règle d'ingestion, et documenter la source dans ce fichier (voir [AGENTS.md](../../AGENTS.md)).
