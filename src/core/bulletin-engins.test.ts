// Les engins du bulletin, quelle que soit l'écriture : MARIE57 (21/12/2026),
// D31, FOURGON, BEILHACK et ETRAVE (28/12/2026).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { genererBulletinDocx, morceauxColores, type DonneesWord } from './bulletin-docx';
import { colorerMachines, htmlFeuille } from './bulletin-feuille';
import { colorerEnginsHtml, enginDe } from './bulletin-engins';
import type { Machine } from './types';

const MACHINES: Machine[] = [
  { nom: 'Marie', couleur: '#2E74B5', en_service: true },
  { nom: 'Anne', couleur: '#7FA51E', en_service: true },
];
const VIOLET = '<b class="bj-f-machine" style="color:#7030A0">MARIE57</b>';
const ECRITURES = ['MARIE57', 'MARIE 57', 'Marie57', 'Marie 57', 'marie 57', 'MARIE\u00A057'];

describe('MARIE57', () => {
  it.each(ECRITURES)('« %s » est MARIE57', (e) => {
    expect(enginDe(e)?.nom).toBe('MARIE57');
    expect(morceauxColores(`Ouverture avec ${e} + wagon`, MACHINES, true)).toEqual([
      { texte: 'Ouverture avec ', couleur: null, gras: false },
      { texte: 'MARIE57', couleur: '7030A0', gras: true },
      { texte: ' + wagon', couleur: null, gras: false },
    ]);
    expect(colorerMachines(`Ouverture avec ${e} + wagon`, MACHINES)).toBe(
      `Ouverture avec ${VIOLET} + wagon`,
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
      expect(colorerEnginsHtml(t)).toBe(t);
      expect(morceauxColores(t, [], false).some((m) => m.couleur === '7030A0')).toBe(false);
    }
    expect(enginDe('MARIE')).toBeNull();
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
        { libelle: 'OL', texte: 'Ouverture de ligne avec MARIE 57 + wagon' },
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

describe('D31, FOURGON, BEILHACK, ETRAVE', () => {
  const b = (nom: string, couleur: string): string =>
    `<b class="bj-f-machine" style="color:#${couleur}">${nom}</b>`;
  // Écritures relevées dans les bulletins réels, et leurs voisines.
  const CAS: [string, string, string][] = [
    ['D31', 'D31', '000000'],
    ['d31', 'D31', '000000'],
    ['D 31', 'D31', '000000'],
    ['fourgon', 'FOURGON', '833C0B'],
    ['Fourgons', 'FOURGONS', '833C0B'],
    ['Beilhack', 'BEILHACK', '833C0B'],
    ['ETRAVE', 'ETRAVE', '833C0B'],
    ['Etrave', 'ETRAVE', '833C0B'],
    ['Étrave', 'ETRAVE', '833C0B'],
    ['e\u0301trave', 'ETRAVE', '833C0B'],
  ];

  it.each(CAS)('« %s » s’imprime %s', (saisie, nom, couleur) => {
    expect(morceauxColores(`Avec ${saisie}.`, MACHINES, true)).toEqual([
      { texte: 'Avec ', couleur: null, gras: false },
      { texte: nom, couleur, gras: true },
      { texte: '.', couleur: null, gras: false },
    ]);
    expect(colorerMachines(`Avec ${saisie}.`, MACHINES)).toBe(`Avec ${b(nom, couleur)}.`);
  });

  it('collés à un « + » ou à une apostrophe, à l’écran comme dans le Word', () => {
    const t = 'Déneigement avec D31+Beilhack, passer l’étrave puis Marie';
    const html = colorerMachines(t, MACHINES);
    expect(html).toBe(
      `Déneigement avec ${b('D31', '000000')}+${b('BEILHACK', '833C0B')}, passer l’${b('ETRAVE', '833C0B')} puis ${b('Marie', '2E74B5')}`,
    );
    const word = morceauxColores(t, MACHINES, true)
      .map((m) => (m.gras ? b(m.texte, m.couleur ?? '') : m.texte))
      .join('');
    expect(word).toBe(html);
  });

  it('pas de faux engin : autre numéro, ou mot plus long', () => {
    for (const t of ['D310', 'AD31', 'D3', 'le 31', 'fourgonnette', 'étraves2']) {
      expect(colorerEnginsHtml(t)).toBe(t);
      expect(morceauxColores(t, [], false).some((m) => m.gras)).toBe(false);
    }
  });
});
