// Types métier partagés : grilles officielles (JSON versionnés), circulations
// du jour et structures produites par le moteur horaires (src/core/horaires.ts).

// Les rôles, leur matrice d'attribution et les droits qu'ils ouvrent vivent
// dans src/core/roles.ts. `Role` est ré-exporté ici pour que les modules qui
// importaient déjà ce fichier n'aient rien à changer.
import type { Onglet, Role, VisibiliteOnglets } from './roles';
export type { Onglet, Role, VisibiliteOnglets };

/** Gares dans l'ordre de la ligne, du Fayet (580 m) au Nid d'Aigle (2 412 m). */
export const ORDRE_GARES = [
  'le-fayet',
  'saint-gervais',
  'motivon',
  'col-de-voza',
  'bellevue',
  'mont-lachat',
  'nid-daigle',
] as const;

export type GareId = (typeof ORDRE_GARES)[number];

/**
 * Les gares desservies d'ordinaire. Mont Lachat n'en est pas : c'est une halte
 * de SERVICE, dont `ORDRE_GARES` ne connaît que la PLACE sur la ligne. Elle
 * n'apparaît nulle part — écran, grille, embed, supervision — tant qu'aucune
 * grille ne la dessert (`garesDesGrilles`).
 */
export const GARES_ORDINAIRES: readonly GareId[] = ORDRE_GARES.filter((g) => g !== 'mont-lachat');

/**
 * Gares à MONTRER pour ces grilles, dans l'ordre de la ligne : les gares
 * ordinaires, plus Mont Lachat si l'une d'elles le compte parmi ses gares
 * (l'import ne l'y met que si c'est un terminus — `lachatDesservi()`).
 *
 * TOUTE liste de gares destinée à être LUE passe par ici ; `ORDRE_GARES`
 * brut ne sert qu'à comparer des rangs et à reconnaître un identifiant.
 */
export function garesDesGrilles(
  ...grilles: readonly (Pick<Grille, 'gares'> | null | undefined)[]
): GareId[] {
  const lachat = grilles.some((g) => g?.gares.some((x) => x.id === 'mont-lachat'));
  return lachat ? [...ORDRE_GARES] : [...GARES_ORDINAIRES];
}

export type Sens = 'montee' | 'descente';

/** Bornes de la ligne complète : défaut de toute journée. */
/**
 * NATURE d'une circulation. UN SEUL champ, et c'est le sujet : deux booléens
 * côte à côte (`supplementaire` + `special`) rendraient représentable la
 * combinaison « sup ET spécial », qui n'existe pas en exploitation et que
 * rien n'empêcherait en base.
 *
 *  - `grille`         : le train vient du document d'exploitation. Ses heures
 *                       sont jointes depuis la grille, il ne porte pas de
 *                       passages.
 *  - `supplementaire` : renfort créé à la demande (docs/01 §2.7).
 *  - `special`        : train affrété, affiché avec la mention « privé »
 *                       (docs/01 §2.9).
 *
 * Les deux dernières portent LEURS PROPRES passages — sans quoi elles
 * seraient invisibles partout, `trainsDuJour()` ne sachant joindre que des
 * trains de grille. C'est ce que dit `horsGrille()`.
 */
export type NatureCirculation = 'grille' | 'supplementaire' | 'special';

/**
 * Le train porte-t-il SES PROPRES passages ? Vrai pour un renfort comme pour
 * un spécial. Ce prédicat a remplacé l'ancien booléen `supplementaire`
 * partout où celui-ci voulait dire « hors grille » et non « renfort » — la
 * distinction n'existait pas avant qu'une troisième nature apparaisse.
 */
export function horsGrille(t: { nature: NatureCirculation }): boolean {
  return t.nature !== 'grille';
}

/**
 * ACCÈS d'une course — à qui ses places sont vendues (docs/01 §2.12).
 *
 * AXE INDÉPENDANT de `nature`. « D'où vient ce train » (grille, renfort,
 * spécial) et « à qui il est vendu » (public, affrété, mixte) sont deux
 * questions distinctes, et les confondre a été le défaut d'origine : la
 * pastille « Privé / Private » se déduisait de `nature === 'special'`, si bien
 * qu'un spécial était forcément privé et un privé forcément spécial.
 * L'exploitation connaît pourtant les deux cas manquants — un spécial dont une
 * partie seulement de la rame est réservée, et un TRAIN 11 de grille affrété
 * pour la journée. Le second était même IMPOSSIBLE à représenter : la
 * contrainte `circulations_nature_numero` borne `special` aux numéros ≥ 201,
 * et cette plage porte le sens depuis le 11/09/2026.
 *
 * UN champ à trois états, jamais deux booléens — même raison que pour
 * `nature` : deux booléens rendraient représentable « privé ET mixte », qui
 * n'existe pas en exploitation et que rien n'empêcherait en base.
 *
 * La montée et la descente sont DÉJÀ deux lignes (`numero`, `numero + 1`) :
 * « affrété à la montée seulement » se représente sans rien inventer.
 */
export type AccesCourse = 'public' | 'prive' | 'mixte';

/** Les trois valeurs, dans l'ordre où l'interface les propose. */
export const ACCES_COURSE: readonly AccesCourse[] = ['public', 'prive', 'mixte'];

/**
 * La course est-elle FERMÉE au voyageur ? Seul `prive` l'est.
 *
 * `mixte` ne vaut PAS « à moitié fermé » : le voyageur peut monter, donc
 * l'écran ne doit rien lui dire de contraire et le guichet doit pouvoir
 * vendre. C'est la seule lecture qui rende `mixte` utile plutôt que
 * décoratif — décision de l'exploitant du 12/09/2026.
 */
export function courseFermee(t: { acces?: AccesCourse | null }): boolean {
  return t.acces === 'prive';
}

/**
 * Accès retenu d'une ligne venue de la base. L'ABSENCE vaut `public`.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * TOLÉRANCE DATÉE — décision du 14/09/2026, avec sa condition de levée.
 * ─────────────────────────────────────────────────────────────────────────
 *
 * C'est la forme qui a produit le défaut du 13/09 sur `commanditaire` :
 * confondre « clé absente » et « valeur absente » ne se voit que le jour où un
 * consommateur a besoin de les distinguer. La question a donc été reprise, et
 * MESURÉE plutôt que reconduite.
 *
 * PAR OÙ UNE CIRCULATION SANS `acces` PEUT-ELLE ENCORE ARRIVER ?
 *
 *  • par le RÉSEAU : non. Les deux `select` de `getJour` nomment `acces`, et
 *    la colonne est `not null default 'public'` — PostgREST ne peut pas la
 *    rendre absente ;
 *  • par la SUPERVISION : non, et elle n'a aucun cache — `creeSynchronisation`
 *    n'apparaît que dans `ecran.ts` et `grille.ts` ;
 *  • par un INSTANTANÉ d'écran écrit par un bundle d'AVANT le déploiement du
 *    13/09 : oui, et c'est le seul chemin.
 *
 * CE CHEMIN EST BORNÉ, ANNONCÉ, ET IL SE REFERME TOUT SEUL :
 *
 *  • il se referme à la PREMIÈRE synchronisation réussie de chaque poste, qui
 *    réécrit l'instantané avec la colonne ;
 *  • l'instantané n'est AFFICHÉ que `duree_cache_min` après la dernière
 *    synchronisation (défaut 15 min, plafond `CACHE_MAX_MINUTES` = 60) ;
 *    au-delà, l'écran passe en NEUTRE ;
 *  • il est ANNONCÉ dès 2 min (`SEUIL_BADGE_MS`) par le badge « données de
 *    HH:MM » ;
 *  • et il est REJETÉ d'office au-delà de `AGE_MAX_INSTANTANE_MS` (24 h).
 *
 * POURQUOI ON NE REND PAS `acces` OBLIGATOIRE PARTOUT (comme `commanditaire`
 * le 13/09) : le type ne contraint pas du JSON relu de `localStorage`. Retirer
 * ce repli ne ferait pas disparaître de train — `undefined !== 'prive'`, donc
 * la course resterait publique et visible — mais il remplacerait un repli
 * NOMMÉ et typé par un `undefined` qui circule dans un champ que le type
 * déclare obligatoire. C'est la leçon du 13/09 prise à l'envers.
 *
 * POURQUOI PAS DE SIGNAL À LA `paramsAvecCorrections` : il ne pourrait pas
 * atteindre. L'absence n'existe que dans un instantané d'ÉCRAN, et rien ne
 * doit s'afficher en gare ; la supervision, elle, n'a pas de cache et
 * rapporterait donc toujours zéro. Et surtout, la condition est DÉJÀ annoncée
 * par un signal plus fort : un instantané d'avant le déploiement est, par
 * définition, périmé — le badge de fraîcheur le dit, puis l'écran neutre prend
 * la main. Un second signal, plus faible, pour le même fait, serait du bruit.
 *
 * CE QUI ROUVRIRAIT LA QUESTION : que l'un des trois plafonds ci-dessus soit
 * relevé, ou qu'un consommateur se mette à distinguer « absent » de
 * « public ». Le test « la tolérance repose sur des plafonds qui la referment »
 * (`tolerance-acces.test.ts`) monte la garde sur les trois.
 */
export function accesValide(v: unknown): AccesCourse {
  return v === 'prive' || v === 'mixte' ? v : 'public';
}

export const GARE_DEBUT_DEFAUT: GareId = 'le-fayet';
export const GARE_FIN_DEFAUT: GareId = 'nid-daigle';

/** Section exploitée d'une journée, telle qu'elle se saisit et se publie. */
export interface SectionJour {
  gare_debut: GareId;
  gare_fin: GareId;
  message_troncon_fr: string | null;
  message_troncon_en: string | null;
}

export type Statut = 'ok' | 'retard' | 'supprime';

/** Ce que le guichet peut déclarer sur un train du jour (docs/01 §2.14). */
export interface Perturbation {
  /** Un train, ou une montée suivie de sa descente appariée. */
  numeros: number[];
  statut: 'ok' | 'retard' | 'supprime';
  /** Minutes, de 1 à 180. Ignoré hors `retard`. */
  retard_min: number;
  /** Un motif de la liste (affiché aux voyageurs), ou aucun. */
  motif: string | null;
}

/**
 * REMPLISSAGE constaté d'un train (table `affluence`). Deux niveaux, pas
 * trois : l'ABSENCE de déclaration vaut « places disponibles ». C'est un axe
 * INDÉPENDANT de `Statut` — un train à l'heure peut être complet, un train en
 * retard peut être vide — et c'est pourquoi la pastille voyageurs ne vit pas
 * dans la colonne Statut de l'écran de gare.
 */
export type NiveauAffluence = 'limite' | 'complet';

/**
 * Affluence d'UN train d'UNE journée. La clé métier est (date, numéro) : un
 * TRAIN 9 complet l'est dans toutes les gares qu'il doit encore desservir,
 * jamais dans une seule.
 */
export interface Affluence {
  date: string;
  numero: number;
  niveau: NiveauAffluence;
  /** Adresse de qui a déclaré — posée par déclencheur, jamais par le client. */
  maj_par?: string | null;
  maj_le?: string;
}

/**
 * Gare où une montée de la grille peut être LIMITÉE (colonne Terminus, bascule
 * « à partir du TRAIN N »). Le Col de Voza est la plus basse : en dessous, ce
 * n'est plus une limitation de terminus mais une section exploitée.
 */
export type GareLimite = 'col-de-voza' | 'bellevue';

/**
 * Valeur de la colonne `circulations.terminus`, portée par la MONTÉE.
 * 'nid-daigle' = NON LIMITÉ — la rotation monte au sommet du jour, quel qu'il
 * soit (Bellevue en hiver : la valeur s'AFFICHE alors « Bellevue », jamais
 * « Nid d'Aigle »). Une gare de `GareLimite` = rotation limitée à cette gare.
 */
export type Terminus = 'nid-daigle' | GareLimite;

// ---------------------------------------------------------------------------
// Grille de saison (table `grilles`, chargée depuis l'Excel exploitation en
// supervision ; docs/grilles-historique/ = référence été 2026, jamais modifiée à la main)
// ---------------------------------------------------------------------------

export interface GareGrille {
  id: GareId;
  nom: string;
  altitude_m: number;
}

/**
 * Passage d'un train à une gare : `a` = arrivée RÉELLE (document
 * d'exploitation — absente au point d'origine), `d` = départ (absent au
 * terminus). Format « HH:MM:SS » — les secondes sont tronquées à l'affichage
 * mais conservées dans les calculs. Si `a` manque, le moteur replie sur
 * « départ − arret_intermediaire_s ».
 */
export interface PassageGrille {
  gare: GareId;
  d?: string;
  a?: string;
}

export interface TrainGrille {
  numero: number;
  express: boolean;
  facultatif: boolean;
  velos: boolean;
  /**
   * Jours de circulation, en jours ISO (1 = lundi … 7 = dimanche), triés et
   * sans doublon. ABSENT = tous les jours des périodes de la grille : c'est le
   * cas de tous les trains, sauf ceux que le document marque d'un jour dans
   * la ligne des lettres (« Samedi » au-dessus du TRAIN 20 d'hiver). Jamais
   * un tableau vide : un train qui ne circule aucun jour n'a rien à faire
   * dans une grille.
   */
  jours?: number[];
  /** Liste ordonnée : les express n'ont AUCUN passage à col-de-voza ni bellevue. */
  passages: PassageGrille[];
}

/** Période de validité d'une grille, bornes incluses (« YYYY-MM-DD »). */
export interface Periode {
  du: string;
  au: string;
}

export interface Grille {
  version: string;
  libelle: string;
  source?: string;
  periodes: Periode[];
  gares: GareGrille[];
  /** REPLI uniquement : arrivée = départ − cette valeur si le document ne donne pas d'arrivée. */
  arret_intermediaire_s: number;
  regles?: Record<string, string>;
  montees: TrainGrille[];
  descentes: TrainGrille[];
  // --- Métadonnées d'ENREGISTREMENT (table `grilles`), posées par le
  // fournisseur de données ; absentes d'un fichier JSON de référence. ---
  /**
   * false = grille désactivée : ignorée par serviceActif(), les écrans
   * retombent sur la grille précédente couvrant la date (retour arrière).
   * Absent ou true = active.
   */
  actif?: boolean;
  /**
   * Horodatage ISO de l'enregistrement. Entre deux grilles ACTIVES couvrant
   * la même date, la plus récemment créée l'emporte (serviceActif()).
   */
  cree_le?: string;
  /** Email de l'agent qui a importé la grille (ou nom du script SQL). */
  cree_par?: string | null;
  commentaire?: string | null;
}

/** Options d'enregistrement d'une grille importée (DataProvider.saveGrille). */
export interface OptionsEnregistrementGrille {
  /** Défaut true : la grille s'applique dès sa première date de validité. */
  actif?: boolean;
  commentaire?: string | null;
}

/**
 * Métadonnées d'une grille modifiables EN PLACE (DataProvider.updateGrilleMetadonnees) :
 * nom, dates de validité, commentaire. Le CONTENU (heures, trains,
 * indicateurs) ne se modifie jamais en place : toute correction crée une
 * nouvelle version (« -vN ») qui REMPLACE la précédente (supprimée : plus de retour arrière).
 */
export interface MetadonneesGrille {
  libelle: string;
  periodes: Periode[];
  commentaire: string | null;
}

// ---------------------------------------------------------------------------
// Jour d'exploitation (circulations générées + drapeaux du jour)
// ---------------------------------------------------------------------------

/**
 * Bascule « Terminus Bellevue » du jour : false, ou limitation PAR ROTATION
 * « à partir du TRAIN N » — N est un numéro de MONTÉE (impair, un pair est
 * normalisé vers N−1) ; toutes les rotations dont la montée porte un numéro
 * ≥ N sont limitées. Journée entière ≡ { a_partir_du_train: 1 } (régime
 * hiver permanent). La bascule ne fait que PRÉ-REMPLIR la colonne Terminus
 * des rotations concernées : la colonne reste prioritaire et ajustable.
 *
 * `gare` : où la bascule limite (colonne `jours.terminus_bascule_gare`).
 * ABSENTE = Bellevue — c'est ce qu'écrit l'ancien front, et ce que porte un
 * instantané en cache d'avant le 20/10/2026. Lire par `gareDeBascule()`.
 * Le nom `terminus_bellevue` du champ est historique ; il est gardé pour que
 * ces instantanés restent lisibles.
 */
export type TerminusFlag = false | { a_partir_du_train: number; gare?: GareLimite };

export interface Circulation {
  date: string;
  numero: number;
  sens: Sens;
  express: boolean;
  facultatif: boolean;
  /** Un facultatif n'apparaît sur AUCUN écran tant qu'il n'est pas activé. */
  facultatif_actif: boolean;
  velos: boolean;
  /** Rame portée par la MONTÉE ; la descente appariée (numero + 1) hérite. */
  rame: string;
  /**
   * Colonne Terminus (portée par la MONTÉE) : « bellevue » ou « col-de-voza »
   * = rotation limitée — montée tronquée à cette gare, descente appariée au
   * départ de cette gare. Une montée EXPRESS n'est JAMAIS tronquée : si sa
   * colonne est limitée (bascule de plage), elle circule normalement et est
   * signalée « à traiter » en supervision.
   */
  terminus: Terminus;
  statut: Statut;
  retard_min: number;
  motif: string | null;
  /**
   * Course à vide : le train circule pour l'exploitation (rame, rotation,
   * terminus conservés) mais ne prend AUCUN voyageur. Il est donc totalement
   * absent des écrans — départs, grille du jour, prochaine arrivée, position
   * en ligne. Une montée comme une descente peut l'être.
   */
  sans_voyageurs: boolean;
  /**
   * GRILLE, RENFORT ou SPÉCIAL. Les deux dernières sont absentes de toute
   * grille et portent donc SES PROPRES passages — sans quoi elles seraient
   * invisibles partout, trainsDuJour() ne sachant joindre que des trains de
   * grille.
   *
   * La colonne SQL `supplementaire` existe encore en base, dérivée de
   * celle-ci par déclencheur et tenue par une contrainte. Elle n'est plus ni
   * lue ni écrite par le front, et son retrait est prévu pour la saison 2027
   * (une fois qu'aucun poste ne peut plus servir l'ancien bundle).
   */
  nature: NatureCirculation;
  /**
   * Passages du train sup, au format des grilles JSON
   * (`[{"gare":"le-fayet","d":"17:00:00"}, …]`). null pour un train de
   * grille — contrainte SQL circulations_sup_passages.
   */
  passages?: PassageGrille[] | null;
  /**
   * DÉPART RÉEL depuis le terminus, « HH:MM:SS » — descente d'une rotation
   * SUPPLÉMENTAIRE uniquement. null = horaire encore ESTIMÉ (le battement
   * choisi à la création) ; renseignée = l'agent a constaté l'heure de
   * départ, et `passages` a été recalculé depuis elle.
   */
  depart_reel: string | null;
  /**
   * COMMANDITAIRE d'un train SPÉCIAL : qui l'a affrété. Champ INTERNE —
   * visible en supervision et dans le journal, JAMAIS servi aux écrans. Le
   * droit de SELECT est retiré à `anon` en base (droits de colonne), donc
   * absent des lectures d'écran : c'est `undefined` là-bas, et ce n'est pas
   * un oubli.
   *
   * Colonne propre et non `motif` : celui-ci porte déjà la raison d'une
   * suppression et celle d'un retard.
   */
  commanditaire: string | null;
  /**
   * LIBELLÉ D'AFFICHAGE, facultatif (docs/01 §2.10). Quand il existe, il
   * remplace VERBATIM ce que rendent `libelleTrain()` et
   * `libelleTrainCourt()` : l'agent a écrit « T17 », on affiche « T17 » —
   * aucun préfixe ajouté, aucun reformatage.
   *
   * Il MASQUE le numéro technique, il ne le remplace pas : celui-ci reste
   * dans sa plage (spécial ≥ 201, renfort 101–199) et continue d'apparier la
   * montée à sa descente.
   */
  libelle: string | null;
  /**
   * ACCÈS de la course : à qui ses places sont vendues (docs/01 §2.12).
   * INDÉPENDANT de `nature` — un train de GRILLE peut être affrété.
   *
   * Facultatif côté type parce qu'un instantané en cache d'avant le
   * déploiement ne porte pas la colonne ; `accesValide()` retombe alors sur
   * `public`, qui est exactement le comportement d'avant ce lot.
   */
  acces: AccesCourse;
}

export interface Jour {
  date: string;
  grille_version: string;
  terminus_bellevue: TerminusFlag;
  /**
   * SECTION DE LIGNE EXPLOITÉE ce jour, bornes INCLUSES (travaux, fermeture
   * d'un tronçon). « Terminus Bellevue » n'est qu'un CAS PARTICULIER de
   * « une partie de la ligne n'est pas desservie » : il n'existe donc qu'une
   * seule troncature dans le moteur (`tronqueTrain()`), et la section est la
   * borne EXTÉRIEURE — la colonne `terminus` d'une circulation ne peut que
   * réduire davantage, jamais dépasser.
   *
   * Lire ces bornes par `sectionDuJour()` et JAMAIS directement : elles
   * peuvent venir d'un instantané en cache antérieur au déploiement, donc
   * être absentes ou hors de `ORDRE_GARES` (leçon C-01).
   */
  gare_debut: GareId;
  gare_fin: GareId;
  /**
   * Message affiché par les écrans des gares FERMÉES (hors section). Vide :
   * un défaut bilingue est construit sur la section réelle — un écran ne
   * reste jamais muet.
   */
  message_troncon_fr?: string | null;
  message_troncon_en?: string | null;
  /**
   * MACHINES DU JOUR (`jours.machines`, 13/12/2026) : liste ORDONNÉE de noms
   * de `params.machines` — « 1 : JEANNE », « 2 : ANNE » de la rubrique C du
   * bulletin. null ou absent = pas encore choisies : les rames restent celles
   * de la génération (tour de rôle) et la supervision le signale. Les rames
   * de la journée se recalculent depuis cette liste
   * (`src/core/machines-du-jour.ts`).
   */
  machines?: string[] | null;
  circulations: Circulation[];
  /**
   * false = journée pas encore enregistrée côté données (aperçu théorique) :
   * n'arrive plus que pour une date PASSÉE jamais exploitée (lecture seule)
   * ou côté écrans anonymes — en supervision, l'ouverture d'une date à venir
   * crée la journée immédiatement.
   */
  enregistre?: boolean;
  /** true = aucun service ne circule à cette date (aucune circulation, aucune écriture). */
  hors_saison?: boolean;
}

// ---------------------------------------------------------------------------
// Sorties du moteur horaires (heures en secondes depuis minuit, heure THÉORIQUE
// sauf mention « réel » = théorique + retard)
// ---------------------------------------------------------------------------

/** Passage théorique résolu : null = « — » (pas d'arrivée à l'origine, pas de départ au terminus). */
export interface PassageTrain {
  gare: GareId;
  arrivee_s: number | null;
  depart_s: number | null;
}

/** Train effectivement en circulation ce jour, après facultatifs / terminus / rotation. */
export interface TrainJour {
  numero: number;
  sens: Sens;
  express: boolean;
  facultatif: boolean;
  velos: boolean;
  rame: string;
  statut: Statut;
  retard_min: number;
  motif: string | null;
  /** Montée tronquée avant le bout (Bellevue, Col de Voza…) ou descente partant de là. */
  terminusExceptionnel: boolean;
  /** Grille, renfort (docs/01 §2.7) ou spécial (docs/01 §2.9). */
  nature: NatureCirculation;
  /** Libellé d'affichage libre, quand l'agent en a donné un (docs/01 §2.10). */
  libelle: string | null;
  /** Accès de la course (docs/01 §2.12) — jamais déduit de `nature`. */
  acces: AccesCourse;
  /**
   * Descente supplémentaire dont le départ du terminus a été CONSTATÉ : ses
   * heures ne sont plus une estimation. Ce n'est PAS un retard — l'écran le
   * dit en couleur neutre.
   */
  departConfirme: boolean;
  passages: PassageTrain[];
}

/** Ligne d'affichage pour une gare donnée (écran de gare). */
export interface PassageGare {
  numero: number;
  sens: Sens;
  express: boolean;
  velos: boolean;
  rame: string;
  statut: Statut;
  retard_min: number;
  motif: string | null;
  /** Gare de départ du train (« en provenance de … »). */
  origine: GareId;
  /** Gare terminus effective (« Nid d'Aigle », « Le Fayet », « Bellevue » si exceptionnel). */
  destination: GareId;
  terminusExceptionnel: boolean;
  /** Grille, renfort (docs/01 §2.7) ou spécial (docs/01 §2.9). */
  nature: NatureCirculation;
  /** Libellé d'affichage libre, quand l'agent en a donné un (docs/01 §2.10). */
  libelle: string | null;
  /**
   * Accès de la course (docs/01 §2.12). C'est LUI qui décide de la pastille
   * « Privé / Private », jamais `nature`.
   */
  acces: AccesCourse;
  /** Descente supplémentaire au départ CONSTATÉ (mention neutre, jamais « retard »). */
  departConfirme: boolean;
  /** Heures réelles (retard inclus) ; un supprimé garde ses heures théoriques (affichées barrées). */
  arrivee_s: number | null;
  depart_s: number | null;
  /** Heures théoriques (« théorique HH:MM » affiché en cas de retard). */
  arrivee_theorique_s: number | null;
  depart_theorique_s: number | null;
  /**
   * Remplissage constaté (pastille « Complet » / « Dernières places »).
   * Posé sur la LIGNE D'AFFICHAGE et non sur `Circulation` : la circulation
   * reste ce que l'exploitation ferroviaire sait du train. Le moteur horaires
   * l'ignore entièrement — la jointure se fait dans la page, après
   * `passagesPourGare()`, par `appliqueAffluence()`.
   * Absent ou null = places disponibles.
   */
  affluence?: NiveauAffluence | null;
}

export interface ProchaineArrivee {
  heure_s: number;
  numero: number;
  rame: string;
  sens: Sens;
  provenance: GareId;
}

/**
 * État affiché dans la case de compte à rebours. `libelle` est le français,
 * `libelle_en` l'anglais (vide quand le libellé est un nombre, identique
 * dans les deux langues) : l'écran compose lui-même les deux lignes.
 */
export type CompteARebours =
  | { type: 'quai'; libelle: string; libelle_en: string }
  | { type: 'imminent'; libelle: string; libelle_en: string }
  | { type: 'parti'; libelle: string; libelle_en: string }
  | { type: 'minutes'; minutes: number; libelle: string; libelle_en: string }
  | { type: 'heures'; heures: number; minutes: number; libelle: string; libelle_en: string };

/**
 * Une écriture consignée au journal d'exploitation : UNE ligne par champ
 * réellement modifié, écrite par un déclencheur Postgres (donc jamais
 * contournable depuis le client).
 */
export interface EntreeJournal {
  id: number;
  quand: string;
  qui: string | null;
  table_cible: string;
  cle: string;
  champ: string;
  avant: string | null;
  apres: string | null;
  date_service: string | null;
}

/** Filtres de consultation du journal d'exploitation. */
export interface FiltreJournal {
  /** Bornes incluses, « YYYY-MM-DD ». */
  du?: string | null;
  au?: string | null;
  qui?: string | null;
  table_cible?: string | null;
  limite?: number;
  /** Décalage pour la pagination (100 lignes par page). */
  depuis?: number;
}

/**
 * Profil de l'agent connecté. Le NOM vient de la table `profils` : c'est
 * lui qu'affiche l'en-tête de la supervision, jamais un repli déduit de
 * l'onglet courant.
 */
export interface Profil {
  user_id: string;
  nom: string;
  email: string;
  /**
   * Rôles CUMULABLES de l'agent : un droit est accordé si au moins l'un
   * d'entre eux le donne (src/core/roles.ts). Un tableau vide signifie « aucun
   * droit » — l'agent voit la supervision, sans aucun onglet.
   */
  roles: Role[];
}

/** null côté appelant = le service n'est pas terminé ; premierDepart_s null = pas de service demain. */
export interface FinDeService {
  premierDepart_s: number | null;
}

/**
 * Où est un train en ligne (point pulsant couleur rame de la grille du jour).
 *
 * - `vers === null` : le train est À QUAI de `gare` ;
 * - `vers` renseigné : le train est PARTI de `gare` et n'est pas encore arrivé
 *   à `vers`, la gare SUIVANTE DE SES PASSAGES (pas forcément la voisine sur la
 *   ligne : un express saute des gares).
 */
export interface PositionTrain {
  numero: number;
  sens: Sens;
  rame: string;
  /** Dernière gare atteinte. */
  gare: GareId;
  /** Gare vers laquelle le train roule, ou `null` s'il est à quai de `gare`. */
  vers: GareId | null;
}

/**
 * Position d'un train AVEC son avancement estimé entre `gare` et `vers` — pour
 * le profil de la ligne seulement (voir `avancementsTrains`).
 */
export interface AvancementTrain extends PositionTrain {
  /** 0 au départ réel de `gare`, 1 à l'arrivée réelle à `vers` ; 0 à quai. */
  part: number;
}

// ---------------------------------------------------------------------------
// Données d'exploitation hors horaires (messages, médias, paramètres, comptes)
// ---------------------------------------------------------------------------

export type ModeMedias = 'alterne' | 'serie';

/**
 * Gares où la température peut être relevée et annoncée sur les écrans.
 * Le Nid d'Aigle n'est pas desservi l'hiver : l'exploitation annonce alors
 * la température de Bellevue ou du Col de Voza.
 */
export type LieuMeteo = 'nid-daigle' | 'bellevue' | 'col-de-voza';

/** Lieu affiché quand aucun n'a été choisi (comportement historique). */
export const LIEU_METEO_DEFAUT: LieuMeteo = 'nid-daigle';

/**
 * Nom et altitude de chaque lieu de relevé, dans l'ordre du sélecteur.
 * Mêmes valeurs que `GARES_LIGNE` (import-grille.ts), recopiées ici pour ne
 * pas tirer le module d'import dans le bundle des écrans.
 */
export const LIEUX_METEO: readonly { id: LieuMeteo; nom: string; altitude_m: number }[] = [
  { id: 'nid-daigle', nom: "Nid d'Aigle", altitude_m: 2412 },
  { id: 'bellevue', nom: 'Bellevue', altitude_m: 1794 },
  { id: 'col-de-voza', nom: 'Col de Voza', altitude_m: 1653 },
];

export interface MeteoSommet {
  t: number;
  ciel_fr: string;
  ciel_en: string;
  /**
   * Gare du relevé, affichée sous la température. Absente = Nid d'Aigle.
   */
  lieu?: LieuMeteo;
  /**
   * Heure du relevé (« HH:MM »), pré-remplie à l'heure de la modification et
   * modifiable : une température sans heure ne dit pas si elle date de dix
   * minutes ou de la veille.
   */
  heure_releve?: string;
}

/** Plage de veille nuit « HH:MM » → « HH:MM » (peut franchir minuit). */
export interface VeilleNuit {
  debut: string;
  fin: string;
}

/** Machine (rame) paramétrable en supervision ; `cercle` = couleur d'anneau (Marguerite). */
export interface Machine {
  nom: string;
  couleur: string;
  cercle?: string | null;
  en_service: boolean;
}

/** Motif de perturbation avec sa traduction (défauts : Météo→Weather…). */
export interface Motif {
  fr: string;
  en: string;
}

/** État du ciel proposé dans la liste météo (FR + EN + ordre d'affichage). */
export interface Ciel {
  fr: string;
  en: string;
  ordre: number;
}

export interface Params {
  meteo_sommet: MeteoSommet;
  veille_nuit: VeilleNuit;
  /** Temps d'affichage de la page horaires entre deux médias (défaut 20 s). */
  duree_horaires_s: number;
  /** Âge maximal du cache avant écran neutre (défaut 15 min). */
  duree_cache_min: number;
  /**
   * Enchaînement des médias sur les écrans (défaut 'alterne') :
   * 'alterne' = retour aux horaires entre chaque média (comportement
   * historique) ; 'serie' = tous les médias à la suite, puis horaires.
   */
  mode_medias: ModeMedias;
  /**
   * Gare d'ORIGINE seulement (Le Fayet en montée, Nid d'Aigle en descente) :
   * il n'y a pas d'heure d'arrivée, la rame est à quai depuis ce délai avant
   * le départ (défaut 5 min).
   */
  a_quai_origine_s: number;
  /**
   * Vitesse de défilement du bandeau de messages, en PIXELS PAR SECONDE :
   * la durée de l'animation est recalculée selon la longueur du texte, pour
   * que la vitesse de lecture reste constante (défaut 90).
   */
  vitesse_ticker_px_s: number;
  /**
   * Périodes d'ouverture DÉCLARÉES par l'exploitant (clé `periodes_exploitation`),
   * triées, sans chevauchement, bornes incluses — liste vide si la valeur en
   * base est absente ou corrompue. Lues par le SITE WEB seulement (intersaison
   * annoncée), voir src/core/periodes-exploitation.ts.
   */
  periodes_exploitation: PeriodeExploitation[];
  /**
   * Journées SANS AUCUN TRAIN déclarées en supervision (clé
   * `jours_sans_exploitation`), triées, sans chevauchement — liste vide si la
   * valeur est absente ou corrompue. Voir src/core/sans-exploitation.ts.
   */
  jours_sans_exploitation: JourSansExploitation[];
  machines: Machine[];
  motifs: Motif[];
  ciels: Ciel[];
}

/** Une période d'exploitation déclarée, « AAAA-MM-JJ », bornes incluses. */
export interface PeriodeExploitation {
  du: string;
  au: string;
}

/** Une ou plusieurs journées sans aucun train, bornes incluses. `fr` / `en` : texte facultatif. */
export interface JourSansExploitation {
  du: string;
  au: string;
  fr: string;
  en: string;
}

/** Message préenregistré bilingue, proposé dans le formulaire Messages. */
export interface ModeleMessage {
  id: string;
  titre: string;
  texte_fr: string;
  texte_en: string;
  categorie: string;
  /** Ordre d'affichage dans le sélecteur et la bibliothèque. */
  ordre: number;
  actif: boolean;
}

export type CibleMessage = 'toutes' | 'gares' | 'train';

export interface Message {
  id: string;
  texte_fr: string;
  texte_en: string;
  cible_type: CibleMessage;
  /** Si cible_type = 'gares'. */
  gares?: GareId[] | null;
  /** Si cible_type = 'train' : affiché dans les gares encore desservies par ce train. */
  train_numero?: number | null;
  priorite: 'normale' | 'importante';
  actif: boolean;
  expire_at?: string | null;
}

export interface Media {
  id: string;
  nom: string;
  type: 'image' | 'video';
  url: string;
  duree_s: number;
  /** Ordre de passage croissant ; `cree_le` départage les égalités. */
  ordre: number;
  /** null = toutes les gares. */
  gares?: GareId[] | null;
  actif: boolean;
  expire_at?: string | null;
}

export interface MediaMeta {
  nom: string;
  type: 'image' | 'video';
  duree_s: number;
  /**
   * Optionnel à l'envoi : `uploadMedia()` place d'office un nouveau média en
   * DERNIER (max des ordres + 10). Ne le renseigner que pour imposer une
   * position précise.
   */
  ordre?: number;
  gares?: GareId[] | null;
  expire_at?: string | null;
}

export interface Session {
  user_id: string;
  email: string;
}

export interface User {
  user_id: string;
  nom: string;
  email: string;
  /** Rôles cumulables (src/core/roles.ts) ; vide = compte sans aucun droit. */
  roles: Role[];
  actif: boolean;
}

export interface EcranInfo {
  id: string;
  gare: GareId;
  type?: string | null;
  /**
   * Vitesse du bandeau PROPRE à ce poste (px/s) ; null = il suit le réglage
   * global. Taille de l'écran, distance de lecture et quantité d'information
   * diffusée ne sont pas les mêmes d'une gare à l'autre.
   */
  vitesse_ticker_px_s?: number | null;
  /** Dernier signal de vie : prouve que la MACHINE tourne. */
  derniere_vue?: string | null;
  /**
   * Dernière synchronisation RÉUSSIE des données affichées : prouve que ce
   * qui est à l'écran est FRAIS. Une machine allumée peut très bien afficher
   * un instantané périmé — seule cette colonne le révèle.
   */
  donnees_maj?: string | null;
  /** Date de la journée d'exploitation affichée (« YYYY-MM-DD »). */
  date_affichee?: string | null;
  version_app?: string | null;
  reseau?: string | null;
  /**
   * Ordre de rechargement à distance : un HORODATAGE, pas un booléen.
   * L'écran le compare à sa propre heure de chargement — il n'a donc rien à
   * réécrire (l'écriture lui est refusée sur cette colonne) et ne peut pas
   * entrer dans une boucle de rechargement.
   */
  recharger_demande_at?: string | null;
  /**
   * Veille de nuit propre à ce poste (« HH:MM »). Nulles = l'écran suit le
   * réglage global `params.veille_nuit`. Un écran de quai très exposé peut
   * ainsi s'éteindre plus tôt que les autres.
   */
  veille_debut?: string | null;
  veille_fin?: string | null;
  /**
   * Le guetteur alerte-t-il sur ce poste ? Faux = retiré du service
   * (hors-saison, déposé, en atelier). C'est la SEULE façon de dire « ce
   * poste n'est pas censé tourner » : sans elle, le Nid d'Aigle, exploité
   * l'été seulement, alerterait chaque jour pendant six mois.
   */
  surveille?: boolean | null;
}

/** Épisode de panne en cours sur un poste (table `alertes_ecran`). */
export interface AlerteEcran {
  ecran_id: string;
  /** Dernier signal de vie connu au moment de la détection. */
  depuis: string;
  detectee_at: string;
  envois_tentes: number;
  /** Envoi RÉUSSI ; null = détectée mais jamais dite (clé Brevo absente…). */
  envoyee_at?: string | null;
  dernier_echec?: string | null;
}

/**
 * Ce que le guetteur a fait, et quand. Lu par la supervision pour dire si la
 * surveillance TOURNE — un `pg_cron` inerte ressemble sinon trait pour trait
 * à une flotte en bonne santé.
 */
export interface EtatGuetteur {
  derniere_execution: string | null;
  dernier_resultat: string | null;
  alertes: AlerteEcran[];
}

/** Résultat de la bascule « Terminus Bellevue à partir du TRAIN N ». */
export interface ResultatTerminusBellevue {
  /** Nouveau jour : colonne Terminus pré-remplie et bascule enregistrée (entrées non modifiées). */
  jour: Jour;
  /** Rotations express de la plage (numéros de MONTÉE), signalées « à traiter » en supervision. */
  aTraiter: number[];
}

// ---------------------------------------------------------------------------
// Bulletin journalier (docs/01 §2.13)
// ---------------------------------------------------------------------------
//
// Deux natures de données, et le partage est TOUT le sujet du chantier :
//  - ce qui se DÉDUIT de la journée publiée (grille, section, rames, trains
//    spéciaux, trains complets) n'est JAMAIS stocké : on le recalcule à chaque
//    ouverture et à chaque export, si bien que le bulletin suit tout seul un
//    train supprimé ou une rame changée ;
//  - ce que l'humain a SAISI ou FORCÉ vit dans `SaisieBulletin` (table
//    `bulletins`), et l'affectation du personnel dans `planning_affectations`.
//
// Ces deux tables portent des noms du personnel : aucune lecture `anon`.

/** Section d'origine d'une ligne du planning d'exploitation (en-têtes en capitales). */
export type SectionPlanning = 'conducteurs' | 'chefs_de_bord' | 'caisses' | 'responsables';

export const SECTIONS_PLANNING: readonly SectionPlanning[] = [
  'conducteurs',
  'chefs_de_bord',
  'caisses',
  'responsables',
];

/** Une affectation du planning : (date, agent, code). */
export interface AffectationPlanning {
  /** « AAAA-MM-JJ ». */
  date: string;
  /** Nom TEL QU'ÉCRIT dans l'Excel (colonne A) — aucune table de prénoms. */
  nom: string;
  section: SectionPlanning;
  /** Code brut, normalisé en capitales (« OL1* », « CB2 », « FX »). */
  code: string;
  /** Code en ITALIQUE dans l'Excel : agent en double (formation). */
  formation: boolean;
  /** Rang de la ligne dans l'onglet du mois (0 = première) : ordre des noms. */
  rang: number;
  /** Nom du fichier importé. Posé à l'import. */
  source?: string | null;
  /** Posés par la base (déclencheur), jamais par le client. */
  importe_le?: string;
  importe_par?: string | null;
}

/** Lignes de la rubrique A, dans l'ordre du bulletin papier. */
export const LIGNES_EQUIPAGE = [
  'responsable',
  'supervision',
  'ol',
  'r1',
  'r2',
  'r3',
  // Lignes d'ÉTÉ (R4/CB4, AT-R5/CB5, AT-R6/CB6) : prévues, le format du
  // planning d'été n'est pas lu dans ce lot. Elles ne s'affichent que pour
  // un service d'été.
  'r4',
  'at_r5',
  'at_r6',
  'pm',
  'rv',
  'fayet',
  'st_gervais',
  'cv',
  'bv',
  'autre',
] as const;

export type LigneEquipage = (typeof LIGNES_EQUIPAGE)[number];

/**
 * Équipes de la rubrique E, dans l'ordre du bulletin papier. « ol »
 * (ouverture de ligne) et « pm » (permanences PM1/PM2) ont été ajoutées le
 * 14/12/2026 d'après les bulletins faits à la main : le Word n'imprime leur
 * ligne que si elle porte au moins une consigne. Un bulletin enregistré
 * avant n'a pas ces clés : `consignes` est partiel, lu avec `?? []`.
 */
export const EQUIPES_CONSIGNES = [
  'ol',
  'conducteurs',
  'chefs_de_bord',
  'caisses',
  'agents_de_gare',
  'pm',
] as const;

export type EquipeConsigne = (typeof EQUIPES_CONSIGNES)[number];

/** Une consigne particulière. `nouvelle` = elle sort EN ROUGE dans le Word. */
export interface Consigne {
  texte: string;
  nouvelle: boolean;
}

/**
 * Photographie de la journée publiée au moment de l'export : sert à dire, à
 * la réouverture, « la journée a changé depuis le dernier export ».
 */
export interface InstantaneTrain {
  numero: number;
  /** Libellé court au moment de l'export (« T7 », « SPÉ »). */
  libelle: string;
  statut: Statut;
  rame: string;
}

/**
 * SERVICE d'exploitation du bulletin : il choisit les roulements de la
 * rubrique D (table `roulements`). Choisi dans l'onglet, gardé dans
 * `bulletins.service`.
 */
export type ServiceBulletin = 'hiver' | 'petit-service' | 'grand-service';

export const SERVICES_BULLETIN: readonly ServiceBulletin[] = [
  'hiver',
  'petit-service',
  'grand-service',
];

/** Un train d'une entrée de la table des roulements. */
export interface TrainRoulement {
  numero: number;
  /** Montée par défaut ; descente possible (TRAIN 20 du samedi d'hiver). */
  sens: Sens;
}

/**
 * Une entrée de la table RÉGLABLE « roulement → train(s) » (table
 * `roulements`) : un libellé fixe du service (« R1-CB1 », « OL ») et la
 * liste ORDONNÉE de ses trains — le premier qui circule ce jour-là fait la
 * phrase de la rubrique D.
 */
export interface Roulement {
  service: ServiceBulletin;
  libelle: string;
  /** Rang de la ligne dans la rubrique D. */
  ordre: number;
  trains: TrainRoulement[];
  maj_le?: string;
  maj_par?: string | null;
}

/** Ce que l'humain a saisi ou forcé pour UNE date (table `bulletins`). */
export interface SaisieBulletin {
  /** « AAAA-MM-JJ », jour du bulletin. */
  date: string;
  /** Rubrique E : consignes par équipe. */
  consignes: Partial<Record<EquipeConsigne, Consigne[]>>;
  /** Rubrique F : note libre par train, clé = numéro du train. */
  notes_trains: Record<string, string>;
  /** Service du jour (rubrique D) ; null = pas encore choisi. */
  service: ServiceBulletin | null;
  /**
   * Rubrique D, clé = libellé du roulement (« OL », « R1-CB1 »…). Pour une
   * ligne LIBRE (OL, PM1/PM2, RV, Voie), c'est le texte de base — la phrase
   * d'un train de la table s'y AJOUTE, sans l'écraser (« Ouverture de ligne
   * avec D31 + Étrave »). Pour un roulement R*, c'est une réécriture
   * complète, marquée « diffère de l'affichage » si elle s'en écarte.
   */
  lignes_d: Record<string, string>;
  /** Rubrique A : surcharges, clé = ligne d'équipage. */
  equipage: Partial<Record<LigneEquipage, string>>;
  /** Rubrique B : texte réécrit à la main ; null = texte généré. */
  texte_b: string | null;
  /** Initiales du rédacteur (nom du fichier exporté). */
  redacteur: string | null;
  /** Dernier export — `exporte_par` est posé par la base depuis le jeton. */
  exporte_le: string | null;
  exporte_par?: string | null;
  export_instantane: InstantaneTrain[] | null;
  maj_le?: string;
  maj_par?: string | null;
}

/**
 * Une ligne de la liste des bulletins (navigation en dossiers, 18/12/2026) :
 * ce que la base sait d'un bulletin sans le composer.
 */
/**
 * Bulletin fait À LA MAIN avant l'onglet (hiver 2026-2027, jusqu'au
 * 20/12/2026) : le Word d'origine, « signé manuellement ». Versé par le SQL,
 * jamais écrit par l'interface (table `bulletins_manuels`).
 */
export interface BulletinManuel {
  /** « AAAA-MM-JJ ». */
  date: string;
  /** Nom du Word d'origine (« 18 dec 26.docx »). */
  fichier: string;
}

export interface ResumeBulletin {
  /** « AAAA-MM-JJ ». */
  date: string;
  version: number;
  signe_le: string | null;
  signe_nom: string | null;
  maj_le: string | null;
  maj_par: string | null;
}

/**
 * Visa d'un bulletin (signature en ligne du responsable d'exploitation).
 * TOUT est posé par la base (déclencheur `private.bulletin_visa`), sauf
 * `signe_contenu`, que le signataire joint : exactement ce que la feuille
 * imprimait quand il a signé. Lu tel quel, donc de forme NON GARANTIE — à
 * valider avant usage (`contenuSigne`, src/core/bulletin-feuille.ts).
 */
/**
 * Ligne du JOURNAL DES VISAS (21/12/2026) : gardée à vie, jamais modifiée.
 * `empreinte_contenu` = SHA-256 de la feuille signée ; `empreinte` = celle de
 * la ligne, chaînée à la précédente.
 */
export interface LigneJournalBulletin {
  id: number;
  date: string;
  version: number;
  evenement: 'signature' | 'retrait' | 'invalidation' | 'prevenu';
  le: string;
  par: string | null;
  nom: string | null;
  empreinte_contenu: string | null;
  empreinte: string;
  /** `prevenu` : les adresses prévenues. */
  destinataires: string[];
}

/** Réponse de « Prévenir le responsable ». */
export interface ResultatPrevenir {
  /** Noms des comptes prévenus. */
  destinataires: string[];
  /** true : personne au planning n'avait de compte, tous les responsables ont été prévenus. */
  tous: boolean;
}

export interface VisaBulletin {
  version: number;
  signe_le: string | null;
  /** Adresse du signataire, lue dans son jeton. */
  signe_par: string | null;
  signe_nom: string | null;
  /** Image de signature du compte au moment du visa (PNG en `data:`), s'il en a une. */
  signature_image: string | null;
  signe_contenu: unknown;
}
