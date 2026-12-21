import { describe, expect, it } from 'vitest';

import type { DonneesWord } from './bulletin-docx';
import { colorerMachines, contenuSigne, htmlFeuille, memeContenu } from './bulletin-feuille';
import type { Machine } from './types';

const DONNEES: DonneesWord = {
  dateTitre: 'SAMEDI 19 DECEMBRE 2026',
  equipage: [
    { libelle: 'Responsable d’exploitation', valeur: 'CROIZAT Jean (OX)' },
    { libelle: 'RV', valeur: '' },
  ],
  b: ['Graphique hiver 2026-2027', 'Ouverture de Bellevue ce jour.'],
  c: ['1 : MARIE', '2 : JEANNE'],
  d: [
    { libelle: 'R1-CB1', texte: 'Préparer JEANNE pour départ sur T1 à 9h.' },
    { libelle: 'OL', texte: 'Maintenance des 7 j de Anne.\nEssai <sprinklage>' },
  ],
  consignes: {
    conducteurs: [{ texte: 'Sablage renforcé.', nouvelle: true }],
    pm: [],
  },
  f: [{ train: 'T1', gare: '', texte: '' }],
  visa: 'CROIZAT Jean',
};

const MACHINES = [
  { nom: 'Marie', couleur: '#002060' },
  { nom: 'Jeanne', couleur: '#c00000' },
  { nom: 'Anne', couleur: 'red; background:url(x)' },
] as Machine[];

describe('Feuille du bulletin : la mise en page du Word', () => {
  const html = htmlFeuille(DONNEES, { version: 2, machines: MACHINES });

  it('porte l’en-tête, les six rubriques et le pied du bulletin papier', () => {
    expect(html).toContain('VERSION 2');
    expect(html).toContain('SAMEDI 19 DECEMBRE 2026');
    for (const titre of [
      'A- ÉQUIPAGES DU JOUR',
      'B- GRAPHIQUE D’EXPLOITATION',
      'C- MACHINES AU ROULEMENT',
      'D- AFFECTATIONS DU JOUR',
      'E- CONSIGNES PARTICULIERES',
      'F- GROUPES ET CIRCULATIONS SPECIALES',
    ]) {
      expect(html).toContain(titre);
    }
    expect(html).toContain('CEX01');
    expect(html).toContain('Ensemble du personnel RTMB');
  });

  it('échappe tout texte saisi', () => {
    expect(html).toContain('Essai &lt;sprinklage&gt;');
    expect(html).not.toContain('<sprinklage>');
  });

  it('une ligne vide s’imprime « / », une consigne nouvelle sort en rouge', () => {
    expect(html).toMatch(/<th scope="row">RV<\/th><td>\/<\/td>/);
    expect(html).toContain('<div class="bj-f-nouvelle">Sablage renforcé.</div>');
  });

  it('OL et PM1/PM2 ne s’impriment en E que s’ils ont une consigne', () => {
    expect(html).not.toMatch(/<th scope="row">PM1\/PM2<\/th><td>\/<\/td>/);
    expect(html).toMatch(/<th scope="row">Caisses<\/th><td>\/<\/td>/);
  });

  it('colore les machines, mot entier, sans laisser passer une couleur douteuse', () => {
    expect(html).toContain('<b class="bj-f-machine" style="color:#002060">MARIE</b>');
    expect(html).toContain('<b class="bj-f-machine" style="color:#c00000">JEANNE</b>');
    // « Anne » a une couleur qui n'est pas un hexadécimal : elle n'est pas colorée.
    expect(html).toContain('de Anne.');
    expect(html).not.toContain('background:url');
    // Machine blanche cerclée (Marguerite) : la couleur du cercle.
    expect(
      colorerMachines('Marguerite', [
        { nom: 'Marguerite', couleur: '#FFFFFF', cercle: '#E52A23' },
      ] as Machine[]),
    ).toContain('color:#E52A23');
    // « JEANNE » contient « ANNE » : pas de coloration à l'intérieur d'un mot.
    expect(colorerMachines('JEANNE', [{ nom: 'Anne', couleur: '#00ff00' }] as Machine[])).toBe(
      'JEANNE',
    );
  });

  it('sans bloc fourni, le visa est celui du planning', () => {
    expect(html).toContain('VISA RESPONSABLE D’EXPLOITATION :</strong> CROIZAT Jean');
    expect(htmlFeuille(DONNEES, { version: 1, visaHtml: '<p id="v">x</p>' })).toContain(
      '<p id="v">x</p>',
    );
  });
});

describe('Contenu signé : relu en base, donc validé', () => {
  it('accepte ce que la feuille imprime, et le rend tel quel', () => {
    const relu = contenuSigne(JSON.parse(JSON.stringify(DONNEES)));
    expect(relu).toEqual(DONNEES);
  });

  it('refuse toute forme inattendue', () => {
    expect(contenuSigne(null)).toBeNull();
    expect(contenuSigne([])).toBeNull();
    expect(contenuSigne({ ...DONNEES, c: 'MARIE' })).toBeNull();
    expect(contenuSigne({ ...DONNEES, d: [{ libelle: 'OL' }] })).toBeNull();
    expect(contenuSigne({ ...DONNEES, consignes: { caisses: [{ texte: 1 }] } })).toBeNull();
    expect(contenuSigne({ ...DONNEES, visa: undefined })).toBeNull();
  });

  it('compare deux contenus sans dépendre de l’ordre des clés', () => {
    // Les mêmes champs, clés dans l'ordre INVERSE (comme un JSON relu en base).
    const autreOrdre = Object.fromEntries(
      Object.entries(JSON.parse(JSON.stringify(DONNEES)) as Record<string, unknown>).reverse(),
    ) as unknown as DonneesWord;
    expect(memeContenu(DONNEES, autreOrdre)).toBe(true);
    expect(memeContenu(DONNEES, { ...DONNEES, c: ['1 : MARIE', '2 : ANNE'] })).toBe(false);
  });
});

describe('Feuille du bulletin : écrire directement sur la feuille', () => {
  const edition = {
    a: [{ champ: 'bj-a-0', main: true }, null],
    b: { champ: 'bj-b' },
    d: [{ champ: 'bj-d-0' }, { champ: 'bj-d-1' }],
    e: { conducteurs: [{ champ: 'bj-e-conducteurs-0', main: true }] },
    f: [{ texte: { champ: 'bj-f-0' }, gare: { champ: 'bj-fg-0' } }],
  };

  it('sans édition, aucune case n’est cliquable (feuille signée ou sans droit)', () => {
    const html = htmlFeuille(DONNEES, { version: 1 });
    expect(html).not.toContain('data-champ');
    expect(html).not.toContain('bj-f-ajout');
  });

  it('chaque case modifiable désigne le champ de rubrique qu’elle pilote', () => {
    const html = htmlFeuille(DONNEES, { version: 1, edition });
    for (const champ of [
      'bj-a-0',
      'bj-b',
      'bj-d-0',
      'bj-d-1',
      'bj-e-conducteurs-0',
      'bj-f-0',
      'bj-fg-0',
    ])
      expect(html).toContain(`data-champ="${champ}"`);
    // La ligne A sans cible reste en lecture.
    expect(html.match(/data-champ="bj-a-/g)).toHaveLength(1);
    expect(html).toContain('data-libelle="A — Responsable d’exploitation"');
    expect(html).toContain('bj-f-main');
  });

  it('propose d’ajouter une consigne à chaque équipe', () => {
    const html = htmlFeuille(DONNEES, { version: 1, edition });
    expect(html).toContain('data-ajoute-consigne="conducteurs"');
    expect(html).toContain('data-ajoute-consigne="pm"');
  });

  it('le libellé de la case est échappé', () => {
    const d = { ...DONNEES, equipage: [{ libelle: '<img src=x>', valeur: 'X' }] };
    const html = htmlFeuille(d, { version: 1, edition: { ...edition, a: [{ champ: 'bj-a-0' }] } });
    expect(html).not.toContain('<img src=x>');
  });
});
