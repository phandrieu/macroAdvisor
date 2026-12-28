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

## 2026-12-28 : renuméroter les codes du catalogue

- **Statut** : retenue, pas encore appliquée
- **Question** : que faire des codes `D-XXXX`, attribués à titre d'exemple ?
- **Options** : garder les 22 codes et fixer une règle pour les suivants ; tout renuméroter ; réserver des plages par thème.
- **Choix** : tout renuméroter à partir de `D-1001`, au même format, dans une branche séparée.
- **Raisons** : une suite sans trou ; un ancien code ne peut pas désigner une autre donnée ; plus simple avant d'ajouter les lignes de la Fed.
- **Code ou identifiant** : un programme utilise le code, permanent ; une personne ou le Strategist voit aussi l'identifiant. Dans le code du projet, l'identifiant est écrit en commentaire à côté du code, et un contrôle vérifiera chaque paire.
- **Fichiers concernés** : [renumerotation-codes.md](renumerotation-codes.md).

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
