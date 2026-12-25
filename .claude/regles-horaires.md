# Règles horaires — numérotation, sections, grilles

Ouvre ce fichier si tu t'apprêtes à calculer ou déplacer une heure, à limiter
un terminus, à retirer ou ajouter une desserte, à numéroter ou nommer un
train, ou à choisir la grille qui s'applique à une journée.

Voisins : `.claude/regles-affichage.md` (ce que l'écran en fait),
`.claude/regles-courses-libres.md` (spéciaux, libellé libre, accès).

## Où vivent les grilles

- Les grilles horaires vivent EN BASE (table `grilles`), chargées par
  l'exploitation depuis l'Excel exploitation dans la Supervision → onglet
  Horaires (`docs/import-grilles.md` ; contrat de format :
  `docs/format-excel-horaires.md`). `docs/grilles-historique/` = référence
  été 2026 (oracle des tests, grilles de la démo), jamais modifiée à la main
- Une grille enregistrée se CORRIGE aussi sans repasser par l'Excel
  (Supervision → Horaires → « Corriger », ou « Dupliquer ») : les gestes sont
  dans `src/core/edition-grille.ts` (PUR, testé), l'enchaînement dans
  `src/pages/correction-grille.ts`, le rendu dans `src/pages/onglet-horaires.ts`.
  N'écris JAMAIS une deuxième règle de validation : `validationEdition()`
  réutilise `valideTrains()` de l'import, et c'est le point
- Le document d'exploitation se REFAIT depuis une grille
  (`src/core/export-grille.ts` → cellules, `src/core/ecriture-xlsx.ts` → .xlsx) :
  la boucle export → réimport est verte, et c'est ce test qui tient le format.
  Corriger dans l'application impose de REDIFFUSER le document imprimé, sinon
  l'affichage et le papier divergent

## Règles qui piègent (ne pas improviser)

- **Trains numérotés** 1–25 impairs = montées, 2–26 pairs = descentes.
  Libellé canonique, partout : « TRAIN 9 » (majuscules, sans « n° ») —
  `libelleTrain()`, seule source pour la supervision et la grille du jour.
  SEULE exception, voulue par l'exploitant : le badge rouge devant le nom de
  la gare de destination sur l'écran de gare, qui porte l'écriture compacte
  « T9 » / « SUP 2 » (`libelleTrainCourt()`, même calcul de rang). Cette
  divergence est délibérée, ce n'est pas un oubli à « corriger ».
- **Rames appariées** : la rame se choisit sur la montée UNIQUEMENT ; la
  descente de la même rotation hérite automatiquement (non modifiable).
  En supervision, montée et descente d'une rotation sont affichées l'une
  sous l'autre.
- **Section exploitée** (`jours.gare_debut` / `gare_fin`, bornes incluses) :
  « une partie seulement de la ligne est exploitée » est UN concept, pas deux.
  « Terminus Bellevue » n'en est qu'un cas particulier — il n'existe donc
  qu'une seule troncature dans le moteur, `tronqueTrain()`, et les bornes se
  lisent TOUJOURS par `sectionDuJour()` (un instantané en cache d'avant le
  déploiement n'a pas les colonnes ; un index -1 viderait tous les écrans).
  INVARIANT : la section est la borne EXTÉRIEURE, la colonne `terminus` d'une
  circulation ne peut que réduire davantage, jamais dépasser. Les heures ne
  sont jamais recalculées : la grille est simplement TRONQUÉE. Une gare hors
  section affiche « Ligne fermée » (message saisi, sinon défaut bilingue
  construit sur la section) et JAMAIS « service terminé ». La section se
  REPORTE sur la journée suivante à sa création (`sectionReportee()`) : un
  chantier dure des semaines, et une journée oubliée annoncerait des trains
  qui ne circulent pas.
- **Départ RÉEL d'un train supplémentaire** (`circulations.depart_reel`) :
  le temps de stationnement au terminus est ESTIMÉ à la création (battement),
  et les horaires de la descente en découlent. Sur la ligne de DESCENTE, un
  bouton « Le train est reparti » ouvre une confirmation (heure pré-remplie à
  l'heure courante, récapitulatif gare par gare recalculé en direct), puis
  « Corriger l'heure de départ » — une heure constatée reste rectifiable.
  `recalculeDescenteSup()` relit la desserte dans les passages EXISTANTS et ne
  la réinvente jamais : l'agent l'a choisie à la création. Refus si l'heure
  précède l'arrivée de la montée, ou dépasse l'heure courante de plus de
  2 min (on CONSTATE un départ, on ne le programme pas) ; avertissement
  non bloquant au-delà de 30 min d'écart avec l'estimation.
  EXCEPTION ASSUMÉE, à ne pas « corriger » : cette écriture est IMMÉDIATE
  alors que tout l'onglet Circulations passe par le brouillon et « Publier ».
  La correction a lieu au moment où le train s'en va, avec des voyageurs qui
  attendent en bas ; un clic de publication supplémentaire laisserait une
  heure fausse à l'écran pendant ce temps. En contrepartie, l'échec est dit
  franchement — message PERSISTANT, anciennes heures conservées. L'écran de
  gare l'annonce en couleur NEUTRE (« Horaire confirmé / Departure
  confirmed ») : ce train n'est pas en retard, son heure n'était pas ferme.
- **Terminus par train** : chaque montée (hors express) peut être limitée à
  Bellevue individuellement (colonne Terminus) ; sa descente appariée part
  alors de Bellevue. La bascule « Terminus Bellevue » s'exprime « à partir
  du TRAIN N » (N = montée, impair ; pair normalisé vers N−1) et PRÉ-REMPLIT
  la colonne des rotations dont la montée porte un numéro ≥ N — la colonne
  reste prioritaire et ajustable ; journée entière = à partir du T1.
  ÉLARGI le 20/10/2026 — TERMINUS PAR GARE : la limite peut aussi être le
  Col de Voza, en toute saison, et la descente appariée part alors de la
  gare choisie, à son heure de grille. La colonne propose le SOMMET DU JOUR
  (`sommetDuJour()` = la plus basse de `sommetDeLaGrille()` et de la fin de
  section) puis chaque gare au-dessous jusqu'au Col de Voza inclus
  (`terminusProposes()`) : jamais le Nid d'Aigle un jour où la grille n'y
  monte pas. En base, `'nid-daigle'` veut dire NON LIMITÉ et s'AFFICHE comme
  le sommet du jour (« Bellevue » en hiver) ; choisir le sommet s'écrit
  `'nid-daigle'` (`valeurTerminus()`). La bascule devient « Terminus [gare]
  à partir du TRAIN N », gare = celles de la colonne sans le sommet ; sa
  gare vit dans `jours.terminus_bascule_gare` (NULL = Bellevue), le champ TS
  s'appelle encore `terminus_bellevue`. SEULE règle de pré-remplissage :
  `deltaBascule()`, appliquée telle quelle par l'aperçu ET les deux
  fournisseurs.
- **Express** : passages absents à col-de-voza et bellevue (rien à afficher
  dans ces gares) ; GRAND picto motrice à droite du nom de la destination +
  ligne « EXPRESS — sans arrêt / non-stop : Col de Voza & Bellevue ». Un
  express n'est JAMAIS tronqué à Bellevue : dans une plage limitée, il
  circule normalement et est signalé « à traiter » (suppression ou
  requalification manuelle en supervision) ; sa descente appariée non
  express part, elle, de Bellevue. Une limite au Col de Voza le traite
  EXACTEMENT de même (jamais tronqué, « à traiter ») ; la descente appariée
  non express part alors du Col de Voza.
- **Facultatif** : n'apparaît sur AUCUN écran tant qu'il n'est pas activé en
  supervision ; une fois activé, il s'affiche normalement.
- **Terminus Bellevue** (fermeture imprévue, météo : à partir du TRAIN N) :
  montées ≥ N → destination « Bellevue — terminus exceptionnel », express
  signalés « à traiter » (jamais retirés automatiquement), écran du Nid
  d'Aigle → état « tronçon fermé » bilingue avec logo dès qu'il n'a plus
  aucun passage à afficher. En HIVER, Bellevue est le terminus NORMAL : la
  grille d'hiver n'a simplement aucun passage au Nid d'Aigle (ce n'est pas
  la bascule « à partir du T1 » qui fait le régime hiver). Bascule au Col
  de Voza : destination « Col de Voza — terminus exceptionnel », et TOUTE
  gare au-dessus de la gare de bascule (Bellevue ET Nid d'Aigle) passe en
  « tronçon fermé » dès qu'elle n'a plus aucun passage — jamais « service
  terminé ».
- **Grilles** (table `grilles`) : une grille ne s'applique qu'à ses périodes
  (bornes incluses) ; seules les grilles ACTIVES comptent ; si deux grilles
  actives couvrent une date, la plus récemment chargée l'emporte
  (`serviceActif()`) ; désactiver une grille redonne la main à la précédente ;
  hors de toute période = AUCUN service, jamais de repli. Les écrans
  affichent une journée avec la grille qui l'a générée, sinon celle en
  vigueur à sa date (`grillePourJour()`), jamais « la première de la liste ».
- **Une version n'est jamais RÉÉCRITE : on la REMPLACE.**
  - **Corriger** (à l'écran) enregistre la grille corrigée (« …-vN »,
    `grilleAEnregistrerCorrection()`), puis SUPPRIME la précédente : il ne
    reste qu'une grille, et il n'y a plus de retour arrière (l'export de la
    grille avant correction en tient lieu). Ordre des écritures, tenu par
    `appliqueCorrection()` : (1) enregistrer, (2) réinitialiser les journées
    cochées, (3) journaliser, (4) supprimer l'ancienne EN DERNIER — entre 1 et
    4 les deux sont actives et la plus récente l'emporte, jamais de trou de
    service. Si 4 échoue, 1 n'est pas annulée : l'agent est prévenu de
    supprimer l'ancienne à la main. Le chemin de suppression est
    `supprimerGrilleRemplacee(version, par)`, qui n'ouvre que si le successeur
    est actif, de même nom et plus récent : ce n'est PAS un contournement des
    garde-fous de `supprimerGrille`.
  - **Recharger par Excel** crée toujours « …-v2 » et désactive la
    précédente (réactivable) : inchangé : Thomas n'a demandé le remplacement que pour la correction (à lui de dire s'il le veut aussi ici).
  - **Supprimer** (bouton sur une grille DÉSACTIVÉE seulement) est refusé par
    le fournisseur de données, jamais par l'interface seule : (1) une grille
    ACTIVE ne se supprime pas ; (2) aucune journée générée d'aujourd'hui
    (Europe/Paris, pas la date UTC) ou à venir ne doit la référencer
    (`jours.grille_version`) — les journées passées ne bloquent pas. Règle et
    messages : `src/core/suppression-grille.ts` ; mêmes droits que désactiver
    (technique, admin, supervision), RLS « roles: grilles » comprise.
  - **Le cache de contenu** (`SupabaseProvider.contenus`) est clé par version
    ET `cree_le` : une référence supprimée puis recréée avec un autre contenu
    ne doit jamais servir l'ancien. `cree_le` est déjà lu avec les
    métadonnées : aucune requête de plus en régime normal.
  - SEULES les métadonnées (nom, dates de validité, commentaire) se modifient
    EN PLACE, par « Modifier » — prolonger une saison d'une semaine ne change
    aucune heure, et remplacer la grille pour ça serait disproportionné
- **Mont Lachat** : halte de service, invisible partout. UNE exception, et elle
  se lit sur la GRILLE, jamais sur une date ni un réglage : la feuille porte
  des heures à Mont Lachat et AUCUNE au Nid d'Aigle (`lachatDesservi()`,
  import). Il entre alors dans `grille.gares`, et tout suit comme Bellevue en
  hiver : sommet, écrans, embed, profil, graphique, bulletin, export. En base,
  rien de neuf : `terminus` et `gare_fin` restent `'nid-daigle'` (« non
  limité », « jusqu'en haut »), et on ne limite pas un train À Mont Lachat.
  Un express s'y arrêtant est refusé (règle non donnée par l'exploitant)
- **Rotation** : la rame d'une montée assure la descente suivante (ex.
  T1 07:00 → arrivée 08:05:30 → repart T2 08:13:30).
- **Attribution des rames = MACHINES DU JOUR + « PREMIÈRE REVENUE AU
  FAYET »** (13/12/2026, `src/core/machines-du-jour.ts`, PUR et testé). Le
  tour de rôle sur `RAMES_DEFAUT` par position dans la grille
  (`generationJour()`) n'est plus qu'un REPLI pour une journée sans machines
  choisies (`jours.machines` NULL) : il faisait rouler quatre rames l'hiver
  quand le graphique n'en demande que deux. La rame dépend de la
  disponibilité PHYSIQUE au Fayet : montées dans l'ordre des départs, heures
  théoriques APRÈS section et terminus (`trainsDuJour()` sur une copie où
  `sans_voyageurs` est neutralisé — une course à vide roule), retards
  ignorés, supprimés exclus et jamais réécrits ; machine disponible si elle
  n'a rien fait ou si sa dernière descente arrive au plus tard au départ
  (AUCUNE marge) ; d'abord les machines jamais parties, dans l'ordre de la
  liste, puis la première revenue. Descente sans montée AVANT la première
  montée (T20) : machines depuis la FIN de la liste, disponible à son
  arrivée. Aucune machine : rame `''` + alerte « il en faut une de plus ».
  Une limite de terminus TRONQUE et ne recalcule aucune heure : la descente
  appariée d'une montée limitée au Col de Voza arrive au Fayet à son heure
  de grille — seul un renfort, qui porte ses passages, revient plus tôt.
  Création d'une journée : reprise des machines de la dernière journée
  ANTÉRIEURE qui en a (`machinesReprises()`), rames calculées sur la
  section reportée. Le module n'entre PAS dans les bundles des écrans
  (import dynamique depuis les fournisseurs) : mesurer à chaque lot.
- **Jours de circulation** (`TrainGrille.jours`, jours ISO 1 = lundi … 7 =
  dimanche ; ABSENT = tous les jours) : « Samedi » dans la ligne des lettres
  (TRAIN 20 d'hiver). UNE règle, `circuleLe()`, lue à DEUX endroits qui ne
  se remplacent pas : `generationJour()` (la journée créée) ET
  `trainsDuJour()` (la jointure part de la GRILLE : sans son propre filtre,
  un train sans circulation revient avec le statut « ok » par défaut). Aucune
  génération côté SQL. Le jour se lit sur la DATE (UTC), jamais sur l'heure
  locale
- **Descente sans montée** : admise SEULEMENT si elle part d'une gare
  intermédiaire (ni le sommet de la feuille — lu sur la grille, jamais une
  constante —, ni Le Fayet) → avertissement ; depuis le sommet, erreur.
  Elle n'hérite d'aucune rame et n'en reçoit PAS d'office du tour de rôle
  (`rame = ''`, « à attribuer » en supervision, où elle se choisit comme une
  montée) ; avec des machines du jour, la règle ci-dessus lui en donne une. En
  supervision elle est une rotation à elle seule (`rotationsDeGrille()`).
  Au document, sa gare d'origine porte `-` en A et l'heure en D
