// CHOIX DES MACHINES DU JOUR — le même contrôle dans l'onglet Circulations
// et dans la rubrique C du bulletin (décision de l'exploitant du 13/12/2026).
//
// Ce fichier ne porte que le RENDU (chaîne HTML), les gestes sur la liste et
// la ligne d'information : tout est pur sauf `brancheChoixMachines`, qui pose
// UN écouteur délégué. L'écriture passe par le brouillon de la supervision et
// la barre « Publier » — jamais d'ici. AUCUNE fenêtre bloquante (retouches du
// 13/12/2026) : le choix s'applique au brouillon, l'information s'affiche.
import { enginDe } from '../core/bulletin-engins';
import { appliqueAttribution, attribueMachines } from '../core/machines-du-jour';
import { aLeDroit } from '../core/roles';
import type { Grille, Jour, Machine, Role } from '../core/types';
import type { DataProvider } from '../data/provider';
import { echapper } from './affichage-commun';

/** Ce que le contrôle affiche. */
export interface VueChoixMachines {
  /** Liste EFFECTIVE (brouillon compris) ; null = non choisies. */
  choisies: readonly string[] | null;
  /** Toutes les machines de `params.machines` (seules les rames en service sont proposées). */
  machines: readonly Machine[];
  /** Contrôle inerte (droits, journée passée non enregistrée, hors saison, aperçu). */
  lectureSeule: boolean;
  /** Pourquoi, quand c'est en lecture seule (infobulle). */
  raisonLectureSeule?: string;
  /** Le brouillon change la liste ou les rames de la journée. */
  nonPubliees: boolean;
  /** Alertes du calcul (« T5 : aucune machine revenue au Fayet… »). */
  alertes: readonly string[];
  /** Ce que le brouillon change (`texteMachinesEnAttente`) ; absent = rien. */
  info?: string;
  /** Jour à venir : le choix est en cours d'enregistrement (28/12/2026). */
  enregistrement?: boolean;
  /**
   * Journée pas encore ouverte, que le premier geste ouvrira (bulletin,
   * décision de l'exploitant du 13/12/2026) : mention et bouton « Ouvrir la
   * journée ». Jamais vrai en même temps que `lectureSeule`.
   */
  aOuvrir?: boolean;
}

/** Ce que le contrôle peut faire sur une journée : `raison` = inerte. */
export interface EtatControleMachines {
  raison?: string;
  /** Pas inerte, mais la journée n'existe pas encore : le premier geste l'ouvre. */
  aOuvrir: boolean;
}

/**
 * Le contrôle est-il inerte, et pourquoi ? PUR.
 *
 * Une journée PAS ENCORE OUVERTE n'est plus une raison d'être grisé quand
 * la date est aujourd'hui ou à venir, hors aperçu, pour qui a le droit
 * « circulations » : le premier geste l'ouvrira (`premierGesteMachines`).
 * Les autres cas restent grisés AVEC LEUR RAISON D'AVANT, dans le même
 * ordre : droit, hors saison, journée non ouverte (date passée, ou aperçu),
 * aperçu. La raison d'une date PASSÉE a changé : elle renvoyait à
 * Circulations, qui ne peut pas non plus ouvrir une date passée.
 */
export function etatControleMachines(e: {
  roles: readonly Role[];
  jour: Pick<Jour, 'date' | 'hors_saison' | 'enregistre'>;
  /** Aperçu « voir comme » en cours. */
  apercu: boolean;
  /** « AAAA-MM-JJ », fuseau Europe/Paris. */
  aujourdhui: string;
}): EtatControleMachines {
  if (!aLeDroit(e.roles, 'circulations'))
    return {
      raison: 'Choisir les machines du jour demande le droit « circulations » (supervision).',
      aOuvrir: false,
    };
  if (e.jour.hors_saison === true)
    return { raison: 'Aucun service ne circule à cette date.', aOuvrir: false };
  if (e.jour.enregistre === false) {
    if (e.jour.date < e.aujourdhui)
      return {
        raison: 'Date passée : journée jamais ouverte, consultation seulement.',
        aOuvrir: false,
      };
    if (!e.apercu) return { aOuvrir: true };
  }
  if (e.apercu) return { raison: 'Aperçu « voir comme » : lecture seule.', aOuvrir: false };
  return { aOuvrir: false };
}

/**
 * La journée THÉORIQUE (pas encore ouverte) telle qu'elle naîtra : avec les
 * machines qu'elle reprendra de la veille et les rames que
 * `machines-du-jour` en déduit (« ce qu'on voit est ce qu'on obtient »,
 * décision de l'exploitant du 13/12/2026). PUR : rien n'est écrit, la
 * journée reste `enregistre: false`, donc le premier geste l'ouvrira.
 */
export function jourAvecMachinesReprises(grille: Grille, jour: Jour, machines: string[]): Jour {
  const avec = { ...jour, machines: [...machines] };
  return appliqueAttribution(avec, attribueMachines(grille, avec, machines));
}

/**
 * Le PREMIER geste sur une journée pas encore ouverte : l'ouvrir par le
 * chemin de l'onglet Circulations (`getJour` avec `creerSiAbsent` — mêmes
 * garde-fous : date ≥ aujourd'hui, droit d'écriture, contrôlés par le
 * fournisseur ET par la base), puis appliquer le geste AU BROUILLON sur la
 * journée créée, qui a repris les machines de la veille (#92). `'ouvre'`
 * (bouton « Ouvrir la journée ») ouvre sans rien mettre au brouillon.
 *
 * N'appeler QUE sur un geste volontaire : regarder une date ne doit jamais
 * l'ouvrir (défaut du 08/09/2026, « une alerte détruite en la regardant »).
 * Ne lève jamais : un échec (droits, réseau) revient en `erreur`, pour la
 * ligne d'information — pas de fenêtre.
 */
export async function premierGesteMachines(
  provider: Pick<DataProvider, 'getJour'>,
  date: string,
  geste: GesteMachines | 'recalcule' | 'ouvre',
  applique: (base: Jour, g: GesteMachines | 'recalcule') => void,
): Promise<{ jour?: Jour; erreur?: string }> {
  let jour: Jour;
  try {
    jour = await provider.getJour(date, { creerSiAbsent: true, avecCommanditaire: true });
  } catch (erreur) {
    return {
      erreur: `La journée n’a pas pu être ouverte : ${
        erreur instanceof Error ? erreur.message : String(erreur)
      }. Rien n’a été choisi.`,
    };
  }
  if (jour.enregistre === false || jour.hors_saison === true) {
    return {
      erreur:
        'La journée n’a pas pu être ouverte (droit d’écriture ou date passée). Rien n’a été choisi.',
    };
  }
  if (geste !== 'ouvre') applique(jour, geste);
  return { jour };
}

/**
 * Proposée au roulement ? Les rames seulement : MARIE57 et les autres engins
 * n'y vont jamais, même déclarés dans les machines (demande de l'exploitant du
 * 28/12/2026).
 */
export const vaAuRoulement = (m: Machine): boolean => m.en_service && enginDe(m.nom) === null;

/** Gestes possibles sur la liste. */
export type GesteMachines =
  | { type: 'ajoute' }
  | { type: 'retire'; rang: number }
  | { type: 'change'; rang: number; nom: string };

/**
 * Liste après un geste. `null` = plus aucune machine (retour à « non
 * choisies »). Un geste impossible (plus de machine libre, rang hors liste)
 * rend la liste inchangée.
 */
export function listeApresGeste(
  choisies: readonly string[] | null,
  machines: readonly Machine[],
  geste: GesteMachines,
): string[] | null {
  const liste = [...(choisies ?? [])];
  switch (geste.type) {
    case 'ajoute': {
      const libre = machines.find((m) => vaAuRoulement(m) && !liste.includes(m.nom));
      if (libre) liste.push(libre.nom);
      break;
    }
    case 'retire':
      if (geste.rang >= 0 && geste.rang < liste.length) liste.splice(geste.rang, 1);
      break;
    case 'change': {
      if (geste.rang < 0 || geste.rang >= liste.length) break;
      // Machine déjà choisie à un autre rang : les deux ÉCHANGENT leur place,
      // plutôt qu'un doublon que la règle ne saurait pas lire.
      const ailleurs = liste.indexOf(geste.nom);
      const ancienne = liste[geste.rang];
      if (ailleurs >= 0 && ancienne !== undefined) liste[ailleurs] = ancienne;
      liste[geste.rang] = geste.nom;
      break;
    }
  }
  return liste.length > 0 ? liste : null;
}

/** Deux listes identiques (ordre compris) ? null et [] se valent. */
export function memesMachines(
  a: readonly string[] | null | undefined,
  b: readonly string[] | null | undefined,
): boolean {
  const x = a ?? [];
  const y = b ?? [];
  return x.length === y.length && x.every((nom, i) => nom === y[i]);
}

/** « JEANNE », « à attribuer » pour une rame vide. */
function nomAffiche(rame: string): string {
  return rame.trim() === '' ? 'à attribuer' : rame.toLocaleUpperCase('fr');
}

/**
 * Rames que le brouillon change par rapport à la journée PUBLIÉE (`base`).
 * Une descente qui suit sa montée n'est pas comptée une seconde fois : la
 * rotation est un seul train pour l'agent. PUR.
 */
export function changementsEnAttente(
  base: Jour,
  effectif: Jour,
): { numero: number; avant: string; apres: string }[] {
  const apres = new Map(effectif.circulations.map((c) => [c.numero, c.rame]));
  const montees = new Set(
    base.circulations.filter((c) => c.sens === 'montee').map((c) => c.numero),
  );
  const liste: { numero: number; avant: string; apres: string }[] = [];
  for (const c of base.circulations) {
    if (c.sens === 'descente' && montees.has(c.numero - 1)) continue;
    const r = apres.get(c.numero);
    if (r !== undefined && r !== c.rame) liste.push({ numero: c.numero, avant: c.rame, apres: r });
  }
  return liste.sort((a, b) => a.numero - b.numero);
}

/**
 * La ligne d'information qui REMPLACE la fenêtre de confirmation (demande de
 * l'exploitant du 13/12/2026 : « des fenêtres qui s'affichent, je ne les
 * veux pas »). Elle dit ce que la publication changera — chaque rame,
 * « T3 : MARIE → ANNE » — et que rien n'est encore aux écrans. Elle
 * s'affiche sous le contrôle, sans rien demander. PUR.
 */
export function texteMachinesEnAttente(e: {
  apres: readonly string[] | null;
  changements: readonly { numero: number; avant: string; apres: string }[];
}): string {
  const fin = 'Non publié : les écrans montrent encore l’ancien choix.';
  if (e.apres === null || e.apres.length === 0) {
    return `Machines du jour retirées, les rames restent telles quelles. ${fin}`;
  }
  const rames =
    e.changements.length === 0
      ? 'Aucune rame ne change.'
      : `${e.changements.length} rame(s) changent : ${e.changements
          .map((c) => `T${c.numero} ${nomAffiche(c.avant)} → ${nomAffiche(c.apres)}`)
          .join(', ')}.`;
  return `${rames} ${fin}`;
}

/** Le contrôle, en HTML. `prefixe` distingue les deux emplacements. */
export function htmlChoixMachines(v: VueChoixMachines, prefixe: string): string {
  const choisies = v.choisies ?? [];
  const inerte = v.lectureSeule ? ' disabled' : '';
  const titre =
    v.lectureSeule && v.raisonLectureSeule ? ` title="${echapper(v.raisonLectureSeule)}"` : '';
  const rangs = choisies
    .map((nom, rang) => {
      const proposees = v.machines.filter((m) => vaAuRoulement(m) || m.nom === nom);
      const inconnue = proposees.some((m) => m.nom === nom)
        ? ''
        : `<option selected>${echapper(nom)}</option>`;
      const options = proposees
        .map(
          (m) =>
            `<option value="${echapper(m.nom)}"${m.nom === nom ? ' selected' : ''}>${echapper(
              m.nom.toLocaleUpperCase('fr'),
            )}</option>`,
        )
        .join('');
      return `<span class="cm-rang"><span class="cm-numero">${rang + 1}&nbsp;:</span><select id="${prefixe}-rang-${rang}" data-cm="change" data-rang="${rang}" aria-label="Machine ${rang + 1}"${inerte}${titre}>${inconnue}${options}</select><button class="leger cm-retire" data-cm="retire" data-rang="${rang}" aria-label="Retirer la machine ${rang + 1}"${inerte}${titre}>×</button></span>`;
    })
    .join('');
  const libres = v.machines.filter((m) => vaAuRoulement(m) && !choisies.includes(m.nom)).length;
  const etat =
    v.choisies === null || v.choisies.length === 0
      ? '<span class="cm-etat cm-non-choisies">Machines du jour non choisies</span>'
      : '';
  const nonPubliees = v.nonPubliees
    ? '<span class="cm-etat cm-non-publiees">machines modifiées, non publiées</span>'
    : '';
  const alertes =
    v.alertes.length > 0
      ? `<div class="cm-alertes">${v.alertes.map((a) => `<div>⚠ ${echapper(a)}</div>`).join('')}</div>`
      : '';
  const info = v.info ? `<div class="cm-info" role="status">${echapper(v.info)}</div>` : '';
  // Avec une liste déjà affichée, ce sont les machines reprises de la veille :
  // la journée naîtra avec elles, le premier geste s'applique à elles.
  const aOuvrir =
    v.aOuvrir && !v.lectureSeule
      ? `<button class="leger" id="${prefixe}-ouvre" data-cm="ouvre">Ouvrir la journée</button>
  <span class="cm-a-ouvrir">${
    choisies.length > 0
      ? 'reprises de la veille — votre premier geste ouvre la journée'
      : 'journée pas encore ouverte : votre premier choix l’ouvrira'
  }</span>`
      : '';
  return `<div class="choix-machines" id="${prefixe}">
  <b class="cm-titre">Machines du jour</b>
  ${rangs}
  <button class="leger" id="${prefixe}-ajoute" data-cm="ajoute"${
    v.lectureSeule || libres === 0 ? ' disabled' : ''
  }${titre}>+ machine</button>
  <button class="leger" id="${prefixe}-recalcule" data-cm="recalcule"${
    v.lectureSeule || choisies.length === 0 ? ' disabled' : ''
  }${titre}>Recalculer les rames</button>
  ${aOuvrir}${etat}${nonPubliees}
  ${alertes}${info}
</div>`;
}

/**
 * UN écouteur délégué sur `racine` (le contrôle est re-rendu souvent : des
 * écouteurs posés sur ses éléments seraient perdus à chaque rendu).
 * `racine.dataset.cmBranche` évite de brancher deux fois.
 */
export function brancheChoixMachines(
  racine: HTMLElement,
  actions: {
    geste: (g: GesteMachines) => void;
    recalcule: () => void;
    /** « Ouvrir la journée » ; absent = le bouton n'est jamais rendu. */
    ouvre?: () => void;
  },
): void {
  if (racine.dataset.cmBranche === '1') return;
  racine.dataset.cmBranche = '1';
  racine.addEventListener('click', (ev) => {
    const cible = (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-cm]');
    if (!cible || (cible as HTMLButtonElement).disabled) return;
    if (cible.dataset.cm === 'ajoute') actions.geste({ type: 'ajoute' });
    else if (cible.dataset.cm === 'retire')
      actions.geste({ type: 'retire', rang: Number(cible.dataset.rang) });
    else if (cible.dataset.cm === 'recalcule') actions.recalcule();
    else if (cible.dataset.cm === 'ouvre') actions.ouvre?.();
  });
  racine.addEventListener('change', (ev) => {
    const cible = ev.target as HTMLSelectElement | null;
    if (!cible || cible.dataset.cm !== 'change') return;
    actions.geste({ type: 'change', rang: Number(cible.dataset.rang), nom: cible.value });
  });
}
