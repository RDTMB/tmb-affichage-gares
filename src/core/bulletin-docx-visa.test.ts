// Le Word du bulletin SIGNÉ (18/12/2026) : version, signataire, image.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { nomFichierBulletin } from './bulletin';
import { genererBulletinDocx, octetsPng, type DonneesWord } from './bulletin-docx';

const GABARIT = new Uint8Array(
  readFileSync(
    fileURLToPath(new URL('../assets/gabarit-bulletin-journalier.docx', import.meta.url)),
  ),
);

// Un vrai PNG de 1 × 1 pixel.
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const DONNEES: DonneesWord = {
  dateTitre: 'SAMEDI 19 DECEMBRE 2026',
  equipage: [{ libelle: 'Supervision', valeur: 'VICARINI André' }],
  b: ['Graphique hiver 2026-2027'],
  c: ['1 : MARIE'],
  d: [{ libelle: 'R1-CB1', texte: 'Préparer MARIE.' }],
  consignes: {},
  f: [{ train: 'T1', gare: '', texte: '' }],
  visa: 'FRANCOZ Jean-Louis',
};

function parties(octets: Uint8Array): Record<string, string> {
  const fichiers = unzipSync(octets);
  return Object.fromEntries(
    Object.entries(fichiers)
      .filter(([nom]) => nom.endsWith('.xml') || nom.endsWith('.rels'))
      .map(([nom, o]) => [nom, strFromU8(o)]),
  );
}

describe('Word du bulletin signé', () => {
  it('sans visa : rien ne change (nom du planning, VERSION 1, aucune image ajoutée)', () => {
    const fichiers = unzipSync(genererBulletinDocx(GABARIT, DONNEES));
    const p = parties(genererBulletinDocx(GABARIT, DONNEES));
    expect(p['word/document.xml']).toContain('FRANCOZ Jean-Louis');
    expect(p['word/document.xml']).not.toContain('signé en ligne');
    expect(Object.values(p).join('')).toContain('VERSION 1');
    expect(fichiers['word/media/signature.png']).toBeUndefined();
  });

  it('signé : le signataire remplace le nom attendu, avec la date et l’heure', () => {
    const p = parties(
      genererBulletinDocx(GABARIT, DONNEES, {
        version: 1,
        signe: { nom: 'CROIZAT Jean', quand: '18/12/2026 à 16:52' },
      }),
    );
    expect(p['word/document.xml']).toContain('CROIZAT Jean — signé en ligne le 18/12/2026 à 16:52');
    expect(p['word/document.xml']).not.toContain('FRANCOZ Jean-Louis');
  });

  it('signé avec image : le PNG est dans le Word, relié, et dessiné sous le visa', () => {
    const octets = genererBulletinDocx(GABARIT, DONNEES, {
      version: 3,
      signe: { nom: 'CROIZAT Jean', quand: '18/12/2026 à 16:52' },
      signature: PNG,
    });
    const fichiers = unzipSync(octets);
    const p = parties(octets);
    expect(fichiers['word/media/signature.png']).toEqual(octetsPng(PNG));
    expect(p['word/_rels/document.xml.rels']).toContain('Target="media/signature.png"');
    const doc = p['word/document.xml'] ?? '';
    expect(doc).toContain('r:embed="rIdSignatureVisa"');
    expect(doc.indexOf('r:embed="rIdSignatureVisa"')).toBeGreaterThan(
      doc.indexOf('signé en ligne le'),
    );
    // La version de l'en-tête suit.
    expect(Object.values(p).join('')).toContain('VERSION 3');
    expect(Object.values(p).join('')).not.toContain('VERSION 1');
  });

  it('une image sans signature en base n’est pas posée, et un faux PNG non plus', () => {
    const sansVisa = unzipSync(
      genererBulletinDocx(GABARIT, DONNEES, { version: 1, signature: PNG }),
    );
    expect(sansVisa['word/media/signature.png']).toBeUndefined();
    const faux = unzipSync(
      genererBulletinDocx(GABARIT, DONNEES, {
        version: 1,
        signe: { nom: 'X', quand: 'y' },
        signature: 'data:image/png;base64,QUJDRA==',
      }),
    );
    expect(faux['word/media/signature.png']).toBeUndefined();
    expect(octetsPng('data:image/svg+xml;base64,AAAA')).toBeNull();
    expect(octetsPng('data:image/png;base64,%%%')).toBeNull();
  });

  it('un nom de signataire est échappé dans le XML', () => {
    const p = parties(
      genererBulletinDocx(GABARIT, DONNEES, {
        version: 1,
        signe: { nom: 'A & <B>', quand: 'q' },
        signature: PNG,
      }),
    );
    expect(p['word/document.xml']).toContain('A &amp; &lt;B&gt; — signé en ligne le q');
    expect(p['word/document.xml']).toContain('descr="Signature de A &amp; &lt;B&gt;"');
  });
});

describe('Nom du fichier : celui des bulletins d’été, version en plus à partir de la 2', () => {
  it('AAAA-MM-JJ-Initiales-JJ MOIS AAAA, comme « 2026-09-18-DM-19 SEPTEMBRE 2026.docx »', () => {
    expect(nomFichierBulletin('2026-09-18', 'DM', '2026-09-19')).toBe(
      '2026-09-18-DM-19 SEPTEMBRE 2026.docx',
    );
    expect(nomFichierBulletin('2026-12-18', 'TM', '2026-12-19', 1)).toBe(
      '2026-12-18-TM-19 DECEMBRE 2026.docx',
    );
  });

  it('une version corrigée n’écrase pas la précédente dans le dossier', () => {
    expect(nomFichierBulletin('2026-12-18', 'TM', '2026-12-19', 2)).toBe(
      '2026-12-18-TM-19 DECEMBRE 2026 V2.docx',
    );
  });
});
