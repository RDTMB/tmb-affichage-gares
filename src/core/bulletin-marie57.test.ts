// MARIE57 en violet dans le bulletin, quelle que soit l'écriture (21/12/2026).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { genererBulletinDocx, morceauxColores, type DonneesWord } from './bulletin-docx';
import { colorerMachines, htmlFeuille } from './bulletin-feuille';
import { colorerMarie57Html, estMarie57, MARIE57 } from './bulletin-marie57';
import type { Machine } from './types';

const MACHINES: Machine[] = [
  { nom: 'Marie', couleur: '#2E74B5', en_service: true },
  { nom: 'Anne', couleur: '#7FA51E', en_service: true },
];
const VIOLET = '<b class="bj-f-machine" style="color:#7030A0">MARIE57</b>';
const ECRITURES = ['MARIE57', 'MARIE 57', 'Marie57', 'Marie 57', 'marie 57', 'MARIE\u00A057'];

describe('MARIE57', () => {
  it.each(ECRITURES)('« %s » est MARIE57', (e) => {
    expect(estMarie57(e)).toBe(true);
    expect(morceauxColores(`Ouverture avec ${e} + FOURGON`, MACHINES, true)).toEqual([
      { texte: 'Ouverture avec ', couleur: null, gras: false },
      { texte: 'MARIE57', couleur: MARIE57.word, gras: true },
      { texte: ' + FOURGON', couleur: null, gras: false },
    ]);
    expect(colorerMachines(`Ouverture avec ${e} + FOURGON`, MACHINES)).toBe(
      `Ouverture avec ${VIOLET} + FOURGON`,
    );
  });

  it('Marie seule garde sa couleur, à côté de MARIE57', () => {
    expect(morceauxColores('MARIE 57 puis Marie sur T1', MACHINES, false)).toEqual([
      { texte: 'MARIE57', couleur: '7030A0', gras: true },
      { texte: ' puis ', couleur: null, gras: false },
      { texte: 'Marie', couleur: '2E74B5', gras: true },
      { texte: ' sur T1', couleur: null, gras: false },
    ]);
    expect(colorerMachines('MARIE 57 puis Marie sur T1', MACHINES)).toBe(
      `${VIOLET} puis <b class="bj-f-machine" style="color:#2E74B5">Marie</b> sur T1`,
    );
  });

  it('pas de faux MARIE57 : autre nombre, ou collé à un mot', () => {
    for (const t of ['MARIE 570', 'MARIE 5', 'AMARIE57', 'MARIE57B', 'Marie, 57 personnes']) {
      expect(colorerMarie57Html(t)).toBe(t);
      expect(morceauxColores(t, [], false).some((m) => m.couleur === '7030A0')).toBe(false);
    }
    expect(estMarie57('MARIE')).toBe(false);
  });

  it('dans un passage rouge, MARIE57 reste violette', () => {
    expect(morceauxColores('[[Départ avec Marie 57]] à 9h', MACHINES, true)).toEqual([
      { texte: 'Départ avec ', couleur: 'FF0000', gras: false },
      { texte: 'MARIE57', couleur: '7030A0', gras: true },
      { texte: ' à 9h', couleur: null, gras: false },
    ]);
  });

  it('feuille et Word : B, C et D', () => {
    const d: DonneesWord = {
      dateTitre: 'LUNDI 21 DECEMBRE 2026',
      equipage: [{ libelle: 'RV', valeur: '/' }],
      b: ['Déneigement par Marie 57'],
      c: ['1 : MARIE', '2 : marie57'],
      d: [
        { libelle: 'OL', texte: 'Ouverture de ligne avec MARIE 57 + FOURGON' },
        { libelle: 'R1-CB1', texte: '[[Marie57]] en secours' },
      ],
      consignes: {},
      f: [{ train: 'T1', gare: '', texte: '' }],
      visa: 'X',
    };
    const html = htmlFeuille(d, { version: 1, machines: MACHINES });
    expect(html.split(VIOLET).length - 1).toBe(4);
    expect(html).not.toMatch(/Marie 57|marie57|MARIE 57/);

    const gabarit = new Uint8Array(
      readFileSync(
        fileURLToPath(new URL('../assets/gabarit-bulletin-journalier.docx', import.meta.url)),
      ),
    );
    const xml = strFromU8(
      unzipSync(genererBulletinDocx(gabarit, d, undefined, MACHINES))['word/document.xml']!,
    );
    const violets = [...xml.matchAll(/<w:r[ >].*?<\/w:r>/gs)].filter(
      (m) => m[0].includes('<w:color w:val="7030A0"/>') && m[0].includes('>MARIE57<'),
    );
    expect(violets.length).toBe(4);
    expect(xml).not.toMatch(/Marie 57|marie57|MARIE 57/);
  });
});
