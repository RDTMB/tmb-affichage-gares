// MACHINES DU JOUR — attribution des rames par la règle « première revenue
// au Fayet » (décision de l'exploitant du 13/12/2026, docs/01 §2.14) —
// module PUR.
//
// POURQUOI. La génération d'une journée donnait les rames à tour de rôle
// parmi les quatre rames (`RAMES_DEFAUT`), par position dans la grille. Le
// graphique d'hiver n'en fait rouler que deux, et la rame d'une montée ne
// dépend pas de sa position : elle dépend de la machine physiquement revenue
// au Fayet à l'heure du départ.
//
// OÙ CE MODULE EST CHARGÉ. Par la supervision (import statique) et, à la
// CRÉATION d'une journée, par les fournisseurs de données en import
// DYNAMIQUE : les écrans de gare ne créent jamais de journée, ce code ne
// doit pas entrer dans leurs bundles (mesuré à chaque lot).
import { trainsDuJour } from './horaires';
import type { GareId, Grille, Jour, TrainJour } from './types';

/** « au Fayet », « à Saint-Gervais » : où la machine doit être revenue. */
const NOM_GARE_ALERTE: Record<GareId, string> = {
  'le-fayet': 'au Fayet',
  'saint-gervais': 'à Saint-Gervais',
  motivon: 'à Motivon',
  'col-de-voza': 'au Col de Voza',
  bellevue: 'à Bellevue',
  'mont-lachat': 'au Mont Lachat',
  'nid-daigle': 'au Nid d’Aigle',
};

/** « 11h00 » — heures et minutes, toujours sur deux chiffres après le « h ». */
function heureAlerte(secondes: number): string {
  const minutes = Math.floor(secondes / 60);
  return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}`;
}

export interface AttributionMachines {
  /**
   * Rame de chaque train RÉÉCRIT : montées, descentes appariées, descentes
   * sans montée assurées par l'ouverture de ligne. `''` = « à attribuer »
   * (aucune machine disponible). Un numéro ABSENT n'est pas touché : train
   * supprimé, facultatif non activé, descente sans montée partie après la
   * première montée (à attribuer à la main, voir les alertes).
   */
  rames: Map<number, string>;
  /**
   * Heure (secondes) à laquelle la machine de la rotation redevient
   * disponible, par numéro de MONTÉE (ou de descente sans montée). Exposée
   * pour les tests et pour dire « pourquoi » dans l'interface.
   */
  retours: Map<number, number>;
  /** Phrases destinées à l'exploitation, dans l'ordre des départs. */
  alertes: string[];
}

/** Départ du premier passage (secondes), null si inconnu. */
function depart(t: TrainJour): number | null {
  const p = t.passages[0];
  return p ? (p.depart_s ?? p.arrivee_s) : null;
}

/** Arrivée au dernier passage (secondes), null si inconnue. */
function arrivee(t: TrainJour): number | null {
  const p = t.passages[t.passages.length - 1];
  return p ? (p.arrivee_s ?? p.depart_s) : null;
}

/**
 * Trains qui ROULENT ce jour, aux heures THÉORIQUES après section et terminus
 * (`trainsDuJour()` applique déjà `tronqueTrain()` et la colonne Terminus) :
 * facultatifs activés seulement, courses à vide COMPRISES (elles roulent —
 * `trainsDuJour()` les retire pour les écrans, on neutralise donc
 * l'indicateur sur une copie), renforts et spéciaux avec leurs passages.
 * Les supprimés sont retirés par l'appelant ; les retards sont ignorés.
 */
function trainsQuiRoulent(grille: Grille, jour: Jour): TrainJour[] {
  const copie: Jour = {
    ...jour,
    circulations: jour.circulations.map((c) => ({ ...c, sans_voyageurs: false })),
  };
  return trainsDuJour(grille, copie);
}

/**
 * Attribution des machines du jour aux trains de la journée.
 *
 * RÈGLE « PREMIÈRE REVENUE AU FAYET » :
 *  - les montées sont parcourues dans l'ordre de leur heure de départ ;
 *  - une machine est DISPONIBLE pour une montée si elle n'a encore rien
 *    fait, ou si sa dernière descente arrive au Fayet à l'heure de départ de
 *    la montée OU AVANT (aucune marge de retournement) ;
 *  - parmi les disponibles : d'abord celles qui n'ont encore rien fait, dans
 *    l'ordre de la liste, puis celle revenue le plus tôt ;
 *  - la descente appariée (numéro + 1) hérite de la rame de sa montée.
 *
 * DESCENTE SANS MONTÉE (TRAIN 20 d'hiver, au départ du Col de Voza) : c'est
 * l'ouverture de ligne qui l'assure. Celles qui partent AVANT la première
 * montée reçoivent les machines depuis la FIN de la liste (la dernière, puis
 * l'avant-dernière…) ; la machine redevient disponible à son arrivée au
 * Fayet. Une descente sans montée partie après la première montée n'est pas
 * réécrite : rien ne dit quelle machine est en haut (alerte).
 *
 * MACHINE MANQUANTE : rame `''` et alerte « T5 : aucune machine revenue au
 * Fayet à 11h00, il en faut une de plus ».
 */
export function attribueMachines(
  grille: Grille,
  jour: Jour,
  machines: readonly string[],
): AttributionMachines {
  const rames = new Map<number, string>();
  const retours = new Map<number, number>();
  const alertes: string[] = [];

  const tous = trainsQuiRoulent(grille, jour);
  const parNumero = new Map(tous.map((t) => [t.numero, t]));
  const roulent = tous.filter((t) => t.statut !== 'supprime');
  const circulationExiste = (numero: number, sens: 'montee' | 'descente'): boolean =>
    jour.circulations.some((c) => c.numero === numero && c.sens === sens);

  // Montées dans l'ordre des départs (numéro en second, pour un ordre stable).
  const montees = roulent
    .filter((t) => t.sens === 'montee' && depart(t) !== null)
    .sort((a, b) => (depart(a) ?? 0) - (depart(b) ?? 0) || a.numero - b.numero);
  const premiereMontee = montees[0] ? (depart(montees[0]) ?? Infinity) : Infinity;

  // Descentes SANS montée : aucune circulation montée au numéro − 1 (grille
  // comme hors grille). Une descente dont la montée existe mais est
  // supprimée n'en est PAS une : sa rame s'affiche par héritage de la montée.
  const sansMontee = roulent
    .filter(
      (t) =>
        t.sens === 'descente' && !circulationExiste(t.numero - 1, 'montee') && depart(t) !== null,
    )
    .sort((a, b) => (depart(a) ?? 0) - (depart(b) ?? 0) || a.numero - b.numero);

  /** Machine → heure de retour au Fayet ; absente = n'a encore rien fait. */
  const retourMachine = new Map<string, number>();

  // 1. Descentes sans montée AVANT la première montée : machines depuis la fin.
  let rangDepuisLaFin = machines.length - 1;
  for (const d of sansMontee) {
    const dep = depart(d) ?? Infinity;
    if (dep >= premiereMontee) {
      alertes.push(
        `${libelle(d)} : descente sans montée partie après la première montée, machine à choisir à la main`,
      );
      continue;
    }
    const machine = rangDepuisLaFin >= 0 ? machines[rangDepuisLaFin] : undefined;
    rangDepuisLaFin -= 1;
    if (machine === undefined) {
      rames.set(d.numero, '');
      alertes.push(
        `${libelle(d)} : aucune machine pour l’ouverture de ligne, il en faut une de plus`,
      );
      continue;
    }
    rames.set(d.numero, machine);
    const ret = arrivee(d) ?? Infinity;
    retours.set(d.numero, ret);
    retourMachine.set(machine, ret);
  }

  // Descentes dont la montée est supprimée mais qui roulent quand même :
  // aucune règle ne dit quelle machine les assure.
  for (const t of roulent) {
    if (t.sens !== 'descente') continue;
    const montee = parNumero.get(t.numero - 1);
    if (montee?.sens === 'montee' && montee.statut === 'supprime') {
      alertes.push(
        `${libelle(t)} : circule alors que sa montée ${libelle(montee)} est supprimée, rame à vérifier`,
      );
    }
  }

  // 2. Montées dans l'ordre des départs.
  for (const m of montees) {
    const dep = depart(m) ?? 0;
    const jamaisParties = machines.filter((x) => !retourMachine.has(x));
    const revenues = machines
      .filter((x) => retourMachine.has(x) && (retourMachine.get(x) ?? Infinity) <= dep)
      .sort((a, b) => (retourMachine.get(a) ?? 0) - (retourMachine.get(b) ?? 0));
    const choisie = jamaisParties[0] ?? revenues[0];

    const descente = parNumero.get(m.numero + 1);
    const descenteRoule = descente?.sens === 'descente' && descente.statut !== 'supprime';

    if (choisie === undefined) {
      rames.set(m.numero, '');
      if (descente?.sens === 'descente') rames.set(descente.numero, '');
      alertes.push(
        `${libelle(m)} : aucune machine revenue ${aLaGare(m)} à ${heureAlerte(dep)}, il en faut une de plus`,
      );
      continue;
    }
    rames.set(m.numero, choisie);
    if (descente?.sens === 'descente') rames.set(descente.numero, choisie);
    // Sans descente qui roule, la machine reste en haut pour la journée.
    const ret = descenteRoule ? (arrivee(descente) ?? Infinity) : Infinity;
    retours.set(m.numero, ret);
    retourMachine.set(choisie, ret);
  }

  return { rames, retours, alertes };
}

/** « T5 », « SUP 101 » — libellé court pour les alertes. */
function libelle(t: Pick<TrainJour, 'numero' | 'nature'>): string {
  return t.nature === 'grille' ? `T${t.numero}` : `TRAIN ${t.numero}`;
}

/** « au Fayet », « à Saint-Gervais » : gare de départ réelle de la montée. */
function aLaGare(t: TrainJour): string {
  const gare = t.passages[0]?.gare ?? 'le-fayet';
  return NOM_GARE_ALERTE[gare];
}

/**
 * Journée avec les rames de l'attribution posées sur ses circulations — sans
 * muter l'entrée. Un numéro absent de l'attribution garde sa rame.
 */
export function appliqueAttribution(jour: Jour, attribution: AttributionMachines): Jour {
  return {
    ...jour,
    circulations: jour.circulations.map((c) =>
      attribution.rames.has(c.numero) ? { ...c, rame: attribution.rames.get(c.numero) ?? '' } : c,
    ),
  };
}

/**
 * Machines reprises à la CRÉATION d'une journée : celles de la DERNIÈRE
 * journée ANTÉRIEURE qui en a (une journée sans choix ne coupe pas la
 * chaîne). null = aucune : la génération garde le tour de rôle d'avant, et la
 * supervision affiche « Machines du jour non choisies ».
 */
export function machinesReprises(
  date: string,
  lignes: readonly { date: string; machines?: readonly string[] | null }[],
): string[] | null {
  let meilleure: { date: string; machines: readonly string[] } | null = null;
  for (const l of lignes) {
    if (l.date >= date || !l.machines || l.machines.length === 0) continue;
    if (meilleure === null || l.date > meilleure.date)
      meilleure = { date: l.date, machines: l.machines };
  }
  return meilleure ? [...meilleure.machines] : null;
}

/**
 * Changements de rame qu'un recalcul apporterait, pour la confirmation :
 * « T3 : MARIE → ANNE ». Montées et descentes sans montée seulement — la
 * descente appariée suit sa montée, la lister doublerait tout.
 */
export function changementsDeRames(
  jour: Jour,
  attribution: AttributionMachines,
): { numero: number; avant: string; apres: string }[] {
  const liste: { numero: number; avant: string; apres: string }[] = [];
  const montees = new Set(
    jour.circulations.filter((c) => c.sens === 'montee').map((c) => c.numero),
  );
  for (const c of jour.circulations) {
    if (!attribution.rames.has(c.numero)) continue;
    if (c.sens === 'descente' && montees.has(c.numero - 1)) continue;
    const apres = attribution.rames.get(c.numero) ?? '';
    if (apres !== c.rame) liste.push({ numero: c.numero, avant: c.rame, apres });
  }
  return liste.sort((a, b) => a.numero - b.numero);
}
