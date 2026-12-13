// BULLETIN × BROUILLON DES MACHINES DU JOUR (retouches du 13/12/2026).
//
// Demande de l'exploitant : « une fois qu'on valide les machines, ça doit
// mettre aussi à jour les machines au roulement, et les affectations du jour
// (Préparer Marie etc.) ». Les rubriques C et D se calculent donc sur la
// journée PUBLIÉE + machines et rames EN ATTENTE, tout de suite après le
// choix, sans attendre « Publier ». Tests écrits AVANT l'implémentation.
//
// Le brouillon est construit comme la supervision le construit
// (`proposeMachines`) : liste mise en attente, rames recalculées posées dans
// le brouillon des circulations, puis `appliqueBrouillonJour`.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  composerBulletin,
  jourDuBulletin,
  ROULEMENTS_INITIAUX,
  saisieVide,
} from '../core/bulletin';
import { generationJour } from '../core/horaires';
import { parseFeuille } from '../core/import-grille';
import { lireClasseur } from '../core/lecture-xlsx';
import {
  appliqueAttribution,
  attribueMachines,
  changementsDeRames,
} from '../core/machines-du-jour';
import type { Grille, Jour, LigneEquipage, SaisieBulletin } from '../core/types';
import { LIGNES_EQUIPAGE } from '../core/types';
import {
  appliqueBrouillonJour,
  stageCirculation,
  type BrouillonCirculations,
  type BrouillonMachines,
} from './brouillon';

function grilleHiver(): Grille {
  const fichier = fileURLToPath(
    new URL('../core/__fixtures__/2026-2027-hiver-service-unique.xlsx', import.meta.url),
  );
  const f = lireClasseur(new Uint8Array(readFileSync(fichier))).find((x) => x.nom === 'Hiver');
  const r = parseFeuille(f!);
  return { ...r.grille!, libelle: 'Graphique hiver 2026-2027', periodes: r.periodesProposees };
}

const GRILLE = grilleHiver();
const SAMEDI = '2026-12-12';
const MACHINES = [
  { nom: 'Marie', couleur: '#2E74B5', en_service: true },
  { nom: 'Anne', couleur: '#7FA51E', en_service: true },
  { nom: 'Jeanne', couleur: '#C2447A', en_service: true },
  { nom: 'Marguerite', couleur: '#FFFFFF', cercle: '#E52A23', en_service: true },
];

/** Journée PUBLIÉE avec ses machines et ses rames recalculées. */
function publiee(machines: string[]): Jour {
  const j = { ...generationJour(GRILLE, SAMEDI), enregistre: true, machines };
  return appliqueAttribution(j, attribueMachines(GRILLE, j, machines));
}

/** Ce que fait la supervision au choix des machines, sans fenêtre. */
function choisit(base: Jour, apres: string[]): Jour {
  const circ: BrouillonCirculations = new Map();
  const machines: BrouillonMachines = new Map([[base.date, apres]]);
  const attribution = attribueMachines(GRILLE, base, apres);
  for (const ch of changementsDeRames(base, attribution)) {
    const c = base.circulations.find((x) => x.numero === ch.numero);
    if (c) stageCirculation(circ, { ...c, rame: ch.apres });
  }
  return appliqueBrouillonJour(base, circ, new Map(), undefined, undefined, machines);
}

const EQUIPAGE = Object.fromEntries(LIGNES_EQUIPAGE.map((l) => [l, 'AGENT'])) as Record<
  LigneEquipage,
  string
>;

function saisieHiver(): SaisieBulletin {
  return { ...saisieVide(SAMEDI), service: 'hiver', equipage: { ...EQUIPAGE } };
}

function compose(jour: Jour | null) {
  return composerBulletin({
    date: SAMEDI,
    grille: GRILLE,
    jour,
    suivants: [],
    affluence: [],
    machines: MACHINES,
    affectations: [],
    roulements: ROULEMENTS_INITIAUX,
    saisie: saisieHiver(),
    veille: null,
  });
}

function ligneD(b: ReturnType<typeof compose>, libelle: string): string {
  return b.d.find((l) => l.libelle === libelle)?.texte ?? '(absente)';
}

describe('Bulletin : C et D suivent le choix des machines dès qu’il est fait', () => {
  const base = publiee(['Jeanne', 'Anne']);

  it('référence : la journée publiée [Jeanne, Anne]', () => {
    const b = compose(jourDuBulletin(base, null));
    expect(b.c).toEqual(['1 : JEANNE', '2 : ANNE']);
    expect(ligneD(b, 'R1-CB1')).toBe('Préparer JEANNE pour départ sur T1 à 9h.');
  });

  it('choisir [Anne, Jeanne] : C et D calculées sur le brouillon, tout de suite', () => {
    const enAttente = choisit(base, ['Anne', 'Jeanne']);
    const b = compose(jourDuBulletin(base, enAttente));
    expect(b.c).toEqual(['1 : ANNE', '2 : JEANNE']);
    expect(ligneD(b, 'OL')).toContain('Ouverture de ligne avec JEANNE');
    expect(ligneD(b, 'R1-CB1')).toBe('Préparer ANNE pour départ sur T1 à 9h.');
  });

  it('seules machines et rames sont reprises du brouillon : le reste reste PUBLIÉ', () => {
    const choisi = choisit(base, ['Anne', 'Jeanne']);
    // Une suppression en attente sur le T5 : elle n'atteint pas le bulletin.
    const enAttente: Jour = {
      ...choisi,
      circulations: choisi.circulations.map((c) =>
        c.numero === 5 ? { ...c, statut: 'supprime' as const } : c,
      ),
    };
    const j = jourDuBulletin(base, enAttente);
    expect(base.circulations.find((c) => c.numero === 5)?.statut).toBe('ok');
    expect(j?.circulations.find((c) => c.numero === 5)?.statut).toBe('ok');
    expect(j?.circulations.find((c) => c.numero === 1)?.rame).toBe('Anne');
    expect(j?.machines).toEqual(['Anne', 'Jeanne']);
    expect(base.machines).toEqual(['Jeanne', 'Anne']); // pas de mutation
  });

  it('retirer les machines en attente : C revient à la lecture des rames', () => {
    const enAttente = appliqueBrouillonJour(
      base,
      new Map(),
      new Map(),
      undefined,
      undefined,
      new Map([[SAMEDI, null]]),
    );
    const j = jourDuBulletin(base, enAttente);
    expect(j?.machines ?? null).toBeNull();
  });
});

describe('Sans brouillon, rien ne change', () => {
  const base = publiee(['Jeanne', 'Anne']);

  it('aucune journée en attente : la journée publiée telle quelle', () => {
    expect(jourDuBulletin(base, null)).toBe(base);
    expect(jourDuBulletin(null, null)).toBeNull();
  });

  it('brouillon vide (journée effective = publiée) : bulletin identique', () => {
    const enAttente = appliqueBrouillonJour(base, new Map(), new Map());
    expect(compose(jourDuBulletin(base, enAttente))).toEqual(compose(base));
  });
});
