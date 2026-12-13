// Les machines SUR LA LIGNE que dessine le profil (`machinesSurLaLigne`,
// décision de l'exploitant du 13/12/2026).
//
// Ce que ces tests protègent :
//   - une machine qui attend ENTRE DEUX TRAINS reste dessinée à quai sur sa
//     gare d'arrivée — terminus limité compris (défaut constaté en production
//     le 13/12/2026 : Anne invisible au Col de Voza de 10:44 à 11:10) ;
//   - elle sort du dépôt `SORTIE_DEPOT_PROFIL_S` avant son premier départ, et
//     y rentre à l'arrivée réelle de son dernier train ;
//   - `positionsTrains` (grille du jour, embed) n'en voit RIEN.
//
// Les heures ne sont pas recopiées à la main : elles sont lues dans les trains
// du jour, pour que le test suive la grille.
import { describe, expect, it } from 'vitest';

import grandServiceJson from '../../docs/grilles-historique/2026-ete-grand-service.json';
import {
  SORTIE_DEPOT_PROFIL_S,
  avancementsTrains,
  generationJour,
  machinesSurLaLigne,
  positionsTrains,
  trainsDuJour,
} from './horaires';
import type { Circulation, Grille, Jour, TrainJour } from './types';

const GRAND = grandServiceJson as unknown as Grille;
const DATE = '2026-07-15';

function jourGrand(): Jour {
  return generationJour(GRAND, DATE);
}

function circ(jour: Jour, numero: number): Circulation {
  const circulation = jour.circulations.find((c) => c.numero === numero);
  if (!circulation) throw new Error(`circulation ${numero} absente du jour généré`);
  return circulation;
}

function train(jour: Jour, numero: number): TrainJour {
  const t = trainsDuJour(GRAND, jour).find((x) => x.numero === numero);
  if (!t) throw new Error(`train ${numero} absent`);
  return t;
}

const depart = (t: TrainJour): number => {
  const p = t.passages[0];
  const s = p?.depart_s ?? p?.arrivee_s;
  if (s === null || s === undefined) throw new Error('pas de départ');
  return s;
};
const arrivee = (t: TrainJour): number => {
  const p = t.passages[t.passages.length - 1];
  const s = p?.arrivee_s ?? p?.depart_s;
  if (s === null || s === undefined) throw new Error('pas d’arrivée');
  return s;
};
const terminus = (t: TrainJour): string | undefined => t.passages[t.passages.length - 1]?.gare;

/** Les trains du jour d'une machine, dans l'ordre des départs. */
function trainsDe(jour: Jour, rame: string): TrainJour[] {
  return trainsDuJour(GRAND, jour)
    .filter((t) => t.rame === rame && t.statut !== 'supprime')
    .sort((a, b) => depart(a) - depart(b));
}

function machine(jour: Jour, rame: string, maintenant: number) {
  return machinesSurLaLigne(GRAND, jour, maintenant).filter((m) => m.rame === rame);
}

describe('machinesSurLaLigne — à quai entre deux trains', () => {
  it('au sommet, entre la montée et la descente appariée : à quai, numéro du train suivant', () => {
    const jour = jourGrand();
    const montee = train(jour, 1);
    const descente = train(jour, 2);
    expect(descente.rame).toBe(montee.rame);
    expect(depart(descente)).toBeGreaterThan(arrivee(montee));

    const milieu = Math.floor((arrivee(montee) + depart(descente)) / 2);
    expect(avancementsTrains(GRAND, jour, milieu).some((a) => a.rame === montee.rame)).toBe(false);
    expect(machine(jour, montee.rame, milieu)).toEqual([
      {
        numero: 2,
        sens: 'descente',
        rame: montee.rame,
        gare: terminus(montee),
        vers: null,
        part: 0,
      },
    ]);
  });

  it('au Fayet, entre une descente et la montée suivante de la même machine', () => {
    const jour = jourGrand();
    const rame = train(jour, 1).rame;
    const trains = trainsDe(jour, rame);
    const i = trains.findIndex((t) => t.sens === 'descente');
    const descente = trains[i];
    const suivant = trains[i + 1];
    if (!descente || !suivant) throw new Error('pas de rotation suivante pour cette machine');
    expect(terminus(descente)).toBe('le-fayet');

    const milieu = Math.floor((arrivee(descente) + depart(suivant)) / 2);
    expect(machine(jour, rame, milieu)).toEqual([
      expect.objectContaining({ gare: 'le-fayet', vers: null, numero: suivant.numero }),
    ]);
  });

  it('rotation limitée au Col de Voza (cas du 13/12/2026) : la machine attend AU COL DE VOZA', () => {
    const jour = jourGrand();
    circ(jour, 5).terminus = 'col-de-voza';
    const montee = train(jour, 5);
    const descente = train(jour, 6);
    expect(terminus(montee)).toBe('col-de-voza');
    expect(descente.passages[0]?.gare).toBe('col-de-voza');

    const juste_apres = arrivee(montee) + 60;
    const juste_avant = depart(descente) - 60;
    for (const instant of [juste_apres, juste_avant]) {
      expect(machine(jour, montee.rame, instant)).toEqual([
        expect.objectContaining({ gare: 'col-de-voza', vers: null, numero: 6 }),
      ]);
    }
    // Au départ, elle redevient le TRAIN 6 en route, une seule fois.
    const enRoute = machine(jour, montee.rame, depart(descente) + 60);
    expect(enRoute).toHaveLength(1);
    expect(enRoute[0]).toMatchObject({ numero: 6, gare: 'col-de-voza' });
    expect(enRoute[0]?.vers).not.toBeNull();
  });

  it('retard déclaré sur le train qui arrive : l’attente commence à l’arrivée RÉELLE', () => {
    const jour = jourGrand();
    const c1 = circ(jour, 1);
    c1.statut = 'retard';
    c1.retard_min = 3;
    const montee = train(jour, 1);
    const descente = train(jour, 2);
    // Une minute après l'arrivée de grille, le train retardé roule encore.
    const instant = arrivee(montee) + 60;
    if (instant >= depart(descente)) throw new Error('battement trop court pour ce test');
    const vu = machine(jour, montee.rame, instant);
    expect(vu).toHaveLength(1);
    expect(vu[0]).toMatchObject({ numero: 1 });
  });

  it('train suivant supprimé : la machine attend jusqu’au train d’après, sur sa gare d’arrivée', () => {
    const jour = jourGrand();
    const rame = train(jour, 1).rame;
    const trains = trainsDe(jour, rame);
    const [premier, deuxieme, troisieme] = trains;
    if (!premier || !deuxieme || !troisieme) throw new Error('trop peu de trains');
    circ(jour, deuxieme.numero).statut = 'supprime';

    // Pendant l'horaire du train supprimé : à quai là où le premier est arrivé.
    const instant = depart(deuxieme) + 60;
    expect(machine(jour, rame, instant)).toEqual([
      expect.objectContaining({ gare: terminus(premier), vers: null, numero: troisieme.numero }),
    ]);
  });
});

describe('machinesSurLaLigne — dépôt', () => {
  it(`sortie du dépôt ${SORTIE_DEPOT_PROFIL_S / 60} minutes avant le premier départ, sur l’origine`, () => {
    expect(SORTIE_DEPOT_PROFIL_S).toBe(600);
    const jour = jourGrand();
    const t1 = train(jour, 1);
    const sortie = depart(t1) - SORTIE_DEPOT_PROFIL_S;

    expect(machine(jour, t1.rame, sortie - 1)).toEqual([]);
    for (const instant of [sortie, depart(t1) - 1]) {
      expect(machine(jour, t1.rame, instant)).toEqual([
        expect.objectContaining({ gare: 'le-fayet', vers: null, numero: 1, sens: 'montee' }),
      ]);
    }
  });

  it('premier train retardé : à quai sur l’origine jusqu’au départ réel', () => {
    const jour = jourGrand();
    const c1 = circ(jour, 1);
    c1.statut = 'retard';
    c1.retard_min = 5;
    const t1 = train(jour, 1);
    const vu = machine(jour, t1.rame, depart(t1) + 120);
    expect(vu).toEqual([expect.objectContaining({ gare: 'le-fayet', vers: null, numero: 1 })]);
  });

  it('après l’arrivée réelle de son dernier train : au dépôt, plus dessinée', () => {
    const jour = jourGrand();
    const rame = train(jour, 1).rame;
    const liste = trainsDe(jour, rame);
    const dernier = liste[liste.length - 1];
    if (!dernier) throw new Error('aucun train');
    expect(machine(jour, rame, arrivee(dernier))).toHaveLength(1);
    expect(machine(jour, rame, arrivee(dernier) + 1)).toEqual([]);
  });
});

describe('positionsTrains — inchangé', () => {
  it('ne contient jamais une machine qui attend : mêmes entrées que les trains en ligne', () => {
    const jour = jourGrand();
    circ(jour, 5).terminus = 'col-de-voza';
    for (let instant = 6 * 3600; instant <= 20 * 3600; instant += 60) {
      const attendu = avancementsTrains(GRAND, jour, instant).map(
        ({ numero, sens, rame, gare, vers }) => ({ numero, sens, rame, gare, vers }),
      );
      expect(positionsTrains(GRAND, jour, instant)).toEqual(attendu);
    }
  });

  it('le profil ajoute des machines, il n’en retire aucune', () => {
    const jour = jourGrand();
    for (let instant = 6 * 3600; instant <= 20 * 3600; instant += 60) {
      const enLigne = avancementsTrains(GRAND, jour, instant);
      const surLaLigne = machinesSurLaLigne(GRAND, jour, instant);
      expect(surLaLigne.slice(0, enLigne.length)).toEqual(enLigne);
      // Une machine n'est jamais dessinée deux fois par la règle d'attente.
      const ajoutees = surLaLigne.slice(enLigne.length).map((m) => m.rame);
      expect(new Set(ajoutees).size).toBe(ajoutees.length);
      for (const rame of ajoutees) expect(enLigne.some((a) => a.rame === rame)).toBe(false);
    }
  });
});
