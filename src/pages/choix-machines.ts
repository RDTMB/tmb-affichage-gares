// CHOIX DES MACHINES DU JOUR — le même contrôle dans l'onglet Circulations
// et dans la rubrique C du bulletin (décision de l'exploitant du 13/12/2026).
//
// Ce fichier ne porte que le RENDU (chaîne HTML), les gestes sur la liste et
// le texte de la confirmation : tout est pur sauf `brancheChoixMachines`,
// qui pose UN écouteur délégué. L'écriture passe par le brouillon de la
// supervision et la barre « Publier » — jamais d'ici.
import type { Machine } from '../core/types';
import { echapper } from './affichage-commun';

/** Ce que le contrôle affiche. */
export interface VueChoixMachines {
  /** Liste EFFECTIVE (brouillon compris) ; null = non choisies. */
  choisies: readonly string[] | null;
  /** Toutes les machines de `params.machines` (seules celles en service sont proposées). */
  machines: readonly Machine[];
  /** Contrôle inerte (droits, journée non enregistrée, hors saison). */
  lectureSeule: boolean;
  /** Pourquoi, quand c'est en lecture seule (infobulle). */
  raisonLectureSeule?: string;
  /** Le brouillon change la liste ou les rames de la journée. */
  nonPubliees: boolean;
  /** Alertes du calcul (« T5 : aucune machine revenue au Fayet… »). */
  alertes: readonly string[];
}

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
      const libre = machines.find((m) => m.en_service && !liste.includes(m.nom));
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
 * Texte de la confirmation : ce que devient la liste, CHAQUE rame qui
 * change (« T3 : MARIE → ANNE »), les alertes, et l'avertissement que les
 * retouches manuelles sont réécrites. Rien n'est publié : on le dit aussi.
 */
export function texteConfirmationMachines(e: {
  avant: readonly string[] | null;
  apres: readonly string[];
  changements: readonly { numero: number; avant: string; apres: string }[];
  alertes: readonly string[];
  recalcul: boolean;
}): string {
  const lignes: string[] = [];
  const liste = e.apres.map((nom, i) => `${i + 1} : ${nom.toLocaleUpperCase('fr')}`).join(', ');
  lignes.push(
    e.recalcul
      ? `Recalculer les rames avec les machines du jour (${liste}) ?`
      : `Machines du jour : ${liste}${
          e.avant && e.avant.length > 0
            ? ` (au lieu de ${e.avant.map((n) => n.toLocaleUpperCase('fr')).join(', ')})`
            : ''
        }.`,
  );
  lignes.push('');
  if (e.changements.length === 0) {
    lignes.push('Aucune rame ne change.');
  } else {
    lignes.push(`${e.changements.length} rame(s) changent :`);
    for (const c of e.changements) {
      lignes.push(`T${c.numero} : ${nomAffiche(c.avant)} → ${nomAffiche(c.apres)}`);
    }
  }
  if (e.alertes.length > 0) {
    lignes.push('');
    lignes.push('⚠ À traiter :');
    for (const a of e.alertes) lignes.push(a);
  }
  lignes.push('');
  lignes.push(
    'Toutes les rames de la journée sont recalculées : une rame retouchée à la main est réécrite.',
  );
  lignes.push('Rien n’atteint les écrans avant « Publier ».');
  return lignes.join('\n');
}

/** Le contrôle, en HTML. `prefixe` distingue les deux emplacements. */
export function htmlChoixMachines(v: VueChoixMachines, prefixe: string): string {
  const choisies = v.choisies ?? [];
  const inerte = v.lectureSeule ? ' disabled' : '';
  const titre =
    v.lectureSeule && v.raisonLectureSeule ? ` title="${echapper(v.raisonLectureSeule)}"` : '';
  const rangs = choisies
    .map((nom, rang) => {
      const proposees = v.machines.filter((m) => m.en_service || m.nom === nom);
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
  const libres = v.machines.filter((m) => m.en_service && !choisies.includes(m.nom)).length;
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
  return `<div class="choix-machines" id="${prefixe}">
  <b class="cm-titre">Machines du jour</b>
  ${rangs}
  <button class="leger" id="${prefixe}-ajoute" data-cm="ajoute"${
    v.lectureSeule || libres === 0 ? ' disabled' : ''
  }${titre}>+ machine</button>
  <button class="leger" id="${prefixe}-recalcule" data-cm="recalcule"${
    v.lectureSeule || choisies.length === 0 ? ' disabled' : ''
  }${titre}>Recalculer les rames</button>
  ${etat}${nonPubliees}
  ${alertes}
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
  });
  racine.addEventListener('change', (ev) => {
    const cible = ev.target as HTMLSelectElement | null;
    if (!cible || cible.dataset.cm !== 'change') return;
    actions.geste({ type: 'change', rang: Number(cible.dataset.rang), nom: cible.value });
  });
}
