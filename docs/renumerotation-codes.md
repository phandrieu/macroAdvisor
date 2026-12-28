# Renumérotation des codes `D-XXXX`

**Statut : faite dans le code et testée sur une copie de la base. Le catalogue v6 porte les nouveaux codes.**

Les 22 premiers codes avaient été attribués à titre d'exemple. Ils ont été remplacés par une suite continue à partir de `D-1001`, dans l'ordre des lignes du catalogue. Le format `D-XXXX` ne change pas.

## Correspondance

| Ancien code | Nouveau code | Identifiant |
|---|---|---|
| `D-0001` | `D-1001` | `US-BLS-CPI-HEA-SA` |
| `D-0002` | `D-1002` | `US-BLS-CPI-HEA-NSA` |
| `D-0003` | `D-1003` | `US-BLS-CPI-COR-SA` |
| `D-0004` | `D-1004` | `US-BLS-CPI-COR-NSA` |
| `D-0016` | `D-1005` | `EZ-ESTAT-HICP-FLASH` |
| `D-0017` | `D-1006` | `EZ-ESTAT-HICP-FINAL` |
| `D-0154` | `D-1007` | `US-BLS-NFP-P1` |
| `D-0093` | `D-1008` | `US-ISM-PMIMFG` |
| `D-0253` | `D-1009` | `US-FED-FFR` |
| `D-0263` | `D-1010` | `EZ-ECB-DFR` |
| `D-0264` | `D-1011` | `EZ-ECB-ESTR` |
| `D-0381` | `D-1012` | `DE-EUREX-FGBL` |
| `D-0349` | `D-1013` | `US-OTC-UST10Y` |
| `D-0396` | `D-1014` | `US-CBOE-TNX` |
| `D-0397` | `D-1015` | `US-UST-PAR10Y` |
| `D-0375` | `D-1016` | `US-CBOT-ZN` |
| `D-0234` | `D-1017` | `IT-CALC-BTPBUND10Y` |
| `D-0189` | `D-1018` | `US-NYFED-ACMTP10Y` |
| `D-0152` | `D-1019` | `US-ATLFED-GDPNOW` |
| `D-0075` | `D-1020` | `GLOBAL-ICE-BRENT` |
| `D-0395` | `D-1021` | `GLOBAL-NYMEX-BRENT` |
| `D-0133` | `D-1022` | `DE-ZEW-SENTIMENT` |

Deux identifiants ont aussi changé : `EZ-BCE-DFR` est devenu `EZ-ECB-DFR`, et `EZ-BCE-ESTR` est devenu `EZ-ECB-ESTR`.

## Règles

- Un code attribué ne change plus et n'est jamais réutilisé, même si sa ligne est supprimée.
- Prochain code libre : `D-1025`.
- Dans le code du projet, l'identifiant est écrit à côté du code. `python -m db catalogue` contrôle ces paires dans `engine/rules.toml`, `engine/backtest.py`, `db/ingest/routes.py` et `frontend/dashboard/layout.ts`.

## Où se trouve la correspondance

| Où | Rôle |
|---|---|
| [`db/renumbering.py`](../db/renumbering.py) | Traduit les anciens codes quand on charge le classeur de revue et la note |
| [`db/migrations/0013_renumbering.sql`](../db/migrations/0013_renumbering.sql) | Remplace les codes dans une base existante et garde la correspondance dans `catalog.code_change` |

Avec une base, un test d'intégration rejoue le remplacement sur des données existantes. [`test/test_db_renumbering.py`](../test/test_db_renumbering.py) vérifie que les deux tables sont identiques et qu'aucun ancien code ne reste dans le moteur, l'ingestion, le site et le serveur.

## Ce qui garde les anciens codes

| Où | Pourquoi |
|---|---|
| Migrations `0003`, `0006` et `0008` | Une migration appliquée ne se modifie jamais ; `0013` corrige leurs textes dans la base |
| Catalogue v5, classeur de revue, note de revue | Documents historiques |
| `agent_surprise_V0.ipynb` (3 mentions) | À voir avec son auteur |
| Conversations enregistrées avec l'Assistant | Anciennes réponses, non modifiées |
| Desk personnalisé (cookie de session) | Peut afficher une erreur jusqu'à la fermeture du navigateur |

Les taux 10 ans qui composent l'écart `D-1017` (`IT-CALC-BTPBUND10Y`) n'avaient pas de ligne au catalogue, seulement un ancien code. La v6 leur en donne une :

| Ancien code | Nouveau code | Identifiant |
|---|---|---|
| `D-0361` | `D-1023` | `IT-OTC-BTP10Y` |
| `D-0355` | `D-1024` | `DE-OTC-BUND10Y` |

Ils ne sont pas dans la table de traduction : la base ne contient pas encore ces deux séries, et la revue garde leurs anciens codes.
