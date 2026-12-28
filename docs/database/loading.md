# Chargement du classeur et de la note

`python -m db load` (ou `npm run db:setup`, qui migre puis charge puis vérifie) lit les deux sources et remplit la base **dans une seule transaction**. Si une seule conversion échoue, rien n'est écrit.

Code : [`db/load.py`](../../db/load.py) (lecture et insertion) et [`db/mappings.py`](../../db/mappings.py) (conversions, sans dépendance, testées par `test/test_db_mappings.py`).

## Sources

Par défaut :

```
data/local/sources/CENTRALE_FINAL_QUANT_REVIEW.xlsx
data/local/sources/Note_Quant_Centrale.docx
```

`data/local/` est ignoré par git. Les deux fichiers sont des pièces internes : ils ne doivent jamais être commités ni publiés. Pour d'autres chemins :

```sh
.venv/bin/python -m db load --xlsx chemin/classeur.xlsx --docx chemin/note.docx
```

Les empreintes SHA-256 des fichiers chargés sont enregistrées dans `review.source_document`.

## Idempotence

- Producteurs et fournisseurs : mise à jour par nom (`ON CONFLICT (name)`).
- Séries : mise à jour par code court (`D-1001`). L'identifiant `series_id` reste stable, donc les observations déjà ingérées restent rattachées.
- Tables filles du catalogue, tables `review.*` et note : supprimées puis réinsérées à chaque chargement.

Relancer le chargement sur le même classeur donne exactement la même base. `npm run db:verify` le contrôle.

## Correspondance feuille → table

Ligne d'en-tête lue : ligne 2 pour *Données*, ligne 1 pour *Producteurs*, *Fournisseurs* et *Variables*, ligne 3 pour les feuilles de revue.

| Feuille | Table(s) | Clé |
|---|---|---|
| Producteurs | `ref.producer` | `name` |
| Fournisseurs | `ref.supplier` | `name` |
| Données | `catalog.series`, `catalog.series_revision_policy`, `catalog.series_supply`, `catalog.series_official_code`, `catalog.series_link`, `catalog.series_regime`, `catalog.series_relation`, `catalog.series_cell_to_verify`, `quant.outlook` et `quant.outlook_series` (résultats envisagés cités) | `code` |
| Variables | `catalog.field_dictionary` (avec la table et la colonne cibles de chaque champ) | `number` (N°) |
| Evidence Registry | `review.source_document` | `doc_code` |
| Executive Summary | `review.executive_summary` | position |
| Cell-by-Cell Issues | `review.issue` (`is_certain_error` calculé) | `issue_id` (F001…) |
| Previous Conclusions | `review.previous_conclusion` | `old_issue_id` (Q001…) |
| Cell Review Ledger | `review.cell_review`, `review.cell_review_link` | (feuille, cellule) |
| Series Review | `review.series_review` (anciennes priorités en `jsonb`) | série |
| Scientific Claims | `review.scientific_claim` | série |
| Supplier ID Review | `review.supplier_id_review` | série |
| Recommendation Counterreview | `review.recommendation` (objet d'origine en `jsonb`) | `reassessment_id` (RR001…) |
| Mathematical Counterreview | `review.math_counterreview` | position |
| Previous Framework | `review.previous_framework` | `criterion_id` (V01…) |
| Validation Framework | `review.validation_protocol` | `protocol_id` (V01…) |
| Additional Data Rescoped | `review.additional_data` | `proposal_id` (AD01…) |
| Internal Evidence | `review.internal_evidence` | `proposal_id` (SYST-…) |
| Open Questions | `review.open_question` | position |
| Review Validation | `review.review_validation` | position |

Les références à des cellules (« Données!F12 », plages) sont décomposées dans `review.cell_ref`, ce qui permet de retrouver toutes les remarques portant sur une série.

## Note de revue (docx)

| Élément du document | Table |
|---|---|
| Titre et date | `review.note` |
| Paragraphes, avec style et section | `review.note_paragraph` (recherche plein texte) |
| Tableau « Question » | `review.note_qa` |
| Tableau « Référence » | `review.note_correction` |
| Tableau « Ligne / série » | `review.note_series_feedback` (rattaché à la série par sa ligne) |
| Tableau « Résultat envisagé » | `review.note_outcome_requirement` |
| Tableau « Référence / cellules » | `review.note_reference_check` |
| Bibliographie numérotée | `review.bibliography` |

Les tableaux sont reconnus par leur première cellule d'en-tête. Si l'un manque, le chargement échoue avec la liste des tableaux absents.

## Règles de conversion (`db/mappings.py`)

| Champ du classeur | Conversion |
|---|---|
| Libellés à choix (Oui / Non / Partiel, nature, exécutabilité, CVS, fréquence, mode de publication, priorité, statut…) | Codes ASCII des types énumérés. Une valeur inconnue lève `MappingError`. |
| « À vérifier » dans n'importe quelle cellule | Valeur typée `NULL` et une ligne dans `catalog.series_cell_to_verify` (champ, texte d'origine) |
| Unité | Code de `ref.unit` (`pct`, `bp`, `thousand_jobs`, `pct_yield_x10`, `log_pct_annualized`…). Le libellé d'origine est gardé dans `unit_label`. |
| Heure de publication (« 8:30 ET ») | `release_time` (heure) et `release_timezone` (fuseau IANA, par exemple `America/New_York`). Le texte d'origine est gardé. |
| Délai fournisseur (« 15 minutes ») | `supplier_delay_minutes` quand le délai est exprimé en minutes, sinon `NULL`. Le texte d'origine est toujours gardé. |
| Valeur retenue, nature et type de producteur | `quote_type` (`published_value`, `settlement`, `close`, `computed`…) |
| Codes officiels, liens, régimes, séries liées | Une ligne par élément dans la table fille correspondante |
| Identifiants de constats (« F001, F014 »), codes de résultats envisagés (« C01 ; C11 ») | Listes normalisées, puis tables de liaison |
| Dates françaises (« 12 mars 2026 ») | `date` |

## Catalogue actif

Le catalogue actif est la dernière version approuvée du classeur *Data Catalogue - Fixed Income* (anciennement *Data Table* ; [où le trouver](../../data/README.md)). Son nom et son empreinte sont déclarés dans [`db/catalogue_active.toml`](../../db/catalogue_active.toml) ; le fichier reste dans `data/local/sources/`.

`python -m db catalogue` le contrôle sans base de données (code : [`db/catalogue.py`](../../db/catalogue.py)) :

- **version** : un fichier dont l'empreinte diffère est refusé, même si son nom est le bon ;
- **nomenclature** : code `D-XXXX`, identifiant `GÉO-PRODUCTEUR-SÉRIE` et suffixes prévus, une seule abréviation par producteur, pas de doublon ;
- **valeurs** : listes autorisées, producteurs et fournisseurs présents dans leur feuille, statut cohérent avec les cellules à vérifier ;
- **codes et identifiants** : dans le moteur, le back-test, les routes d'ingestion et le Desk, chaque code est accompagné du bon identifiant sur sa ligne ;
- **projet** : mêmes codes et identifiants dans `api_sources.json` et les routes d'ingestion, entrées du moteur présentes au catalogue, même fournisseur, et signalement de chaque série dont la base stocke un substitut.

**Pas encore fait** : `python -m db load` lit toujours le classeur de revue, pas le catalogue actif. Il traduit les anciens codes de ce classeur ([`db/renumbering.py`](../../db/renumbering.py)).

### Code ou identifiant ?

Le **code** (`D-XXXX`) relie les données entre elles ; l'**identifiant** les rend compréhensibles.

| | Code | Identifiant |
|---|---|---|
| Sert à | Retrouver la même donnée dans le catalogue, le moteur et la base | Dire ce qu'est la donnée |
| Peut changer ? | Non, depuis la [renumérotation](../renumerotation-codes.md) | Oui, si la nomenclature évolue |

- Dans le code du projet : le code, avec l'identifiant en commentaire (`source = "D-1015"   # US-UST-PAR10Y`).
- Dans les documents et les réponses du Strategist : toujours les deux.

Règle décidée le 28/12/2026.

### Nomenclature de l'identifiant

`GÉO-PRODUCTEUR-SÉRIE`, puis un ou plusieurs suffixes si besoin. Les abréviations sont en anglais.

| Bloc | Rôle | Exemples |
|---|---|---|
| 1. GÉO | Zone couverte, la même que *Périmètre géographique* | `US`, `EZ`, `DE` |
| 2. PRODUCTEUR | Qui produit la donnée. Une seule abréviation par producteur ; chaque Fed régionale est un producteur | `BLS`, `FED` (Board et FOMC), `NYFED`, `ATLFED` |
| 3. SÉRIE | La donnée ou le type de document | `CPI`, `FFR`, `SPEECH` |
| 4. Suffixe (facultatif) | Périmètre | `HEA`, `COR` |
| | Correction saisonnière | `SA`, `NSA` |
| | Stade | `FLASH`, `FINAL`, `P1` |
| | Fonction de l'orateur | `CHAIR` : président de la Fed en exercice à la date du document |

`US-FED-SPEECH-CHAIR` : discours du président de la Fed. `US-FED-SPEECH` : discours des autres membres du Board. Même règle pour les interviews (`US-FED-INTERVIEW-CHAIR`, `US-FED-INTERVIEW`). `CHAIR` désigne la fonction, pas la personne : les discours et interviews d'un gouverneur changent de ligne à partir du jour où il devient président.

Abréviations des Fed régionales : `NYFED` (New York), `ATLFED` (Atlanta), `BOSFED` (Boston), `PHIFED` (Philadelphie), `CLEFED` (Cleveland), `RICFED` (Richmond), `CHIFED` (Chicago), `STLFED` (St. Louis), `MINFED` (Minneapolis), `KCFED` (Kansas City), `DALFED` (Dallas), `SFFED` (San Francisco). Une Fed régionale n'a une ligne pour un type de document que si ces documents sont disponibles.

## Vérification

`npm run db:verify` :

1. reconstruit la feuille *Données* depuis `catalog.v_series_sheet` et la compare cellule par cellule au classeur, en appliquant à la cellule d'origine les mêmes conversions qu'au chargement (types énumérés, listes d'URL, heures, entiers) ;
2. compare le nombre de lignes non vides de chaque feuille au nombre de lignes de la table correspondante.

En cas d'écart, la commande liste les cellules concernées et se termine en erreur.
