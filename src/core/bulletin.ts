// BULLETIN JOURNALIER — rubriques déduites de la journée PUBLIÉE (B, C, D, F),
// nom du fichier, changements depuis le dernier export — module PUR
// (docs/01 §2.13).
//
// SOURCE : la journée publiée, celle que servent les écrans (`getJour()` lit
// la base ; le brouillon de l'onglet Circulations n'y est pas). Rien ici
// n'écrit : le lien va de l'affichage vers le bulletin, dans ce sens
// uniquement. Tout ce qui se calcule ici est RECALCULÉ à chaque ouverture et
// à chaque export — jamais stocké.
import {
  gareHorsSection,
  libelleTrainCourt,
  sectionDuJour,
  sommetDeLaGrille,
  trainsDuJour,
} from './horaires';
import type { DonneesWord } from './bulletin-docx';
import { developpePhrase, suitLaPhrase } from './bulletin-phrases';
import {
  LIBELLE_LIGNE_EQUIPAGE,
  LIGNE_VIDE,
  rubriqueA,
  visaResponsable,
} from './planning-exploitation';
import { LIBELLES_ROULEMENTS } from './roulements';

export { LIBELLE_SERVICE, LIBELLES_ROULEMENTS, ROULEMENTS_INITIAUX } from './roulements';
import type {
  AffectationPlanning,
  Affluence,
  Consigne,
  EquipeConsigne,
  SaisieBulletin,
  Circulation,
  GareId,
  Grille,
  InstantaneTrain,
  Jour,
  LigneEquipage,
  Machine,
  Roulement,
  ServiceBulletin,
  TrainJour,
  TrainRoulement,
} from './types';
import {
  EQUIPES_CONSIGNES,
  LIGNES_EQUIPAGE,
  ORDRE_GARES,
  garesDesGrilles,
  horsGrille,
} from './types';

/** Noms des gares tels que le bulletin papier les écrit. */
export const NOM_GARE_BULLETIN: Record<GareId, string> = {
  'le-fayet': 'Le Fayet',
  'saint-gervais': 'Saint-Gervais',
  motivon: 'Motivon',
  'col-de-voza': 'Col de Voza',
  bellevue: 'Bellevue',
  'mont-lachat': 'Mont Lachat',
  'nid-daigle': 'Nid d’Aigle',
};

/** « au Col de Voza », « à Motivon » : une gare précédée de sa préposition. */
const GARE_AVEC_PREPOSITION: Record<GareId, string> = {
  'le-fayet': 'au Fayet',
  'saint-gervais': 'à Saint-Gervais',
  motivon: 'à Motivon',
  'col-de-voza': 'au Col de Voza',
  bellevue: 'à Bellevue',
  'mont-lachat': 'au Mont Lachat',
  'nid-daigle': 'au Nid d’Aigle',
};

/** Heure du bulletin : « 9h », « 9h30 » (secondes ignorées). */
export function heureBulletin(secondes: number): string {
  const minutes = Math.floor(secondes / 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, '0')}`;
}

/** « 2026-12-18 » → « 18/12 ». */
function jourMois(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}`;
}

/** Nom d'une rame en capitales, tel que params.machines l'écrit (« JEANNE »). */
export function nomRame(rame: string, machines: readonly Machine[] = []): string {
  const brut = rame.trim();
  if (brut === '') return '';
  const connue = machines.find(
    (m) => m.nom.toLocaleLowerCase('fr') === brut.toLocaleLowerCase('fr'),
  );
  return (connue?.nom ?? brut).toLocaleUpperCase('fr');
}

// ---------------------------------------------------------------------------
// Trains du jour, vus par l'exploitation
// ---------------------------------------------------------------------------

/** Un train du jour tel que le bulletin le lit. */
export interface TrainBulletin {
  numero: number;
  sens: TrainJour['sens'];
  /** Libellé court d'affichage (« T7 », « SPÉ », ou le libellé libre). */
  libelle: string;
  /** Départ de la gare d'origine, en secondes ; null si inconnu. */
  depart_s: number | null;
  origine: GareId | null;
  terminus: GareId | null;
  rame: string;
  statut: TrainJour['statut'];
  /** Course à vide : elle circule et demande un équipage, sans voyageurs. */
  sansVoyageurs: boolean;
  nature: TrainJour['nature'];
  acces: TrainJour['acces'];
  facultatif: boolean;
  /**
   * Descente SANS montée appariée ce jour (TRAIN 20 d'hiver, au départ du Col
   * de Voza) : c'est l'ouverture de ligne qui l'assure (rubrique D, OL).
   */
  sansMontee: boolean;
}

/**
 * Trains du jour, COURSES À VIDE COMPRISES. `trainsDuJour()` les retire —
 * c'est juste pour les écrans, faux pour un bulletin d'exploitation : un
 * train sans voyageurs roule, et il lui faut un équipage. On rejoue donc le
 * moteur sur une copie où l'indicateur est neutralisé, puis on le remet.
 */
export function trainsBulletin(grille: Grille, jour: Jour): TrainBulletin[] {
  const aVide = new Set(jour.circulations.filter((c) => c.sans_voyageurs).map((c) => c.numero));
  const copie: Jour = {
    ...jour,
    circulations: jour.circulations.map((c) => ({ ...c, sans_voyageurs: false })),
  };
  const trains = trainsDuJour(grille, copie);
  return trains.map((t) => ({
    numero: t.numero,
    sens: t.sens,
    libelle: libelleTrainCourt(t, trains),
    depart_s: t.passages.find((p) => p.depart_s !== null)?.depart_s ?? null,
    origine: t.passages[0]?.gare ?? null,
    terminus: t.passages[t.passages.length - 1]?.gare ?? null,
    rame: t.rame,
    statut: t.statut,
    sansVoyageurs: aVide.has(t.numero),
    nature: t.nature,
    acces: t.acces,
    facultatif: t.facultatif,
    sansMontee:
      t.sens === 'descente' &&
      !jour.circulations.some((c) => c.sens === 'montee' && c.numero === t.numero - 1),
  }));
}

/** Montées en circulation (supprimées exclues), dans l'ordre de départ. */
export function monteesEnCirculation(trains: readonly TrainBulletin[]): TrainBulletin[] {
  return trains
    .filter((t) => t.sens === 'montee' && t.statut !== 'supprime')
    .sort((a, b) => (a.depart_s ?? Infinity) - (b.depart_s ?? Infinity) || a.numero - b.numero);
}

// ---------------------------------------------------------------------------
// B — Graphique d'exploitation
// ---------------------------------------------------------------------------

/**
 * Dernier jour (inclus) où `gare` reste fermée, lu sur les journées DÉJÀ
 * ENREGISTRÉES qui suivent. Null = on ne le sait pas (une journée manque, ou
 * la fermeture court au-delà de ce qui est enregistré) : on n'écrit alors
 * aucune date — jamais d'invention.
 */
export function finDeFermeture(
  date: string,
  gare: GareId,
  suivants: readonly Pick<Jour, 'date' | 'gare_debut' | 'gare_fin' | 'enregistre'>[],
): string | null {
  const parDate = new Map(suivants.map((j) => [j.date, j]));
  let courant = date;
  for (let i = 0; i < 366; i++) {
    const lendemain = dateApres(courant);
    const j = parDate.get(lendemain);
    if (!j || j.enregistre === false) return null;
    if (!gareHorsSection(j, gare)) return courant;
    courant = lendemain;
  }
  return null;
}

function dateApres(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function enumeration(noms: readonly string[]): string {
  if (noms.length <= 1) return noms[0] ?? '';
  return `${noms.slice(0, -1).join(', ')} et ${noms[noms.length - 1]}`;
}

/**
 * Rubrique B, une ligne par paragraphe :
 *  1. le libellé de la grille du jour ;
 *  2. la phrase sur la section exploitée et les terminus (« Terminus Col de
 *     Voza pour tous les trains. Bellevue fermée jusqu’au 18/12 inclus. ») ;
 *  3. s'il y en a : trains supprimés, facultatifs assurés, trains sans
 *     voyageurs.
 */
export function texteB(grille: Grille, jour: Jour, suivants: readonly Jour[]): string[] {
  const lignes: string[] = [grille.libelle];
  const trains = trainsBulletin(grille, jour);
  const sommet = sommetDeLaGrille(grille, jour.date);
  const phrases: string[] = [];

  // Terminus des montées en circulation.
  const montees = monteesEnCirculation(trains);
  const parTerminus = new Map<GareId, string[]>();
  for (const m of montees) {
    if (!m.terminus) continue;
    parTerminus.set(m.terminus, [...(parTerminus.get(m.terminus) ?? []), m.libelle]);
  }
  const terminus = [...parTerminus.keys()];
  if (terminus.length === 1 && terminus[0] !== sommet) {
    phrases.push(`Terminus ${NOM_GARE_BULLETIN[terminus[0] as GareId]} pour tous les trains.`);
  } else {
    for (const [gare, libelles] of parTerminus) {
      if (gare === sommet) continue;
      phrases.push(`Terminus ${NOM_GARE_BULLETIN[gare]} pour ${enumeration(libelles)}.`);
    }
  }

  // Gares fermées : hors de la section, jusqu'au sommet de la grille.
  const { debut, fin } = sectionDuJour(jour);
  const rangSommet = ORDRE_GARES.indexOf(sommet);
  const fermees = garesDesGrilles(grille).filter((g) => {
    const rang = ORDRE_GARES.indexOf(g);
    return (
      rang <= rangSommet && (rang < ORDRE_GARES.indexOf(debut) || rang > ORDRE_GARES.indexOf(fin))
    );
  });
  const parFin = new Map<string, string[]>();
  for (const g of fermees) {
    const cle = finDeFermeture(jour.date, g, suivants) ?? '';
    parFin.set(cle, [...(parFin.get(cle) ?? []), NOM_GARE_BULLETIN[g]]);
  }
  for (const [cle, noms] of parFin) {
    const accord = noms.length > 1 ? 'fermées' : 'fermée';
    phrases.push(
      cle === ''
        ? `${enumeration(noms)} ${accord}.`
        : `${enumeration(noms)} ${accord} jusqu’au ${jourMois(cle)} inclus.`,
    );
  }
  if (phrases.length > 0) lignes.push(phrases.join(' '));

  const supprimes = trains.filter((t) => t.statut === 'supprime').map((t) => t.libelle);
  if (supprimes.length > 0) lignes.push(`Trains supprimés : ${supprimes.join(', ')}.`);
  const facultatifs = trains.filter((t) => t.facultatif).map((t) => t.libelle);
  if (facultatifs.length > 0)
    lignes.push(`Trains facultatifs assurés : ${facultatifs.join(', ')}.`);
  const aVide = trains.filter((t) => t.sansVoyageurs).map((t) => t.libelle);
  if (aVide.length > 0) lignes.push(`Trains sans voyageurs : ${aVide.join(', ')}.`);
  return lignes;
}

// ---------------------------------------------------------------------------
// C — Machines au roulement
// ---------------------------------------------------------------------------

/**
 * « 1 : JEANNE », « 2 : ANNE ».
 *
 * Avec des MACHINES DU JOUR publiées (`jours.machines`) : elles, dans
 * l'ordre du choix — c'est ce que l'exploitation a décidé, et une rame
 * retouchée à la main sur un train ne change pas la liste. Sans choix : la
 * lecture d'avant, rames distinctes dans l'ordre de leur première montée.
 */
export function machinesAuRoulement(
  trains: readonly TrainBulletin[],
  machines: readonly Machine[] = [],
  machinesDuJour: readonly string[] | null = null,
): string[] {
  const vues: string[] = [];
  if (machinesDuJour && machinesDuJour.length > 0) {
    for (const brut of machinesDuJour) {
      const nom = nomRame(brut, machines);
      if (nom !== '' && !vues.includes(nom)) vues.push(nom);
    }
  } else {
    for (const m of monteesEnCirculation(trains)) {
      const nom = nomRame(m.rame, machines);
      if (nom !== '' && !vues.includes(nom)) vues.push(nom);
    }
  }
  // Espace INSÉCABLE avant les deux-points, comme le bulletin papier.
  return vues.map((nom, i) => `${i + 1}\u00a0: ${nom}`);
}

// ---------------------------------------------------------------------------
// D — Affectations du jour
// ---------------------------------------------------------------------------

/**
 * Lignes LIBRES de la rubrique D : leur texte se reprend du bulletin de la
 * veille, et la phrase d'un train de la table s'y AJOUTE (« Ouverture de
 * ligne avec D31 + Étrave » garde ses machines). Les autres (R*) sont
 * calculées en entier.
 */
export const ROULEMENTS_LIBRES: ReadonlySet<string> = new Set(['OL', 'PM1/PM2', 'RV', 'Voie']);

/** Ligne de la rubrique A qui « porte » le roulement — null : aucune (Voie). */
export const LIGNE_A_DU_ROULEMENT: Readonly<Record<string, LigneEquipage | null>> = {
  OL: 'ol',
  'R1-CB1': 'r1',
  'R2-CB2': 'r2',
  'R3-CB3': 'r3',
  'R4-CB4': 'r4',
  'AT R5-CB5': 'at_r5',
  'AT R6-CB6': 'at_r6',
  'PM1/PM2': 'pm',
  RV: 'rv',
  Voie: null,
};

/** Lignes de la rubrique A affichées pour un service (l'été ajoute R4, AT-R5, AT-R6). */
export function lignesEquipageDuService(service: ServiceBulletin | null): LigneEquipage[] {
  const ete = service === 'petit-service' || service === 'grand-service';
  return LIGNES_EQUIPAGE.filter((l) => ete || !['r4', 'at_r5', 'at_r6'].includes(l));
}

/**
 * Service PRÉ-SÉLECTIONNÉ : le libellé de la grille du jour s'il contient
 * « hiver », « petit » ou « grand » ; sinon celui du bulletin de la veille ;
 * sinon aucun — l'agent choisit, et les lignes D restent « / » d'ici là.
 */
export function serviceProbable(
  libelleGrille: string | null | undefined,
  serviceVeille: ServiceBulletin | null | undefined,
): ServiceBulletin | null {
  const l = (libelleGrille ?? '').toLocaleLowerCase('fr');
  if (l.includes('hiver')) return 'hiver';
  if (l.includes('petit')) return 'petit-service';
  if (l.includes('grand')) return 'grand-service';
  return serviceVeille ?? null;
}

/** « T1, T20 descente » — écriture d'une liste de trains de la table. */
export function trainsRoulementEnTexte(trains: readonly TrainRoulement[]): string {
  return trains.map((t) => `T${t.numero}${t.sens === 'descente' ? ' descente' : ''}`).join(', ');
}

/**
 * Lecture de « T1, T20 descente » (ou « 1, 20d »). Renvoie null si un
 * morceau n'est pas lisible : l'interface refuse alors l'enregistrement.
 */
export function trainsRoulementDepuisTexte(texte: string): TrainRoulement[] | null {
  const morceaux = texte
    .split(/[,;]/)
    .map((m) => m.trim())
    .filter((m) => m !== '');
  const trains: TrainRoulement[] = [];
  for (const m of morceaux) {
    const r = /^t?\s*(\d{1,3})\s*(d|desc|descente|m|montee|montée)?$/i.exec(m);
    if (!r) return null;
    const sens = (r[2] ?? '').toLocaleLowerCase('fr').startsWith('d') ? 'descente' : 'montee';
    trains.push({ numero: Number(r[1]), sens });
  }
  return trains;
}

export interface LigneD {
  libelle: string;
  /** Ce que la table, le planning et la veille donnent. */
  calcule: string;
  /** Ce qui s'imprime : la réécriture de l'agent si elle existe, sinon `calcule`. */
  texte: string;
  /** Une réécriture à la main s'écarte de ce que donne l'affichage. */
  differe: boolean;
  /** Ligne libre : la saisie est un texte de BASE, complété par la phrase du train. */
  libre: boolean;
  /** Phrase du jour (machines et trains) ; null = l'affichage n'en donne pas. */
  phrase: string | null;
}

export interface EntreesRubriqueD {
  service: ServiceBulletin | null;
  /** Table du service (les autres services sont ignorés). */
  roulements: readonly Roulement[];
  trains: readonly TrainBulletin[];
  /** Rubrique A EFFECTIVE (surcharges comprises). */
  equipage: Readonly<Record<LigneEquipage, string>>;
  /** Saisie du jour (`bulletins.lignes_d`). */
  saisieJour: Readonly<Record<string, string>>;
  /** Saisie du dernier bulletin précédent — reprise pour les lignes libres. */
  saisieVeille: Readonly<Record<string, string>>;
  machines?: readonly Machine[];
}

/** Le texte se termine-t-il déjà par une ponctuation finale ? */
function avecPoint(texte: string): string {
  return /[.!?…]$/.test(texte.trim()) ? texte.trim() : `${texte.trim()}.`;
}

/**
 * Rubrique D. Pour chaque roulement du service, dans l'ordre de la table :
 *  - le PREMIER train de sa liste qui circule réellement ce jour (supprimés
 *    et absents exclus) fait la phrase :
 *      montée   → « Préparer {RAME} pour départ sur T{n} à {heure}. » si la
 *                 rame n'a pas déjà été préparée par une ligne précédente,
 *                 sinon « Départ sur T{n} à {heure} avec {RAME}. » ;
 *      descente → « T{n} à la descente, départ {Gare} à {heure}. » (origine
 *                 réelle de la descente ce jour-là) ;
 *      descente SANS montée sur la ligne OL (TRAIN 20 d'hiver, 13/12/2026)
 *               → « Ouverture de ligne avec {RAME} et retour T{n} à {heure}
 *                 au {Gare}. » — forme du bulletin réel du 12/12. La phrase
 *                 vient alors EN TÊTE et le texte libre de l'OL la SUIT ;
 *                 la rame n'est pas « préparée » pour les lignes R* (elle
 *                 l'est par l'ouverture de ligne, pas au dépôt) ;
 *  - personne en rubrique A pour ce roulement, ou aucun train de la liste
 *    ne circule : ligne libre → son texte de base seul ; R* → « / » ;
 *  - ligne LIBRE : texte de base = saisie du jour, sinon celle de la veille,
 *    sinon « / » ; la phrase du train s'y AJOUTE ;
 *  - ligne R* complétée à la main : la phrase y suit les machines, l'ajout de
 *    l'agent reste (`bulletin-phrases.ts`, 28/12/2026).
 * Aucun service choisi : toutes les lignes valent « / » (libellés d'hiver).
 */
export function rubriqueD(e: EntreesRubriqueD): LigneD[] {
  const libelles = e.service ? LIBELLES_ROULEMENTS[e.service] : LIBELLES_ROULEMENTS.hiver;
  const table = new Map(
    e.roulements.filter((r) => r.service === e.service).map((r) => [r.libelle, r.trains]),
  );
  const prepares = new Set<string>();
  return libelles.map((libelle) => {
    const libre = ROULEMENTS_LIBRES.has(libelle);
    const ligneA = LIGNE_A_DU_ROULEMENT[libelle] ?? null;
    const pourvu = ligneA === null || (e.equipage[ligneA] ?? LIGNE_VIDE).trim() !== LIGNE_VIDE;

    let phrase: string | null = null;
    /** La phrase vient-elle AVANT le texte libre (ouverture de ligne) ? */
    let enTete = false;
    if (e.service !== null && pourvu) {
      for (const voulu of table.get(libelle) ?? []) {
        const t = e.trains.find(
          (x) => x.numero === voulu.numero && x.sens === voulu.sens && x.statut !== 'supprime',
        );
        if (!t || t.depart_s === null) continue;
        const heure = heureBulletin(t.depart_s);
        if (t.sens === 'descente' && t.sansMontee && libelle === 'OL') {
          const rame = nomRame(t.rame, e.machines);
          const gare = t.origine ? GARE_AVEC_PREPOSITION[t.origine] : '';
          phrase = `Ouverture de ligne${rame !== '' ? ` avec ${rame}` : ''} et retour ${t.libelle} à ${heure}${gare !== '' ? ` ${gare}` : ''}.`;
          enTete = true;
        } else if (t.sens === 'descente') {
          const gare = t.origine ? NOM_GARE_BULLETIN[t.origine] : '';
          phrase = `${t.libelle} à la descente, départ ${gare} à ${heure}.`;
        } else {
          const rame = nomRame(t.rame, e.machines);
          phrase =
            rame !== '' && !prepares.has(rame)
              ? `Préparer ${rame} pour départ sur ${t.libelle} à ${heure}.`
              : `Départ sur ${t.libelle} à ${heure}${rame !== '' ? ` avec ${rame}` : ''}.`;
          if (rame !== '') prepares.add(rame);
        }
        break;
      }
    }

    if (libre) {
      const base = (e.saisieJour[libelle] ?? e.saisieVeille[libelle] ?? '').trim();
      const calcule =
        phrase === null
          ? base || LIGNE_VIDE
          : base === '' || base === LIGNE_VIDE
            ? phrase
            : enTete
              ? `${phrase} ${base}`
              : `${avecPoint(base)} ${phrase}`;
      return { libelle, calcule, texte: calcule, differe: false, libre, phrase };
    }
    const calcule = phrase ?? LIGNE_VIDE;
    const reecrit = e.saisieJour[libelle];
    const texte = (reecrit !== undefined && developpePhrase(reecrit, phrase)) || calcule;
    // Compléter la phrase du jour n'est pas s'en écarter : elle suit toujours.
    const differe = texte !== calcule && !suitLaPhrase(reecrit ?? '');
    return { libelle, calcule, texte, differe, libre, phrase };
  });
}

// ---------------------------------------------------------------------------
// F — Groupes et circulations spéciales
// ---------------------------------------------------------------------------

export interface LigneF {
  numero: number;
  /** « T7 », ou le libellé d'affichage. */
  train: string;
  /** Gare de départ, pour les seules courses affrétées. */
  gare: string;
  /** Ce que la journée publiée dit de ce train (spécial, privé, complet…). */
  automatique: string;
}

/**
 * Une ligne par train du jour : trains de grille par numéro, puis les
 * courses hors grille dans l'ordre de départ. Pré-remplie avec ce que
 * l'affichage sait déjà ; la note libre de l'agent s'y ajoute à part.
 */
/**
 * Gare de la rubrique F CHOISIE par l'agent (demande de l'exploitant du
 * 21/12/2026 : une gare de la ligne, choisie dans la liste). Rangée dans
 * `notes_trains` sous la clé « gare:<numéro> » : aucune colonne de plus, et
 * le visa voit déjà tout changement de `notes_trains`. Une valeur hors de la
 * liste des gares vaut « pas de choix ».
 */
export const cleGareF = (numero: number): string => `gare:${numero}`;

export function gareChoisieF(notes: Readonly<Record<string, string>>, numero: number): GareId | '' {
  const v = notes[cleGareF(numero)];
  return (ORDRE_GARES as readonly string[]).includes(v ?? '') ? (v as GareId) : '';
}

export function lignesF(
  trains: readonly TrainBulletin[],
  circulations: readonly Pick<Circulation, 'numero' | 'commanditaire'>[],
  affluence: readonly Affluence[],
): LigneF[] {
  const commanditaire = new Map(circulations.map((c) => [c.numero, c.commanditaire]));
  const niveau = new Map(affluence.map((a) => [a.numero, a.niveau]));
  const grille = trains.filter((t) => !horsGrille(t)).sort((a, b) => a.numero - b.numero);
  const autres = trains
    .filter((t) => horsGrille(t))
    .sort((a, b) => (a.depart_s ?? Infinity) - (b.depart_s ?? Infinity) || a.numero - b.numero);
  return [...grille, ...autres].map((t) => {
    const morceaux: string[] = [];
    const affretee = t.nature === 'special' || t.acces !== 'public';
    if (t.nature === 'special') morceaux.push('Train spécial');
    if (t.acces === 'prive') morceaux.push('Course privée');
    if (t.acces === 'mixte') morceaux.push('Course mixte');
    const qui = (commanditaire.get(t.numero) ?? '').trim();
    if (affretee && qui !== '') morceaux.push(qui);
    if (t.statut === 'supprime') morceaux.push('Supprimé');
    if (t.sansVoyageurs) morceaux.push('Sans voyageurs');
    const n = niveau.get(t.numero);
    if (n === 'complet') morceaux.push('COMPLET');
    if (n === 'limite') morceaux.push('Dernières places');
    return {
      numero: t.numero,
      train: t.libelle,
      gare: affretee && t.origine ? NOM_GARE_BULLETIN[t.origine] : '',
      automatique: morceaux.join(' — '),
    };
  });
}

// ---------------------------------------------------------------------------
// Changements depuis le dernier export
// ---------------------------------------------------------------------------

/** Photographie de la journée publiée, gardée au moment de l'export. */
export function instantane(trains: readonly TrainBulletin[]): InstantaneTrain[] {
  return trains
    .map((t) => ({ numero: t.numero, libelle: t.libelle, statut: t.statut, rame: t.rame }))
    .sort((a, b) => a.numero - b.numero);
}

/**
 * Ce qui a changé dans la journée publiée depuis le dernier export :
 * « T7 supprimé », « rame du T3 : ANNE → MARIE ». Liste vide = rien.
 * Les rames se comparent sur les MONTÉES (numéro impair) : la descente
 * hérite, la signaler deux fois n'apprendrait rien.
 */
export function changementsDepuisExport(
  avant: readonly InstantaneTrain[],
  apres: readonly InstantaneTrain[],
  machines: readonly Machine[] = [],
): string[] {
  const maintenant = new Map(apres.map((t) => [t.numero, t]));
  const alors = new Map(avant.map((t) => [t.numero, t]));
  const changements: string[] = [];
  for (const a of avant) {
    const n = maintenant.get(a.numero);
    if (!n) {
      changements.push(`${a.libelle} retiré`);
      continue;
    }
    if (a.statut !== 'supprime' && n.statut === 'supprime')
      changements.push(`${n.libelle} supprimé`);
    if (a.statut === 'supprime' && n.statut !== 'supprime')
      changements.push(`${n.libelle} rétabli`);
    if (a.numero % 2 === 1 && nomRame(a.rame, machines) !== nomRame(n.rame, machines)) {
      changements.push(
        `rame du ${n.libelle} : ${nomRame(a.rame, machines) || '—'} → ${nomRame(n.rame, machines) || '—'}`,
      );
    }
  }
  for (const n of apres) if (!alors.has(n.numero)) changements.push(`${n.libelle} ajouté`);
  return changements;
}

// ---------------------------------------------------------------------------
// Dates et nom du fichier
// ---------------------------------------------------------------------------

const MOIS_CAPITALES = [
  'JANVIER',
  'FEVRIER',
  'MARS',
  'AVRIL',
  'MAI',
  'JUIN',
  'JUILLET',
  'AOUT',
  'SEPTEMBRE',
  'OCTOBRE',
  'NOVEMBRE',
  'DECEMBRE',
];

const JOURS_CAPITALES = ['DIMANCHE', 'LUNDI', 'MARDI', 'MERCREDI', 'JEUDI', 'VENDREDI', 'SAMEDI'];

/** « 2026-12-13 » → « 13 DECEMBRE 2026 » (capitales sans accent). */
export function dateEnLettres(date: string): string {
  return `${Number(date.slice(8, 10))} ${MOIS_CAPITALES[Number(date.slice(5, 7)) - 1] ?? ''} ${date.slice(0, 4)}`;
}

/** Titre du bulletin : « DIMANCHE 13 DECEMBRE 2026 ». */
export function titreBulletin(date: string): string {
  const jour = new Date(`${date}T12:00:00Z`).getUTCDay();
  return `${JOURS_CAPITALES[jour] ?? ''} ${dateEnLettres(date)}`;
}

/**
 * Nom du fichier (décision de l'exploitant) :
 * `AAAA-MM-JJ-Initiales-JJ MOIS AAAA.docx` — la première date est le jour de
 * l'EXPORT, la seconde le jour du BULLETIN. Initiales nettoyées des
 * caractères interdits dans un nom de fichier Windows.
 */
export function nomFichierBulletin(
  dateExport: string,
  initiales: string,
  dateBulletin: string,
  version = 1,
): string {
  const propres = initiales.replace(/[\\/:*?"<>|]/g, '').trim() || 'XX';
  // À partir de la version 2, le nom le dit : dans le dossier du SharePoint,
  // une version corrigée ne doit pas écraser celle qu'elle remplace.
  const suffixe = version > 1 ? ` V${Math.trunc(version)}` : '';
  return `${dateExport}-${propres}-${dateEnLettres(dateBulletin)}${suffixe}.docx`;
}

/** Où déposer le Word, rappelé sous le bouton d'export. */
export const DOSSIER_BULLETINS =
  '06-EXPLOITATION/4-SUPERVISION/1-SUPERVISEUR/2-BULLETINS JOURNALIERS/';

// ---------------------------------------------------------------------------
// Assemblage : ce que l'onglet affiche et ce que le Word imprime
// ---------------------------------------------------------------------------

export interface EntreesBulletin {
  date: string;
  /** Grille de la journée publiée ; null hors saison. */
  grille: Grille | null;
  /** Journée PUBLIÉE (lue en base) ; null si elle n'existe pas. */
  jour: Jour | null;
  /** Journée déclarée SANS AUCUN TRAIN (publiée) : B le dit, C, D et F n'ont rien à lister. */
  sansTrain?: boolean;
  /** Journées enregistrées qui suivent (date de fin d'une fermeture). */
  suivants: readonly Jour[];
  affluence: readonly Affluence[];
  machines: readonly Machine[];
  /** Affectations du planning à CETTE date. */
  affectations: readonly AffectationPlanning[];
  /**
   * Affectations de la VEILLE (J-1) : le bulletin de J est préparé et signé
   * la veille, donc le visa attendu est le responsable de J-1 (règle de
   * Thomas, 21/12/2026). Absent = personne d'attendu.
   */
  affectationsVeille?: readonly AffectationPlanning[];
  roulements: readonly Roulement[];
  /** Saisie du jour (vide si jamais touchée). */
  saisie: SaisieBulletin;
  /** Dernier bulletin précédent : consignes et lignes libres reprises. */
  veille: SaisieBulletin | null;
}

export interface LigneEquipageComposee {
  ligne: LigneEquipage;
  libelle: string;
  /** Ce que dit le planning importé. */
  planning: string;
  /** Ce qui s'imprime (surcharge de l'agent, sinon planning). */
  valeur: string;
  /** Une surcharge s'écarte du planning. */
  differe: boolean;
}

export interface LigneFComposee extends LigneF {
  /** Gare CHOISIE par l'agent (id) ; '' = celle de l'affichage, s'il y en a une. */
  gareChoisie: GareId | '';
  note: string;
  texte: string;
}

export interface BulletinCompose {
  service: ServiceBulletin | null;
  equipage: LigneEquipageComposee[];
  /** B généré, et B imprimé (réécriture de l'agent si elle existe). */
  bGenere: string[];
  b: string[];
  c: string[];
  d: LigneD[];
  consignes: Record<EquipeConsigne, Consigne[]>;
  /** Les consignes viennent-elles du dernier bulletin (rien saisi ce jour) ? */
  consignesReprises: boolean;
  f: LigneFComposee[];
  visa: string;
  trains: TrainBulletin[];
}

/** Saisie vierge d'une date. */
export function saisieVide(date: string): SaisieBulletin {
  return {
    date,
    service: null,
    consignes: {},
    notes_trains: {},
    lignes_d: {},
    equipage: {},
    texte_b: null,
    redacteur: null,
    exporte_le: null,
    export_instantane: null,
  };
}

/**
 * Journée sur laquelle le bulletin se calcule : la journée PUBLIÉE, à
 * laquelle on superpose les MACHINES DU JOUR et les RAMES en attente de
 * publication (`enAttente` = la même journée, brouillon de la supervision
 * appliqué). PUR.
 *
 * Seules machines et rames sont reprises : ce sont elles que C et D lisent
 * (demande de l'exploitant du 13/12/2026, « une fois qu'on valide les
 * machines, ça doit mettre à jour C et D »). Une suppression ou un retard
 * en attente, eux, n'atteignent pas le bulletin avant « Publier ».
 * Sans journée en attente — ou sans différence —, la journée publiée est
 * rendue TELLE QUELLE (même objet).
 */
export function jourDuBulletin(publie: Jour | null, enAttente: Jour | null): Jour | null {
  if (!publie || !enAttente || enAttente === publie) return publie;
  const rames = new Map(enAttente.circulations.map((c) => [c.numero, c.rame]));
  const machines = enAttente.machines ?? null;
  const memeListe =
    (publie.machines ?? null) === machines ||
    JSON.stringify(publie.machines ?? null) === JSON.stringify(machines);
  const memesRames = publie.circulations.every(
    (c) => !rames.has(c.numero) || rames.get(c.numero) === c.rame,
  );
  if (memeListe && memesRames) return publie;
  return {
    ...publie,
    machines,
    circulations: publie.circulations.map((c) => {
      const rame = rames.get(c.numero);
      return rame === undefined || rame === c.rame ? c : { ...c, rame };
    }),
  };
}

/** Le bulletin complet d'une date : déduit + saisi. PUR. */
export function composerBulletin(e: EntreesBulletin): BulletinCompose {
  const trains = e.grille && e.jour && !e.sansTrain ? trainsBulletin(e.grille, e.jour) : [];
  const service =
    e.saisie.service ?? serviceProbable(e.grille?.libelle ?? null, e.veille?.service ?? null);

  const planning = rubriqueA(e.affectations);
  const equipage = lignesEquipageDuService(service).map((ligne) => {
    const surcharge = (e.saisie.equipage[ligne] ?? '').trim();
    const valeur = surcharge !== '' ? surcharge : planning[ligne];
    return {
      ligne,
      libelle: LIBELLE_LIGNE_EQUIPAGE[ligne],
      planning: planning[ligne],
      valeur,
      differe: surcharge !== '' && surcharge !== planning[ligne] && ligne !== 'autre',
    };
  });
  const equipageEffectif = Object.fromEntries(equipage.map((l) => [l.ligne, l.valeur])) as Record<
    LigneEquipage,
    string
  >;
  for (const l of LIGNES_EQUIPAGE) equipageEffectif[l] ??= planning[l];

  const bGenere =
    e.grille && e.sansTrain
      ? [e.grille.libelle, 'Aucun train ne circule ce jour.']
      : e.grille && e.jour
        ? texteB(e.grille, e.jour, e.suivants)
        : [];
  const b =
    e.saisie.texte_b !== null && e.saisie.texte_b.trim() !== ''
      ? e.saisie.texte_b
          .split('\n')
          .map((l) => l.trim())
          .filter((l) => l !== '')
      : bGenere;

  const d = rubriqueD({
    service,
    roulements: e.roulements,
    trains,
    equipage: equipageEffectif,
    saisieJour: e.saisie.lignes_d,
    saisieVeille: e.veille?.lignes_d ?? {},
    machines: e.machines,
  });

  // Consignes : celles du jour si l'agent en a saisi, sinon celles du dernier
  // bulletin — qui ne sont plus « nouvelles » le lendemain.
  const saisies = EQUIPES_CONSIGNES.some((q) => (e.saisie.consignes[q] ?? []).length > 0);
  const consignes = Object.fromEntries(
    EQUIPES_CONSIGNES.map((q) => [
      q,
      saisies
        ? [...(e.saisie.consignes[q] ?? [])]
        : (e.veille?.consignes[q] ?? []).map((c) => ({ texte: c.texte, nouvelle: false })),
    ]),
  ) as Record<EquipeConsigne, Consigne[]>;

  const f = lignesF(trains, e.sansTrain ? [] : (e.jour?.circulations ?? []), e.affluence).map(
    (l) => {
      const note = (e.saisie.notes_trains[String(l.numero)] ?? '').trim();
      const gareChoisie = gareChoisieF(e.saisie.notes_trains, l.numero);
      return {
        ...l,
        gare: gareChoisie ? NOM_GARE_BULLETIN[gareChoisie] : l.gare,
        gareChoisie,
        note,
        texte: [l.automatique, note].filter((x) => x !== '').join(' — '),
      };
    },
  );

  return {
    service,
    equipage,
    bGenere,
    b,
    c: machinesAuRoulement(trains, e.machines, e.sansTrain ? null : (e.jour?.machines ?? null)),
    d,
    consignes,
    consignesReprises: !saisies && e.veille !== null,
    f,
    visa: visaResponsable(e.affectationsVeille ?? []) ?? '',
    trains,
  };
}

/** Ce que le Word imprime. « Autre » ne s'imprime que s'il est rempli. */
export function donneesWord(b: BulletinCompose, date: string): DonneesWord {
  return {
    dateTitre: titreBulletin(date),
    equipage: b.equipage
      .filter((l) => l.ligne !== 'autre' || (l.valeur !== '' && l.valeur !== LIGNE_VIDE))
      .map((l) => ({ libelle: l.libelle, valeur: l.valeur })),
    b: b.b,
    c: b.c,
    d: b.d.map((l) => ({ libelle: l.libelle, texte: l.texte })),
    consignes: b.consignes,
    f: b.f.map((l) => ({ train: l.train, gare: l.gare, texte: l.texte })),
    visa: b.visa,
  };
}
