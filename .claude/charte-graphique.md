# Charte graphique 2026 (obligatoire)

Ouvre ce fichier si tu t'apprêtes à toucher une couleur, une police, un logo,
ou à reproduire une maquette.

Voisin : `.claude/regles-affichage.md` (ce que l'écran montre).

## Couleurs, polices, logos

- Couleurs : rouge `#E52A23`, bleu clair `#BDDCF4`, bleu-gris `#708DA4`,
  rouge foncé `#8B1419`, crème `#F1E5D1`, marine `#213B57`.
- Rames (pastilles) : Marie `#2E74B5`, Anne `#7FA51E`, Jeanne `#C2447A`,
  Marguerite blanc cerclé rouge `#E52A23` — modifiables dans Paramètres.
- Typographies : **Amaranth** (titres, noms de gares) + **Lato** (textes,
  heures) — auto-hébergées via @fontsource, JAMAIS de CDN (les écrans
  doivent démarrer sans internet).
- Logo : uniquement les fichiers de `public/logos/`, jamais redessiné,
  jamais déformé (interdits de la charte).
- `logo-long.svg` = logo HORIZONTAL officiel, porté par le bandeau de titre
  de l'écran de gare et de la grille du jour. Son `viewBox` (`119 229 1678
  617`) recadre le dessin : l'export d'origine laissait 46 % de VIDE en
  hauteur, et sans ce recadrage le logo s'afficherait à 71 px au lieu de 132
  — plus petit que le rond qu'il remplace. Ce n'est PAS une erreur à
  « corriger » : le recadrage retire du vide, il ne redimensionne ni ne
  déforme rien. Le fichier a aussi été débarrassé de cinq calques
  Illustrator invisibles (441 Ko de rasters hors du viewBox) ; le rendu est
  identique au pixel, mais leur data URI base64 pesait 427 Ko gzippés dans
  les bundles écran ET grille.
- Les écrans CENTRÉS gardent le logo ROND BLANC (écran neutre, fin de
  service, tronçon fermé, supervision) : il n'existe pas de version
  horizontale blanche exploitable, et une marque circulaire au-dessus d'une
  horloge fonctionne là où un logo horizontal étiré en plein écran non.

## Refonte du 10/11/2026 — les règles de forme

Les quatre surfaces (écran de gare, grille du jour, embed, supervision) ont
été reprises ensemble. Couleurs, polices et logos de la charte n'ont pas
changé ; ce qui suit s'y ajoute et vaut partout.

- **La couleur est une information, jamais un décor.** Rouge = la marque
  (filet du bandeau, pied des écrans) et l'ALERTE (supprimé, complet, départ
  imminent). Ambre = retard, dernières places. Vert = à quai. Crème = départ
  à cinq minutes ou moins. Le reste est marine, crème et blanc.
- **Le numéro de train est en bleu clair `#BDDCF4`, texte marine** (8,05:1) —
  plus en rouge : c'est un repère, pas un état.
- **« À l'heure » se dit sans couleur**, une puce verte devant. C'est le
  retard qui doit se détacher.
- **Le profil de la ligne** (`src/pages/profil-ligne.ts`,
  `src/styles/profil.css`) est le motif du TMB : la pente à l'échelle des
  altitudes, voie piquetée, sigle au-dessus de chaque gare, gare du poste
  cerclée de rouge, machines à la couleur de leur rame avec un nez dans le
  sens de la marche. Bandeau de l'écran de gare et de la grille ; l'embed a
  son propre tracé, qui sert de sélecteur de gare. Ne pas en inventer un
  troisième. Ce qu'il MONTRE est une règle d'affichage :
  `.claude/regles-affichage.md`.
- **Le graphique de la journée** (`src/pages/graphique-journee.ts`,
  supervision seulement) n'est pas un profil : heures en largeur, gares en
  hauteur, un trait par train. Gares espacées selon la DISTANCE (l'altitude,
  c'est le profil) : la pente d'un trait est la vitesse du train. Couleur du trait = la rame (Marguerite : cœur
  blanc bordé de rouge, comme sa pastille) ; pointillé gris = supprimé ;
  tirets = sans voyageurs ; ambre = retard. Machines au même endroit : UN
  disque coupé en parts, sur la ligne de l'heure, jamais côte à côte. Position ESTIMÉE, et la page
  l'écrit à côté du dessin.
- **L'altitude est un chiffre accolé au nom** (« Saint-Gervais 786 m »),
  jamais une étiquette « ALTITUDE ».
- **Bas de casse** pour les titres, en-têtes et intitulés. Pas de capitales
  espacées.
- **Une case ne se remplit que pour un état** ; un nombre ordinaire est nu.
  L'ovale est réservé à ce qui se compte ou se bascule.
- **Amaranth pour les noms propres** — gares, rames, titres ; Lato pour le
  reste.

## Règles de mise en page (25/12/2026)

Tirées des principes de mise en page d'Apple (hiérarchie, regroupement,
alignement, marges, adaptation), pas de son style visuel.

- **Une seule marge par surface.** Supervision : `--marge` (bord de page) et
  `--bord-fiche` (bord intérieur d'une fiche), jamais une valeur au cas par
  cas. Écran de gare 1,8 vw, grille 1,6 vw, du bandeau au pied.
- **Les textes d'une fiche partent du même bord** : titre, note, première
  colonne du tableau.
- **12 px au minimum** sur la supervision et l'embed.
- **Le mode d'emploi se replie** (`<details class="aide">`) ; une consigne à
  suivre à chaque fois reste visible.
- **Ce qui dépasse se voit.** Une barre qui défile s'estompe au bord ;
  au téléphone, une ligne de réglages se replie.
- **Zones sûres du téléphone** : les marges passent par `env(safe-area-inset-*)`
  (encoche, barre du bas).

Captures avant / après : `docs/captures/2026-12-25-mise-en-page/`.

## Ce qui fait foi

- `public/logos/` — logos officiels SVG (logo rond, logo rond blanc, picto
  motrice express blanc et marine)
- `maquettes/` — maquettes HTML **validées par l'exploitant** : REPRODUIRE
  fidèlement leur rendu (elles font foi pour le visuel)

Depuis la refonte du 10/11/2026, les trois maquettes sont des PHOTOGRAPHIES
du rendu réel (DOM de la page en démonstration + feuilles de style, en un
seul fichier), régénérées par `outils/regenerer-maquettes.cjs` — plus des
pages écrites à la main, qui divergeaient du code à chaque lot. Un lot qui
change le visuel les régénère et les fait valider ; il ne les retouche pas à
la main. Captures avant / après de la refonte :
`docs/captures/2026-11-10-refonte/`.
