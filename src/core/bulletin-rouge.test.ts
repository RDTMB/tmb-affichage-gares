// Les TROIS tests désignés du lot « bulletin journalier », écrits AVANT
// l'implémentation et vus en échec (rouge avant vert).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { ROULEMENTS_INITIAUX, rubriqueD, texteB, trainsBulletin } from './bulletin';
import { generationJour } from './horaires';
import { parseFeuille, type FeuilleCellules } from './import-grille';
import { lireClasseur } from './lecture-xlsx';
import { lirePlanningExploitation, rubriqueA } from './planning-exploitation';
import type { Grille, Jour, LigneEquipage } from './types';

const PLANNING = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL('./__fixtures__/planning-exploitation-hiver-2026.anonyme.json', import.meta.url),
    ),
    'utf-8',
  ),
) as FeuilleCellules[];

function grilleHiver(): Grille {
  const fichier = fileURLToPath(
    new URL('./__fixtures__/2026-2027-hiver-service-unique.xlsx', import.meta.url),
  );
  const f = lireClasseur(new Uint8Array(readFileSync(fichier))).find((x) => x.nom === 'Hiver');
  const r = parseFeuille(f!);
  return { ...r.grille!, libelle: 'Graphique hiver 2026-2027', periodes: r.periodesProposees };
}

describe('Rouge 1 — rubrique A du 13/12/2026 depuis le planning anonymisé', () => {
  it('ligne par ligne, identique au bulletin réel anonymisé', () => {
    const lecture = lirePlanningExploitation(PLANNING);
    const duJour = lecture.affectations.filter((a) => a.date === '2026-12-13');
    // Bulletin réel du 13/12/2026, noms remplacés par la MÊME table
    // d'anonymisation que la fixture (une personne = un numéro).
    expect(rubriqueA(duJour)).toEqual({
      responsable: 'AGENT 28 (OX), AGENT 30 (FX)',
      supervision: '/',
      ol: 'AGENT 03, AGENT 13, AGENT 14',
      r1: 'AGENT 12, AGENT 02, AGENT 16',
      r2: 'AGENT 04, AGENT 23',
      r3: 'AGENT 01, AGENT 17',
      r4: '/',
      at_r5: '/',
      at_r6: '/',
      pm: 'AGENT 05, AGENT 15',
      rv: '/',
      fayet: 'AGENT 24',
      st_gervais: 'AGENT 25',
      cv: 'AGENT 21, AGENT 22',
      bv: '/',
      autre: '/',
    });
  });
});

describe('Rouge 2 — rubrique D sur la table « roulement → train(s) » d’hiver', () => {
  const grille = grilleHiver();
  /** Journée publiée avec T1 JEANNE, T3 ANNE, T5 JEANNE, T7 ANNE… */
  const journee = (date: string): Jour => {
    const j = generationJour(grille, date);
    const rames = ['Jeanne', 'Anne'];
    let k = 0;
    for (const c of j.circulations) if (c.sens === 'montee') c.rame = rames[k++ % 2] ?? '';
    return { ...j, enregistre: true };
  };
  const equipage13 = (): Record<LigneEquipage, string> => {
    const lecture = lirePlanningExploitation(PLANNING);
    return rubriqueA(lecture.affectations.filter((a) => a.date === '2026-12-13'));
  };
  const lignes = (date: string, equipage: Record<LigneEquipage, string>) =>
    Object.fromEntries(
      rubriqueD({
        service: 'hiver',
        roulements: ROULEMENTS_INITIAUX.filter((r) => r.service === 'hiver'),
        trains: trainsBulletin(grille, journee(date)),
        equipage,
        saisieJour: {},
        saisieVeille: { OL: 'Ouverture de ligne avec D31 + Étrave' },
      }).map((l) => [l.libelle, l.texte]),
    );

  it('dimanche 13/12 : les trois phrases exactes, et pas de T20', () => {
    expect(lignes('2026-12-13', equipage13())).toEqual({
      OL: 'Ouverture de ligne avec D31 + Étrave',
      'R1-CB1': 'Préparer JEANNE pour départ sur T1 à 9h.',
      'R2-CB2': 'Préparer ANNE pour départ sur T3 à 10h.',
      'R3-CB3': 'Départ sur T5 à 11h avec JEANNE.',
      'PM1/PM2': '/',
      RV: '/',
    });
  });

  it('un samedi d’hiver ajoute le T20 sur la ligne OL, sans écraser le texte libre', () => {
    // Forme REVUE le 13/12/2026 (lot « machines du jour », bulletin réel du
    // 12/12) : la phrase de l'ouverture de ligne vient en tête, le texte
    // libre repris de la veille la suit. Ici le T20 n'a pas de rame (la
    // journée n'a pas de machines du jour) : la phrase n'en nomme aucune.
    const ol = lignes('2026-12-19', equipage13()).OL;
    expect(ol).toBe(
      'Ouverture de ligne et retour T20 à 8h30 au Col de Voza. Ouverture de ligne avec D31 + Étrave',
    );
  });

  it('un roulement sans personne en rubrique A reste « / »', () => {
    expect(lignes('2026-12-13', { ...equipage13(), r1: '/' })['R1-CB1']).toBe('/');
  });
});

describe('Rouge 3 — rubrique B : Bellevue fermée du 12 au 18/12', () => {
  it('la phrase exacte du bulletin du 13/12', () => {
    const grille = grilleHiver();
    const jour = (date: string, ferme: boolean): Jour => ({
      ...generationJour(grille, date),
      gare_fin: ferme ? 'col-de-voza' : 'nid-daigle',
      enregistre: true,
    });
    const suivants = [14, 15, 16, 17, 18].map((d) => jour(`2026-12-${d}`, true));
    suivants.push(jour('2026-12-19', false));
    expect(texteB(grille, jour('2026-12-13', true), suivants)).toEqual([
      'Graphique hiver 2026-2027',
      'Terminus Col de Voza pour tous les trains. Bellevue fermée jusqu’au 18/12 inclus.',
    ]);
  });
});
