// Bulletin journalier : lecture du planning, rubriques déduites, nom du
// fichier, export Word. Les trois tests désignés du lot vivent à part
// (bulletin-rouge.test.ts).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import {
  changementsDepuisExport,
  dateEnLettres,
  heureBulletin,
  instantane,
  lignesEquipageDuService,
  lignesF,
  machinesAuRoulement,
  nomFichierBulletin,
  serviceProbable,
  texteB,
  titreBulletin,
  trainsBulletin,
  trainsRoulementDepuisTexte,
  trainsRoulementEnTexte,
} from './bulletin';
import { genererBulletinDocx, marqueursRestants, ROUGE_CONSIGNE } from './bulletin-docx';
import { generationJour } from './horaires';
import { parseFeuille, type FeuilleCellules } from './import-grille';
import { lireClasseur } from './lecture-xlsx';
import { lirePlanningExploitation, rubriqueA, visaResponsable } from './planning-exploitation';
import type { AffectationPlanning, Grille, Jour } from './types';

const PLANNING = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL('./__fixtures__/planning-exploitation-hiver-2026.anonyme.json', import.meta.url),
    ),
    'utf-8',
  ),
) as FeuilleCellules[];

const GABARIT = new Uint8Array(
  readFileSync(
    fileURLToPath(new URL('../assets/gabarit-bulletin-journalier.docx', import.meta.url)),
  ),
);

function grilleHiver(): Grille {
  const fichier = fileURLToPath(
    new URL('./__fixtures__/2026-2027-hiver-service-unique.xlsx', import.meta.url),
  );
  const f = lireClasseur(new Uint8Array(readFileSync(fichier))).find((x) => x.nom === 'Hiver');
  const r = parseFeuille(f!);
  return { ...r.grille!, libelle: 'Graphique hiver 2026-2027', periodes: r.periodesProposees };
}

function journee(grille: Grille, date: string): Jour {
  const j = generationJour(grille, date);
  const rames = ['Jeanne', 'Anne'];
  let k = 0;
  for (const c of j.circulations) if (c.sens === 'montee') c.rame = rames[k++ % 2] ?? '';
  return { ...j, enregistre: true };
}

describe('Lecture du planning d’exploitation', () => {
  const lecture = lirePlanningExploitation(PLANNING, 'planning.xlsx');

  it('reconnaît les deux onglets de mois par leur nom, et les jours par leur numéro', () => {
    expect(lecture.mois).toEqual(['Novembre 2026', 'Décembre 2026']);
    // Novembre commence au 23 : la colonne B n'est PAS le 1er.
    expect(lecture.dates[0]).toBe('2026-11-23');
    expect(lecture.dates).toContain('2026-12-31');
    expect(lecture.dates).toHaveLength(8 + 31);
  });

  it('compte les agents par section', () => {
    expect(lecture.agentsParSection.conducteurs).toBeGreaterThan(0);
    expect(lecture.agentsParSection.responsables).toBeGreaterThan(0);
  });

  it('une lecture propre ne produit aucune alerte', () => {
    expect(lecture.alertes).toEqual([]);
    expect(lecture.codesInconnus).toEqual([]);
  });

  it('horaires, congés, absences ne sont pas des affectations', () => {
    for (const a of lecture.affectations) {
      expect(['8', '9', 'C', 'T', 'ABS', 'MOD', 'AM']).not.toContain(a.code);
    }
  });

  it('l’italique marque l’agent en double (formation)', () => {
    const enFormation = lecture.affectations.filter((a) => a.formation);
    expect(enFormation.length).toBeGreaterThan(0);
    expect(enFormation.every((a) => a.code === 'OL1')).toBe(true);
    const jour = enFormation[0]!.date;
    expect(rubriqueA(lecture.affectations.filter((a) => a.date === jour)).ol).toContain(
      `${enFormation[0]!.nom} (formation)`,
    );
  });

  describe('astreintes (OL1*, OL2*) et ordre des postes', () => {
    const agent = (nom: string, code: string, rang: number, section = 'conducteurs') =>
      ({
        date: '2026-12-28',
        nom,
        section,
        code,
        formation: false,
        rang,
        source: null,
      }) as AffectationPlanning;

    it('l’agent d’astreinte reste en OL1/OL2 et s’ajoute en PM1/PM2', () => {
      const a = rubriqueA([
        agent('AGENT B', 'OL2*', 2),
        agent('AGENT C', 'OL2', 3),
        agent('AGENT A', 'OL1*', 4),
      ]);
      expect(a.ol).toBe('AGENT A, AGENT B, AGENT C');
      expect(a.pm).toBe('AGENT A (astreinte), AGENT B (astreinte)');
    });

    it('les permanences passent avant les astreintes, PM1 avant PM2', () => {
      const a = rubriqueA([
        agent('AGENT A', 'OL1*', 1),
        agent('AGENT P2', 'PM2', 2),
        agent('AGENT P1', 'PM1', 3, 'responsables'),
      ]);
      expect(a.pm).toBe('AGENT P1, AGENT P2, AGENT A (astreinte)');
    });

    it('OL1 passe avant OL2, même plus bas dans le planning ; sans astreinte, PM reste vide', () => {
      const a = rubriqueA([agent('AGENT B', 'OL2', 1), agent('AGENT A', 'OL1', 9)]);
      expect(a.ol).toBe('AGENT A, AGENT B');
      expect(a.pm).toBe('/');
    });

    it('R1 reste avant CB1', () => {
      const a = rubriqueA([agent('CHEF', 'CB1', 1), agent('CONDUCTEUR', 'R1', 9)]);
      expect(a.r1).toBe('CONDUCTEUR, CHEF');
    });
  });

  it('un code inconnu produit une alerte', () => {
    const copie = structuredClone(PLANNING);
    const dec = copie.find((f) => f.nom === 'Décembre 2026')!;
    dec.lignes[3]![13] = 'ZZ9';
    const l = lirePlanningExploitation(copie);
    expect(l.codesInconnus).toEqual([{ date: '2026-12-13', nom: 'AGENT 01', code: 'ZZ9' }]);
    expect(l.alertes.join(' ')).toContain('ZZ9');
  });

  it('un classeur d’été (sans onglet de mois) produit une alerte, pas un plantage', () => {
    const ete: FeuilleCellules[] = [
      { nom: 'Train-Voie Juillet', lignes: [['Nom', 1, 2]] },
      { nom: 'Chefs de bord', lignes: [['Nom', 1, 2]] },
    ];
    const l = lirePlanningExploitation(ete);
    expect(l.affectations).toEqual([]);
    expect(l.alertes.join(' ')).toMatch(/Aucun onglet de mois reconnu/);
  });

  it('une date sans responsable d’exploitation est signalée', () => {
    expect(lecture.datesSansResponsable).not.toContain('2026-12-13');
  });

  it('visa : FX, sinon JO, sinon OX', () => {
    const duJour = lecture.affectations.filter((a) => a.date === '2026-12-13');
    expect(visaResponsable(duJour)).toBe('AGENT 30');
    expect(visaResponsable(duJour.filter((a) => a.code !== 'FX'))).toBe('AGENT 28');
    expect(visaResponsable([])).toBeNull();
  });
});

describe('Rubriques déduites de la journée publiée', () => {
  const grille = grilleHiver();

  it('C : rames distinctes dans l’ordre de leur première montée, en capitales', () => {
    const trains = trainsBulletin(grille, journee(grille, '2026-12-13'));
    expect(machinesAuRoulement(trains)).toEqual(['1\u00a0: JEANNE', '2\u00a0: ANNE']);
  });

  it('B : trains supprimés, facultatifs assurés et sans voyageurs ajoutés', () => {
    const j = journee(grille, '2026-12-13');
    j.circulations.find((c) => c.numero === 7)!.statut = 'supprime';
    j.circulations.find((c) => c.numero === 9)!.sans_voyageurs = true;
    const lignes = texteB(grille, j, []);
    expect(lignes).toContain('Trains supprimés : T7.');
    expect(lignes).toContain('Trains sans voyageurs : T9.');
  });

  it('B : sans journée enregistrée après, AUCUNE date de fin inventée', () => {
    const j = { ...journee(grille, '2026-12-13'), gare_fin: 'col-de-voza' as const };
    expect(texteB(grille, j, [])[1]).toBe(
      'Terminus Col de Voza pour tous les trains. Bellevue fermée.',
    );
  });

  it('B : ligne complète, rien à dire sur les terminus', () => {
    expect(texteB(grille, journee(grille, '2026-12-13'), [])).toEqual([
      'Graphique hiver 2026-2027',
    ]);
  });

  it('F : une ligne par train, spéciaux et complets pré-remplis', () => {
    const j = journee(grille, '2026-12-13');
    const c3 = j.circulations.find((c) => c.numero === 3)!;
    c3.acces = 'prive';
    c3.commanditaire = 'Groupe scolaire';
    const lignes = lignesF(trainsBulletin(grille, j), j.circulations, [
      { date: j.date, numero: 5, niveau: 'complet' },
      { date: j.date, numero: 6, niveau: 'limite' },
    ]);
    expect(lignes.map((l) => l.train)).toEqual(Array.from({ length: 16 }, (_, i) => `T${i + 1}`));
    expect(lignes[2]).toMatchObject({
      gare: 'Le Fayet',
      automatique: 'Course privée — Groupe scolaire',
    });
    expect(lignes[4]!.automatique).toBe('COMPLET');
    expect(lignes[5]!.automatique).toBe('Dernières places');
  });

  it('changements depuis l’export : suppression et changement de rame', () => {
    const avant = instantane(trainsBulletin(grille, journee(grille, '2026-12-13')));
    const j = journee(grille, '2026-12-13');
    j.circulations.find((c) => c.numero === 7)!.statut = 'supprime';
    j.circulations.find((c) => c.numero === 3)!.rame = 'Marie';
    const apres = instantane(trainsBulletin(grille, j));
    expect(changementsDepuisExport(avant, apres)).toEqual([
      'rame du T3 : ANNE → MARIE',
      'T7 supprimé',
    ]);
    expect(changementsDepuisExport(avant, avant)).toEqual([]);
  });
});

describe('Service et table des roulements', () => {
  it('pré-sélection : le libellé de la grille, sinon la veille, sinon rien', () => {
    expect(serviceProbable('Graphique hiver 2026-2027', null)).toBe('hiver');
    expect(serviceProbable('Été 2027 — petit service', 'hiver')).toBe('petit-service');
    expect(serviceProbable('Grand Service été', null)).toBe('grand-service');
    expect(serviceProbable('Grille spéciale', 'hiver')).toBe('hiver');
    expect(serviceProbable('Grille spéciale', null)).toBeNull();
  });

  it('les lignes d’été de la rubrique A ne paraissent qu’en été', () => {
    expect(lignesEquipageDuService('hiver')).not.toContain('r4');
    expect(lignesEquipageDuService('grand-service')).toContain('at_r6');
  });

  it('liste des trains : écriture et relecture', () => {
    const trains = trainsRoulementDepuisTexte('T1, 20 descente; t5')!;
    expect(trains).toEqual([
      { numero: 1, sens: 'montee' },
      { numero: 20, sens: 'descente' },
      { numero: 5, sens: 'montee' },
    ]);
    expect(trainsRoulementEnTexte(trains)).toBe('T1, T20 descente, T5');
    expect(trainsRoulementDepuisTexte('T1, n’importe quoi')).toBeNull();
    expect(trainsRoulementDepuisTexte('')).toEqual([]);
  });
});

describe('Dates et nom du fichier', () => {
  it('heure « 9h », « 9h30 »', () => {
    expect(heureBulletin(9 * 3600)).toBe('9h');
    expect(heureBulletin(9 * 3600 + 30 * 60 + 15)).toBe('9h30');
    expect(heureBulletin(8 * 3600 + 5 * 60)).toBe('8h05');
  });

  it('titre « DIMANCHE 13 DECEMBRE 2026 »', () => {
    expect(titreBulletin('2026-12-13')).toBe('DIMANCHE 13 DECEMBRE 2026');
  });

  it('décision de l’exploitant : AAAA-MM-JJ-Initiales-JJ MOIS AAAA.docx', () => {
    expect(nomFichierBulletin('2026-12-12', 'TM', '2026-12-13')).toBe(
      '2026-12-12-TM-13 DECEMBRE 2026.docx',
    );
  });

  it('FEVRIER sans accent', () => {
    expect(dateEnLettres('2027-02-03')).toBe('3 FEVRIER 2027');
    expect(nomFichierBulletin('2027-02-02', 'TM', '2027-02-03')).toBe(
      '2027-02-02-TM-3 FEVRIER 2027.docx',
    );
  });

  it('AOUT sans accent', () => {
    expect(nomFichierBulletin('2027-08-14', 'ÉP', '2027-08-15')).toBe(
      '2027-08-14-ÉP-15 AOUT 2027.docx',
    );
  });

  it('DECEMBRE sans accent', () => {
    expect(dateEnLettres('2026-12-31')).toBe('31 DECEMBRE 2026');
  });

  it('des initiales qu’un nom de fichier Windows refuserait sont nettoyées', () => {
    expect(nomFichierBulletin('2026-12-12', 'T/M', '2026-12-13')).toBe(
      '2026-12-12-TM-13 DECEMBRE 2026.docx',
    );
    expect(nomFichierBulletin('2026-12-12', '', '2026-12-13')).toBe(
      '2026-12-12-XX-13 DECEMBRE 2026.docx',
    );
  });
});

describe('Export Word', () => {
  const donnees = {
    dateTitre: 'DIMANCHE 13 DECEMBRE 2026',
    equipage: [
      { libelle: 'Responsable d’exploitation', valeur: 'AGENT 28 (OX), AGENT 30 (FX)' },
      { libelle: 'Supervision', valeur: '/' },
    ],
    b: ['Graphique hiver 2026-2027', 'Terminus Col de Voza pour tous les trains.'],
    c: ['1\u00a0: JEANNE', '2\u00a0: ANNE'],
    d: [
      { libelle: 'OL', texte: 'Ouverture de ligne avec D31 + Étrave' },
      { libelle: 'R1-CB1', texte: 'Préparer JEANNE pour départ sur T1 à 9h.' },
    ],
    consignes: {
      conducteurs: [
        { texte: 'Sablage renforcé <Fayet> & zone', nouvelle: true },
        { texte: 'Consigne reprise de la veille', nouvelle: false },
      ],
    },
    f: Array.from({ length: 16 }, (_, i) => ({ train: `T${i + 1}`, gare: '', texte: '' })),
    visa: 'AGENT 30',
  };
  const fichiers = unzipSync(genererBulletinDocx(GABARIT, donnees));
  const doc = strFromU8(fichiers['word/document.xml']!);
  const enTete = strFromU8(fichiers['word/header3.xml']!);

  it('aucun marqueur ne reste, nulle part', () => {
    for (const [nom, octets] of Object.entries(fichiers)) {
      if (nom.endsWith('.xml')) expect(marqueursRestants(strFromU8(octets)), nom).toEqual([]);
    }
  });

  it('le gabarit lui-même porte un marqueur par run', () => {
    const brut = strFromU8(unzipSync(GABARIT)['word/document.xml']!);
    for (const m of marqueursRestants(brut)) {
      expect(brut).toMatch(new RegExp(`<w:t[^>]*>${m.replace(/[{}]/g, '\\$&')}</w:t>`));
    }
  });

  it('la date du titre est dans l’en-tête', () => {
    expect(enTete).toContain('DIMANCHE 13 DECEMBRE 2026');
    expect(enTete).toContain('VERSION 1');
  });

  it('le tableau F a autant de lignes que de trains du jour', () => {
    for (let i = 1; i <= 16; i++) expect(doc).toContain(`>T${i}</w:t>`);
    expect(doc).not.toContain('>T17</w:t>');
  });

  it('le texte est échappé, et la consigne NOUVELLE sort en rouge', () => {
    expect(doc).toContain('Sablage renforcé &lt;Fayet&gt; &amp; zone');
    const i = doc.indexOf('Sablage renforcé');
    const run = doc.slice(doc.lastIndexOf('<w:r>', i), i);
    expect(run).toContain(`<w:color w:val="${ROUGE_CONSIGNE}"/>`);
    const j = doc.indexOf('Consigne reprise de la veille');
    expect(doc.slice(doc.lastIndexOf('<w:r>', j), j)).not.toContain(ROUGE_CONSIGNE);
  });

  it('le visa et les rubriques sont écrits', () => {
    expect(doc).toContain('>AGENT 30</w:t>');
    expect(doc).toContain('Préparer JEANNE pour départ sur T1 à 9h.');
    expect(doc).toContain('1\u00a0: JEANNE');
  });

  it('les métadonnées du gabarit ne portent aucun auteur', () => {
    const core = strFromU8(unzipSync(GABARIT)['docProps/core.xml']!);
    expect(core).toMatch(/<cp:lastModifiedBy><\/cp:lastModifiedBy>/);
    expect(Object.keys(unzipSync(GABARIT)).some((n) => n.startsWith('customXml/'))).toBe(false);
  });
});
