# Vintages et révisions : règles du projet

> **Statut : brouillon, à valider.** Les points non tranchés sont dans la dernière section. Tant qu'ils y sont, ils ne sont pas des règles.
>
> Le stockage par publications complètes est prêt dans la base, mais **aucune série ne l'utilise encore** : voir « État actuel ».

Ce document dit comment traiter un chiffre publié plusieurs fois. Il s'adresse à toute personne et à tout agent qui utilise les données. Le modèle de la base et les requêtes SQL sont dans [database/point-in-time.md](database/point-in-time.md), la collecte dans [database/ingestion.md](database/ingestion.md).

## Vocabulaire

| Mot | Sens |
|---|---|
| **Période** | Le mois, le trimestre ou le jour que le chiffre décrit. Ce n'est pas la date de publication |
| **Vintage** | Les valeurs rendues publiques par une publication précise, à une date précise |
| **Publication complète** | Tout ce qu'un producteur publie en une fois pour un groupe de séries, mois inchangés compris |
| **Numéro d'estimation** | 1re, 2e ou 3e estimation d'un mois, **calculée** en comptant les publications. Emploi américain seulement |
| **Marque de révision annuelle** | Dit qu'une valeur a été changée par la révision annuelle. Séparée du numéro |
| **Étiquette** (`release_stage`) | Stade écrit au chargement, pour les séries de l'ancien stockage |
| **Révision** | Un changement que le producteur appelle lui-même « révision » |
| **Réparation** | Nous avions mal chargé une publication : nouvelle copie, l'ancienne est gardée mais n'est plus lue. Ce n'est pas une révision |
| **Correction** | Un changement constaté chez le fournisseur sur une valeur déjà stockée, daté du jour où nous l'avons vu |
| **Republication** | Une nouvelle version publiée par le producteur pour la même période, par exemple l'€STR le jour même |

Le stade et la politique de révision sont deux informations différentes. Le stade décrit **une valeur**. La politique décrit **la série** : est-elle révisée, quand, et jusqu'où dans le passé ?

## Règles

1. **Ne rien écraser.** Une valeur révisée s'ajoute à côté de l'ancienne, avec sa date de publication.
2. **Utiliser ce qui était connu.** Pour une analyse à une date donnée, prendre la dernière valeur publiée avant ou à cette date.
3. **Calculer une variation dans un seul vintage.** Les deux niveaux doivent être ceux connus à la même publication. Sinon, la révision du mois précédent est comptée comme une création d'emplois ou une hausse de prix.
4. **Comparer une surprise à la première publication.** Le consensus portait sur ce chiffre, pas sur une valeur révisée.
5. **Dire quand l'historique est révisé.** Il peut servir à une lecture rétrospective, annoncée comme telle. Il ne sert jamais à valider une prévision.
6. **Suivre la définition du producteur.** « Révisée » dans le catalogue reprend le sens que lui donne le producteur de la série.
7. **Une série, une ligne.** Les versions successives d'une même série restent sur une seule ligne du catalogue. Les étiquettes les distinguent. Deux lignes se justifient quand le producteur publie deux chiffres distincts, comme l'inflation flash et définitive d'Eurostat.
8. **Ne pas deviner.** Si une valeur manque, le dire et s'abstenir. Un mois jamais publié est approuvé par une personne, avec une raison ; il n'est jamais rempli.
9. **Vérifier avant de montrer.** Une publication reste invisible tant qu'elle n'a pas été comparée à la source.
10. **Ne jamais soustraire deux niveaux du même stade.** Deux premières estimations viennent de deux publications : leur différence n'est pas une variation.

## Quelle version utiliser ?

| Question | Version | Outil de l'agent |
|---|---|---|
| Que savait-on à cette date ? | La dernière connue à cette date | `get_observations` avec `as_of` |
| De combien le chiffre a-t-il varié ? | Deux mois de la même publication | `get_change` |
| Quelle variation a été annoncée ce jour-là ? | La publication de la 1re estimation | `get_change` avec `estimate = 1` |
| Quelle était la surprise ? | La première publiée | `get_surprises` |
| De combien le chiffre a-t-il été révisé ? | Toutes, dans l'ordre | `get_revisions` |
| Que vaut le chiffre aujourd'hui ? | La plus récente | `get_observations` sans `as_of` |

Une réponse qui cite un chiffre révisable donne sa période, sa date de publication et son stade.

## Exemple (chiffres inventés)

| Publication | Novembre | Décembre | Janvier |
|---|---|---|---|
| Janvier | 10 000 | 10 050 | |
| Février, avec la révision annuelle | 9 000 | 9 050 | 9 170 |

- Dans la publication de février : 9 170 − 9 050 = **+120**. C'est la bonne variation de janvier.
- En mélangeant les publications : 9 170 − 10 050 = −880. C'est la révision annuelle, pas l'économie.
- En février, 9 050 est la **2e estimation** de décembre **et** porte la **marque annuelle**. Les deux informations coexistent.

## État actuel

- La base sait stocker, vérifier, réparer et lire des publications complètes. Tout est testé avec des chiffres inventés.
- La collecte de l'emploi et de l'inflation américains par publications complètes est écrite mais **inactive** ([database/ingestion.md](database/ingestion.md)). Restent à faire : vérifier les droits de stockage et faire un essai sur données réelles.
- En attendant, `D-1007` (`US-BLS-NFP-P1`), `D-1001` (`US-BLS-CPI-HEA-SA`), `D-1003` (`US-BLS-CPI-COR-SA`) et `D-1008` (`US-ISM-PMIMFG`) gardent l'ancien stockage, où des valeurs révisées portent à tort l'étiquette `p1`. Ne pas s'y fier. Les valeurs et les dates sont justes, et `get_change` fonctionne.

## Cas par série

| Série | Ce qui change après publication | Dans la base |
|---|---|---|
| `D-1007` (`US-BLS-NFP-P1`, `US-BLS-NFP` à partir de la v7) | Deux révisions mensuelles, puis une révision annuelle | Toutes les versions, sur une seule ligne |
| `D-1001` (`US-BLS-CPI-HEA-SA`), `D-1003` (`US-BLS-CPI-COR-SA`) | Révision annuelle en février, sur cinq ans | Toutes les versions |
| `D-1002` (`US-BLS-CPI-HEA-NSA`), `D-1004` (`US-BLS-CPI-COR-NSA`) | Pas de révision programmée ; correction en cas d'erreur | Toutes les versions |
| `D-1005` (`EZ-ESTAT-HICP-FLASH`), `D-1006` (`EZ-ESTAT-HICP-FINAL`) | Rarement : erreur, ou changement de méthode pour le définitif. Passer du flash au définitif n'est pas une révision | Première valeur publiée seulement |
| `D-1019` (`US-ATLFED-GDPNOW`) | Recalculée à chaque mise à jour, jusqu'au PIB | Toutes les versions |

Pour les autres séries, la collecte garde une valeur par période et enregistre un changement ultérieur comme correction.

## Points à trancher

- **`D-1011` (`EZ-ECB-ESTR`)** : comment décrire la republication du jour même ?
- **Séries de substitution** : où décrire les règles de révision de la série réellement stockée ?
- **Changements anciens** : la plupart des séries ne sont relues que sur 45 jours environ, et les corrections de l'inflation européenne ne sont pas captées. Faut-il une relecture complète et une autre source Eurostat ?
- **`D-1008` (`US-ISM-PMIMFG`)** et **`D-1019` (`US-ATLFED-GDPNOW`)** : faut-il aussi les stocker par publications complètes ?
- **Collecte arrêtée** : quand une publication récente manque parce que la collecte s'est arrêtée, la lecture continue avec un avertissement. Faut-il plutôt la refuser à partir de la date prévue au calendrier ?

## Limites connues

- Les séries dont la source ne garde pas les versions passées, comme `D-1005` (`EZ-ESTAT-HICP-FLASH`) et `D-1006` (`EZ-ESTAT-HICP-FINAL`), n'offrent pas de garantie de publication commune : `get_change` l'indique.
- ALFRED ne dit pas si un changement sans nouveau mois vient du producteur ou d'une correction technique de l'archive. Il est stocké comme une révision intermédiaire.
- La révision annuelle est déduite. Deux mois publiés ensemble en début d'année peuvent la déclencher à tort.
