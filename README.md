# Kit de l’atelier

Kit de démarrage de l’atelier de Centrale Marseille.

**Sujet libre** : chaque équipe choisit son projet, son approche, ses outils et son interface.

Le kit est un point de départ facultatif : un jeu de données de marché avec un portefeuille fictif, une API Python qui les sert et un tableau de bord d’exemple. Vous pouvez le prolonger, le détourner ou repartir de zéro.

## Démarrer

Dans chaque groupe, une personne crée un fork pour le groupe et invite les autres membres. Clonez ce fork et ouvrez le dossier dans Orca. Utilisez Node.js 24, npm et Python 3.9 ou supérieur (commande `python3`). Le backend utilise la bibliothèque standard de Python.

```sh
npm ci
npm run dev
```

Ouvrez l’adresse locale affichée par Vite. **Investment** compare le portefeuille fictif à son indice de référence par titre, secteur et pays. **Research** permet de filtrer l’univers et d’ouvrir les fiches FMP. En local, Vite démarre avec le serveur de données et lui transmet la requête `/api/workshop.json`.

| Dossier | Rôle |
| --- | --- |
| `frontend/` | Navigation, tableau de bord, fiches émetteurs et types du JSON de l’API |
| `backend/` | API Python, validation des CSV, calcul des expositions et export JSON |
| `data/research/` | Instantané CSV et dictionnaire |

Pour lancer seulement l’API, utilisez `npm run dev:backend`, puis ouvrez `http://127.0.0.1:4178/api/workshop.json`.

## Travailler en équipe

1. Vérifiez le nom du fork avec `git remote get-url origin` et votre connexion GitHub avec `gh auth status`. Connectez-vous via `gh auth login --web --git-protocol https` si nécessaire.
2. Faites créer la première issue dans votre fork depuis Orca avec le skill `github-issues`. Si l’onglet Issues manque, le propriétaire l’active dans **Settings → General → Features**.
3. Travaillez sur une branche, relisez le diff, puis utilisez le skill `git-commit`. Ouvrez la PR vers le `main` de votre fork. Une autre personne relit et teste le changement.
4. Si vous voulez visualiser les branches dans Orca, cherchez **Git Graph** dans **Settings → Plugins**. Les deux skills de travail sont versionnés dans le dépôt. Codex et OpenCode les trouvent sous `.agents/skills/`, Claude Code sous `.claude/skills/`.

```sh
npm test
npm run build
```

## Données

Les [CSV de recherche](data/research/) sont inclus dans le clone. Ils donnent les indicateurs de synthèse des 209 émetteurs et les poids des 211 constituants du benchmark. Le fichier [positions.csv](data/research/positions.csv) contient 12 positions fictives. Le portefeuille est entièrement fictif. Le [dictionnaire](data/research/README.md) précise les colonnes, leurs unités et le traitement des données manquantes. Placez les exports dont l’usage est limité dans `data/local/`, en dehors du front public et selon les droits des sources. Gardez les clés d’API (modèles, fournisseurs de données) dans l’environnement de votre serveur ou de votre script local, jamais dans le code.

## Publier une démo

Sur votre fork public, le propriétaire active **Actions**, puis choisit **GitHub Actions** dans **Settings → Pages → Build and deployment → Source**. Dans **Actions → Déployer sur GitHub Pages**, lancez **Run workflow** sur `main`.

Le job publie le dossier `dist/`. Son résultat contient le lien public. Les merges suivants dans `main` redéploient le front. GitHub Pages sert des fichiers statiques. Pendant le build, le backend génère `dist/api/workshop.json` avec la même structure que l’API locale. Le front lit ce fichier dans la démo publiée. Pour la soutenance, faites tourner en local les appels qui demandent une clé. Si vous publiez un scénario préenregistré, indiquez-le dans votre interface.

## Déploiement sur notre serveur

Chaque push sur `main` lance aussi **Déployer sur commercial.nuptialogos.fr** ([deploy-server.yml](.github/workflows/deploy-server.yml)). Le job lance les tests, construit `dist/`, l’envoie par rsync dans `/var/www/macroadvisor/releases/` puis fait pointer le lien `current` sur la nouvelle version. Le serveur garde les cinq dernières versions. Le site est servi sur <https://macroadvisor.centrale.andrieu.pro>.

Le serveur ne contient que des fichiers statiques. Caddy les sert et gère seul les certificats HTTPS. Sa configuration de référence est dans [deploy/Caddyfile](deploy/Caddyfile). Le job se connecte avec l’utilisateur `deploy`, qui n’accepte que sa clé SSH dédiée. Cette clé et l’empreinte du serveur sont stockées dans les secrets du dépôt, `DEPLOY_SSH_KEY` et `DEPLOY_KNOWN_HOSTS`, et ne sont jamais versionnées. Le DNS de `macroadvisor.centrale.andrieu.pro` doit rester en « DNS only » chez Cloudflare.

## Soutenance de janvier

Présentez votre projet sur un cas concret : le problème choisi, ce que vous avez construit, comment vérifier un résultat important et quel choix a le plus compté. Pour la séance de démarrage, visez un premier parcours utilisable et une PR qui permet de reprendre le travail.
