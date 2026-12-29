# Journal des décisions

Ce fichier garde la raison des choix techniques : ce qu'on a retenu, ce qu'on a écarté et pourquoi. La plus récente est en haut.

On ne réécrit pas une décision passée. Si elle change, on en ajoute une nouvelle et on marque l'ancienne « remplacée ».

## Modèle

```md
## AAAA-MM-JJ : titre
- **Statut** : à décider, retenue ou remplacée par …
- **Question** :
- **Options** :
- **Choix** :
- **Raisons** :
- **À revoir si** :
```

## 2026-12-29 : publications complètes et numéro d'estimation calculé

- **Statut** : retenue ; en place dans la base, collecte pas encore activée
- **Question** : comment stocker les versions successives d'un chiffre révisé, et savoir s'il s'agit de la 1re, 2e ou 3e estimation ?
- **Options** : A, garder seulement les valeurs modifiées, avec des étiquettes écrites au chargement ; B, garder chaque publication en entier et calculer le numéro.
- **Choix** : B, pour l'emploi et l'inflation américains.
- **Raisons** : une variation se lit dans une seule publication ; un mois oublié se voit ; un numéro calculé ne peut pas contredire les dates. La publication de février de l'emploi est à la fois une 2e estimation et la révision annuelle : le numéro et la marque annuelle sont deux informations séparées.
- **Limite** : plus de lignes, et une révision annuelle déduite des valeurs, car ALFRED ne la signale pas.
- **À revoir si** : un producteur publie lui-même un numéro d'estimation ou une marque de révision.

## 2026-12-29 : tables brutes fermées à l'agent

- **Statut** : retenue
- **Question** : `run_sql` doit-il lire `obs.observation` et `obs.vintage` ?
- **Options** : A, oui, avec une consigne dans le prompt ; B, non, seulement les fonctions et les vues contrôlées.
- **Choix** : B.
- **Raisons** : ces tables gardent les copies fausses, annulées ou non vérifiées. Un droit retiré ne peut pas être oublié, une consigne oui.
- **Conséquence** : l'agent garde toutes les valeurs et toutes les versions valides par ses outils.

## 2026-12-29 : date imposée à un agent testé

- **Statut** : retenue ; en place dans la base, pas encore reliée à un agent
- **Question** : comment tester l'agent sur le passé sans qu'il voie la suite ?
- **Options** : A, lui demander de respecter une date ; B, un login séparé, dont la date est posée par un autre login et contrôlée par la base.
- **Choix** : B (schéma `exam`, migration 0015).
- **Raisons** : une consigne peut être oubliée ou contournée, un droit absent non.
- **Limite** : ne couvre que les séries stockées par publications complètes, pas la recherche web ni les documents.

## 2026-12-28 : une seule ligne pour toutes les versions de l'emploi américain

- **Statut** : retenue, à appliquer dans la v7 du catalogue
- **Question** : où décrire les 2e et 3e estimations et la révision annuelle de `D-1007` (`US-BLS-NFP-P1`) ?
- **Options** : A, une ligne pour toutes les versions ; B, quatre lignes (P1, P2, P3, révision annuelle).
- **Choix** : A, avec un document qui fixe les règles sur les vintages et les révisions ([vintages-et-revisions.md](vintages-et-revisions.md)).
- **Raisons** : c'est une seule série du BLS, révisée dans le temps. Les étiquettes distinguent les versions.
- **Conséquence** : `D-1007` devient `US-BLS-NFP` dans la v7, car « P1 » désigne seulement la première estimation. Le code ne change pas. Le nom actuel reste valable jusque-là.

## 2026-12-28 : étiquettes exactes pour les révisions

- **Statut** : remplacée par « 2026-12-29 : publications complètes »
- **Question** : comment étiqueter dans la base les publications successives d'un même mois ?
- **Options** : A, étiquettes exactes ; B, seulement « première » ou « révisée » ; C, ne rien changer.
- **Choix** : A.
- **Raisons** : aujourd'hui, une publication qui apporte un nouveau mois donne l'étiquette « première estimation » à toutes ses valeurs, même aux mois révisés. Les valeurs et les dates sont justes, l'étiquette non.
- **Séries** : `D-1007` (`US-BLS-NFP-P1`), `D-1001` (`US-BLS-CPI-HEA-SA`), `D-1003` (`US-BLS-CPI-COR-SA`) et `D-1008` (`US-ISM-PMIMFG`, série de substitution).
- **Conséquence** : convertir les étiquettes déjà stockées en même temps que le code, sinon les valeurs seraient enregistrées en double. Si l'estimation ne peut pas être identifiée, utiliser `unspecified` sans deviner.

## 2026-12-28 : sens de « Révisée » dans le catalogue

- **Statut** : retenue, à appliquer dans la v7 du catalogue
- **Question** : quand une valeur est-elle « révisée » ?
- **Options** : la définition de chaque producteur ; tout changement ultérieur du chiffre.
- **Choix** : la définition de chaque producteur.
- **Raisons** : les producteurs n'emploient pas le mot de la même façon. Pour Eurostat, remplacer le flash par le chiffre définitif n'est pas une révision, mais corriger une erreur en est une. Pour le BLS, les 2e et 3e estimations de l'emploi sont des révisions.
- **Conséquence** : « Oui » pour `D-1005` (`EZ-ESTAT-HICP-FLASH`, deux flashs corrigés en 2026), pour `D-1006` (`EZ-ESTAT-HICP-FINAL`, qui était à « Non ») et pour `D-1007` (`US-BLS-NFP-P1`).

## 2026-12-28 : renuméroter les codes du catalogue

- **Statut** : retenue, appliquée
- **Question** : que faire des codes `D-XXXX`, attribués à titre d'exemple ?
- **Options** : garder les 22 codes et fixer une règle pour les suivants ; tout renuméroter ; réserver des plages par thème.
- **Choix** : tout renuméroter à partir de `D-1001`, au même format, dans une branche séparée.
- **Raisons** : une suite sans trou ; un ancien code ne peut pas désigner une autre donnée ; plus simple avant d'ajouter les lignes de la Fed.
- **Code ou identifiant** : un programme utilise le code, permanent ; une personne ou le Strategist voit aussi l'identifiant. Dans le code du projet, l'identifiant est écrit en commentaire à côté du code, et un contrôle vérifie les paires.
- **Correspondance et détail** : [renumerotation-codes.md](renumerotation-codes.md).

## 2026-12-27 : partage du catalogue avec l'équipe

- **Statut** : retenue
- **Question** : comment donner le catalogue à toute l'équipe, alors que le dépôt GitHub est public ?
- **Options** : dossier privé partagé ; dépôt Git privé séparé ; version publique nettoyée dans ce dépôt.
- **Choix** : dossier privé partagé. Le dépôt indique seulement quelle version est la bonne (`db/catalogue_active.toml`) ; chacun copie le fichier dans `data/local/sources/` et lance `python -m db catalogue`.
- **Raisons** : le classeur contient des références internes à ne pas publier, et Git garderait les anciennes versions même après suppression. L'empreinte garantit que tout le monde a le même fichier.
- **Nom** : `Data Catalogue - Fixed Income - v6.xlsx`. « Data Catalogue » remplace « Data Table ». Règles complètes : [data/README.md](../data/README.md).
- **À revoir si** : l'équipe veut l'historique détaillé des changements ou une version publique.

## 2026-12-27 : langue et identifiants du catalogue

- **Statut** : retenue
- **Question** : faut-il traduire le catalogue en anglais, et quel identifiant utiliser dans PostgreSQL ?
- **Choix** : le catalogue reste en français. PostgreSQL utilise le même *Identifiant* que le catalogue actif, avec des abréviations anglaises (`US-FED-FFR`).
- **Raisons** : pas de risque de traduction ; une seule clé entre le catalogue et la base.
- **Contrôle** : `python -m db catalogue`.
- **Règle** : toute incohérence dans la colonne *Identifiant* est signalée, car elle trompe le Strategist.
- **Fed** : pour les discours, interviews, recherches et enquêtes, une ligne par producteur (la Fed et chaque Fed régionale), car leur importance pour le marché n'est pas la même. Chaque Fed régionale a sa propre abréviation, comme dans le catalogue actuel : `US-NYFED-SPEECH`. Écarté : un bloc de région (`US-FED-NY-SPEECH`), qui aurait créé une exception à la règle `GÉO-PRODUCTEUR-SÉRIE`.
- **Président de la Fed** : ses discours et ses interviews ont leur propre ligne, `US-FED-SPEECH-CHAIR` et `US-FED-INTERVIEW-CHAIR`, car *Priorité* n'a qu'une valeur par ligne. `US-FED-SPEECH` et `US-FED-INTERVIEW` couvrent les autres membres du Board. Le suffixe `CHAIR` désigne la fonction, pas la personne.
- **Lignes** : une Fed régionale n'a une ligne que pour les types de documents dont on dispose. Les 12 abréviations sont fixées dans [database/loading.md](database/loading.md). Écarté : créer les 48 lignes d'avance, dont certaines décriraient des documents absents.
- **Feuilles** : chaque Fed régionale figure dans *Producteurs* (l'auteur) et dans *Fournisseurs* (son site et ses conditions d'utilisation).
- **BCE** : `BCE` devient `ECB` dans la prochaine version du catalogue et dans le projet.
- **Reste à décider** : les 7 séries du moteur absentes du catalogue ; les séries dont la base stocke un substitut.

## 2026-12-27 : contrôle indépendant du travail de Claude

- **Statut** : retenue
- **Question** : comment contrôler le travail sans le redemander à chaque fois ?
- **Choix** : des scripts d'abord, puis un agent `verifier` en lecture seule (`.claude/agents/verifier.md`) pour le code, le catalogue et les documents importants.
- **Raisons** : un script donne toujours le même résultat ; l'agent juge ce qu'un script ne peut pas juger, sans connaître le raisonnement de l'auteur.
- **Limite** : il peut partager les erreurs du modèle qu'il contrôle. La relecture humaine reste nécessaire.

## 2026-12-27 : valeurs du catalogue pour les documents texte

- **Statut** : retenue
- **Question** : qu'écrire quand une colonne ne convient pas à un texte de la Fed ?
- **Choix** : « Not a figure » pour *Correction saisonnière*, *Unité*, *Marge d'erreur publiée* et *Mode de mesure*. Pour *Nature*, « Interview » pour les interviews et « Publication de banque centrale » pour les autres textes de la Fed.
- **Raisons** : dire en peu de mots que la ligne n'est pas un chiffre. « Sans objet » n'est pas assez clair.

## 2026-12-27 : tout ce que l'agent utilise est décrit dans le catalogue

- **Statut** : retenue
- **Question** : où décrire les documents de la Fed, qui ne sont pas des séries de chiffres ?
- **Options** : une feuille « Documents » séparée ; des lignes dans la feuille *Données* du catalogue Excel.
- **Choix** : des lignes dans *Données*, avec les mêmes 62 colonnes, et les producteurs et fournisseurs dans leurs feuilles. Une ligne décrit un type de document ; les textes eux-mêmes sont dans PostgreSQL.
- **Raisons** : l'agent trouve dans un seul catalogue ce qu'est chaque donnée, qui la produit, qui la distribue et sa nature.
- **Règle** : une ligne par type de document (une pour tous les communiqués du FOMC, une pour toutes les minutes). Quand une colonne ne convient pas à une ligne, on n'écrit pas « Sans objet » : la cellule dit en quelques mots pourquoi.
- **Formulation retenue** : voir « valeurs du catalogue pour les documents texte ».

## 2026-12-27 : stockage des documents de la Fed

- **Statut** : retenue
- **Question** : où garder les documents de la Fed (communiqués, minutes, discours…) et comment Claude y accède ?
- **Options** : serveur MCP local avec ses propres fichiers ; chargement dans PostgreSQL ; recherche web en direct. Pour les originaux : dans Git, hors de Git, ou pas de copie.
- **Choix** : le texte dans PostgreSQL, au format Markdown, avec la date et l'heure de publication et le lien officiel. Le fichier d'origine (PDF ou page web) reste dans `data/local/`, hors de Git.
- **Raisons** : recherche dans les textes et filtre par date dans la base commune ; l'original permet de vérifier une citation. Git garde tout l'historique et alourdirait le dépôt, et certaines Fed régionales limitent la copie.
- **À vérifier avant de charger** : format du dossier `fed-documents`, droits de stockage et d'usage de chaque Fed régionale. Si la copie n'est pas permise, garder seulement le titre, la date et le lien.
- **À revoir si** : l'équipe a besoin de partager les fichiers d'origine.

## 2026-12-27 : garder PostgreSQL comme base commune

- **Statut** : retenue
- **Question** : faut-il garder PostgreSQL, en place depuis le 14/12/2026, ou changer de base ?
- **Options** : PostgreSQL, SQLite, DuckDB, MariaDB, fichiers CSV.
- **Choix** : PostgreSQL.
- **Raisons** : le site, l'ingestion et le moteur l'utilisent en même temps ; la base impose elle-même la lecture seule aux agents ; elle gère les valeurs datées et la recherche dans les textes ; en changer obligerait à réécrire tables, fonctions et tests.
- **À revoir si** : le volume ou l'hébergement devient un problème.
- **Note** : les raisons du choix d'origine ne sont pas documentées. Celles-ci justifient de la garder et restent à confirmer avec l'équipe.
