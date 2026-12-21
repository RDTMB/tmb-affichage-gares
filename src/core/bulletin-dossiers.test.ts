import { describe, expect, it } from 'vitest';

import {
  arborescence,
  bornesMois,
  dateDepuisNomFichier,
  dateHeureCourte,
  lignesDuMois,
  nomBulletin,
  saisonDe,
} from './bulletin-dossiers';
import type { ResumeBulletin } from './types';

const resume = (date: string, plus: Partial<ResumeBulletin> = {}): ResumeBulletin => ({
  date,
  version: 1,
  signe_le: null,
  signe_nom: null,
  maj_le: null,
  maj_par: null,
  ...plus,
});

describe('Saisons : par le mois, jamais par les dates d’ouverture', () => {
  it('novembre à avril = hiver à cheval sur deux années', () => {
    expect(saisonDe('2026-12-19').libelle).toBe('Hiver 2026-2027');
    expect(saisonDe('2027-03-29').libelle).toBe('Hiver 2026-2027');
    expect(saisonDe('2026-11-02').cle).toBe('H2026');
    expect(saisonDe('2027-04-30').cle).toBe('H2026');
  });

  it('mai à octobre = été de l’année', () => {
    expect(saisonDe('2026-06-13').libelle).toBe('Été 2026');
    expect(saisonDe('2026-10-31').cle).toBe('E2026');
  });

  it('bornes d’un mois, année bissextile comprise', () => {
    expect(bornesMois('2026-12')).toEqual({ du: '2026-12-01', au: '2026-12-31' });
    expect(bornesMois('2028-02')).toEqual({ du: '2028-02-01', au: '2028-02-29' });
  });
});

describe('Arborescence des dossiers', () => {
  it('saisons de la plus récente à la plus ancienne, mois numérotés comme sur le SharePoint', () => {
    const arbre = arborescence(
      ['2026-12-12', '2026-12-13', '2027-01-02', '2026-08-09', '2026-07-01'],
      [],
    );
    expect(arbre.map((s) => s.libelle)).toEqual(['Hiver 2026-2027', 'Été 2026']);
    expect(arbre[0]?.mois.map((m) => [m.libelle, m.nombre])).toEqual([
      ['1-Décembre 2026', 2],
      ['2-Janvier 2027', 1],
    ]);
    expect(arbre[1]?.mois.map((m) => m.libelle)).toEqual(['1-Juillet 2026', '2-Août 2026']);
    expect(arbre[0]?.nombre).toBe(3);
  });

  it('le mois regardé a toujours son dossier, même vide', () => {
    const arbre = arborescence([], ['2026-12-19']);
    expect(arbre).toHaveLength(1);
    expect(arbre[0]?.mois).toEqual([{ cle: '2026-12', libelle: '1-Décembre 2026', nombre: 0 }]);
  });

  it('l’été d’une année précède l’hiver qui la suit', () => {
    const arbre = arborescence(['2026-06-20', '2026-01-10', '2026-12-12'], []);
    expect(arbre.map((s) => s.cle)).toEqual(['H2026', 'E2026', 'H2025']);
  });
});

describe('Lignes d’un mois', () => {
  const resumes = [
    resume('2026-12-17', { signe_le: '2026-12-16T14:06:00Z', signe_nom: 'CROIZAT Jean' }),
    resume('2026-12-18', { version: 2, maj_le: '2026-12-18T05:53:00Z' }),
    resume('2027-01-02'),
  ];

  it('bulletins enregistrés, plus aujourd’hui et demain s’ils manquent', () => {
    const lignes = lignesDuMois('2026-12', resumes, '2026-12-18', '2026-12-19');
    expect(lignes.map((l) => [l.nom, l.jour, l.libelleEtat, l.repere])).toEqual([
      // Signé et journée passée : verrou définitif.
      ['17 déc 26', 'Jeu.', 'Signé · définitif · version 1', ''],
      ['18 déc 26', 'Ven.', 'À signer · version 2', 'aujourdhui'],
      ['19 déc 26', 'Sam.', 'À préparer', 'demain'],
    ]);
    expect(lignes[0]?.signePar).toBe('CROIZAT Jean');
    expect(lignes[1]?.modifie).toBe('18/12 06:53');
    expect(lignes[2]?.modifie).toBe('');
  });

  it('n’invente aucune autre date', () => {
    expect(lignesDuMois('2027-01', resumes, '2026-12-18', '2026-12-19').map((l) => l.date)).toEqual(
      ['2027-01-02'],
    );
    expect(lignesDuMois('2027-02', resumes, '2026-12-18', '2026-12-19')).toEqual([]);
  });

  it('signé : « figé » dès que la journée a commencé (minuit), « signé » avant', () => {
    const signe = (date: string): ResumeBulletin =>
      resume(date, { signe_le: '2026-12-10T10:00:00Z', signe_nom: 'X' });
    const etats = lignesDuMois(
      '2026-12',
      [signe('2026-12-17'), signe('2026-12-18'), signe('2026-12-19'), resume('2026-12-16')],
      '2026-12-18',
      '2026-12-19',
    ).map((l) => [l.date, l.etat]);
    expect(etats).toEqual([
      // Passé mais jamais signé : il reste « à signer ».
      ['2026-12-16', 'a-signer'],
      ['2026-12-17', 'fige'],
      // Le jour même : figé dès minuit (décision du 21/12/2026).
      ['2026-12-18', 'fige'],
      ['2026-12-19', 'signe'],
    ]);
  });

  it('un nom de signataire sans signature ne s’affiche pas', () => {
    const lignes = lignesDuMois('2026-12', [resume('2026-12-10', { signe_nom: 'X' })], '', '');
    expect(lignes[0]?.signePar).toBe('');
  });
});

describe('Petits formats', () => {
  it('nom de fichier court', () => {
    expect(nomBulletin('2026-12-09')).toBe('9 déc 26');
    expect(nomBulletin('2027-02-28')).toBe('28 févr 27');
  });

  it('heure de Paris, été comme hiver ; illisible = vide', () => {
    expect(dateHeureCourte('2026-07-01T10:00:00Z')).toBe('01/07 12:00');
    expect(dateHeureCourte('n’importe quoi')).toBe('');
    expect(dateHeureCourte(null)).toBe('');
  });
});

describe('bulletins faits à la main (21/12/2026)', () => {
  const resume = (date: string): ResumeBulletin => ({
    date,
    version: 1,
    signe_le: null,
    signe_nom: null,
    maj_le: '2026-12-18T19:08:51Z',
    maj_par: null,
  });

  it('un bulletin manuel prime sur la saisie enregistrée : « Signé manuellement », verrouillé', () => {
    const l = lignesDuMois(
      '2026-12',
      [resume('2026-12-18'), resume('2026-12-22')],
      '2026-12-21',
      '2026-12-22',
      new Set(['2026-12-12', '2026-12-18']),
    );
    expect(l.map((x) => [x.date, x.etat, x.libelleEtat])).toEqual([
      ['2026-12-12', 'manuel', 'Signé manuellement'],
      ['2026-12-18', 'manuel', 'Signé manuellement'],
      ['2026-12-21', 'a-preparer', 'À préparer'],
      ['2026-12-22', 'a-signer', 'À signer · version 1'],
    ]);
  });

  it('sans bulletins manuels, rien ne change', () => {
    const l = lignesDuMois('2026-12', [resume('2026-12-18')], '2026-12-21', '2026-12-22');
    expect(l[0]?.etat).toBe('a-signer');
  });
});

describe('date d’un bulletin manuel, lue dans le nom du Word', () => {
  it.each([
    ['12 dec 26.docx', '2026-12-12'],
    ['20 dec 26.docx', '2026-12-20'],
    ['3 janv 27.docx', '2027-01-03'],
    ['19 déc. 2026.docx', '2026-12-19'],
    ['2026-12-20-TM-21 DECEMBRE 2026.docx', '2026-12-21'],
    ['5 juil 27.docx', '2027-07-05'],
    ['5 juin 27.docx', '2027-06-05'],
  ])('%s → %s', (nom, date) => {
    expect(dateDepuisNomFichier(nom)).toBe(date);
  });

  it.each(['bulletin.docx', '31 fev 27.docx', '12 truc 26.docx', 'note 2026.docx'])(
    '%s → rien',
    (nom) => {
      expect(dateDepuisNomFichier(nom)).toBeNull();
    },
  );
});
