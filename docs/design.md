# Design : identité visuelle du site

Référence pour toute nouvelle vue ou tout nouveau widget. Les jetons sont dans [frontend/style.css](../frontend/style.css) (`:root`) et les composants du Desk dans [frontend/dashboard/dashboard.css](../frontend/dashboard/dashboard.css).

## 0. Réglages

VARIANCE 4 · MOTION 4 · DENSITY 7

C'est un poste de travail de stratégiste taux. On veut lire vite, beaucoup de chiffres, sans effet. Une mise en page régulière laisse la place aux données.

## 1. Atmosphère

Fond graphite, presque noir, filets fins, aucune ombre portée décorative. Une seule couleur d'accent, un turquoise grisé, réservée à ce qui est vivant ou actif : la valeur qui vient d'arriver, l'élément sélectionné, le focus. Tous les chiffres sont en chasse fixe et alignés. Le texte reste en anglais dans l'interface, la documentation en français.

## 1b. Élément signature

**Le tampon de vintage** : chaque valeur affichée porte sa date de publication, au format `14 Dec 11:15 UTC`, précédée d'un point. Quand une nouvelle valeur arrive par le flux live, le tampon s'allume en turquoise, puis s'éteint en quelques secondes.

Il vient du métier : la base est point-in-time, et le stratégiste a besoin de savoir *quand* une information est devenue connue. Aucun tableau de bord générique ne montre cela. On le retrouve sur les tuiles de valeur, dans l'en-tête des courbes, dans le fil des publications et dans l'en-tête du Desk.

## 2. Palette

| Nom | Hex | Rôle |
|---|---|---|
| Canvas | `#0c0f11` | Fond de page. Jamais `#000`. |
| Chrome | `#0f1315` | Bandeau, barres fixes. |
| Panel | `#13171a` | Fond des widgets. Surface de référence des graphiques. |
| Panel 2 | `#171c1f` | Champs, menus, survol léger. |
| Rule / Rule strong | `#232a2e` / `#2f373c` | Filets, bordures. |
| Text / Muted / Faint | `#e8ecec` / `#97a3a7` / `#6b777c` | Texte principal, secondaire, métadonnées. |
| Accent | `#86c9cc` | Seule couleur d'accent : live, sélection, focus. Encre `#0b1516` dessus. |
| Up / Down | `#7fc4a4` / `#e39b9b` | Hausse et baisse, toujours avec une flèche. |
| Warn | `#d9a75a` | Avertissements (`proxy`, donnée ancienne), toujours avec un libellé. |

**Séries d'une courbe**, dans cet ordre fixe et jamais recyclé : `#4a9cf0`, `#ec7a3c`, `#22b393`, `#c99130`. Une courbe a 4 séries au plus, donc jamais de cinquième couleur. La couleur suit la série : en retirer une ne repeint pas les autres. La palette passe le validateur du skill `dataviz` sur la surface Panel (`--mode dark`) : bande de luminosité, saturation, séparation pour les daltonismes, contraste.

## 3. Typographie

- **Geist** (variable) pour tout le texte. Hiérarchie par la graisse et la couleur, pas par la taille.
- **Geist Mono** (variable) pour les chiffres, codes de série, dates et tampons. `font-variant-numeric: tabular-nums` partout où des chiffres s'alignent.
- Les polices sont servies avec le site (`@fontsource-variable/*`), sans appel à un service externe.
- Interdits : Inter, polices à empattements, titres géants.

## 4. Composants

- **Widget** : panneau à filet de 1 px, rayon 12 px, sans ombre au repos ; une ombre seulement pendant le glisser-déposer. Son en-tête sert de poignée de glisser-déposer. Les actions (période, édition, suppression) sont des boutons-icônes à droite ; sur les tuiles de valeur, elles n'apparaissent qu'au survol ou au focus.
- **Boutons** : retour tactile en `:active` (léger enfoncement), focus visible à l'accent. Pas de halo.
- **Champs** : libellé au-dessus, aide en dessous, erreur sous le champ. Pas de libellé flottant.
- **Chargement** : squelettes aux dimensions du contenu. Jamais de spinner circulaire.
- **Vide** : dire quoi faire (« Plot one to four series from the database… »), avec le bouton qui le fait (« Choose series »).
- **Erreur** : message en ligne dans le widget concerné, le reste du Desk continue.
- **Icônes** : `lucide-react`, taille 16, trait 1,6, partout. Jamais d'emoji.
- **Dialogues** : `<dialog>` natif (`showModal`), focus sur le premier champ, `Échap` pour fermer.

## 5. Mise en page

- Grille de 12 colonnes, cases de 30 px, gouttières de 14 px. Le Desk par défaut met une rangée de valeurs clés en haut, puis une grande courbe à côté du fil, puis une courbe et un agent côte à côte.
- Graphiques : **jamais deux axes verticaux**. Deux unités, deux panneaux. Grille et axes discrets, légende au-dessus de la courbe (pastille de couleur et nom), point sur la dernière valeur. Réticule et infobulle au survol, navigation au clavier, vue tableau.
- Sous 760 px : les widgets s'empilent sur une colonne, sans glisser-déposer, et les sélecteurs de période se replient. Aucune barre de défilement horizontale.
- Hauteurs relatives à l'écran en `dvh`, jamais en `vh`.

## 6. Mouvement

CSS seulement, aucune bibliothèque d'animation. On n'anime que `transform` et `opacity`, plus la lueur du tampon. Les animations sont toutes sous `@media (prefers-reduced-motion: no-preference)`, et le contenu est visible sans elles. Les seules animations sont l'arrivée d'une valeur (tampon, point de fin de courbe), le point « live » de l'en-tête et le scintillement des squelettes.

## 7. Interdits

Emojis. Inter. Empattements. `#000`. Halos et néons, violet « IA ». Dégradés de texte. Curseurs personnalisés. Éléments qui se chevauchent. Trois cartes identiques côte à côte. Noms factices (« John Doe », « Acme »). Chiffres ronds inventés. Formules creuses (« Elevate », « Seamless », « Unleash »). Double axe. Couleur seule pour porter un sens (toujours une flèche, une étiquette ou un libellé).
