// Moteur horaires PUR : aucune E/S, aucun accès réseau, aucun Date.now().
// L'heure courante est TOUJOURS injectée (en secondes depuis minuit) pour
// permettre l'heure simulée ?simule=HH:MM et des tests déterministes.

import { accesValide, horsGrille } from './types';
import type {
  AvancementTrain,
  Circulation,
  CompteARebours,
  FinDeService,
  GareId,
  GareLimite,
  Grille,
  Jour,
  PassageGare,
  PassageTrain,
  PositionTrain,
  ProchaineArrivee,
  ResultatTerminusBellevue,
  SectionJour,
  Terminus,
  TerminusFlag,
  TrainGrille,
  TrainJour,
  VeilleNuit,
} from './types';
import { GARE_DEBUT_DEFAUT, GARE_FIN_DEFAUT, ORDRE_GARES } from './types';

/** Rames par défaut à la génération d'un jour (modifiables dans Paramètres → Machines). */
export const RAMES_DEFAUT = ['Marie', 'Anne', 'Jeanne', 'Marguerite'];

/** Ligne retirée de l'écran 2 minutes après le départ réel. */
const RETRAIT_APRES_DEPART_S = 120;

/** « < 1 min » clignotant de T − 1 min au départ (puis « À QUAI » jusqu'au retrait). */
/** Bascule « DÉPART IMMINENT » : dernières secondes avant le départ. */
export const SEUIL_IMMINENT_S = 30;

/**
 * Gare d'ORIGINE (aucune heure d'arrivée) : délai par défaut pendant lequel
 * la rame est considérée à quai avant son départ. Surchargeable par le
 * paramètre `a_quai_origine_s`.
 */
export const A_QUAI_ORIGINE_DEFAUT_S = 300;

// ---------------------------------------------------------------------------
// Heures et dates
// ---------------------------------------------------------------------------

/** « HH:MM » ou « HH:MM:SS » → secondes depuis minuit. */
export function heureVersSecondes(heure: string): number {
  const [hh = '0', mm = '0', ss = '0'] = heure.split(':');
  return Number(hh) * 3600 + Number(mm) * 60 + Number(ss);
}

/**
 * Secondes depuis minuit → « HH:MM » (secondes tronquées à l'affichage,
 * conservées dans les calculs) ; null → « — ».
 */
export function formatHeure(secondes: number | null): string {
  if (secondes === null) return '—';
  const s = ((secondes % 86400) + 86400) % 86400;
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/** « YYYY-MM-DD » → date du lendemain (calcul en UTC : déterministe, sans fuseau). */
export function dateSuivante(date: string): string {
  const [annee = 0, mois = 1, jour = 1] = date.split('-').map(Number);
  return new Date(Date.UTC(annee, mois - 1, jour + 1)).toISOString().slice(0, 10);
}

/** « YYYY-MM-DD » → date de la veille (même calcul UTC). */
export function datePrecedente(date: string): string {
  const [annee = 0, mois = 1, jour = 1] = date.split('-').map(Number);
  return new Date(Date.UTC(annee, mois - 1, jour - 1)).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Jours de circulation d'un train de grille
// ---------------------------------------------------------------------------

/** Noms des jours, dans l'ordre ISO (index 0 = lundi = 1). */
export const NOMS_JOURS = [
  'lundi',
  'mardi',
  'mercredi',
  'jeudi',
  'vendredi',
  'samedi',
  'dimanche',
] as const;

/**
 * Jour ISO d'une date « YYYY-MM-DD » : 1 = lundi … 7 = dimanche.
 *
 * La date d'une journée EST la date civile à Europe/Paris (`jours.date`) : son
 * jour de la semaine se lit sur la date elle-même, calculée en UTC pour ne
 * dépendre d'aucun fuseau — le coureur de CI est en UTC, le poste à Paris, et
 * minuit local n'a rien à faire dans ce calcul.
 */
export function jourIso(date: string): number {
  const [annee = 0, mois = 1, jour = 1] = date.split('-').map(Number);
  const j = new Date(Date.UTC(annee, mois - 1, jour)).getUTCDay(); // 0 = dimanche
  return j === 0 ? 7 : j;
}

/**
 * Le train circule-t-il à cette date ? Sans `jours` : tous les jours des
 * périodes de la grille (c'est le cas de tous les trains d'avant ce champ, et
 * aucune grille existante ne change de sens). La SEULE règle : la génération
 * de la journée ET la jointure grille × journée la lisent ici.
 */
export function circuleLe(train: Pick<TrainGrille, 'jours'>, date: string): boolean {
  if (!train.jours) return true;
  return train.jours.includes(jourIso(date));
}

/** [6] → « samedi » ; [6, 7] → « samedi et dimanche » ; [1, 2, 3] → « lundi, mardi et mercredi ». */
export function libelleJours(jours: readonly number[]): string {
  const noms = [...jours].sort((a, b) => a - b).map((j) => NOMS_JOURS[j - 1] ?? `jour ${j}`);
  if (noms.length <= 1) return noms[0] ?? '';
  return `${noms.slice(0, -1).join(', ')} et ${noms[noms.length - 1]}`;
}

// ---------------------------------------------------------------------------
// Service actif et génération du jour
// ---------------------------------------------------------------------------

/**
 * Grille en vigueur à une date. Règle, écrite noir sur blanc (docs/01 §2.1) :
 *
 * 1. seules les grilles ACTIVES comptent (`actif` absent ou true) ;
 * 2. une grille ne s'applique qu'à ses périodes (bornes incluses) ;
 * 3. si plusieurs grilles actives couvrent la date, la plus RÉCEMMENT créée
 *    (`cree_le`) l'emporte — importer une grille corrigée suffit à la faire
 *    appliquer, et la désactiver redonne la main à la précédente (retour
 *    arrière) ;
 * 4. à égalité (fichiers JSON sans `cree_le`), la première de la liste.
 *
 * Hors saison : null — JAMAIS de repli sur une autre grille (bug exploitant
 * du 25/08/2026 : le petit service s'affichait en plein hiver).
 */
export function serviceActif(grilles: Grille[], date: string): Grille | null {
  let retenue: Grille | null = null;
  for (const grille of grilles) {
    if (grille.actif === false) continue;
    if (!grille.periodes.some((p) => date >= p.du && date <= p.au)) continue;
    if (retenue === null || (grille.cree_le ?? '') > (retenue.cree_le ?? '')) retenue = grille;
  }
  return retenue;
}

/**
 * Grille à utiliser pour AFFICHER une journée : celle qui a servi à la
 * générer (`jour.grille_version`) si elle est encore disponible, sinon celle
 * en vigueur à sa date. Jamais « la première de la liste » : avec des grilles
 * en base, ce repli aurait pu montrer le petit service un jour de grand
 * service dès qu'une version était désactivée.
 */
export function grillePourJour(grilles: Grille[], jour: Jour): Grille | null {
  return grilles.find((g) => g.version === jour.grille_version) ?? serviceActif(grilles, jour.date);
}

// ---------------------------------------------------------------------------
// Hors saison : fermeture annoncée, ou saisie à vérifier
// ---------------------------------------------------------------------------

/**
 * Nature d'une date au regard des périodes des grilles ACTIVES :
 *  - `service`    : une grille la couvre (serviceActif()) ;
 *  - `fermee`     : aucune ne la couvre, et rien ne ressemble à une faute de
 *                   saisie — la ligne est hors saison, l'écran le DIT ;
 *  - `incertaine` : aucune ne la couvre, mais la donnée ressemble à une
 *                   erreur — l'écran n'affirme RIEN.
 */
export type EtatSaison = 'service' | 'fermee' | 'incertaine';

/**
 * Au-delà, un intervalle sans grille ENTRE deux périodes est une intersaison ;
 * jusque-là (bornes incluses), une faute de saisie probable.
 *
 * 31 jours couvrent les fautes qu'on commet en réglant une période : une
 * borne décalée d'un jour (« au 29 » pour « au 30 »), un chiffre du jour
 * (« 03 » pour « 30 »), un mois voisin (« 07 » pour « 08 »). Les vraies
 * intersaisons du Tramway durent des semaines (printemps) à des mois
 * (automne). Une fermeture programmée plus courte, encadrée par deux grilles,
 * s'affichera en « informations indisponibles » plutôt qu'en « fermé » : c'est
 * le côté sûr — un écran qui annonce une fermeture fausse est pire qu'un écran
 * vide, parce qu'on le croit.
 */
export const TROU_SAISIE_MAX_JOURS = 31;

/** Nombre de jours de `a` à `b` (« YYYY-MM-DD », calcul UTC comme dateSuivante()). */
function ecartJours(a: string, b: string): number {
  const utc = (d: string): number => {
    const [annee = 0, mois = 1, jour = 1] = d.split('-').map(Number);
    return Date.UTC(annee, mois - 1, jour);
  };
  // En UTC, un jour fait toujours 86 400 000 ms : la division tombe juste.
  return (utc(b) - utc(a)) / 86_400_000;
}

/**
 * Faut-il annoncer la FERMETURE à cette date ? Le déclenchement est
 * automatique (aucune grille active = fermé, décision exploitant du
 * 28/09/2026) ; cette fonction en retire le seul cas où l'automatisme
 * mentirait de façon reconnaissable :
 *
 *  - aucune période connue : base vide ou lecture incomplète → `incertaine` ;
 *  - date ENCADRÉE par deux périodes, à au plus TROU_SAISIE_MAX_JOURS jours
 *    sans grille → `incertaine` (« une couvrait avant-hier, une autre couvre
 *    après-demain » : c'est un trou de saisie, pas une saison) ;
 *  - sinon (après la dernière période, avant la première, ou intersaison
 *    longue entre deux grilles chargées d'avance) → `fermee`.
 *
 * LIMITE, assumée : une borne EXTRÊME mal saisie (fin de saison au 15/08 au
 * lieu du 15/09) ou la désactivation par erreur de la seule grille d'une
 * longue période sont indiscernables d'une vraie fin de saison. Le garde-fou
 * est en amont : la supervision annonce « plus aucun service ne sera
 * affiché » avant de confirmer une telle modification.
 *
 * Mêmes règles de couverture que serviceActif() : grilles désactivées
 * ignorées, bornes incluses.
 */
export function etatSaison(grilles: Grille[], date: string): EtatSaison {
  if (serviceActif(grilles, date)) return 'service';
  let avant: string | null = null; // dernier jour couvert AVANT la date
  let apres: string | null = null; // premier jour couvert APRÈS la date
  for (const grille of grilles) {
    if (grille.actif === false) continue;
    for (const p of grille.periodes) {
      if (p.au < date && (avant === null || p.au > avant)) avant = p.au;
      if (p.du > date && (apres === null || p.du < apres)) apres = p.du;
    }
  }
  if (avant === null && apres === null) return 'incertaine';
  if (avant !== null && apres !== null && ecartJours(avant, apres) - 1 <= TROU_SAISIE_MAX_JOURS) {
    return 'incertaine';
  }
  return 'fermee';
}

/**
 * Ce qu'un écran voyageur montre de sa journée, une fois les données jugées
 * FIABLES (fraîches, horloge du poste plausible — c'est à la page d'en juger
 * avant d'appeler) :
 *  - `horaires`     : la grille du jour ;
 *  - `fermee`       : la ligne est hors saison (etatSaison() === 'fermee') ;
 *  - `indisponible` : rien d'affirmable — écran neutre.
 *
 * C'est `grille === null` qui DÉFINIT le hors-saison : c'est donc ici, et non
 * derrière une garde `if (!grille) return`, que ce cas doit être tranché
 * (défaut constaté en gare le 28/09/2026 : en-têtes de colonnes sans une
 * ligne, le message de fermeture existait mais restait inatteignable).
 */
export type VueJournee = 'horaires' | 'fermee' | 'indisponible';

export function vueJournee(
  grilles: Grille[],
  jour: Jour | null,
  grille: Grille | null,
): VueJournee {
  if (!jour) return 'indisponible';
  if (grille && jour.hors_saison !== true) return 'horaires';
  // Une grille trouvée sur une journée dite hors saison est une CONTRADICTION
  // entre la couche données et les grilles : etatSaison() répond alors
  // `service`, et l'écran ne tranche pas à leur place.
  return etatSaison(grilles, jour.date) === 'fermee' ? 'fermee' : 'indisponible';
}

/**
 * Circulations par défaut d'une date : rames attribuées en cycle sur les
 * montées, héritées par la descente appariée (rotation), facultatifs non
 * activés, tout le monde à l'heure, terminus Nid d'Aigle.
 *
 * Le cycle des rames n'est plus qu'un REPLI (13/12/2026) : une journée qui a
 * des MACHINES DU JOUR voit ses rames recalculées par la règle « première
 * revenue au Fayet » (`src/core/machines-du-jour.ts`), à sa création comme à
 * chaque choix en supervision.
 *
 * Un train à `jours` n'est créé que les jours où il circule (`circuleLe()`).
 * Le cycle des rames garde l'index de la montée dans la GRILLE : un train du
 * samedi ne décale pas les rames des autres jours.
 *
 * Une descente SANS montée appariée dans la grille (TRAIN 20 d'hiver, qui part
 * de Col de Voza) n'hérite de rien et ne reçoit PAS de rame d'office : la
 * rame vide se lit « à attribuer » en supervision, où elle se choisit comme
 * sur toute montée.
 */
export function generationJour(grille: Grille, date: string, rames: string[] = RAMES_DEFAUT): Jour {
  const circulations: Circulation[] = [];

  grille.montees.forEach((train, index) => {
    if (!circuleLe(train, date)) return;
    circulations.push({
      date,
      numero: train.numero,
      sens: 'montee',
      express: train.express,
      facultatif: train.facultatif,
      facultatif_actif: false,
      velos: train.velos,
      rame: rames[index % rames.length] ?? '',
      terminus: 'nid-daigle',
      statut: 'ok',
      retard_min: 0,
      motif: null,
      sans_voyageurs: false,
      nature: 'grille',
      passages: null,
      // CES QUATRE CLÉS SONT POSÉES, et non omises. Défaut trouvé à la
      // RECETTE sur la base de TEST le 13/09/2026 : elles manquaient, et
      // `getJour()` renvoie cet objet synthétique JUSTE APRÈS
      // `genererJour(date)` — il ne relit pas ce qu'il vient d'écrire. Les
      // lignes existaient en base (`commanditaire = null`, `acces = 'public'`)
      // mais l'objet en mémoire n'avait pas les clés, et la garde
      // `commanditairePourAcces()` concluait « non chargé » sur une journée
      // que la supervision venait de générer.
      //
      // Le type les rend maintenant OBLIGATOIRES : une construction qui les
      // oublie ne compile plus. C'est ce qui ferme la classe, et non le seul
      // cas — trois autres constructions les omettaient aussi.
      depart_reel: null,
      commanditaire: null,
      libelle: null,
      acces: 'public',
    });
  });

  for (const train of grille.descentes) {
    if (!circuleLe(train, date)) continue;
    const monteeAppariee = circulations.find((c) => c.numero === train.numero - 1);
    const sansMontee = !grille.montees.some((m) => m.numero === train.numero - 1);
    circulations.push({
      date,
      numero: train.numero,
      sens: 'descente',
      express: train.express,
      facultatif: train.facultatif,
      facultatif_actif: false,
      velos: train.velos,
      rame: sansMontee ? '' : (monteeAppariee?.rame ?? rames[0] ?? ''),
      terminus: 'nid-daigle',
      statut: 'ok',
      retard_min: 0,
      motif: null,
      sans_voyageurs: false,
      nature: 'grille',
      passages: null,
      // CES QUATRE CLÉS SONT POSÉES, et non omises. Défaut trouvé à la
      // RECETTE sur la base de TEST le 13/09/2026 : elles manquaient, et
      // `getJour()` renvoie cet objet synthétique JUSTE APRÈS
      // `genererJour(date)` — il ne relit pas ce qu'il vient d'écrire. Les
      // lignes existaient en base (`commanditaire = null`, `acces = 'public'`)
      // mais l'objet en mémoire n'avait pas les clés, et la garde
      // `commanditairePourAcces()` concluait « non chargé » sur une journée
      // que la supervision venait de générer.
      //
      // Le type les rend maintenant OBLIGATOIRES : une construction qui les
      // oublie ne compile plus. C'est ce qui ferme la classe, et non le seul
      // cas — trois autres constructions les omettaient aussi.
      depart_reel: null,
      commanditaire: null,
      libelle: null,
      acces: 'public',
    });
  }

  circulations.sort((a, b) => a.numero - b.numero);
  return {
    date,
    grille_version: grille.version,
    terminus_bellevue: false,
    // Ligne complète par défaut ; une restriction se saisit en supervision et
    // se reporte de la veille (voir `sectionReportee()`).
    gare_debut: GARE_DEBUT_DEFAUT,
    gare_fin: GARE_FIN_DEFAUT,
    message_troncon_fr: null,
    message_troncon_en: null,
    circulations,
  };
}

// ---------------------------------------------------------------------------
// Trains effectifs du jour (fusion grille + circulations)
// ---------------------------------------------------------------------------

/** Décalage réel appliqué aux heures théoriques (un supprimé reste aux heures théoriques). */
function decalageSecondes(train: { statut: string; retard_min: number }): number {
  return train.statut === 'retard' ? train.retard_min * 60 : 0;
}

/**
 * Résout les passages théoriques : l'arrivée est l'heure RÉELLE du document
 * d'exploitation (`a`) ; à défaut, repli « départ − arret_intermediaire_s ».
 */
function resoudPassages(train: TrainGrille, arretIntermediaireS: number): PassageTrain[] {
  return train.passages.map((passage, index) => {
    const depart = passage.d !== undefined ? heureVersSecondes(passage.d) : null;
    let arrivee: number | null = null;
    if (passage.a !== undefined) {
      arrivee = heureVersSecondes(passage.a);
    } else if (index > 0 && depart !== null) {
      arrivee = depart - arretIntermediaireS;
    }
    // index 0 : point d'origine → arrivée « — »
    return { gare: passage.gare, arrivee_s: arrivee, depart_s: depart };
  });
}

/**
 * SECTION EXPLOITÉE du jour, assainie. Les bornes peuvent venir d'un
 * instantané mis en cache AVANT le déploiement de la fonctionnalité, donc
 * être absentes, ou d'un jsonb quelconque, donc hors `ORDRE_GARES` : dans les
 * deux cas on retombe sur la ligne complète plutôt que de calculer sur un
 * index -1 qui viderait tous les écrans (leçon C-01).
 *
 * Une section inversée (debut après fin dans l'ordre de la ligne) est elle
 * aussi ramenée à la ligne complète : mieux vaut afficher trop que faire
 * disparaître un service qui circule.
 */
export function sectionDuJour(jour: Pick<Jour, 'gare_debut' | 'gare_fin'>): {
  debut: GareId;
  fin: GareId;
} {
  const valide = (g: unknown, defaut: GareId): GareId =>
    typeof g === 'string' && (ORDRE_GARES as readonly string[]).includes(g)
      ? (g as GareId)
      : defaut;
  const debut = valide(jour.gare_debut, GARE_DEBUT_DEFAUT);
  const fin = valide(jour.gare_fin, GARE_FIN_DEFAUT);
  if (ORDRE_GARES.indexOf(debut) >= ORDRE_GARES.indexOf(fin)) {
    return { debut: GARE_DEBUT_DEFAUT, fin: GARE_FIN_DEFAUT };
  }
  return { debut, fin };
}

/**
 * REPORT DE LA VEILLE — section à pré-remplir quand une journée est générée
 * pour la PREMIÈRE fois.
 *
 * Un chantier dure des semaines : sans ce report, la journée du lendemain
 * naîtrait sur la ligne complète et afficherait des trains qui ne circulent
 * pas. C'est l'erreur la plus grave que ce système puisse commettre — un
 * voyageur attendrait un train à une gare fermée. Le report est donc le
 * défaut, et il reste modifiable en supervision.
 *
 * Renvoie null quand il n'y a rien à reporter (pas de veille en base, ou
 * veille sur la ligne complète) : la journée prend alors ses défauts.
 */
export function sectionReportee(veille: Jour | null | undefined): SectionJour | null {
  if (!veille || sectionComplete(veille)) return null;
  const { debut, fin } = sectionDuJour(veille);
  return {
    gare_debut: debut,
    gare_fin: fin,
    message_troncon_fr: veille.message_troncon_fr ?? null,
    message_troncon_en: veille.message_troncon_en ?? null,
  };
}

/** La ligne est-elle exploitée en entier ce jour-là ? */
export function sectionComplete(jour: Pick<Jour, 'gare_debut' | 'gare_fin'>): boolean {
  const { debut, fin } = sectionDuJour(jour);
  return debut === GARE_DEBUT_DEFAUT && fin === GARE_FIN_DEFAUT;
}

/** Gare HORS de la section exploitée : son écran affiche « ligne fermée ». */
export function gareHorsSection(
  jour: Pick<Jour, 'gare_debut' | 'gare_fin'>,
  gare: GareId,
): boolean {
  const { debut, fin } = sectionDuJour(jour);
  const rang = ORDRE_GARES.indexOf(gare);
  return rang < ORDRE_GARES.indexOf(debut) || rang > ORDRE_GARES.indexOf(fin);
}

/** Une vraie heure (« 7:26 », « 07:27:30 ») — jamais un tiret ni une case vide. */
function heureReelle(valeur: unknown): boolean {
  return typeof valeur === 'string' && /^\d{1,2}:\d{2}(:\d{2})?$/.test(valeur.trim());
}

/**
 * SOMMET DE LA GRILLE — la plus haute gare desservie, ce jour-là, par au
 * moins une montée de la GRILLE : trains filtrés par leurs jours de
 * circulation (`circuleLe`), passage portant une heure réelle (un tiret n'est
 * pas une desserte). Été : Nid d'Aigle ; hiver : Bellevue, terminus NORMAL
 * (docs/format-excel-horaires.md §3).
 *
 * Lue sur la grille SEULE, AVANT la bascule « terminus Bellevue » et AVANT la
 * section exploitée : celles-ci sont des fermetures TEMPORAIRES, annoncées
 * comme telles (`etatTronconFerme`, `fermetureGare`), et ne doivent pas se
 * confondre avec une gare que la saison ne dessert jamais.
 *
 * Aucune montée exploitable (grille vide ou illisible) : la ligne complète —
 * mieux vaut afficher trop que retirer une gare desservie.
 */
export function sommetDeLaGrille(grille: Pick<Grille, 'montees'>, date: string): GareId {
  return plusHauteGareDesservie(grille.montees, date) ?? GARE_FIN_DEFAUT;
}

/** Plus haute gare desservie ce jour-là par ces montées, ou `null` s'il n'y en a aucune. */
function plusHauteGareDesservie(montees: readonly TrainGrille[], date: string): GareId | null {
  let rangMax = -1;
  for (const train of montees) {
    if (!circuleLe(train, date)) continue;
    for (const p of train.passages) {
      if (!heureReelle(p.a) && !heureReelle(p.d)) continue;
      rangMax = Math.max(rangMax, ORDRE_GARES.indexOf(p.gare));
    }
  }
  return ORDRE_GARES[rangMax] ?? null;
}

/** Gare qu'AUCUNE montée de la grille du jour n'atteint (Nid d'Aigle en hiver). */
export function gareNonDesservie(
  grille: Pick<Grille, 'montees'>,
  date: string,
  gare: GareId,
): boolean {
  return ORDRE_GARES.indexOf(gare) > ORDRE_GARES.indexOf(sommetDeLaGrille(grille, date));
}

/**
 * Bornes des TITRES de la grille du jour (« Montée — Le Fayet → Bellevue ») :
 * le début de la section, et la plus basse des deux fins — celle de la
 * section, celle de la grille. Le bandeau de section, lui, garde
 * `sectionDuJour` : il annonce une fermeture, pas une saison.
 */
export function bornesAffichees(
  grille: Pick<Grille, 'montees'>,
  jour: Pick<Jour, 'date' | 'gare_debut' | 'gare_fin'>,
): { debut: GareId; fin: GareId } {
  const { debut, fin } = sectionDuJour(jour);
  const sommet = sommetDeLaGrille(grille, jour.date);
  const rang = ORDRE_GARES.indexOf(sommet);
  // Un sommet au-dessous du début de section ferait un titre à l'envers :
  // la section l'emporte alors, comme partout ailleurs.
  return rang < ORDRE_GARES.indexOf(fin) && rang > ORDRE_GARES.indexOf(debut)
    ? { debut, fin: sommet }
    : { debut, fin };
}

// ---------------------------------------------------------------------------
// Terminus par train : quelles gares proposer, et ce que vaut la colonne
// ---------------------------------------------------------------------------

/** Plus basse gare où une montée de la grille peut être limitée. */
export const GARE_LIMITE_BASSE: GareLimite = 'col-de-voza';

const rangGare = (g: GareId): number => ORDRE_GARES.indexOf(g);

/**
 * SOMMET DU JOUR — la plus basse des deux bornes : le sommet de la grille
 * (Bellevue en hiver) et la fin de la section exploitée. C'est le terminus
 * d'une montée NON limitée ; la colonne Terminus ne peut que descendre
 * au-dessous, jamais monter au-dessus (la section reste la borne extérieure).
 */
export function sommetDuJour(
  grille: Pick<Grille, 'montees'>,
  jour: Pick<Jour, 'date' | 'gare_debut' | 'gare_fin'>,
): GareId {
  const { fin } = sectionDuJour(jour);
  const sommet = sommetDeLaGrille(grille, jour.date);
  return rangGare(sommet) < rangGare(fin) ? sommet : fin;
}

/**
 * Limitation portée par une valeur de colonne Terminus : la gare, ou null
 * pour « non limité ». Toute valeur inconnue (un futur front, une ligne
 * forgée) vaut « non limité » : mieux vaut afficher un train jusqu'au sommet
 * que de le faire disparaître d'une gare qu'il dessert.
 */
export function limiteDeRotation(terminus: unknown): GareLimite | null {
  return terminus === 'bellevue' || terminus === 'col-de-voza' ? terminus : null;
}

/**
 * Limitation QUI LIMITE VRAIMENT : strictement sous `sommet`. En hiver, une
 * colonne sur « bellevue » ne limite rien — Bellevue est déjà le sommet.
 */
export function limiteEffective(terminus: unknown, sommet: GareId): GareLimite | null {
  const gare = limiteDeRotation(terminus);
  return gare !== null && rangGare(gare) < rangGare(sommet) ? gare : null;
}

/**
 * Terminus proposés dans la colonne Terminus d'une montée de grille : le
 * SOMMET DU JOUR d'abord, puis chaque gare au-dessous jusqu'au Col de Voza
 * inclus. Été : Nid d'Aigle, Bellevue, Col de Voza. Hiver : Bellevue, Col de
 * Voza. Jamais une gare que la grille ou la section du jour n'atteint.
 */
export function terminusProposes(
  grille: Pick<Grille, 'montees'>,
  jour: Pick<Jour, 'date' | 'gare_debut' | 'gare_fin'>,
): GareId[] {
  const sommet = sommetDuJour(grille, jour);
  const bas = Math.max(rangGare(GARE_LIMITE_BASSE), rangGare(sectionDuJour(jour).debut) + 1);
  const proposes: GareId[] = [sommet];
  for (let rang = rangGare(sommet) - 1; rang >= bas; rang--) {
    const gare = ORDRE_GARES[rang];
    // Mont Lachat n'est proposé que lorsqu'il EST le sommet (déjà en tête).
    if (gare && gare !== 'mont-lachat') proposes.push(gare);
  }
  return proposes;
}

/** Gares proposées par la bascule « à partir du TRAIN N » : celles de la colonne, sans le sommet. */
export function garesDeBasculeProposees(
  grille: Pick<Grille, 'montees'>,
  jour: Pick<Jour, 'date' | 'gare_debut' | 'gare_fin'>,
): GareLimite[] {
  return terminusProposes(grille, jour)
    .slice(1)
    .filter((g): g is GareLimite => limiteDeRotation(g) !== null);
}

/** Gare AFFICHÉE dans la colonne Terminus : la limitation effective, sinon le sommet du jour. */
export function terminusAffiche(terminus: unknown, sommet: GareId): GareId {
  return limiteEffective(terminus, sommet) ?? sommet;
}

/**
 * Valeur à ÉCRIRE dans la colonne pour une gare choisie : le sommet du jour
 * (ou plus haut) s'écrit « non limité », pour que la rotation remonte d'elle-
 * même quand la section ou la saison s'élargit.
 */
export function valeurTerminus(gare: GareId, sommet: GareId): Terminus {
  if (rangGare(gare) >= rangGare(sommet)) return 'nid-daigle';
  return limiteDeRotation(gare) ?? 'nid-daigle';
}

/** Gare de la bascule du jour, ou null si elle n'est pas active (absente = Bellevue). */
export function gareDeBascule(flag: TerminusFlag | null | undefined): GareLimite | null {
  if (!flag) return null;
  return flag.gare === 'col-de-voza' ? 'col-de-voza' : 'bellevue';
}

/**
 * TRONCATURE UNIQUE — seule fonction du moteur qui coupe un train hors de la
 * partie de ligne exploitée, dans les deux sens. « Terminus Bellevue » en est
 * un cas particulier (voir `tronqueALaLimite()`) : il n'existe pas de second
 * mécanisme parallèle, deux sources de vérité pour la même idée étant
 * exactement ce qui a produit le bug des médias par-dessus un train à quai.
 *
 * INVARIANT : la section [`debut`, `fin`] est la borne EXTÉRIEURE. Cette
 * fonction ne fait que RETIRER des passages — elle n'en ajoute jamais. Un
 * train portant `terminus = 'nid-daigle'` dans une section qui s'arrête au
 * Col de Voza s'arrête donc au Col de Voza : la section gagne toujours,
 * quel que soit l'ordre des appels.
 *
 * Bornes absentes des passages (cas de l'EXPRESS, qui ne dessert ni Voza ni
 * Bellevue) : le train ne peut pas être tronqué proprement, on ne lui invente
 * pas un terminus. Il est renvoyé INCHANGÉ et remonte dans `aTraiter`
 * (`expressATraiter()`) pour suppression ou requalification manuelle.
 */
export function tronqueTrain(train: TrainJour, debut: GareId, fin: GareId): TrainJour {
  // Dans le sens de marche : une montée part de `debut` vers `fin`, une
  // descente l'inverse. Les bornes de la section sont les mêmes.
  const [origine, terminus] = train.sens === 'montee' ? [debut, fin] : [fin, debut];
  const iOrigine = train.passages.findIndex((p) => p.gare === origine);
  const iTerminus = train.passages.findIndex((p) => p.gare === terminus);
  if (iOrigine < 0 || iTerminus < 0 || iTerminus <= iOrigine) return train;
  const dernier = train.passages.length - 1;
  if (iOrigine === 0 && iTerminus === dernier) return train; // rien à couper

  const passages = train.passages.slice(iOrigine, iTerminus + 1).map((p, i, liste) => ({
    ...p,
    // « — » aux deux extrémités : le train n'arrive pas là où il commence,
    // et ne repart pas de là où il finit.
    arrivee_s: i === 0 ? null : p.arrivee_s,
    depart_s: i === liste.length - 1 ? null : p.depart_s,
  }));
  return {
    ...train,
    passages,
    // « Terminus exceptionnel » ne se dit que si le TERMINUS a bougé. Une
    // montée dont seule l'origine est déplacée (section [Voza, Nid d'Aigle])
    // va toujours au Nid d'Aigle : l'annoncer exceptionnel serait faux.
    terminusExceptionnel: train.terminusExceptionnel || iTerminus < dernier,
  };
}

/**
 * Rotation limitée (Bellevue, Col de Voza) : CAS PARTICULIER de
 * `tronqueTrain()`, où l'autre borne est l'extrémité que le train a déjà (la
 * section du jour s'étant appliquée avant). Montée : elle s'arrête à `gare`.
 * Descente : elle en part, à son heure de grille — rien n'est recalculé.
 */
function tronqueALaLimite(train: TrainJour, gare: GareLimite): TrainJour {
  const premier = train.passages[0]?.gare;
  const dernier = train.passages[train.passages.length - 1]?.gare;
  if (!premier || !dernier) return train;
  return train.sens === 'montee'
    ? tronqueTrain(train, premier, gare)
    : tronqueTrain(train, dernier, gare);
}

/**
 * Numéro de MONTÉE visé par « à partir du TRAIN N » : un pair désigne la
 * montée de sa rotation (N − 1), et 1 est le plancher (journée entière).
 */
export function seuilMontee(n: number): number {
  return Math.max(1, n % 2 === 0 ? n - 1 : n);
}

/**
 * Effet d'un CHANGEMENT de plage « Terminus Bellevue » sur la colonne Terminus.
 *
 * Ne touche que les montées qui ENTRENT ou qui SORTENT de la plage, par
 * différence entre l'ancienne borne et la nouvelle (`null` = pas de plage) :
 * la bascule PRÉ-REMPLIT la colonne, et « la colonne reste prioritaire et
 * ajustable » (docs/01 §2.3). Recalculer la colonne entière effacerait les
 * limitations posées à la main — c'est le défaut M-21, corrigé le 08/09/2026.
 *
 * DÉCOCHER (`nouveau === null`) libère TOUT : c'est une décision explicite,
 * et laisser une montée limitée que la bascule n'indique plus serait pire
 * qu'effacer un réglage manuel.
 *
 * Cette fonction est la SEULE description de la règle. L'aperçu de la
 * supervision (`appliqueBrouillonJour`) et les fournisseurs doivent en dire la
 * même chose, sans quoi ce que l'agent relit avant de publier ne serait pas ce
 * que la base reçoit — c'est exactement le désaccord constaté le 09/09/2026.
 * Fonction pure : la liste fournie n'est pas modifiée.
 */
export function deltaTerminusBellevue(
  circulations: Circulation[],
  ancien: number | null,
  nouveau: number | null,
): Circulation[] {
  const enBascule = (n: number | null): Bascule | null =>
    n === null ? null : { seuil: n, gare: 'bellevue' };
  return deltaBascule(circulations, enBascule(ancien), enBascule(nouveau));
}

/** Bascule du jour réduite à ce qui décide : à partir de quelle montée, jusqu'à quelle gare. */
export interface Bascule {
  /** Numéro de MONTÉE (déjà normalisé par `seuilMontee`). */
  seuil: number;
  gare: GareLimite;
}

/** Bascule d'un drapeau du jour, seuil normalisé ; null quand elle est levée. */
export function basculeDuFlag(flag: TerminusFlag | null | undefined): Bascule | null {
  const gare = gareDeBascule(flag);
  return flag && gare ? { seuil: seuilMontee(flag.a_partir_du_train), gare } : null;
}

/**
 * Effet d'un CHANGEMENT de bascule « Terminus [gare] à partir du TRAIN N » sur
 * la colonne Terminus — généralisation de `deltaTerminusBellevue()`, même
 * règle (M-21) :
 * - une montée qui ENTRE dans la plage prend la gare de la bascule, sauf si
 *   elle est déjà limitée plus bas (la bascule ne rouvre jamais un tronçon) ;
 * - une montée qui SORT de la plage n'est libérée que si sa colonne porte la
 *   gare de l'ANCIENNE bascule — un réglage différent est un réglage manuel ;
 * - une montée qui RESTE dans la plage suit le changement de gare si sa
 *   colonne portait l'ancienne ;
 * - DÉCOCHER (`nouveau === null`) libère TOUT.
 *
 * Seule description de la règle : l'aperçu (`appliqueBrouillonJour`) et les
 * DEUX fournisseurs l'appliquent telle quelle. Fonction pure.
 */
export function deltaBascule<C extends Pick<Circulation, 'sens' | 'numero' | 'terminus'>>(
  circulations: C[],
  ancien: Bascule | null,
  nouveau: Bascule | null,
): C[] {
  if (ancien?.seuil === nouveau?.seuil && ancien?.gare === nouveau?.gare) return circulations;
  const pose = (c: C, terminus: Terminus): C => (c.terminus === terminus ? c : { ...c, terminus });
  return circulations.map((c) => {
    if (c.sens !== 'montee') return c;
    const limite = limiteDeRotation(c.terminus);
    if (nouveau === null) return limite === null ? c : pose(c, 'nid-daigle');
    const dansNouvelle = c.numero >= nouveau.seuil;
    const dansAncienne = ancien !== null && c.numero >= ancien.seuil;
    if (dansNouvelle && !dansAncienne) {
      const dejaPlusBas = limite !== null && rangGare(limite) <= rangGare(nouveau.gare);
      return dejaPlusBas ? c : pose(c, nouveau.gare);
    }
    if (dansNouvelle && limite === ancien?.gare) return pose(c, nouveau.gare);
    if (!dansNouvelle && dansAncienne && limite === ancien?.gare) return pose(c, 'nid-daigle');
    return c;
  });
}

/**
 * Bascule « Terminus Bellevue à partir du TRAIN N » (correctif exploitant du
 * 24/08/2026) : PRÉ-REMPLIT la colonne Terminus des rotations dont la montée
 * porte un numéro ≥ N — la colonne reste prioritaire et ajustable ensuite.
 * N est un numéro de MONTÉE ; un numéro PAIR est normalisé vers la montée de
 * sa rotation (N − 1). « Toute la journée » ≡ N = 1 (régime hiver permanent).
 * Les express de la plage ne sont JAMAIS limités automatiquement : ils sont
 * renvoyés dans `aTraiter` (suppression ou requalification manuelle en
 * supervision, outillée à l'étape 6). Fonction pure : le jour fourni n'est
 * pas modifié.
 */
export function appliqueTerminusBellevue(
  grille: Grille,
  jour: Jour,
  aPartirDuTrain: number,
  gare: GareLimite = 'bellevue',
): ResultatTerminusBellevue {
  // Pair → montée de la rotation (N − 1) ; borné à 1 pour garder un numéro de
  // montée valide dans le drapeau persisté (N ≤ 0 ≡ journée entière).
  const impair = aPartirDuTrain % 2 === 0 ? aPartirDuTrain - 1 : aPartirDuTrain;
  const seuil = Math.max(1, impair);

  // Une montée déjà limitée PLUS BAS le reste : la bascule ne rouvre rien.
  const circulations = jour.circulations.map((c) => {
    if (c.sens !== 'montee' || c.numero < seuil) return c;
    const limite = limiteDeRotation(c.terminus);
    return limite !== null && rangGare(limite) <= rangGare(gare) ? c : { ...c, terminus: gare };
  });
  const nouveauJour: Jour = {
    ...jour,
    // La gare n'est écrite que si elle n'est pas Bellevue : le drapeau d'une
    // bascule Bellevue garde EXACTEMENT sa forme d'avant.
    terminus_bellevue:
      gare === 'bellevue' ? { a_partir_du_train: seuil } : { a_partir_du_train: seuil, gare },
    circulations,
  };
  return { jour: nouveauJour, aTraiter: expressATraiter(grille, nouveauJour) };
}

/**
 * Trains express « à traiter » en supervision : un express ne dessert pas
 * Bellevue, il ne peut donc être ni tronqué (montée) ni fait partir de
 * Bellevue (descente). Sont signalés, pour une rotation limitée (colonne
 * Terminus de la montée sur Bellevue) et non supprimés :
 * - la MONTÉE express elle-même ;
 * - sa DESCENTE appariée si elle est express aussi (T9→T10, T17→T18) : elle
 *   partirait du Nid d'Aigle alors que le tronçon supérieur est fermé.
 * Une descente NON express, elle, part normalement de Bellevue : rien à traiter.
 */
export function expressATraiter(grille: Grille, jour: Jour): number[] {
  const numeros: number[] = [];
  // Même borne que la cellule Terminus de la supervision : le sommet de la
  // GRILLE. Une colonne sur « bellevue » un jour d'hiver ne limite rien.
  const sommet = sommetDeLaGrille(grille, jour.date);
  const limitee = (numeroMontee: number): boolean => {
    const c = jour.circulations.find((x) => x.numero === numeroMontee && x.sens === 'montee');
    return limiteEffective(c?.terminus, sommet) !== null;
  };
  /** Circule vraiment : non supprimé, et facultatif seulement s'il est activé. */
  const circule = (numero: number): boolean => {
    const c = jour.circulations.find((x) => x.numero === numero);
    if (!c || c.statut === 'supprime') return false;
    return !c.facultatif || c.facultatif_actif;
  };

  for (const montee of grille.montees) {
    if (montee.express && limitee(montee.numero) && circule(montee.numero)) {
      numeros.push(montee.numero);
    }
  }
  for (const descente of grille.descentes) {
    if (descente.express && limitee(descente.numero - 1) && circule(descente.numero)) {
      numeros.push(descente.numero);
    }
  }
  return numeros.sort((a, b) => a - b);
}

/**
 * Trains effectivement en circulation ce jour : jointure grille + circulations,
 * facultatifs non activés retirés, rame de la descente héritée de la montée
 * appariée (rotation), limitations à Bellevue dérivées de la colonne Terminus
 * (seule source de vérité — la bascule de plage ne fait que la pré-remplir).
 */
export function trainsDuJour(grille: Grille, jour: Jour): TrainJour[] {
  const circulationParNumero = new Map(jour.circulations.map((c) => [c.numero, c]));
  const monteeGrilleParNumero = new Map(grille.montees.map((m) => [m.numero, m]));

  const trains: TrainJour[] = [];
  const listes: Array<['montee' | 'descente', TrainGrille[]]> = [
    ['montee', grille.montees],
    ['descente', grille.descentes],
  ];

  for (const [sens, liste] of listes) {
    for (const trainGrille of liste) {
      // Jour de circulation : la jointure part de la GRILLE, et un train sans
      // circulation y passerait quand même (statut « ok » par défaut). Le
      // filtre de la génération ne suffit donc pas — c'est ICI que le TRAIN 20
      // du samedi disparaît d'un lundi, sur tous les écrans à la fois.
      if (!circuleLe(trainGrille, jour.date)) continue;
      const circulation = circulationParNumero.get(trainGrille.numero);
      if (trainGrille.facultatif && !(circulation?.facultatif_actif ?? false)) continue;
      // Course à vide : elle existe pour l'exploitation, jamais pour les
      // voyageurs. L'exclure ICI la retire de TOUT ce qui est affiché
      // (départs, grille du jour, prochaine arrivée, position en ligne).
      if (circulation?.sans_voyageurs === true) continue;

      let rame = circulation?.rame ?? '';
      if (sens === 'descente') {
        // Rotation : la rame se choisit sur la montée, la descente appariée hérite.
        const monteeAppariee = circulationParNumero.get(trainGrille.numero - 1);
        if (monteeAppariee) rame = monteeAppariee.rame;
      }

      trains.push({
        numero: trainGrille.numero,
        sens,
        express: trainGrille.express,
        facultatif: trainGrille.facultatif,
        velos: trainGrille.velos,
        rame,
        statut: circulation?.statut ?? 'ok',
        retard_min: circulation?.statut === 'retard' ? circulation.retard_min : 0,
        motif: circulation?.motif ?? null,
        terminusExceptionnel: false,
        nature: 'grille',
        // ACCÈS : un train de GRILLE peut être affrété (docs/01 §2.12). C'est
        // tout l'objet de ce lot — la colonne se lit ICI aussi, et pas
        // seulement sur les courses hors grille.
        acces: accesValide(circulation?.acces),
        // Un train de grille n'a pas de libellé libre — mais la clé est POSÉE,
        // comme partout depuis le 13/09 : une absence de clé et une absence de
        // valeur sont deux choses, et confondre les deux a coûté un défaut de
        // recette.
        libelle: circulation?.libelle ?? null,
        // Un train de GRILLE n'a pas de départ à constater : ses heures sont
        // celles du document d'exploitation, pas une estimation.
        departConfirme: false,
        passages: resoudPassages(trainGrille, grille.arret_intermediaire_s),
      });
    }
  }

  // TRAINS HORS GRILLE — renforts ET spéciaux : absents de toute grille, ils
  // portent leurs propres passages. Sans ce bloc ils seraient invisibles
  // partout — la boucle ci-dessus ne sait joindre que des trains de grille.
  for (const circulation of jour.circulations) {
    if (!horsGrille(circulation) || !circulation.passages) continue;
    if (circulation.sans_voyageurs === true) continue; // course à vide : jamais affichée

    let rame = circulation.rame;
    if (circulation.sens === 'descente') {
      // Même règle que partout : la rame se choisit sur la montée (numéro
      // impair), la descente appariée (numéro + 1) en hérite.
      const monteeAppariee = circulationParNumero.get(circulation.numero - 1);
      if (monteeAppariee) rame = monteeAppariee.rame;
    }

    trains.push({
      numero: circulation.numero,
      sens: circulation.sens,
      // « express » désigne le train qui saute Voza et Bellevue, avec son
      // picto motrice : un RENFORT n'en est pas un, même s'il saute des
      // gares — sa mention à lui est « SANS ARRÊT » (docs/01 §2.7).
      //
      // Un SPÉCIAL, si : l'exploitant a gardé le réglage (décision du
      // 10/09/2026), et un train affrété qui monte sans desservir Voza ni
      // Bellevue se signale comme n'importe quel express. La colonne était
      // ignorée ici, si bien que la case du formulaire n'avait aucun effet à
      // l'écran — relevé au navigateur le 11/09/2026, pas supposé.
      express: circulation.nature === 'special' && circulation.express,
      facultatif: false,
      velos: circulation.nature === 'special' && circulation.velos,
      rame,
      statut: circulation.statut,
      retard_min: circulation.statut === 'retard' ? circulation.retard_min : 0,
      motif: circulation.motif,
      terminusExceptionnel: false,
      // La NATURE est reportée telle quelle : un spécial n'est pas un renfort,
      // et c'est elle qui décide du libellé (« SPÉCIAL 1 ») comme de la
      // mention « privé » sur l'écran de gare.
      nature: circulation.nature,
      libelle: circulation.libelle,
      acces: accesValide(circulation.acces),
      // Départ CONSTATÉ depuis le terminus : seule une descente de renfort
      // peut en porter un. Ce n'est pas un retard, l'écran le dit en neutre.
      departConfirme: circulation.sens === 'descente' && Boolean(circulation.depart_reel),
      passages: resoudPassages(
        {
          numero: circulation.numero,
          express: false,
          facultatif: false,
          velos: false,
          passages: circulation.passages,
        },
        grille.arret_intermediaire_s,
      ),
    });
  }

  // Rotation limitée = colonne Terminus de la montée sur une gare (Bellevue,
  // Col de Voza). La descente appariée part alors de cette gare, y compris
  // quand la montée est un express « à traiter » (qui, lui, n'est JAMAIS
  // tronqué : il ne dessert ni Voza ni Bellevue).
  const limiteRotation = (numeroMontee: number): GareLimite | null => {
    const circulation = circulationParNumero.get(numeroMontee);
    return circulation?.sens === 'montee' ? limiteDeRotation(circulation.terminus) : null;
  };

  // La SECTION du jour s'applique à TOUS les trains, trains supplémentaires
  // compris, AVANT la logique de terminus par train : elle est la borne
  // extérieure, et la colonne Terminus ne peut ensuite que réduire davantage
  // (une limite au-dessus de la section n'a plus de passage où couper : le
  // train reste tel que la section l'a laissé).
  const { debut, fin } = sectionDuJour(jour);
  return trains.map((train) => {
    const dansLaSection = tronqueTrain(train, debut, fin);
    const numeroMontee = dansLaSection.sens === 'montee' ? train.numero : train.numero - 1;
    const limite = limiteRotation(numeroMontee);
    if (limite === null) return dansLaSection;
    if (dansLaSection.sens === 'montee' && monteeGrilleParNumero.get(numeroMontee)?.express) {
      return dansLaSection;
    }
    return tronqueALaLimite(dansLaSection, limite);
  });
}

// ---------------------------------------------------------------------------
// Passages pour une gare (écran de gare)
// ---------------------------------------------------------------------------

/**
 * Passages du jour à une gare, triés par heure de départ, deux sens mélangés.
 * Sans `maintenant_s` : la journée complète. Avec : les lignes encore
 * affichables — retirées 2 min après le départ réel, et dès l'heure théorique
 * pour un supprimé (affiché barré jusque-là).
 */
/**
 * Montées ouvertes aux voyageurs qu'AUCUNE descente ouverte aux voyageurs ne
 * suit dans la journée : on ferait monter des voyageurs sans train pour les
 * redescendre. « Ouvert aux voyageurs » = ni supprimé, ni facultatif non
 * activé, ni course à vide. « Ensuite » se juge sur l'horaire réel : la
 * descente doit partir au plus tôt à l'arrivée de la montée.
 *
 * Simple avertissement destiné à l'exploitation : cette fonction ne retire
 * jamais rien de l'affichage.
 */
export function monteesSansRetour(grille: Grille, jour: Jour): number[] {
  // On raisonne sur les trains TELS QU'ILS CIRCULENT (trainsDuJour applique
  // déjà les facultatifs non activés, les courses à vide et la troncature à
  // Bellevue) : comparer les heures brutes de la grille donnerait un faux
  // avertissement dès qu'une rotation est limitée à Bellevue.
  const circulants = trainsDuJour(grille, jour).filter((t) => t.statut !== 'supprime');
  const heureFin = (train: TrainJour): number | null => {
    const p = train.passages[train.passages.length - 1];
    return p ? (p.arrivee_s ?? p.depart_s) : null;
  };
  const heureDebut = (train: TrainJour): number | null => {
    const p = train.passages[0];
    return p ? (p.depart_s ?? p.arrivee_s) : null;
  };

  const departsDescentes = circulants
    .filter((t) => t.sens === 'descente')
    .map(heureDebut)
    .filter((s): s is number => s !== null);

  const sansRetour: number[] = [];
  for (const montee of circulants) {
    if (montee.sens !== 'montee') continue;
    const arrivee = heureFin(montee);
    if (arrivee === null) continue;
    if (!departsDescentes.some((depart) => depart >= arrivee)) sansRetour.push(montee.numero);
  }
  return sansRetour.sort((a, b) => a - b);
}
/**
 * ORIGINE et TERMINUS RÉELS d'un train, SOURCE UNIQUE pour l'écran de gare,
 * la grille du jour et la supervision.
 *
 * Ils se lisent sur les `passages`, toujours ordonnés dans le SENS DE MARCHE :
 * une montée va de son origine (premier passage) à son terminus (dernier), une
 * descente de même. C'est vrai d'un train de grille comme d'un train
 * SUPPLÉMENTAIRE, qui porte ses propres passages.
 *
 * La colonne `circulations.terminus` ne dit RIEN du terminus d'un train sup :
 * elle vaut 'nid-daigle', 'bellevue' ou 'col-de-voza' (contrainte CHECK) et ne sert qu'à la
 * bascule Terminus Bellevue. L'afficher pour un train sup annonçait « Nid
 * d'Aigle » pour un renfort créé jusqu'au Col de Voza — deux sources de vérité
 * pour la même question, exactement le défaut que ces fonctions suppriment.
 */
/** Suite de gares d'un train, dans son sens de marche (grille ou train sup). */
type SuiteDePassages = readonly { gare: GareId }[] | null | undefined;

export function origineReelle(train: { passages?: SuiteDePassages }): GareId | null {
  return train.passages?.[0]?.gare ?? null;
}

export function terminusReel(train: { passages?: SuiteDePassages }): GareId | null {
  const passages = train.passages;
  if (!passages || passages.length === 0) return null;
  return passages[passages.length - 1]?.gare ?? null;
}

/**
 * Libellé d'un train, SOURCE UNIQUE pour l'écran de gare, la grille du jour
 * et la supervision — pour qu'ils ne divergent jamais.
 *
 *   train de grille                  → « TRAIN 9 »
 *   un seul train sup dans la journée → « TRAIN SUP »
 *   plusieurs                        → « TRAIN SUP 1 », « TRAIN SUP 2 »…
 *
 * Le rang d'un train sup suit l'ordre des NUMÉROS, pas l'ordre d'affichage :
 * il doit rester le même partout et d'un rafraîchissement à l'autre.
 */
export function libelleTrain(
  train: Pick<TrainJour, 'numero' | 'nature' | 'libelle'>,
  tousLesTrainsDuJour: Pick<TrainJour, 'numero' | 'nature' | 'libelle'>[],
): string {
  const libre = libelleLibre(train);
  if (libre !== null) return libre;
  if (!horsGrille(train)) return `TRAIN ${train.numero}`;
  const rang = rangDansSaSerie(train, tousLesTrainsDuJour);
  const mot = train.nature === 'special' ? 'SPÉCIAL' : 'TRAIN SUP';
  return rang === null ? mot : `${mot} ${rang}`;
}

/**
 * Écriture COMPACTE du même libellé, pour le badge de l'écran de gare :
 *
 *   train de grille                   → « T11 »
 *   un seul train sup dans la journée → « SUP »
 *   plusieurs                         → « SUP 1 », « SUP 2 »…
 *
 * Le libellé canonique reste `libelleTrain()` (« TRAIN 11 ») : supervision et
 * grille du jour ne s'écrivent pas autrement. Le rang, lui, est le MÊME —
 * les deux fonctions le tirent de `rangSup()`.
 */
export function libelleTrainCourt(
  train: Pick<TrainJour, 'numero' | 'nature' | 'libelle'>,
  tousLesTrainsDuJour: Pick<TrainJour, 'numero' | 'nature' | 'libelle'>[],
): string {
  const libre = libelleLibre(train);
  if (libre !== null) return libre;
  if (!horsGrille(train)) return `T${train.numero}`;
  const rang = rangDansSaSerie(train, tousLesTrainsDuJour);
  const mot = train.nature === 'special' ? 'SPÉ' : 'SUP';
  return rang === null ? mot : `${mot} ${rang}`;
}

/**
 * Rang d'une rotation supplémentaire dans la journée (1, 2, …), ou `null`
 * quand il n'y a rien à numéroter : une seule rotation sup, ou un train
 * absent de la liste.
 *
 * L'ordre suit les NUMÉROS, pas l'ordre d'affichage : le rang doit rester le
 * même partout et d'un rafraîchissement à l'autre.
 */
/**
 * LIBELLÉ LIBRE utilisable, ou `null`. Facultatif (décision de l'exploitant du
 * 12/09/2026), et rendu VERBATIM : l'agent a écrit « T17 », on affiche
 * « T17 ». Aucun préfixe ajouté, aucun reformatage — sinon le nom qu'il a
 * choisi ne serait plus celui qu'il lit en gare.
 *
 * Une chaîne vide ou blanche vaut ABSENCE : la base accepte `''` comme elle
 * accepte `null`, et « un train nommé rien » ne serait ni lisible ni
 * identifiable. C'est la seule normalisation, et elle ne touche pas au texte
 * retenu.
 *
 * Les deux libellés, long et court, passent par ici : c'est ce qui garantit
 * qu'il n'existe pas de TROISIÈME chemin de nommage.
 */
function libelleLibre(train: Pick<TrainJour, 'libelle'>): string | null {
  const brut = (train.libelle ?? '').trim();
  return brut === '' ? null : brut;
}

function rangDansSaSerie(
  train: Pick<TrainJour, 'numero' | 'nature'>,
  tousLesTrainsDuJour: Pick<TrainJour, 'numero' | 'nature'>[],
): number | null {
  // Une rotation compte pour UN train : la montée (impair) et sa descente
  // (numéro + 1) portent le même rang.
  const rotation = (numero: number): number => (numero % 2 === 0 ? numero - 1 : numero);
  // Chaque nature a SA série : « SUP 2 » et « SPÉCIAL 2 » sont deux trains
  // différents, et compter les deux ensemble ferait sauter un rang à chaque
  // fois que l'autre série gagne une rotation.
  const rotations = [
    ...new Set(
      tousLesTrainsDuJour.filter((t) => t.nature === train.nature).map((t) => rotation(t.numero)),
    ),
  ].sort((a, b) => a - b);
  if (rotations.length <= 1) return null;
  const rang = rotations.indexOf(rotation(train.numero));
  return rang < 0 ? null : rang + 1;
}
export function passagesPourGare(
  grille: Grille,
  jour: Jour,
  gare: GareId,
  maintenant_s?: number,
): PassageGare[] {
  const passages: PassageGare[] = [];

  for (const train of trainsDuJour(grille, jour)) {
    const passage = train.passages.find((p) => p.gare === gare);
    if (!passage) continue; // express à Voza/Bellevue, tronçon retiré… : rien à afficher

    // Origine et terminus par les MÊMES fonctions que la supervision : c'est
    // ce qui garantit que l'écran de gare et le poste de commande annoncent
    // le même terminus, train supplémentaire compris.
    const origine = origineReelle(train);
    const destination = terminusReel(train);
    if (origine === null || destination === null) continue;

    const decalage = decalageSecondes(train);
    passages.push({
      numero: train.numero,
      sens: train.sens,
      express: train.express,
      velos: train.velos,
      rame: train.rame,
      statut: train.statut,
      retard_min: train.retard_min,
      motif: train.motif,
      origine,
      destination,
      terminusExceptionnel: train.terminusExceptionnel,
      nature: train.nature,
      libelle: train.libelle,
      acces: train.acces,
      departConfirme: train.departConfirme,
      arrivee_s: passage.arrivee_s === null ? null : passage.arrivee_s + decalage,
      depart_s: passage.depart_s === null ? null : passage.depart_s + decalage,
      arrivee_theorique_s: passage.arrivee_s,
      depart_theorique_s: passage.depart_s,
    });
  }

  passages.sort((a, b) => (a.depart_s ?? a.arrivee_s ?? 0) - (b.depart_s ?? b.arrivee_s ?? 0));

  if (maintenant_s === undefined) return passages;

  return passages.filter((p) => {
    if (p.statut === 'supprime') {
      // Affiché barré avec motif jusqu'à son heure théorique, puis disparaît.
      const reference = p.depart_theorique_s ?? p.arrivee_theorique_s;
      return reference !== null && maintenant_s < reference;
    }
    const reference = p.depart_s ?? p.arrivee_s;
    return reference !== null && maintenant_s <= reference + RETRAIT_APRES_DEPART_S;
  });
}

/**
 * ARRIVÉE AU TERMINUS EXCEPTIONNEL (décision de l'exploitant du 20/10/2026).
 * Le tableau d'une gare ne liste que des départs : une montée limitée au Col
 * de Voza n'en repart pas, et le voyageur qui l'attend sur ce quai ne voyait
 * rien venir. Ce passage-là devient une ligne d'ARRIVÉE.
 *
 * Quatre conditions, toutes nécessaires :
 *  - une MONTÉE (la descente « partant de là » porte aussi le drapeau, mais
 *    elle a un départ, donc sa ligne ordinaire) ;
 *  - un terminus qui a BOUGÉ : un train qui arrive à son terminus normal
 *    (Bellevue en hiver, le Nid d'Aigle en été) ne change rien ;
 *  - le BOUT du train ici : pas de départ, une arrivée ;
 *  - pas supprimé : un train qui ne vient pas n'arrive nulle part.
 */
export function arriveeAuTerminusExceptionnel(p: PassageGare): boolean {
  return (
    p.sens === 'montee' &&
    p.terminusExceptionnel &&
    p.statut !== 'supprime' &&
    p.depart_s === null &&
    p.arrivee_s !== null
  );
}

/**
 * Les lignes du tableau d'une gare : ses départs, et l'arrivée d'une montée
 * qui finit EXCEPTIONNELLEMENT ici. Ordre et retrait sont ceux de
 * `passagesPourGare` (à l'heure d'arrivée, 2 min après elle) : l'arrivée se
 * range parmi les départs et s'en va comme eux.
 */
export function lignesDuTableau(passages: readonly PassageGare[]): PassageGare[] {
  return passages.filter((p) => p.depart_s !== null || arriveeAuTerminusExceptionnel(p));
}

/**
 * Gare vers laquelle une montée limitée « ne continue pas » : le terminus que
 * la GRILLE lui donne — sa plus haute gare à heure réelle ce jour-là, AVANT
 * section, bascule et colonne Terminus. Bellevue en hiver, le Nid d'Aigle en
 * été. Un train hors grille (renfort, spécial) n'a pas de terminus de
 * grille : le sommet de la grille en tient lieu.
 */
export function terminusDeGrille(grille: Grille, numero: number, date: string): GareId {
  // La MÊME lecture que le sommet de la grille, restreinte à ce seul train :
  // une seule définition de « desservir » (jours de circulation, heure réelle).
  const train = grille.montees.filter((t) => t.numero === numero);
  return plusHauteGareDesservie(train, date) ?? sommetDeLaGrille(grille, date);
}

// ---------------------------------------------------------------------------
// Prochaine arrivée, compte à rebours, fin de service, positions
// ---------------------------------------------------------------------------

/** Prochain train arrivant à la gare (« HH:MM — Rame (train n° X), en provenance de … »). */
export function prochaineArrivee(
  grille: Grille,
  jour: Jour,
  gare: GareId,
  maintenant_s: number,
): ProchaineArrivee | null {
  let prochaine: PassageGare | null = null;
  for (const passage of passagesPourGare(grille, jour, gare)) {
    if (passage.statut === 'supprime') continue;
    if (passage.arrivee_s === null || passage.arrivee_s < maintenant_s) continue;
    if (prochaine === null || passage.arrivee_s < (prochaine.arrivee_s ?? Infinity)) {
      prochaine = passage;
    }
  }
  if (prochaine === null || prochaine.arrivee_s === null) return null;
  return {
    heure_s: prochaine.arrivee_s,
    numero: prochaine.numero,
    rame: prochaine.rame,
    sens: prochaine.sens,
    provenance: prochaine.origine,
  };
}

/**
 * Compte à rebours avant départ (rendu de la maquette validée) : « n min »,
 * « n h mm » si ≥ 60 min, « < 1 min » clignotant de T − 1 min au départ,
 * puis « À QUAI » clignotant jusqu'au retrait de la ligne.
 */
/**
 * État de la case de compte à rebours pour un passage en gare.
 *
 * L'heure d'ARRIVÉE est décisive : sans elle, « À QUAI » ne pouvait
 * s'afficher qu'APRÈS le départ, c'est-à-dire trop tard pour être utile au
 * voyageur. Enchaînement :
 *   avant l’arrivée         → compte à rebours (« n min », « n h mm »)
 *   arrivée → D − 30 s      → À QUAI
 *   D − 30 s → départ       → DÉPART IMMINENT
 *   après le départ         → PARTI (le temps que la ligne reste affichée)
 *
 * En gare d'ORIGINE il n'y a pas d'arrivée : « À QUAI » commence
 * `aQuaiOrigine_s` avant le départ.
 *
 * Les heures passées ici sont les heures RÉELLES (retard inclus) : le
 * décalage est déjà appliqué par passagesPourGare.
 */
/**
 * Fenêtre de veille de nuit. Elle enjambe minuit dans le cas courant
 * (21:00 → 06:00) : le test doit alors être un OU, pas un ET.
 */
export function enVeille(debut: string, fin: string, maintenant_s: number): boolean {
  const d = heureVersSecondes(debut);
  const f = heureVersSecondes(fin);
  if (d === f) return false; // fenêtre vide : jamais en veille
  return d < f ? maintenant_s >= d && maintenant_s < f : maintenant_s >= d || maintenant_s < f;
}

/**
 * Veille applicable à un écran : la sienne si elle est renseignée, sinon
 * celle de la ligne. Les deux bornes doivent être présentes pour qu'une
 * surcharge compte — une seule heure ne décrit pas une fenêtre.
 */
export function veilleEffective(
  globale: VeilleNuit,
  propre?: { debut?: string | null; fin?: string | null } | null,
): { fenetre: VeilleNuit; propre: boolean } {
  if (propre?.debut && propre.fin) {
    return { fenetre: { debut: propre.debut, fin: propre.fin }, propre: true };
  }
  return { fenetre: globale, propre: false };
}

export function compteARebours(
  depart_s: number,
  maintenant_s: number,
  arrivee_s: number | null = null,
  aQuaiOrigine_s: number = A_QUAI_ORIGINE_DEFAUT_S,
): CompteARebours {
  const restant = depart_s - maintenant_s;
  // À l'instant exact du départ le train est encore « DÉPART IMMINENT » :
  // « PARTI » ne commence qu'APRÈS l'heure de départ.
  if (restant < 0) {
    return { type: 'parti', libelle: 'PARTI', libelle_en: 'DEPARTED' };
  }
  if (restant <= SEUIL_IMMINENT_S) {
    return { type: 'imminent', libelle: 'DÉPART IMMINENT', libelle_en: 'DEPARTING' };
  }
  // Début du stationnement à quai : l'arrivée réelle, ou — à l'origine — un
  // délai forfaitaire avant le départ.
  const debutQuai = arrivee_s ?? depart_s - Math.max(0, aQuaiOrigine_s);
  if (maintenant_s >= debutQuai) {
    return { type: 'quai', libelle: 'À QUAI', libelle_en: 'ARRIVED' };
  }
  // Le nombre affiché reste celui du DÉPART, cohérent avec l'heure de départ
  // imprimée juste à côté dans la ligne.
  const minutes = Math.ceil(restant / 60);
  if (minutes >= 60) {
    const heures = Math.floor(minutes / 60);
    const reste = minutes % 60;
    return {
      type: 'heures',
      heures,
      minutes: reste,
      libelle: `${heures} h ${String(reste).padStart(2, '0')}`,
      libelle_en: '',
    };
  }
  return { type: 'minutes', minutes, libelle: `${minutes} min`, libelle_en: '' };
}

/**
 * Fin de service à une gare : null tant qu'il reste des DÉPARTS affichables
 * (le tableau n'affiche que des départs — les arrivées restantes continuent
 * d'alimenter la ligne « prochaine arrivée », cf. maquette) ; sinon, premier
 * départ du LENDEMAIN à cette gare (lu dans la grille du lendemain — null si
 * pas de service demain, ex. fin de saison).
 */
/**
 * Un train occupe-t-il le quai ? Tant que c'est le cas, l'écran reste sur
 * les horaires : aucun média ne doit recouvrir l'information voyageur.
 *
 * SOURCE UNIQUE de la règle : la fonction appelle compteARebours(), la même
 * qui décide du libellé de la case. Le cycle médias avait sa propre règle
 * (« départ dans ≤ 2 min »), ce qui laissait passer les médias pendant les
 * arrêts longs : à Saint-Gervais, arrivée 09:10 et départ 09:15, l'écran
 * affichait « À QUAI » ET des médias de 09:10 à 09:13.
 *
 * @param preavis_s filet de sécurité pour un passage dont l’heure d’arrivée
                   est inconnue : on couvre malgré tout les dernières minutes.
 */
export function quaiOccupe(
  passages: PassageGare[],
  maintenant_s: number,
  aQuaiOrigine_s: number = A_QUAI_ORIGINE_DEFAUT_S,
  preavis_s = 120,
): boolean {
  return passages.some((p) => {
    if (p.statut === 'supprime' || p.depart_s === null) return false;
    const etat = compteARebours(p.depart_s, maintenant_s, p.arrivee_s, aQuaiOrigine_s);
    if (etat.type === 'quai' || etat.type === 'imminent') return true;
    // « parti » vaut tant que la ligne reste affichée. La borne évite qu'une
    // liste non filtrée (train d’il y a trois heures) ne bloque les médias
    // toute la journée.
    if (etat.type === 'parti') return maintenant_s - p.depart_s <= RETRAIT_APRES_DEPART_S;
    return p.depart_s - maintenant_s <= preavis_s;
  });
}
export function finDeService(
  grille: Grille,
  jour: Jour,
  gare: GareId,
  maintenant_s: number,
  grilleDemain: Grille | null,
  jourDemain?: Jour,
): FinDeService | null {
  const restants = passagesPourGare(grille, jour, gare, maintenant_s).filter(
    (p) => p.depart_s !== null,
  );
  if (restants.length > 0) return null;

  if (grilleDemain === null) return { premierDepart_s: null };
  const demain = jourDemain ?? generationJour(grilleDemain, dateSuivante(jour.date));
  return { premierDepart_s: premierDepart(grilleDemain, demain, gare) };
}

/** Premier départ d'une journée à cette gare, trains supprimés écartés ; null s'il n'y en a pas. */
export function premierDepart(grille: Grille, jour: Jour, gare: GareId): number | null {
  let premier: number | null = null;
  for (const passage of passagesPourGare(grille, jour, gare)) {
    if (passage.statut === 'supprime' || passage.depart_s === null) continue;
    if (premier === null || passage.depart_s < premier) premier = passage.depart_s;
  }
  return premier;
}

/**
 * Trains en ligne à l'instant donné, avec leur position (point pulsant couleur
 * rame sur la grille du jour) :
 * - À QUAI (arrivée ≤ maintenant < départ de la gare, retard compris) :
 *   `gare` = cette gare, `vers` = `null` ;
 * - EN ROUTE (parti de `gare`, pas encore arrivé à la gare suivante de SES
 *   passages) : `vers` = cette gare suivante. La grille le dessine à
 *   mi-chemin des deux lignes, sans interpoler à l'heure (décision de
 *   l'exploitant du 05/11/2026).
 */
export function positionsTrains(grille: Grille, jour: Jour, maintenant_s: number): PositionTrain[] {
  // UNE SEULE lecture de « où est ce train » : l'avancement ci-dessous, dont on
  // ne garde ici que la gare et la suivante. La part de trajet n'en sort pas —
  // la grille du jour ne s'en sert JAMAIS (règle du 05/11/2026).
  return avancementsTrains(grille, jour, maintenant_s).map(
    ({ numero, sens, rame, gare, vers }): PositionTrain => ({ numero, sens, rame, gare, vers }),
  );
}

/**
 * Les mêmes trains en ligne, avec en plus leur AVANCEMENT ESTIMÉ entre deux
 * gares : `part` va de 0 (départ réel de `gare`) à 1 (arrivée réelle à `vers`),
 * au prorata du temps écoulé ; 0 pour un train à quai.
 *
 * POUR LE PROFIL DE LA LIGNE SEULEMENT (décision de l'exploitant du
 * 10/11/2026) : la machine y glisse le long de la pente. La grille du jour
 * garde sa règle du 05/11 — à mi-chemin, jamais interpolé — et passe par
 * `positionsTrains`.
 *
 * C'EST UNE ESTIMATION, PAS UNE MESURE. Elle ne connaît que la grille et le
 * retard DÉCLARÉ en supervision : un train arrêté en pleine voie sans retard
 * saisi continue d'avancer à l'écran, et rattrape la gare suivante à l'heure
 * prévue. Elle ne doit donc jamais porter une heure, un compte à rebours ni
 * un état de quai — seulement un dessin.
 *
 * Sans heure d'arrivée à la gare suivante (ni arrivée ni départ), la part
 * vaut 0,5 : le milieu, comme sur la grille, plutôt qu'une vitesse inventée.
 */
export function avancementsTrains(
  grille: Grille,
  jour: Jour,
  maintenant_s: number,
): AvancementTrain[] {
  const avancements: AvancementTrain[] = [];

  for (const train of trainsDuJour(grille, jour)) {
    if (train.statut === 'supprime') continue;
    const premier = train.passages[0];
    const dernier = train.passages[train.passages.length - 1];
    if (!premier || !dernier) continue;

    const decalage = decalageSecondes(train);
    const departOrigine = premier.depart_s ?? premier.arrivee_s;
    const arriveeTerminus = dernier.arrivee_s ?? dernier.depart_s;
    if (departOrigine === null || arriveeTerminus === null) continue;
    // En ligne dès le départ THÉORIQUE (un train retardé est à quai de son
    // origine — rendu maquette), jusqu'à l'arrivée RÉELLE au terminus.
    if (maintenant_s < departOrigine || maintenant_s > arriveeTerminus + decalage) {
      continue;
    }

    // Dernier point de passage : dernière gare atteinte (arrivée réelle ≤ maintenant).
    let rang = 0;
    for (let i = 0; i < train.passages.length; i++) {
      const passage = train.passages[i];
      const atteinte = passage ? (passage.arrivee_s ?? passage.depart_s) : null;
      if (!passage || atteinte === null) continue;
      if (atteinte + decalage <= maintenant_s) rang = i;
      else break;
    }
    const ici = train.passages[rang] ?? premier;
    const suivant = train.passages[rang + 1];
    // EN ROUTE dès le départ RÉEL de cette gare (départ de grille + retard) :
    // avant, le train est à quai — un train retardé l'est à son origine. Le
    // terminus n'a pas de départ, et pas de gare suivante.
    const enRoute =
      suivant !== undefined && ici.depart_s !== null && ici.depart_s + decalage <= maintenant_s;

    let part = 0;
    if (enRoute && ici.depart_s !== null) {
      const arrivee = suivant.arrivee_s ?? suivant.depart_s;
      const duree = arrivee === null ? 0 : arrivee - ici.depart_s;
      part =
        duree > 0
          ? Math.min(1, Math.max(0, (maintenant_s - ici.depart_s - decalage) / duree))
          : 0.5;
    }
    avancements.push({
      numero: train.numero,
      sens: train.sens,
      rame: train.rame,
      gare: ici.gare,
      vers: enRoute ? suivant.gare : null,
      part,
    });
  }

  return avancements;
}

/**
 * Sortie du dépôt sur le profil de la ligne : une machine apparaît à quai sur
 * l'origine de son PREMIER train du jour ce délai avant son départ de grille
 * (décision de l'exploitant du 13/12/2026). Avant, elle est au dépôt et n'est
 * pas dessinée. Sans rapport avec `a_quai_origine_s`, qui règle l'état
 * « À QUAI » des écrans de gare.
 */
export const SORTIE_DEPOT_PROFIL_S = 10 * 60;

/**
 * Les machines SUR LA LIGNE, pour le profil de la ligne seulement : les trains
 * en ligne (`avancementsTrains`), plus chaque machine qui attend à quai
 * (décision de l'exploitant du 13/12/2026) :
 * - ENTRE DEUX TRAINS : de l'arrivée réelle d'un de ses trains (retard déclaré
 *   compris) au départ de son train suivant du jour, non supprimé, sur la
 *   gare d'ARRIVÉE — terminus limité compris (Col de Voza sous une bascule) ;
 * - AVANT SON PREMIER TRAIN : `SORTIE_DEPOT_PROFIL_S` avant le départ de
 *   grille, sur l'origine de ce train.
 * Après l'arrivée de son dernier train, la machine est au dépôt : rien.
 *
 * Une machine qui attend porte le numéro et le sens du train qu'elle va
 * assurer. Si l'origine de ce train n'est pas la gare où elle est arrivée
 * (machine changée, train supprimé entre les deux), elle reste dessinée sur
 * sa gare d'arrivée : rien n'est inventé.
 *
 * NE PASSE JAMAIS par `positionsTrains` : la grille du jour et l'embed ne
 * montrent que les trains en ligne (règle du 05/11/2026).
 */
export function machinesSurLaLigne(
  grille: Grille,
  jour: Jour,
  maintenant_s: number,
): AvancementTrain[] {
  const enLigne = avancementsTrains(grille, jour, maintenant_s);
  const dejaDessinees = new Set(enLigne.map((a) => a.rame));

  // Les trains de chaque machine, dans l'ordre de leurs départs.
  const parMachine = new Map<string, { train: TrainJour; depart: number; arrivee: number }[]>();
  for (const train of trainsDuJour(grille, jour)) {
    if (train.statut === 'supprime' || !train.rame) continue;
    const premier = train.passages[0];
    const dernier = train.passages[train.passages.length - 1];
    if (!premier || !dernier) continue;
    const depart = premier.depart_s ?? premier.arrivee_s;
    const arrivee = dernier.arrivee_s ?? dernier.depart_s;
    if (depart === null || arrivee === null) continue;
    const liste = parMachine.get(train.rame) ?? [];
    liste.push({ train, depart, arrivee: arrivee + decalageSecondes(train) });
    parMachine.set(train.rame, liste);
  }

  const aQuai: AvancementTrain[] = [];
  for (const [rame, trains] of parMachine) {
    if (dejaDessinees.has(rame)) continue;
    trains.sort((a, b) => a.depart - b.depart);
    const premier = trains[0];
    if (!premier) continue;

    let attente: { gare: GareId; prochain: TrainJour } | null = null;
    if (maintenant_s >= premier.depart - SORTIE_DEPOT_PROFIL_S && maintenant_s < premier.depart) {
      const origine = premier.train.passages[0];
      if (origine) attente = { gare: origine.gare, prochain: premier.train };
    }
    for (let i = 0; attente === null && i + 1 < trains.length; i++) {
      const arrive = trains[i];
      const suivant = trains[i + 1];
      if (!arrive || !suivant) continue;
      if (maintenant_s > arrive.arrivee && maintenant_s < suivant.depart) {
        const terminus = arrive.train.passages[arrive.train.passages.length - 1];
        if (terminus) attente = { gare: terminus.gare, prochain: suivant.train };
      }
    }
    if (attente) {
      aQuai.push({
        numero: attente.prochain.numero,
        sens: attente.prochain.sens,
        rame,
        gare: attente.gare,
        vers: null,
        part: 0,
      });
    }
  }

  return [...enLigne, ...aQuai];
}

/**
 * État « gare fermée » : la gare ne peut plus rien afficher parce qu'une
 * partie de la ligne n'est pas desservie. Deux causes, une seule notion :
 * - la gare est HORS de la section exploitée du jour (travaux) — vrai de
 *   n'importe quel bout de la ligne, pas seulement du haut ;
 * - bascule « Terminus [gare] à partir du TRAIN N » et gare AU-DESSUS de la
 *   gare de bascule : le Nid d'Aigle sous une bascule Bellevue (comportement
 *   d'origine, conservé à l'identique), Bellevue ET le Nid d'Aigle sous une
 *   bascule Col de Voza.
 *
 * Dans les deux cas, l'état n'est atteint que lorsqu'il n'y a plus AUCUN
 * passage à afficher : les rotations non limitées et les express « à traiter »
 * restent affichés jusqu'à leur dernier passage — l'information prime.
 */
export function etatTronconFerme(
  grille: Grille,
  jour: Jour,
  gare: GareId,
  maintenant_s: number,
): boolean {
  if (!gareHorsSection(jour, gare) && !gareAuDessusDeLaBascule(jour, gare)) return false;
  return passagesPourGare(grille, jour, gare, maintenant_s).length === 0;
}

/** Gare au-dessus de la gare de bascule du jour (bascule active seulement). */
function gareAuDessusDeLaBascule(jour: Pick<Jour, 'terminus_bellevue'>, gare: GareId): boolean {
  const limite = gareDeBascule(jour.terminus_bellevue);
  return limite !== null && rangGare(gare) > rangGare(limite);
}

/**
 * Texte par DÉFAUT des gares fermées, construit sur la section réelle. Seule
 * source de cette formulation : la supervision en affiche l'aperçu, l'écran
 * l'affiche pour de bon — les deux doivent dire exactement la même chose.
 */
export function messageTronconDefaut(
  debut: GareId,
  fin: GareId,
  nomGare: (gare: GareId) => string,
): { fr: string; en: string } {
  return {
    fr: `Ligne fermée entre ${nomGare(debut)} et ${nomGare(fin)} — travaux`,
    en: `Line closed between ${nomGare(debut)} and ${nomGare(fin)} — works`,
  };
}

/**
 * Gares qui peuvent servir de TERMINUS à un train supplémentaire : toutes
 * celles situées après la gare de départ du jour, jusqu'au SOMMET DU JOUR —
 * la plus basse de la fin de section et du sommet de la grille (pas de Nid
 * d'Aigle en hiver). Sans grille, la section seule.
 * La gare de DÉPART, elle, est imposée — c'est `jour.gare_debut`.
 */
export function terminusPossiblesSup(
  jour: Pick<Jour, 'gare_debut' | 'gare_fin'> & Partial<Pick<Jour, 'date'>>,
  grille?: Pick<Grille, 'montees'> | null,
): GareId[] {
  const { debut, fin } = sectionDuJour(jour);
  const haut =
    grille && jour.date !== undefined ? sommetDuJour(grille, { ...jour, date: jour.date }) : fin;
  // Mont Lachat : halte de service, sauf quand il est le sommet du jour.
  return ORDRE_GARES.slice(rangGare(debut) + 1, rangGare(haut) + 1).filter(
    (g) => g !== 'mont-lachat' || g === haut,
  );
}

/** Écran bilingue d'une gare fermée, prêt à afficher. */
export interface FermetureGare {
  /** 'section' = travaux, hors section ; 'terminus-bellevue' = tronçon supérieur. */
  cause: 'section' | 'terminus-bellevue';
  titre_fr: string;
  titre_en: string;
  texte_fr: string;
  texte_en: string;
}

/**
 * Message d'une gare fermée. Le texte saisi en supervision l'emporte ; à
 * défaut, un DÉFAUT bilingue est construit sur la section réelle. Un écran de
 * gare ne reste JAMAIS muet, et n'affiche jamais un « fin de service »
 * trompeur alors que sa gare est fermée pour travaux : ce sont deux états
 * distincts, celui-ci étant prioritaire.
 *
 * `nomGare` vient de la grille (noms officiels) ; les noms de gares sont des
 * noms propres, identiques en anglais.
 */
export function fermetureGare(
  jour: Jour,
  gare: GareId,
  nomGare: (gare: GareId) => string,
  /** Sommet de la GRILLE du jour (`sommetDeLaGrille`) : borne haute du tronçon annoncé fermé. */
  sommet: GareId = GARE_FIN_DEFAUT,
): FermetureGare | null {
  const horsSection = gareHorsSection(jour, gare);
  const limite = gareDeBascule(jour.terminus_bellevue);
  if (!horsSection && !gareAuDessusDeLaBascule(jour, gare)) return null;

  const saisi = (valeur: string | null | undefined): string => (valeur ?? '').trim();
  const fr = saisi(jour.message_troncon_fr);
  const en = saisi(jour.message_troncon_en);

  if (horsSection) {
    const { debut, fin } = sectionDuJour(jour);
    const defaut = messageTronconDefaut(debut, fin, nomGare);
    return {
      cause: 'section',
      titre_fr: 'Ligne fermée',
      titre_en: 'Line closed',
      texte_fr: fr || defaut.fr,
      texte_en: en || defaut.en,
    };
  }
  // Le tronçon fermé va de la gare de bascule au sommet de la grille (Nid
  // d'Aigle l'été, Bellevue l'hiver) — et au moins jusqu'à la gare de l'écran.
  const bas = limite ?? 'bellevue';
  const haut = rangGare(gare) > rangGare(sommet) ? gare : sommet;
  const nomHaut = nomGare(haut);
  const nomBas = nomGare(bas);
  return {
    cause: 'terminus-bellevue',
    titre_fr: `Tronçon ${nomBas} – ${nomHaut} fermé`,
    // Apostrophe typographique en anglais, comme le titre d'origine.
    titre_en: `${nomBas} – ${nomHaut} section closed`.replace(/'/g, '’'),
    texte_fr:
      fr || `En raison des conditions météorologiques, les trains ont pour terminus ${nomBas}.`,
    texte_en: en || `Due to weather conditions, trams terminate at ${nomBas}.`,
  };
}
