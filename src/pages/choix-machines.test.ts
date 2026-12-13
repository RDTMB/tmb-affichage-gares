// Contrôle « Machines du jour » : gestes sur la liste, confirmation, rendu,
// brouillon et barre « Publier ».
import { describe, expect, it } from 'vitest';

import { generationJour } from '../core/horaires';
import type { Grille, Jour, Machine } from '../core/types';
import grandServiceJson from '../../docs/grilles-historique/2026-ete-grand-service.json';
import { appliqueBrouillonJour, type BrouillonMachines } from './brouillon';
import {
  htmlChoixMachines,
  listeApresGeste,
  memesMachines,
  texteConfirmationMachines,
} from './choix-machines';
import { ecarts, instantaneJours, phraseEcart } from './etat-publiable';

const MACHINES: Machine[] = [
  { nom: 'Marie', couleur: '#2E74B5', en_service: true },
  { nom: 'Anne', couleur: '#7FA51E', en_service: true },
  { nom: 'Jeanne', couleur: '#C2447A', en_service: true },
  { nom: 'Marguerite', couleur: '#FFFFFF', cercle: '#E52A23', en_service: false },
];

describe('Gestes sur la liste des machines du jour', () => {
  it('ajouter prend la première machine EN SERVICE pas encore choisie', () => {
    expect(listeApresGeste(null, MACHINES, { type: 'ajoute' })).toEqual(['Marie']);
    expect(listeApresGeste(['Marie', 'Anne', 'Jeanne'], MACHINES, { type: 'ajoute' })).toEqual([
      'Marie',
      'Anne',
      'Jeanne',
    ]); // Marguerite est hors service : rien à ajouter
  });

  it('retirer la dernière machine revient à « non choisies » (null)', () => {
    expect(listeApresGeste(['Jeanne'], MACHINES, { type: 'retire', rang: 0 })).toBeNull();
    expect(listeApresGeste(['Jeanne', 'Anne'], MACHINES, { type: 'retire', rang: 0 })).toEqual([
      'Anne',
    ]);
  });

  it('choisir une machine déjà prise à un autre rang ÉCHANGE les deux', () => {
    expect(
      listeApresGeste(['Jeanne', 'Anne'], MACHINES, { type: 'change', rang: 0, nom: 'Anne' }),
    ).toEqual(['Anne', 'Jeanne']);
    expect(
      listeApresGeste(['Jeanne', 'Anne'], MACHINES, { type: 'change', rang: 1, nom: 'Marie' }),
    ).toEqual(['Jeanne', 'Marie']);
  });

  it('memesMachines compare l’ordre, et confond null et []', () => {
    expect(memesMachines(['Jeanne', 'Anne'], ['Jeanne', 'Anne'])).toBe(true);
    expect(memesMachines(['Jeanne', 'Anne'], ['Anne', 'Jeanne'])).toBe(false);
    expect(memesMachines(null, [])).toBe(true);
  });
});

describe('Confirmation', () => {
  it('liste chaque rame qui change et dit que les retouches manuelles sont réécrites', () => {
    const texte = texteConfirmationMachines({
      avant: null,
      apres: ['Jeanne', 'Anne'],
      changements: [
        { numero: 1, avant: 'Marie', apres: 'Jeanne' },
        { numero: 3, avant: 'Marie', apres: '' },
      ],
      alertes: ['T3 : aucune machine revenue au Fayet à 10h00, il en faut une de plus'],
      recalcul: false,
    });
    expect(texte).toContain('Machines du jour : 1 : JEANNE, 2 : ANNE.');
    expect(texte).toContain('T1 : MARIE → JEANNE');
    expect(texte).toContain('T3 : MARIE → à attribuer');
    expect(texte).toContain('une rame retouchée à la main est réécrite');
    expect(texte).toContain('avant « Publier »');
  });
});

describe('Rendu du contrôle', () => {
  it('non choisies : le dit ; lecture seule : tout est inerte', () => {
    const html = htmlChoixMachines(
      {
        choisies: null,
        machines: MACHINES,
        lectureSeule: true,
        raisonLectureSeule: 'droit',
        nonPubliees: false,
        alertes: [],
      },
      'cm',
    );
    expect(html).toContain('Machines du jour non choisies');
    expect(html).toMatch(/id="cm-ajoute"[^>]*disabled/);
    expect(html).toMatch(/id="cm-recalcule"[^>]*disabled/);
  });

  it('un rang par machine, dans l’ordre, et « non publiées » quand le brouillon diffère', () => {
    const html = htmlChoixMachines(
      {
        choisies: ['Jeanne', 'Anne'],
        machines: MACHINES,
        lectureSeule: false,
        nonPubliees: true,
        alertes: [],
      },
      'bj-cm',
    );
    expect(html.indexOf('id="bj-cm-rang-0"')).toBeLessThan(html.indexOf('id="bj-cm-rang-1"'));
    expect(html).toMatch(/id="bj-cm-rang-0"[\s\S]*?<option value="Jeanne" selected>/);
    expect(html).toContain('machines modifiées, non publiées');
    // Marguerite est hors service : jamais proposée.
    expect(html).not.toContain('MARGUERITE');
  });
});

describe('Brouillon et barre « Publier »', () => {
  const grille = grandServiceJson as unknown as Grille;
  const base: Jour = { ...generationJour(grille, '2026-07-15'), enregistre: true };

  it('la liste en attente se superpose à la journée lue en base', () => {
    const brouillon: BrouillonMachines = new Map([['2026-07-15', ['Jeanne', 'Anne']]]);
    const effectif = appliqueBrouillonJour(
      base,
      new Map(),
      new Map(),
      undefined,
      undefined,
      brouillon,
    );
    expect(effectif.machines).toEqual(['Jeanne', 'Anne']);
    expect(base.machines ?? null).toBeNull(); // pas de mutation
  });

  it('changer la liste compte UNE modification, chaque rame la sienne', () => {
    const avant = instantaneJours([{ date: base.date, jour: base }]);
    const effectif: Jour = {
      ...base,
      machines: ['Jeanne', 'Anne'],
      circulations: base.circulations.map((c) =>
        c.numero === 1 ? { ...c, rame: 'Jeanne' } : c.numero === 3 ? { ...c, rame: 'Jeanne' } : c,
      ),
    };
    const liste = ecarts(avant, instantaneJours([{ date: base.date, jour: effectif }]));
    expect(liste.map((e) => e.cle).sort()).toEqual([
      'circulation|2026-07-15|1|rame',
      'circulation|2026-07-15|3|rame',
      'jour|2026-07-15|machines',
    ]);
    const machines = liste.find((e) => e.cle.endsWith('|machines'));
    expect(machines && phraseEcart(machines)).toBe('machines du jour : Jeanne, Anne');
  });
});
