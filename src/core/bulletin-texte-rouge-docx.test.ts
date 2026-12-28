// Le rouge des rubriques B et D dans le Word et la feuille, et le tableau A
// du gabarit (20/12/2026).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import {
  couleurWord,
  genererBulletinDocx,
  morceauxColores,
  ROUGE_CONSIGNE,
  type DonneesWord,
} from './bulletin-docx';
import type { Machine } from './types';
import { htmlFeuille } from './bulletin-feuille';

const GABARIT = new Uint8Array(
  readFileSync(
    fileURLToPath(new URL('../assets/gabarit-bulletin-journalier.docx', import.meta.url)),
  ),
);

const DONNEES: DonneesWord = {
  dateTitre: 'LUNDI 21 DECEMBRE 2026',
  equipage: [
    { libelle: 'Supervision', valeur: 'BABI Isabelle' },
    { libelle: 'RV', valeur: '/' },
  ],
  b: ['Hiver 2026-2027', '[[Le T1/T2 est supprimé]]', 'Terminus [[Col de Voza]] pour T15.'],
  c: ['1 : MARGUERITE'],
  d: [
    { libelle: 'OL', texte: 'Déneigement avec D31.' },
    {
      libelle: 'R1-CB1',
      texte: 'MARIE 57 + Fourgon. [[Le T1, T2 est supprimé.]] Puis départ sur T7.',
    },
  ],
  consignes: {},
  f: [{ train: 'T1', gare: '', texte: '' }],
  visa: 'MUSSET Thomas',
};

const xml = (): string =>
  strFromU8(unzipSync(genererBulletinDocx(GABARIT, DONNEES))['word/document.xml']!);

/** Les runs du document : leur texte, et s'ils sont en rouge. */
function runs(document: string): { texte: string; rouge: boolean }[] {
  return [...document.matchAll(/<w:r[ >].*?<\/w:r>/gs)].map((m) => ({
    texte: [...m[0].matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((t) => t[1]).join(''),
    rouge: m[0].includes(`<w:color w:val="${ROUGE_CONSIGNE}"/>`),
  }));
}

describe('rouge des rubriques B et D', () => {
  it('Word : la phrase ou les mots marqués sortent en rouge, sans les marques', () => {
    const document = xml();
    expect(document).not.toContain('[[');
    expect(document).not.toContain(']]');
    const r = runs(document);
    const rouge = (texte: string): boolean | undefined => r.find((x) => x.texte === texte)?.rouge;
    expect(rouge('Le T1/T2 est supprimé')).toBe(true);
    expect(rouge('Hiver 2026-2027')).toBe(false);
    expect(rouge('Terminus ')).toBe(false);
    expect(rouge('Col de Voza')).toBe(true);
    expect(rouge(' pour T15.')).toBe(false);
    expect(rouge('MARIE57')).toBe(false);
    expect(rouge('FOURGON')).toBe(false);
    expect(rouge('Le T1, T2 est supprimé.')).toBe(true);
    expect(rouge(' Puis départ sur T7.')).toBe(false);
    expect(rouge('Déneigement avec ')).toBe(false);
  });

  it('Word : un morceau qui commence par un espace le garde', () => {
    expect(xml()).toContain('<w:t xml:space="preserve"> pour T15.</w:t>');
  });

  it('feuille : même rouge, marques retirées', () => {
    const html = htmlFeuille(DONNEES, { version: 1 });
    expect(html).not.toContain('[[');
    expect(html).toContain('<div><span class="bj-f-rouge">Le T1/T2 est supprimé</span></div>');
    expect(html).toContain('Terminus <span class="bj-f-rouge">Col de Voza</span> pour T15.');
    expect(html).toContain('<span class="bj-f-rouge">Le T1, T2 est supprimé.</span> Puis départ');
  });
});

describe('tableau A du Word', () => {
  it('deux colonnes qui tiennent dans la page, sur toutes les lignes', () => {
    const document = xml();
    const tableau = document.slice(document.indexOf('<w:tbl>'), document.indexOf('</w:tbl>'));
    expect(tableau).toContain('BABI Isabelle');
    // Le gabarit d'origine déclarait une 3e colonne fantôme et 18 471 dxa de
    // large (32 cm) pour une page de 10 205 dxa utiles : tableau décalé.
    expect(tableau).toContain('<w:tblW w:w="10773" w:type="dxa"/>');
    expect([...tableau.matchAll(/<w:gridCol /g)]).toHaveLength(2);
    expect(tableau).not.toContain('gridAfter');
    for (const ligne of tableau.matchAll(/<w:tr[ >].*?<\/w:tr>/gs)) {
      expect([...ligne[0].matchAll(/<w:tc>/g)]).toHaveLength(2);
    }
  });
});

describe('couleurs des machines dans le Word (comme la feuille en ligne)', () => {
  const MACHINES: Machine[] = [
    { nom: 'Marie', couleur: '#1f6feb', en_service: true },
    { nom: 'Anne', couleur: '#2e7d32', en_service: true },
    // Blanche cerclée de rouge : c'est son cercle qui se lit sur du papier.
    { nom: 'Marguerite', couleur: '#ffffff', cercle: '#d00', en_service: true },
  ];

  it('une couleur du parc devient six chiffres pour Word, sinon rien', () => {
    expect(couleurWord('#1f6feb')).toBe('1F6FEB');
    expect(couleurWord('#d00')).toBe('DD0000');
    expect(couleurWord('#1f6febcc')).toBe('1F6FEB');
    expect(couleurWord('red')).toBeNull();
    expect(couleurWord(null)).toBeNull();
  });

  it('nom entier, casse indifférente, dans sa couleur et en gras', () => {
    expect(morceauxColores('Préparer MARIE puis départ avec Marguerite.', MACHINES, true)).toEqual([
      { texte: 'Préparer ', couleur: null, gras: false },
      { texte: 'MARIE', couleur: '1F6FEB', gras: true },
      { texte: ' puis départ avec ', couleur: null, gras: false },
      { texte: 'Marguerite', couleur: 'DD0000', gras: true },
      { texte: '.', couleur: null, gras: false },
    ]);
    // « Annecy » ne contient pas la machine Anne ; « MARIE57 » n'est pas « Marie ».
    expect(morceauxColores('Annecy, MARIE57', MACHINES, true)).toEqual([
      { texte: 'Annecy, ', couleur: null, gras: false },
      { texte: 'MARIE57', couleur: '7030A0', gras: true },
    ]);
  });

  it('dans un passage rouge, le reste reste rouge et la machine garde sa couleur', () => {
    expect(morceauxColores('[[Départ avec ANNE]] à 12h', MACHINES, true)).toEqual([
      { texte: 'Départ avec ', couleur: ROUGE_CONSIGNE, gras: false },
      { texte: 'ANNE', couleur: '2E7D32', gras: true },
      { texte: ' à 12h', couleur: null, gras: false },
    ]);
  });

  it('Word : C et D colorés, B jamais (comme en ligne)', () => {
    const document = strFromU8(
      unzipSync(
        genererBulletinDocx(
          GABARIT,
          {
            ...DONNEES,
            b: ['Marie reste au dépôt'],
            c: ['1 : MARGUERITE', '2 : ANNE'],
            d: [{ libelle: 'R3-CB3', texte: 'Préparer MARIE puis départ sur T5 avec MARGUERITE.' }],
          },
          undefined,
          MACHINES,
        ),
      )['word/document.xml']!,
    );
    const run = (texte: string): string =>
      [...document.matchAll(/<w:r[ >].*?<\/w:r>/gs)]
        .map((m) => m[0])
        .find((r) => r.includes(`>${texte}</w:t>`)) ?? '';
    expect(run('MARGUERITE')).toContain('<w:color w:val="DD0000"/>');
    expect(run('MARGUERITE')).toContain('<w:b/>');
    expect(run('ANNE')).toContain('<w:color w:val="2E7D32"/>');
    expect(run('MARIE')).toContain('<w:color w:val="1F6FEB"/>');
    // Le reste garde la couleur du gabarit, sans gras ajouté.
    expect(run('1 : ')).not.toContain('<w:b/>');
    expect(run('1 : ')).not.toContain('DD0000');
    expect(run('Marie reste au dépôt')).not.toContain('1F6FEB');
    expect(run('Marie reste au dépôt')).not.toContain('<w:b/>');
  });

  it('sans machines : aucune couleur de machine, sauf les engins (règle fixe)', () => {
    const colores = [...xml().matchAll(/<w:b\/><w:color w:val="([0-9A-F]{6})"\/>/g)].map(
      (m) => m[1],
    );
    expect(colores).toEqual(['000000', '7030A0', '833C0B']);
  });
});

describe('retours à la ligne de la rubrique D', () => {
  const AVEC_RETOURS: DonneesWord = {
    ...DONNEES,
    d: [
      {
        libelle: 'OL',
        texte:
          'Ouverture de ligne avec MARIE.\n[[Thierry : maintenance des 7 j.]]\nRetour : essai hebdo.',
      },
    ],
  };

  it('Word : chaque retour à la ligne est un vrai saut de ligne, le rouge tient', () => {
    const document = strFromU8(
      unzipSync(genererBulletinDocx(GABARIT, AVEC_RETOURS))['word/document.xml']!,
    );
    const debut = document.indexOf('Ouverture de ligne avec MARIE.');
    const cellule = document.slice(debut, document.indexOf('</w:tc>', debut));
    expect([...cellule.matchAll(/<w:br\/>/g)]).toHaveLength(2);
    expect(cellule).not.toContain('\n');
    const rouge = [...document.matchAll(/<w:r[ >].*?<\/w:r>/gs)]
      .map((m) => m[0])
      .find((r) => r.includes('Thierry : maintenance des 7 j.'));
    expect(rouge).toContain(`<w:color w:val="${ROUGE_CONSIGNE}"/>`);
  });

  it('feuille : mêmes retours à la ligne', () => {
    const html = htmlFeuille(AVEC_RETOURS, { version: 1 });
    expect(html).toContain(
      'Ouverture de ligne avec MARIE.<br><span class="bj-f-rouge">Thierry : maintenance des 7 j.</span><br>Retour : essai hebdo.',
    );
  });

  it('sans retour à la ligne : aucun saut ajouté', () => {
    expect(xml()).not.toContain('<w:br/><w:t xml:space="preserve">');
  });
});
