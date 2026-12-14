# Design : identité visuelle du site

Référence pour toute nouvelle vue ou tout nouveau widget. Les jetons et les commandes partagées sont dans [frontend/style.css](../frontend/style.css) (`:root`), la coque (rail, bandeau, palette, connexion) dans [frontend/app/app.css](../frontend/app/app.css), le Desk et ses widgets dans [frontend/dashboard/dashboard.css](../frontend/dashboard/dashboard.css). Le contexte de design lu par 21st est dans [.21st/design.json](../.21st/design.json).

## 0. Réglages

VARIANCE 3 · MOTION 4 · DENSITY 8

Direction « Cockpit » : un poste de travail de stratégiste taux, dans l'esprit d'un terminal de marché. On veut lire vite, beaucoup de chiffres, sans effet. Une mise en page régulière, dense, laisse la place aux données.

## 1. Atmosphère

Fond graphite, presque noir. Les panneaux se touchent, séparés par un filet d'un pixel : pas de cartes arrondies, pas d'espace perdu entre elles, aucune ombre au repos. Les barres de titre sont en capitales, en chasse fixe, petites. Une seule couleur d'accent, un turquoise grisé, réservée à ce qui est vivant ou actif : la valeur qui vient d'arriver, l'élément sélectionné, le focus. Tous les chiffres sont en chasse fixe et alignés. Le texte reste en anglais dans l'interface, la documentation en français.

## 1b. Élément signature

**Le tampon de vintage** : chaque valeur affichée porte sa date de publication, au format `14 Dec 11:15 UTC`, précédée d'un point. Quand une nouvelle valeur arrive par le flux live, le tampon s'allume en turquoise, puis s'éteint en quelques secondes.

Il vient du métier : la base est point-in-time, et le stratégiste a besoin de savoir *quand* une information est devenue connue. Aucun tableau de bord générique ne montre cela. On le retrouve sur les tuiles de valeur, dans la légende des courbes, dans le fil des publications et dans l'en-tête du Desk. Le bandeau live applique la même règle : une valeur qui arrive s'allume, puis s'éteint.

## 2. Palette

| Nom | Hex | Rôle |
|---|---|---|
| Canvas | `#0c0f11` | Fond de page. Jamais `#000`. |
| Chrome | `#0f1315` | Rail, bandeau live, barres fixes. |
| Panel | `#13171a` | Fond des widgets. Surface de référence des graphiques. |
| Panel 2 | `#171c1f` | Champs, menus, survol léger. |
| Rule / Rule strong | `#232a2e` / `#2f373c` | Filets, bordures. |
| Text / Muted / Faint | `#e8ecec` / `#97a3a7` / `#6b777c` | Texte principal, secondaire, métadonnées. |
| Accent | `#86c9cc` | Seule couleur d'accent : live, sélection, focus. Encre `#0b1516` dessus. |
| Up / Down | `#7fc4a4` / `#e39b9b` | Hausse et baisse, toujours avec une flèche. |
| Warn | `#d9a75a` | Avertissements (`proxy`, donnée ancienne), toujours avec un libellé. |

**Séries d'une courbe**, dans cet ordre fixe et jamais recyclé : `#4a9cf0`, `#ec7a3c`, `#22b393`, `#c99130`. Une courbe a 4 séries au plus, donc jamais de cinquième couleur. La couleur suit la série : en retirer une ne repeint pas les autres. La palette passe le validateur du skill `dataviz` sur la surface Panel (`--mode dark`) : bande de luminosité, saturation, séparation pour les daltonismes, contraste.

**Vues du moteur de régime** (`--view-pos`, `--view-neg`) : bleu `#4a9cf0` pour une vue positive (surpondérer), orange `#ec7a3c` pour une vue négative, les deux premières couleurs de séries, déjà validées ensemble. Ce n'est ni une hausse ni une baisse : le vert et le rouge de Up / Down n'y servent pas. Le score signé est toujours écrit à côté de la barre.

**Quadrants du régime** (onglet Back-test, [frontend/backtest/model.ts](../frontend/backtest/model.ts)) : quatre familles, sans bleu ni orange, déjà pris par les vues.

| Quadrant | Hex |
|---|---|
| Overheating | `#b59a26` |
| Goldilocks | `#137738` |
| Stagflation | `#dd74a0` |
| Slowdown | `#6466bb` |
| Undetermined | `#3a4347`, hachuré |

Les variantes désinflationnistes (Disinflationary goldilocks, Disinflationary slowdown) gardent la couleur de leur famille avec des hachures à 45°. Le jeu passe le validateur du skill `dataviz` en mode sombre, toutes paires, sur la surface Panel (écart minimal 12,2 pour les daltonismes, 20,7 en vision normale). Le nom du quadrant est toujours écrit : au-dessus de la bande, dans la légende et dans les lectures.

## 3. Typographie

- **Geist** (variable) pour tout le texte. Hiérarchie par la graisse et la couleur, pas par la taille.
- **Geist Mono** (variable) pour les chiffres, codes de série, dates et tampons. `font-variant-numeric: tabular-nums` partout où des chiffres s'alignent.
- Les polices sont servies avec le site (`@fontsource-variable/*`), sans appel à un service externe.
- Interdits : Inter, polices à empattements, titres géants.

## 4. Composants

- **Widget** : panneau sans rayon, tracé d'un filet de 1 px tout autour ; deux voisins ne montrent qu'une ligne. Barre de titre de 32 px : icône du type (remplacée par une poignée au survol), titre en capitales Geist Mono 11 px, réglages toujours visibles (période d'une courbe), puis actions qui n'apparaissent qu'au survol ou au focus (variation, tableau, séries, retrait). Toujours visibles sur écran tactile. Une ombre et un filet d'accent seulement pendant le glisser-déposer ; un filet d'accent bref à l'arrivée d'un nouveau widget.
- **Valeur clé** : le nombre en grand, l'unité en plus petit à côté ; la variation dans une pastille teintée avec une flèche ; une mini-courbe en dégradé avec un point sur la dernière valeur.
- **Rail** : icônes de 36 px, vue active marquée d'une barre d'accent ; une info-bulle nomme chaque icône. Recherche, invitation et compte en bas.
- **Bandeau live** : 34 px, chasse fixe. Zone, libellé, valeur, variation avec ▲ ou ▼. Bouton pause.
- **Barre divergente −4…+4** (vues par segment du régime) : filet horizontal, trait central plus marqué pour 0, barre qui part du centre, score signé en chasse fixe à droite ; pointillés quand le moteur n'a pas de vue. Les « pourquoi » (conditions ✓/✗/?, règles) se déplient sur place avec `<details>`.
- **Palette ⌘K** : champ en haut avec `esc`, groupes en capitales, lignes avec une pastille (icône ou zone), un titre, une ligne de détail et le raccourci à droite ; ligne active marquée d'un filet d'accent à gauche ; pied avec les touches.
- **Volet agent** : colonne de 420 px (340 à 720) à droite de la vue, fond Chrome, filet à gauche, bord à tirer. En-tête de 48 px (titre du fil, « read-only · saved to your account », History, New, fermer), puce « On screen » pour le contexte d'écran, tours de l'agent, saisie en bas. Par-dessus la vue avec un voile sous 1 180 px, plein écran sous 760 px. Entrée par un léger glissement, sous `prefers-reduced-motion: no-preference`.
- **Back-test** : chiffres clés en rangée de tuiles jointives ; graphiques sur un même axe des mois, une piste par unité avec son titre en capitales au-dessus (marché, vue −4…+4 en barres bleu/orange, points captés cumulés en accent), réticule commun à tous les graphiques, trait plein pour le mois ouvert ; bandes de quadrant de 16 px séparées par 2 px de surface.
- **Portfolio** : même grammaire que le back-test (tuiles jointives, panneaux à en-tête mono). Saisie en Geist Mono sur `--panel-2` ; nom du portefeuille et cellules du tableau modifiables en place (filet au survol, fond et focus d'accent à l'édition) ; part de chaque ligne en barre d'accent de 6 px ; vues du moteur avec la barre divergente ; étoile pleine en accent pour un favori, favori en tête de liste ; portefeuille ouvert marqué d'un filet d'accent à gauche.
- **Boutons** : rayon 3 px, retour tactile en `:active` (léger enfoncement), focus visible à l'accent. Pas de halo. Le bouton d'envoi de l'agent est rond.
- **Champs** : libellé au-dessus, aide en dessous, erreur sous le champ. Pas de libellé flottant.
- **Chargement** : squelettes aux dimensions du contenu. Jamais de spinner circulaire.
- **Vide** : dire quoi faire (« Plot one to four series from the database… »), avec le bouton qui le fait (« Choose series »).
- **Erreur** : message en ligne dans le widget concerné, le reste du Desk continue.
- **Icônes** : `lucide-react`, taille 16, trait 1,6, partout. Jamais d'emoji.
- **Dialogues** : `<dialog>` natif (`showModal`), focus sur le premier champ, `Échap` pour fermer.

## 5. Mise en page

- Coque : rail de 56 px à gauche, bandeau live de 34 px en haut, la vue dessous, le volet agent à droite quand il est ouvert. La vue occupe toute la largeur restante, sans marge ; ses graphiques suivent leur conteneur (requêtes de conteneur, `ResizeObserver`), pas la fenêtre.
- Grille de 12 colonnes, rangées de 36 px, un pixel entre les panneaux. Le Desk par défaut met une rangée de valeurs clés en haut, puis une grande courbe à côté du fil, puis une courbe et un agent côte à côte.
- Graphiques : **jamais deux axes verticaux**. Deux unités, deux panneaux. Grille et axes discrets, légende au-dessus de la courbe (pastille de couleur et nom), point sur la dernière valeur. Réticule et infobulle au survol, navigation au clavier, vue tableau.
- Sous 760 px : le rail devient une barre de 48 px en haut (sans le bouton d'invitation ; sans la marque sous 420 px), les widgets s'empilent sur une colonne, sans glisser-déposer, les sélecteurs de période se replient et la palette cache les raccourcis clavier. Aucune barre de défilement horizontale : les tableaux larges défilent dans leur cadre.
- Hauteurs relatives à l'écran en `dvh`, jamais en `vh`.

## 6. Mouvement

CSS seulement, aucune bibliothèque d'animation. On n'anime que `transform` et `opacity`, plus la lueur du tampon. Les animations sont toutes sous `@media (prefers-reduced-motion: no-preference)`, et le contenu est visible sans elles. Les seules animations sont l'arrivée d'une valeur (tampon, point de fin de courbe, élément du bandeau), le point « live », le défilement du bandeau (`transform`, arrêté au survol, au focus ou par le bouton pause, remplacé par une bande immobile sans animation), le filet d'accent d'un nouveau widget et le scintillement des squelettes.

## 7. Interdits

Emojis. Inter. Empattements. `#000`. Halos et néons, violet « IA ». Dégradés de texte. Curseurs personnalisés. Éléments qui se chevauchent. Trois cartes identiques côte à côte. Noms factices (« John Doe », « Acme »). Chiffres ronds inventés. Formules creuses (« Elevate », « Seamless », « Unleash »). Double axe. Couleur seule pour porter un sens (toujours une flèche, une étiquette ou un libellé).
