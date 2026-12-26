// Où et sous quel nom ranger un bulletin verrouillé (24/12/2026).
import { describe, expect, it } from 'vitest';

import { dossierDuMois, estADeposer, fichiersDuJour, nomDepot } from './depot-bulletin';

// Noms RELEVÉS dans le SharePoint le 24/12/2026.
const DOSSIERS = ['1-Décembre 2026', '2-Janvier 2027', '3-Février 2027', '4-Mars 2027'];

describe('Dossier du mois', () => {
  it('suit le mois du BULLETIN, accents composés ou non', () => {
    expect(dossierDuMois(DOSSIERS, '2027-01-01')).toBe('2-Janvier 2027');
    const decompose = DOSSIERS.map((d) => d.normalize('NFD'));
    expect(dossierDuMois(decompose, '2027-02-03')).toBe(decompose[2]);
  });

  it('absent ou en double : lève, ne devine pas', () => {
    expect(() => dossierDuMois(DOSSIERS, '2027-04-01')).toThrow(/introuvable/);
    expect(() => dossierDuMois(DOSSIERS, '2026-01-01')).toThrow(/introuvable/);
    expect(() => dossierDuMois([...DOSSIERS, '5 - mars 2027'], '2027-03-01')).toThrow(/Plusieurs/);
  });
});

describe('Nom du fichier', () => {
  const b = {
    date: '2026-12-24',
    version: 1,
    redacteur: 'AB',
    signe_le: '2026-12-23T14:59:00Z',
    signe_nom: 'NOM Prénom',
  };
  it('jour de la signature (heure de Paris), initiales, jour du bulletin, version', () => {
    expect(nomDepot(b)).toBe('2026-12-23-AB-24 DECEMBRE 2026.docx');
    expect(nomDepot({ ...b, signe_le: '2026-12-23T23:30:00Z', version: 2 })).toBe(
      '2026-12-24-AB-24 DECEMBRE 2026 V2.docx',
    );
    expect(nomDepot({ ...b, redacteur: ' ' })).toBe('2026-12-23-NP-24 DECEMBRE 2026.docx');
  });

  it('retrouve les fichiers du jour, pas ceux d’un jour voisin', () => {
    const noms = [
      '2026-12-01-XY-2 DECEMBRE 2026.docx',
      '2026-12-21-XY-22 DECEMBRE 2026.docx',
      '2026-12-21-ZZ-22 DECEMBRE 2026 V2.docx',
      '2026-12-22-XY-23 DECEMBRE 2026.docx',
    ];
    expect(fichiersDuJour(noms, '2026-12-22')).toEqual([noms[1], noms[2]]);
    expect(fichiersDuJour(noms, '2026-12-02')).toEqual([noms[0]]);
  });
});

it('verrouillé = signé ET journée commencée à Paris', () => {
  const signe = '2026-12-23T14:59:00Z';
  expect(estADeposer('2026-12-24', signe, new Date('2026-12-23T22:59:00Z'))).toBe(false);
  expect(estADeposer('2026-12-24', signe, new Date('2026-12-23T23:01:00Z'))).toBe(true);
  expect(estADeposer('2026-12-24', null, new Date('2026-12-25T12:00:00Z'))).toBe(false);
});
