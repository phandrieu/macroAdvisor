# Accès API des séries Fixed Income

[api_sources.json](api_sources.json) donne, pour chacune des 22 séries du catalogue *Data Catalogue - Fixed Income* (anciennement *Data Table*), la route d'accès, l'unité, la licence et un appel de contrôle. Les appels ont été faits le 14 décembre 2026.

## Ce que contient chaque entrée

| Champ | Contenu |
| --- | --- |
| `statut_acces` | `direct` : la série du tableau. `substitut` : la série gratuite la plus proche, qui n'est pas la même donnée (voir `remarque`) |
| `route` | Fournisseur, URL, authentification, format, colonnes à lire, unité, limites |
| `vintages` | Comment obtenir la valeur telle qu'elle était connue à une date donnée |
| `alternative` | Autre route, ou la raison pour laquelle il n'y en a pas |
| `test` | Valeurs renvoyées par l'appel du 14/12/2026 |
| `licence` | Conditions de réutilisation lues chez le fournisseur |

## Bilan

- 13 séries ont un accès direct. Les 9 autres (ISM, future Bund, UST 10 ans on-the-run, indice TNX, future T-Note, spread BTP-Bund quotidien, Brent ICE et NYMEX, ZEW) n'ont pas de route gratuite compatible avec leur licence. Elles pointent vers un substitut.
- Yahoo Finance est écarté : ses conditions interdisent la collecte automatisée. Le fichier TNX du Cboe aussi : ses conditions n'autorisent qu'un usage personnel non commercial et interdisent le stockage sans accord écrit.
- Le Trésor US ne publie aucune condition de réutilisation. Le 10 ans passe donc par FRED (DGS10), marqué domaine public.
- Une seule clé est nécessaire, `FRED_API_KEY`, pour les vintages (ALFRED) des CPI, des NFP et des autres séries FRED. Sans elle, on ne récupère que la dernière version publiée.
- Le HICP n'a pas besoin de clé pour ses vintages : la table Eurostat `prc_hicp_fpd` contient à la fois le flash et le définitif tels que publiés la première fois.

## Corrections apportées au tableau

La v2 du tableau corrige les trois contradictions relevées par la note de revue : stade et révisions, republication de l'€STR, settlements. La v3, en attente de relecture, reprend les points ci-dessous. Les deux classeurs restent dans `data/local/sources/`, avec la liste des cellules modifiées.

- HICP : `prc_hicp_fp` s'arrête en décembre 2025. Les tables ECOICOP 2 `prc_hicp_fpd` et `prc_hicp_minr` couvrent 2026 et contiennent l'indice (I25) et le taux annuel (RCH_A).
- GDPNow : le 1,15 point du tableau est un RMSE, calculé sur la feuille TrackRecord de la Fed d'Atlanta.
- TNX : ni Yahoo ni le Cboe ne permettent le stockage. DGS10 sert de substitut.

## FRED

Le bloc `fred_api` du JSON donne les quatre appels utiles : valeur à une date, première publication, dates de publication et métadonnées. Ils ont été testés le 14/12/2026. Deux résultats confirment la note de revue :

- CPI SA : la valeur de juin 2025 passe de 321,500 (vintage du 31/01/2026) à 321,435 (vintage du 15/03/2026). La série est donc révisée et ne devrait pas être notée « Définitive ». La série NSA ne bouge pas.
- NFP : la variation P1 de novembre 2026 vaut −6 milliers à vintage commun, et −84 milliers si l'on mélange les vintages.

## Clés d'API

Gardez les clés dans les variables d'environnement, jamais dans le dépôt. `FRED_API_KEY` se crée gratuitement sur <https://fredaccount.stlouisfed.org/apikeys>. Une clé BLS v2 (`BLS_API_KEY`) n'est utile qu'au-delà de 25 requêtes par jour ou de 10 ans d'historique par requête.
