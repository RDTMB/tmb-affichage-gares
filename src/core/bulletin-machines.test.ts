// BULLETIN × MACHINES DU JOUR — tests écrits AVANT l'implémentation, vus en
// échec. Référence : bulletin réel du samedi 12/12/2026.
//   C — « 1 : JEANNE », « 2 : ANNE »
//   D — OL « Ouverture de ligne avec ANNE et retour T20 à 8h30 au Col de
//       Voza. » ; R1-CB1 « Préparer JEANNE pour départ sur T1 à 9h. » ;
//       R2-CB2 « Préparer ANNE pour départ sur T3 à 10h. » ; R3-CB3
//       « Départ sur T5 à 11h avec JEANNE. »
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  cleGareF,
  composerBulletin,
  gareChoisieF,
  ROULEMENTS_INITIAUX,
  rubriqueD,
  saisieVide,
  trainsBulletin,
} from './bulletin';
import { generationJour } from './horaires';
import { parseFeuille } from './import-grille';
import { lireClasseur } from './lecture-xlsx';
import { appliqueAttribution, attribueMachines } from './machines-du-jour';
import { PARAMS_DEFAUT } from './params';
import type { Grille, Jour, LigneEquipage } from './types';
import { LIGNES_EQUIPAGE } from './types';

function grilleHiver(): Grille {
  const fichier = fileURLToPath(
    new URL('./__fixtures__/2026-2027-hiver-service-unique.xlsx', import.meta.url),
  );
  const f = lireClasseur(new Uint8Array(readFileSync(fichier))).find((x) => x.nom === 'Hiver');
  const r = parseFeuille(f!);
  return { ...r.grille!, libelle: 'Graphique hiver 2026-2027', periodes: r.periodesProposees };
}

const GRILLE = grilleHiver();
const MACHINES = [
  { nom: 'Marie', couleur: '#2E74B5', en_service: true },
  { nom: 'Anne', couleur: '#7FA51E', en_service: true },
  { nom: 'Jeanne', couleur: '#C2447A', en_service: true },
  { nom: 'Marguerite', couleur: '#FFFFFF', cercle: '#E52A23', en_service: true },
];

/** Journée PUBLIÉE avec les machines du jour et les rames recalculées. */
function publiee(date: string, machines: string[]): Jour {
  const j = { ...generationJour(GRILLE, date), enregistre: true, machines };
  return appliqueAttribution(j, attribueMachines(GRILLE, j, machines));
}

/** Toutes les lignes de A pourvues : aucune ligne D n'est forcée à « / ». */
const EQUIPAGE = Object.fromEntries(LIGNES_EQUIPAGE.map((l) => [l, 'AGENT'])) as Record<
  LigneEquipage,
  string
>;

function lignesD(jour: Jour, saisieVeille: Record<string, string> = {}): Record<string, string> {
  return Object.fromEntries(
    rubriqueD({
      service: 'hiver',
      roulements: ROULEMENTS_INITIAUX.filter((r) => r.service === 'hiver'),
      trains: trainsBulletin(GRILLE, jour),
      equipage: EQUIPAGE,
      saisieJour: {},
      saisieVeille,
      machines: MACHINES,
    }).map((l) => [l.libelle, l.texte]),
  );
}

describe('Bulletin du samedi 12/12/2026, machines [Jeanne, Anne]', () => {
  const jour = publiee('2026-12-12', ['Jeanne', 'Anne']);

  it('rubrique D : OL, R1, R2, R3 exactement comme le bulletin réel', () => {
    const d = lignesD(jour);
    expect(d.OL).toBe('Ouverture de ligne avec ANNE et retour T20 à 8h30 au Col de Voza.');
    expect(d['R1-CB1']).toBe('Préparer JEANNE pour départ sur T1 à 9h.');
    expect(d['R2-CB2']).toBe('Préparer ANNE pour départ sur T3 à 10h.');
    expect(d['R3-CB3']).toBe('Départ sur T5 à 11h avec JEANNE.');
  });

  it('le texte libre de l’OL repris de la veille reste à la suite, sans être écrasé', () => {
    expect(lignesD(jour, { OL: 'Machines de service : D31 + Étrave' }).OL).toBe(
      'Ouverture de ligne avec ANNE et retour T20 à 8h30 au Col de Voza. Machines de service : D31 + Étrave',
    );
  });

  it('rubrique C : les machines du jour, dans leur ordre', () => {
    const b = composerBulletin({
      date: '2026-12-12',
      grille: GRILLE,
      jour,
      suivants: [],
      affluence: [],
      machines: MACHINES,
      affectations: [],
      roulements: ROULEMENTS_INITIAUX,
      saisie: saisieVide('2026-12-12'),
      veille: null,
    });
    expect(b.c).toEqual(['1 : JEANNE', '2 : ANNE']);
  });

  it('rubrique C : l’ordre est celui du CHOIX, pas celui des premières montées', () => {
    // [Anne, Jeanne] : Anne prend le T1, Jeanne l'ouverture de ligne (T20).
    const inverse = publiee('2026-12-12', ['Anne', 'Jeanne']);
    expect(inverse.circulations.find((c) => c.numero === 1)?.rame).toBe('Anne');
    expect(inverse.circulations.find((c) => c.numero === 20)?.rame).toBe('Jeanne');
    const b = composerBulletin({
      date: '2026-12-12',
      grille: GRILLE,
      jour: inverse,
      suivants: [],
      affluence: [],
      machines: MACHINES,
      affectations: [],
      roulements: ROULEMENTS_INITIAUX,
      saisie: saisieVide('2026-12-12'),
      veille: null,
    });
    expect(b.c).toEqual(['1 : ANNE', '2 : JEANNE']);
  });
});

describe('Journée déclarée sans aucun train', () => {
  it('B le dit, et rien n’est listé en C, D et F', () => {
    const b = composerBulletin({
      date: '2026-12-12',
      grille: GRILLE,
      jour: publiee('2026-12-12', ['Jeanne', 'Anne']),
      sansTrain: true,
      suivants: [],
      affluence: [],
      machines: MACHINES,
      affectations: [],
      roulements: ROULEMENTS_INITIAUX,
      saisie: saisieVide('2026-12-12'),
      veille: null,
    });
    expect(b.b).toContain('Aucun train ne circule ce jour.');
    expect(b.c).toEqual([]);
    expect(b.f).toEqual([]);
    expect(b.d.map((l) => l.texte).join(' ')).not.toMatch(/sur T\d/);
  });
});

describe('Rubrique C : les machines du jour PUBLIÉES font foi', () => {
  it('même quand une rame a été retouchée à la main après le calcul', () => {
    const jour = publiee('2026-12-13', ['Jeanne', 'Anne']);
    const t1 = jour.circulations.find((c) => c.numero === 1);
    if (t1) t1.rame = 'Marie';
    const b = composerBulletin({
      date: '2026-12-13',
      grille: GRILLE,
      jour,
      suivants: [],
      affluence: [],
      machines: MACHINES,
      affectations: [],
      roulements: ROULEMENTS_INITIAUX,
      saisie: saisieVide('2026-12-13'),
      veille: null,
    });
    expect(b.c).toEqual(['1\u00a0: JEANNE', '2\u00a0: ANNE']);
  });
});

describe('Sans machines du jour, la rubrique C garde sa lecture d’avant', () => {
  it('rames distinctes dans l’ordre de leur première montée', () => {
    const jour: Jour = { ...generationJour(GRILLE, '2026-12-13'), enregistre: true };
    const b = composerBulletin({
      date: '2026-12-13',
      grille: GRILLE,
      jour,
      suivants: [],
      affluence: [],
      machines: PARAMS_DEFAUT.machines.length > 0 ? PARAMS_DEFAUT.machines : MACHINES,
      affectations: [],
      roulements: ROULEMENTS_INITIAUX,
      saisie: saisieVide('2026-12-13'),
      veille: null,
    });
    expect(b.c).toEqual(['1 : MARIE', '2 : ANNE', '3 : JEANNE', '4 : MARGUERITE']);
  });
});

describe('visa attendu : le responsable de la VEILLE (règle du 21/12/2026)', () => {
  // Le bulletin du 22 se prépare et se signe le 21 : c'est le responsable du
  // 21 qui vise, pas celui du 22 (qui peut être en congé la veille).
  const aff = (date: string, nom: string, code: string, rang: number) => ({
    date,
    nom,
    section: 'responsables' as const,
    code,
    formation: false,
    rang,
  });
  const entrees = (affectationsVeille?: ReturnType<typeof aff>[]) => ({
    date: '2026-12-22',
    grille: GRILLE,
    jour: null,
    suivants: [],
    affluence: [],
    machines: MACHINES,
    affectations: [
      aff('2026-12-22', 'CROIZAT Jean-Marie', 'FX', 0),
      aff('2026-12-22', 'MUSSET Thomas', 'OX', 1),
    ],
    affectationsVeille,
    roulements: ROULEMENTS_INITIAUX,
    saisie: saisieVide('2026-12-22'),
    veille: null,
  });

  it('prend le responsable de J-1, jamais celui de J', () => {
    const b = composerBulletin(entrees([aff('2026-12-21', 'MUSSET Thomas', 'JO', 0)]));
    expect(b.visa).toBe('MUSSET Thomas');
  });

  it('veille sans responsable au planning : personne d’attendu', () => {
    expect(composerBulletin(entrees([])).visa).toBe('');
    expect(composerBulletin(entrees()).visa).toBe('');
  });
});

describe('rubrique F : la gare se choisit dans la liste (21/12/2026)', () => {
  it('une gare choisie s’imprime ; une valeur hors liste est ignorée', () => {
    expect(gareChoisieF({ 'gare:5': 'saint-gervais' }, 5)).toBe('saint-gervais');
    expect(gareChoisieF({ 'gare:5': 'Paris' }, 5)).toBe('');
    expect(gareChoisieF({ '5': 'Diana Tours 53 px' }, 5)).toBe('');
    expect(cleGareF(12)).toBe('gare:12');
  });

  it('le bulletin composé imprime la gare choisie, et la note reste séparée', () => {
    const saisie = saisieVide('2026-12-12');
    saisie.notes_trains = { '5': 'Diana Tours 53 px', 'gare:5': 'saint-gervais' };
    const b = composerBulletin({
      date: '2026-12-12',
      grille: GRILLE,
      jour: publiee('2026-12-12', ['Jeanne', 'Anne']),
      suivants: [],
      affluence: [],
      machines: MACHINES,
      affectations: [],
      roulements: ROULEMENTS_INITIAUX,
      saisie,
      veille: null,
    });
    const t5 = b.f.find((l) => l.numero === 5);
    expect(t5?.gare).toBe('Saint-Gervais');
    expect(t5?.gareChoisie).toBe('saint-gervais');
    expect(t5?.texte).toBe('Diana Tours 53 px');
    expect(b.f.find((l) => l.numero === 7)?.gare).toBe('');
  });
});
