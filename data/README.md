# Données

## Où est le catalogue de données ?

Le catalogue (*Data Catalogue - Fixed Income*, anciennement *Data Table*) n'est pas dans ce dépôt. Le dépôt est public et le classeur contient des références internes à ne pas publier.

1. Récupérez-le sur le drive privé de l'équipe.
2. Copiez-le dans `data/local/sources/`, sans le modifier.
3. Lancez `python -m db catalogue` depuis la racine du projet (la bibliothèque Python `openpyxl` est nécessaire).

La version à utiliser est indiquée dans [`db/catalogue_active.toml`](../db/catalogue_active.toml). Un autre fichier, même avec le bon nom, est refusé.

## Nom des versions

`Data Catalogue - Fixed Income - v6.xlsx`, avec de simples traits d'union (`-`).

- Seul le numéro change : `v6`, `v7`… Le plus grand numéro approuvé est le plus récent.
- Pas de « ALL », « final », « new » ni de date.
- Un brouillon se termine par `- DRAFT` : `Data Catalogue - Fixed Income - v7 - DRAFT.xlsx`.
- On ne modifie jamais une version approuvée : on crée la suivante.
- Sur le drive, les anciennes versions vont dans le dossier `Archive`.

`CENTRALE_FINAL_QUANT_REVIEW.xlsx` n'est pas une version du catalogue. Ne le renommez pas : le chargement de la base cherche ce nom exact.
