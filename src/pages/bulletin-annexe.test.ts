// Dossiers, feuille et visa du bulletin (18/12/2026) — le HTML pur du module.
import { describe, expect, it } from 'vitest';

import { arborescence, lignesDuMois } from '../core/bulletin-dossiers';
import type { ResumeBulletin, VisaBulletin } from '../core/types';
import { htmlDossiers, htmlVisa, imageSignatureSure, type VueVisa } from './bulletin-annexe';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

const visa = (plus: Partial<VisaBulletin> = {}): VisaBulletin => ({
  version: 1,
  signe_le: null,
  signe_par: null,
  signe_nom: null,
  signature_image: null,
  signe_contenu: null,
  ...plus,
});

const vue = (plus: Partial<VueVisa> = {}): VueVisa => ({
  visa: visa(),
  peutSigner: false,
  blocage: '',
  changeDepuisSignature: false,
  maSignature: null,
  padOuvert: false,
  attendu: 'CROIZAT Jean',
  ...plus,
});

describe('Bloc de visa', () => {
  it('non signé, lecteur simple : aucun bouton, et il sait qui signe', () => {
    const html = htmlVisa(vue());
    expect(html).toContain('Pas encore signé (version 1)');
    expect(html).toContain('Attendu au visa : CROIZAT Jean');
    expect(html).toContain('Seul un responsable d’exploitation peut signer');
    expect(html).not.toContain('<button');
  });

  it('non signé, responsable : il signe et gère SA signature', () => {
    const html = htmlVisa(vue({ peutSigner: true }));
    expect(html).toContain('id="bj-signer">Signer le bulletin');
    expect(html).toContain('Ma signature : la dessiner ou l’importer');
    expect(htmlVisa(vue({ peutSigner: true, maSignature: PNG }))).toContain(
      'Ma signature : la modifier',
    );
  });

  it('machines non publiées : la signature est bloquée, et la raison est dite', () => {
    const html = htmlVisa(vue({ peutSigner: true, blocage: 'Publiez d’abord.' }));
    expect(html).toContain('id="bj-signer" disabled');
    expect(html).toContain('Publiez d’abord.');
  });

  it('signé : nom, date et heure de Paris, version, image de signature', () => {
    const html = htmlVisa(
      vue({
        visa: visa({
          version: 2,
          signe_le: '2026-12-18T15:52:00Z',
          signe_nom: 'CROIZAT Jean',
          signature_image: PNG,
        }),
      }),
    );
    expect(html).toContain('CROIZAT Jean');
    expect(html).toContain('Signé en ligne le 18/12/2026 à 16:52 · version 2');
    expect(html).toContain(`src="${PNG}"`);
    expect(html).not.toContain('<button');
  });

  it('signé puis journée modifiée : le responsable re-signe, les autres sont prévenus', () => {
    const signe = visa({ signe_le: '2026-12-18T15:52:00Z', signe_par: 'a@b.fr' });
    const lecteur = htmlVisa(vue({ visa: signe, changeDepuisSignature: true }));
    expect(lecteur).toContain('La journée a changé depuis la signature');
    expect(lecteur).toContain('doit la signer de nouveau');
    const responsable = htmlVisa(
      vue({ visa: signe, changeDepuisSignature: true, peutSigner: true }),
    );
    expect(responsable).toContain('Signer la nouvelle version');
    expect(responsable).toContain('Retirer la signature');
    // Sans nom au profil, l'adresse du jeton fait foi.
    expect(responsable).toContain('a@b.fr');
  });

  it('échappe les noms, et n’affiche qu’un PNG en data:', () => {
    const html = htmlVisa(
      vue({
        visa: visa({
          signe_le: '2026-12-18T15:52:00Z',
          signe_nom: '<img src=x>',
          signature_image: 'javascript:alert(1)',
        }),
      }),
    );
    expect(html).toContain('&lt;img src=x&gt;');
    expect(html).not.toContain('javascript:');
    expect(imageSignatureSure('data:image/svg+xml;base64,AAAA')).toBeNull();
    expect(imageSignatureSure(`${PNG}" onerror="x`)).toBeNull();
    expect(imageSignatureSure(PNG)).toBe(PNG);
  });
});

describe('Carte des dossiers', () => {
  const resumes: ResumeBulletin[] = [
    {
      date: '2026-12-18',
      version: 2,
      signe_le: '2026-12-18T05:53:00Z',
      signe_nom: 'CROIZAT Jean',
      maj_le: '2026-12-18T05:53:00Z',
      maj_par: null,
    },
    {
      date: '2026-08-09',
      version: 1,
      signe_le: null,
      signe_nom: null,
      maj_le: null,
      maj_par: null,
    },
  ];
  const html = htmlDossiers({
    arbre: arborescence(
      resumes.map((r) => r.date),
      ['2026-12-19'],
    ),
    ouvertes: new Set(['H2026']),
    mois: '2026-12',
    lignes: lignesDuMois('2026-12', resumes, '2026-12-18', '2026-12-19'),
    date: '2026-12-19',
  });

  it('chemin, saisons, et seul le dossier déplié montre ses mois', () => {
    expect(html).toContain('Bulletins › Hiver 2026-2027 › <strong>1-Décembre 2026</strong>');
    expect(html).toContain('data-saison="H2026" aria-expanded="true"');
    expect(html).toContain('data-saison="E2026" aria-expanded="false"');
    expect(html).toContain('data-mois="2026-12"');
    expect(html).not.toContain('data-mois="2026-08"');
  });

  it('une ligne par bulletin, avec son état et son signataire', () => {
    expect(html).toContain('data-date="2026-12-18">18 déc 26');
    expect(html).toContain('Signé · version 2');
    expect(html).toContain('CROIZAT Jean');
    expect(html).toContain('data-date="2026-12-19">19 déc 26');
    expect(html).toContain('À préparer');
    expect(html).toMatch(/<tr class="on bj-dos-demain">/);
  });
});
