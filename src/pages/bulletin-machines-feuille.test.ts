// Machines du jour sur la feuille du bulletin, enregistrées sans « Publier »
// pour un jour à venir (demande de l'exploitant du 28/12/2026).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import type { DonneesWord } from '../core/bulletin-docx';
import { htmlFeuille } from '../core/bulletin-feuille';
import type { Circulation, Jour } from '../core/types';
import { htmlChoixMachines, listeApresGeste } from './choix-machines';
import { retireRamesEnregistrees, stageCirculation, type BrouillonCirculations } from './brouillon';

const lire = (f: string): string => readFileSync(new URL(f, import.meta.url), 'utf8');
const corps = (ts: string, nom: string): string =>
  new RegExp(`function ${nom}\\([\\s\\S]*?\\n}`).exec(ts)?.[0] ?? '';

describe('la feuille', () => {
  const d: DonneesWord = {
    dateTitre: 'MARDI 29 DECEMBRE 2026',
    equipage: [],
    b: [],
    c: ['1 : MARIE', '2 : ANNE'],
    d: [],
    consignes: {},
    f: [],
    visa: '',
  };
  const edition = { a: [], b: null, d: [], e: {}, f: [] };

  it('chaque machine est une case, « + machine » en ajoute une', () => {
    const html = htmlFeuille(d, {
      version: 1,
      edition: {
        ...edition,
        c: { lignes: [{ champ: 'bj-cm-rang-0' }, { champ: 'bj-cm-rang-1' }], ajout: '+ machine' },
      },
    });
    expect(html).toContain('data-champ="bj-cm-rang-0"');
    expect(html).toContain('data-champ="bj-cm-rang-1"');
    expect(html).toContain('data-ajoute-machine');
  });

  it('sans le droit, ou bulletin verrouillé : rien à cliquer en C', () => {
    for (const html of [htmlFeuille(d, { version: 1 }), htmlFeuille(d, { version: 1, edition })]) {
      expect(html).not.toContain('bj-cm-rang');
      expect(html).not.toContain('data-ajoute-machine');
    }
  });
});

describe('seules les rames vont au roulement', () => {
  const machines = ['Marie57', 'MARIE 57', 'D31', 'Marie', 'Anne'].map((nom) => ({
    nom,
    couleur: '#2E74B5',
    en_service: true,
  }));

  it('« + machine » saute les engins, puis s’arrête', () => {
    expect(listeApresGeste(null, machines, { type: 'ajoute' })).toEqual(['Marie']);
    expect(listeApresGeste(['Marie', 'Anne'], machines, { type: 'ajoute' })).toEqual([
      'Marie',
      'Anne',
    ]);
  });

  it('la liste ne propose que MARIE et ANNE', () => {
    const html = htmlChoixMachines(
      { choisies: ['Marie'], machines, lectureSeule: false, nonPubliees: false, alertes: [] },
      'cm',
    );
    expect([...html.matchAll(/<option[^>]*>([^<]*)</g)].map((m) => m[1])).toEqual([
      'MARIE',
      'ANNE',
    ]);
  });
});

describe('le brouillon après l’enregistrement', () => {
  const circ = (numero: number, plus: Partial<Circulation> = {}): Circulation =>
    ({
      date: '2026-12-29',
      numero,
      rame: 'Marie',
      statut: 'ok',
      retard_min: 0,
      ...plus,
    }) as Circulation;

  it('les rames sortent, toute autre modification reste en attente', () => {
    const b: BrouillonCirculations = new Map();
    const avant = { date: '2026-12-29', circulations: [circ(1), circ(3), circ(5)] } as Jour;
    stageCirculation(b, circ(1, { rame: 'Jeanne' }));
    stageCirculation(b, circ(3, { rame: 'Jeanne', statut: 'supprime' }));
    retireRamesEnregistrees(b, avant);
    expect([...(b.get('2026-12-29')?.keys() ?? [])]).toEqual([3]);
    stageCirculation(b, circ(3, { rame: 'Jeanne' }));
    retireRamesEnregistrees(b, avant);
    expect(b.size).toBe(0);
  });
});

describe('la supervision', () => {
  const ts = lire('./supervision.ts');

  it('n’enregistre d’elle-même que pour un jour À VENIR', () => {
    expect(corps(ts, 'gesteMachines')).toContain('base.date > dateISO(0)');
    expect(ts.match(/enregistreMachines\(/g)).toHaveLength(2); // sa définition, et ce seul appel
  });

  it('n’écrit que la liste et les rames, calculées sur la journée relue en base', () => {
    const c = corps(ts, 'ecritMachines');
    expect(c).toContain('await provider.getJour(date');
    expect([...c.matchAll(/provider\.(\w+)\(/g)].map((m) => m[1])).toEqual([
      'getJour',
      'setMachinesJour',
      'saveCirculations',
    ]);
  });
});
