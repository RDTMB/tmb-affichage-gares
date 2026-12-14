// Rubrique E : équipes « OL » (ouverture de ligne) et « PM1/PM2 »
// (permanences), relevées sur les bulletins faits à la main les 15 et
// 16/12/2026. Tests écrits AVANT l'implémentation et vus en échec.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { composerBulletin, saisieVide } from './bulletin';
import { genererBulletinDocx, marqueursRestants, ROUGE_CONSIGNE } from './bulletin-docx';
import type { DonneesWord } from './bulletin-docx';
import type { Consigne, EquipeConsigne, SaisieBulletin } from './types';
import { EQUIPES_CONSIGNES } from './types';

const GABARIT = new Uint8Array(
  readFileSync(
    fileURLToPath(new URL('../assets/gabarit-bulletin-journalier.docx', import.meta.url)),
  ),
);

/**
 * Tableau E tel que l'export l'écrivait AVANT ce lot, pour les quatre
 * consignes de `QUATRE` ci-dessous (produit par le code de `dev` 0af57ef).
 */
const TABLEAU_E_AVANT = readFileSync(
  fileURLToPath(new URL('./__fixtures__/bulletin-tableau-e-avant-ol-pm.xml', import.meta.url)),
  'utf-8',
);

const QUATRE: Partial<Record<EquipeConsigne, Consigne[]>> = {
  conducteurs: [
    { texte: 'Consigne conducteurs nouvelle', nouvelle: true },
    { texte: 'Consigne conducteurs reprise', nouvelle: false },
  ],
  chefs_de_bord: [{ texte: 'Consigne chefs de bord', nouvelle: false }],
  caisses: [{ texte: 'Consigne caisses', nouvelle: true }],
  agents_de_gare: [{ texte: 'Consigne agents de gare', nouvelle: false }],
};

function donnees(consignes: Partial<Record<EquipeConsigne, Consigne[]>>): DonneesWord {
  return {
    dateTitre: 'LUNDI 14 DECEMBRE 2026',
    equipage: [],
    b: [],
    c: [],
    d: [],
    consignes,
    f: [],
    visa: '',
  };
}

function documentXml(d: DonneesWord): string {
  return strFromU8(unzipSync(genererBulletinDocx(GABARIT, d))['word/document.xml']!);
}

/** Le tableau E du document : celui qui porte l'en-tête « Équipes ». */
function tableauE(doc: string): string {
  const i = doc.indexOf('>Équipes</w:t>');
  const a = doc.lastIndexOf('<w:tbl>', i);
  const b = doc.indexOf('</w:tbl>', i) + '</w:tbl>'.length;
  return doc.slice(a, b);
}

/** Libellé (1re cellule) de chaque ligne du tableau, en-tête compris. */
function libelles(tableau: string): string[] {
  return [...tableau.matchAll(/<w:tr\b[\s\S]*?<\/w:tr>/g)].map((m) => {
    const tc = /<w:tc>[\s\S]*?<\/w:tc>/.exec(m[0])?.[0] ?? '';
    return [...tc.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((t) => t[1]).join('');
  });
}

describe('Équipes de la rubrique E', () => {
  it('six équipes, dans l’ordre du bulletin papier', () => {
    expect([...EQUIPES_CONSIGNES]).toEqual([
      'ol',
      'conducteurs',
      'chefs_de_bord',
      'caisses',
      'agents_de_gare',
      'pm',
    ]);
  });
});

describe('Export Word — lignes OL et PM1/PM2', () => {
  const avecOlPm = {
    ...QUATRE,
    ol: [
      { texte: 'Consigne OL nouvelle', nouvelle: true },
      { texte: 'Consigne OL reprise', nouvelle: false },
    ],
    pm: [{ texte: 'Consigne PM reprise', nouvelle: false }],
  };

  it('avec des consignes OL et PM : six lignes, OL en tête, PM1/PM2 en fin', () => {
    const doc = documentXml(donnees(avecOlPm));
    expect(libelles(tableauE(doc))).toEqual([
      'Équipes',
      'OL',
      'Conducteurs',
      'Chefs de bord',
      'Caisses',
      'Agents de gare',
      'PM1/PM2',
    ]);
    const e = tableauE(doc);
    expect(e.indexOf('Consigne OL nouvelle')).toBeLessThan(e.indexOf('Consigne OL reprise'));
    expect(e.indexOf('Consigne OL reprise')).toBeLessThan(e.indexOf('>Conducteurs<'));
    expect(e.indexOf('>Agents de gare<')).toBeLessThan(e.indexOf('Consigne PM reprise'));
    expect(marqueursRestants(doc)).toEqual([]);
  });

  it('une consigne OL « nouvelle » sort en rouge, une reprise non', () => {
    const doc = documentXml(donnees(avecOlPm));
    const i = doc.indexOf('Consigne OL nouvelle');
    expect(doc.slice(doc.lastIndexOf('<w:r>', i), i)).toContain(
      `<w:color w:val="${ROUGE_CONSIGNE}"/>`,
    );
    const j = doc.indexOf('Consigne OL reprise');
    expect(doc.slice(doc.lastIndexOf('<w:r>', j), j)).not.toContain(ROUGE_CONSIGNE);
    const k = doc.indexOf('Consigne PM reprise');
    expect(doc.slice(doc.lastIndexOf('<w:r>', k), k)).not.toContain(ROUGE_CONSIGNE);
  });

  it('une seule des deux : seule sa ligne est imprimée', () => {
    const doc = documentXml(donnees({ ...QUATRE, pm: [{ texte: 'Permanence', nouvelle: true }] }));
    expect(libelles(tableauE(doc))).toEqual([
      'Équipes',
      'Conducteurs',
      'Chefs de bord',
      'Caisses',
      'Agents de gare',
      'PM1/PM2',
    ]);
    expect(marqueursRestants(doc)).toEqual([]);
  });

  it('sans consigne OL ni PM : quatre lignes, tableau identique à avant ce lot', () => {
    const doc = documentXml(donnees(QUATRE));
    expect(libelles(tableauE(doc))).toEqual([
      'Équipes',
      'Conducteurs',
      'Chefs de bord',
      'Caisses',
      'Agents de gare',
    ]);
    expect(tableauE(doc)).toBe(TABLEAU_E_AVANT);
    expect(marqueursRestants(doc)).toEqual([]);
  });

  it('des consignes OL et PM vides (texte blanc) ne font pas de ligne', () => {
    const doc = documentXml(
      donnees({
        ...QUATRE,
        ol: [{ texte: '   ', nouvelle: true }],
        pm: [],
      }),
    );
    expect(tableauE(doc)).toBe(TABLEAU_E_AVANT);
  });
});

describe('Rétrocompatibilité et reprise de la veille', () => {
  const entrees = (saisie: SaisieBulletin, veille: SaisieBulletin | null) =>
    composerBulletin({
      date: '2026-12-16',
      grille: null,
      jour: null,
      suivants: [],
      affluence: [],
      machines: [],
      affectations: [],
      roulements: [],
      saisie,
      veille,
    });

  it('un bulletin déjà en base sans les clés ol et pm est lu sans erreur', () => {
    const ancien: SaisieBulletin = {
      ...saisieVide('2026-12-16'),
      consignes: { conducteurs: [{ texte: 'Ancienne', nouvelle: true }] },
    };
    const b = entrees(ancien, null);
    expect(b.consignes.ol).toEqual([]);
    expect(b.consignes.pm).toEqual([]);
    expect(b.consignes.conducteurs).toEqual([{ texte: 'Ancienne', nouvelle: true }]);
  });

  it('les consignes OL et PM de la veille sont reprises, plus « nouvelles »', () => {
    const veille: SaisieBulletin = {
      ...saisieVide('2026-12-15'),
      consignes: {
        ol: [{ texte: 'Ouverture : contrôle voie', nouvelle: true }],
        pm: [{ texte: 'Permanence au Fayet', nouvelle: true }],
      },
    };
    const b = entrees(saisieVide('2026-12-16'), veille);
    expect(b.consignesReprises).toBe(true);
    expect(b.consignes.ol).toEqual([{ texte: 'Ouverture : contrôle voie', nouvelle: false }]);
    expect(b.consignes.pm).toEqual([{ texte: 'Permanence au Fayet', nouvelle: false }]);
  });
});
