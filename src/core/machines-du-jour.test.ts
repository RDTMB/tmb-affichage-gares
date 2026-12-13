// MACHINES DU JOUR — règle « première revenue au Fayet » (décision de
// l'exploitant du 13/12/2026). Tests écrits AVANT le module, vus en échec.
//
// Référence : bulletin réel du samedi 12/12/2026 — machines « 1 : JEANNE »,
// « 2 : ANNE » ; le T20 (Col de Voza 8h30 → Le Fayet 9h30) est assuré par
// l'ouverture de ligne avec ANNE ; T1 JEANNE à 9h, T3 ANNE à 10h, T5 JEANNE
// à 11h.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { generationJour, trainsDuJour } from './horaires';
import { parseFeuille } from './import-grille';
import { lireClasseur } from './lecture-xlsx';
import { appliqueAttribution, attribueMachines, machinesReprises } from './machines-du-jour';
import type { Circulation, Grille, Jour } from './types';

function grilleHiver(): Grille {
  const fichier = fileURLToPath(
    new URL('./__fixtures__/2026-2027-hiver-service-unique.xlsx', import.meta.url),
  );
  const f = lireClasseur(new Uint8Array(readFileSync(fichier))).find((x) => x.nom === 'Hiver');
  const r = parseFeuille(f!);
  return { ...r.grille!, libelle: 'Graphique hiver 2026-2027', periodes: r.periodesProposees };
}

const GRILLE = grilleHiver();
const SAMEDI = '2026-12-12';
const DIMANCHE = '2026-12-13';

function journee(date: string, modifie?: (c: Circulation) => void): Jour {
  const j = generationJour(GRILLE, date);
  if (modifie) for (const c of j.circulations) modifie(c);
  return { ...j, enregistre: true };
}

describe('Machines du jour — première revenue au Fayet', () => {
  it('1. samedi 12/12, [Jeanne, Anne] : T1 Jeanne, T20 Anne, T3 Anne, T5 Jeanne, T7 Anne', () => {
    const jour = journee(SAMEDI);
    const a = attribueMachines(GRILLE, jour, ['Jeanne', 'Anne']);
    expect(a.rames.get(20)).toBe('Anne');
    expect(a.rames.get(1)).toBe('Jeanne');
    expect(a.rames.get(3)).toBe('Anne');
    expect(a.rames.get(5)).toBe('Jeanne');
    expect(a.rames.get(7)).toBe('Anne');
    expect(a.alertes).toEqual([]);
    // Chaque descente appariée porte la rame de sa montée, la casse de
    // params.machines est conservée telle quelle.
    for (const m of GRILLE.montees) {
      expect(a.rames.get(m.numero + 1)).toBe(a.rames.get(m.numero));
    }
    // Appliquée à la journée, la même chose se lit dans le moteur des écrans.
    const appliquee = appliqueAttribution(jour, a);
    const trains = trainsDuJour(GRILLE, appliquee);
    for (const t of trains) {
      if (t.sens === 'descente' && t.numero !== 20) {
        expect(t.rame).toBe(trains.find((m) => m.numero === t.numero - 1)?.rame);
      }
    }
    expect(trains.find((t) => t.numero === 20)?.rame).toBe('Anne');
  });

  it('2. dimanche 13/12, mêmes machines : T1 Jeanne, T3 Anne, T5 Jeanne, pas de T20', () => {
    const a = attribueMachines(GRILLE, journee(DIMANCHE), ['Jeanne', 'Anne']);
    expect(a.rames.get(1)).toBe('Jeanne');
    expect(a.rames.get(3)).toBe('Anne');
    expect(a.rames.get(5)).toBe('Jeanne');
    expect(a.rames.has(20)).toBe(false);
    expect(a.alertes).toEqual([]);
  });

  it('3. une seule machine : alerte sur le T3, rame vide', () => {
    const a = attribueMachines(GRILLE, journee(DIMANCHE), ['Jeanne']);
    expect(a.rames.get(1)).toBe('Jeanne');
    expect(a.rames.get(3)).toBe('');
    expect(a.rames.get(4)).toBe('');
    // T2 arrive au Fayet à 10h56 : Jeanne repart sur le T5 de 11h00.
    expect(a.rames.get(5)).toBe('Jeanne');
    expect(a.alertes[0]).toBe(
      'T3 : aucune machine revenue au Fayet à 10h00, il en faut une de plus',
    );
  });

  it('4a. un train de grille limité au Col de Voza : sa descente part du Col de Voza, son arrivée au Fayet reste celle de la grille', () => {
    // RÈGLE DU MOTEUR (regles-horaires.md) : une limite TRONQUE la grille,
    // elle ne recalcule jamais une heure. La descente appariée T2 part du
    // Col de Voza à 10h10 mais arrive toujours au Fayet à 10h56 : Jeanne
    // n'est donc PAS revenue pour le T5 de 11h00 plus tôt qu'avant — et le
    // calcul doit le dire, au lieu d'inventer un retour anticipé.
    const jour = journee(DIMANCHE, (c) => {
      if (c.numero === 1) c.terminus = 'col-de-voza';
    });
    const a = attribueMachines(GRILLE, jour, ['Jeanne']);
    expect(a.retours.get(1)).toBe(10 * 3600 + 56 * 60);
    expect(a.rames.get(5)).toBe('Jeanne');
  });

  it('4b. un renfort limité au Col de Voza revient plus tôt au Fayet, et le calcul en tient compte', () => {
    // Un renfort porte SES PROPRES passages : une rotation Le Fayet → Col de
    // Voza → Le Fayet revient bien avant une rotation jusqu'à Bellevue. Ici
    // elle revient à 9h00 pile, l'heure du T1 : sans marge, la machine est
    // disponible (« à l'heure de départ ou avant »).
    const base: Omit<Circulation, 'numero' | 'sens' | 'passages'> = {
      date: DIMANCHE,
      express: false,
      facultatif: false,
      facultatif_actif: false,
      velos: false,
      rame: '',
      terminus: 'nid-daigle',
      statut: 'ok',
      retard_min: 0,
      motif: null,
      sans_voyageurs: false,
      nature: 'supplementaire',
      depart_reel: null,
      commanditaire: null,
      libelle: null,
      acces: 'public',
    };
    const jour = journee(DIMANCHE);
    jour.circulations.push(
      {
        ...base,
        numero: 101,
        sens: 'montee',
        passages: [
          { gare: 'le-fayet', d: '07:30:00' },
          { gare: 'saint-gervais', a: '07:40:00', d: '07:45:00' },
          { gare: 'motivon', a: '07:56:00', d: '08:01:00' },
          { gare: 'col-de-voza', a: '08:14:00' },
        ],
      },
      {
        ...base,
        numero: 102,
        sens: 'descente',
        passages: [
          { gare: 'col-de-voza', d: '08:14:00' },
          { gare: 'motivon', a: '08:29:00', d: '08:32:00' },
          { gare: 'saint-gervais', a: '08:48:00', d: '08:50:00' },
          { gare: 'le-fayet', a: '09:00:00' },
        ],
      },
    );
    const a = attribueMachines(GRILLE, jour, ['Jeanne']);
    expect(a.retours.get(101)).toBe(9 * 3600);
    expect(a.rames.get(101)).toBe('Jeanne');
    expect(a.rames.get(102)).toBe('Jeanne');
    expect(a.rames.get(1)).toBe('Jeanne');
    // Le T3 reste sans machine : Jeanne ne revient du T2 qu'à 10h56.
    expect(a.alertes).toEqual([
      'T3 : aucune machine revenue au Fayet à 10h00, il en faut une de plus',
      'T7 : aucune machine revenue au Fayet à 12h00, il en faut une de plus',
      'T11 : aucune machine revenue au Fayet à 14h00, il en faut une de plus',
      'T15 : aucune machine revenue au Fayet à 16h00, il en faut une de plus',
    ]);
  });

  it('5. un train supprimé ne bloque aucune machine', () => {
    // Une seule machine : sans suppression, le T3 n'a rien (test 3). T1 et
    // T2 supprimés : Jeanne n'a rien fait à 10h00, elle prend le T3.
    const jour = journee(DIMANCHE, (c) => {
      if (c.numero === 1 || c.numero === 2) c.statut = 'supprime';
    });
    const a = attribueMachines(GRILLE, jour, ['Jeanne']);
    expect(a.rames.get(3)).toBe('Jeanne');
    expect(a.rames.get(5)).toBe('');
    // Le supprimé n'est pas réécrit : sa rame reste ce qu'elle était.
    expect(a.rames.has(1)).toBe(false);
    expect(a.alertes[0]).toBe(
      'T5 : aucune machine revenue au Fayet à 11h00, il en faut une de plus',
    );
  });

  it('un facultatif non activé ne roule pas ; un train sans voyageurs roule', () => {
    const jour = journee(DIMANCHE, (c) => {
      if (c.numero === 3 || c.numero === 4) c.sans_voyageurs = true;
    });
    const a = attribueMachines(GRILLE, jour, ['Jeanne', 'Anne']);
    expect(a.rames.get(3)).toBe('Anne');
    expect(a.rames.get(5)).toBe('Jeanne');
  });

  it('appliqueAttribution réécrit montées et descentes, et ne touche ni aux supprimés ni au reste', () => {
    const jour = journee(DIMANCHE, (c) => {
      if (c.numero === 7) c.statut = 'supprime';
    });
    const avant = jour.circulations.find((c) => c.numero === 7)?.rame;
    const apres = appliqueAttribution(jour, attribueMachines(GRILLE, jour, ['Jeanne', 'Anne']));
    expect(apres.circulations.find((c) => c.numero === 7)?.rame).toBe(avant);
    expect(apres.circulations.find((c) => c.numero === 1)?.rame).toBe('Jeanne');
    expect(apres.circulations.find((c) => c.numero === 2)?.rame).toBe('Jeanne');
    expect(jour.circulations.find((c) => c.numero === 1)?.rame).toBe('Marie'); // pas de mutation
  });
});

describe('Machines du jour — reprise à la création d’une journée', () => {
  it('reprend la dernière journée ANTÉRIEURE qui en a, jamais une postérieure', () => {
    const lignes = [
      { date: '2026-12-10', machines: ['Marie', 'Anne'] },
      { date: '2026-12-11', machines: null },
      { date: '2026-12-14', machines: ['Marguerite'] },
    ];
    expect(machinesReprises('2026-12-13', lignes)).toEqual(['Marie', 'Anne']);
    expect(machinesReprises('2026-12-09', lignes)).toBeNull();
  });
});
