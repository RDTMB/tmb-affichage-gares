// Dossiers, feuille et visa du bulletin (18/12/2026) — le HTML pur du module.
import { describe, expect, it } from 'vitest';

import { arborescence, lignesDuMois } from '../core/bulletin-dossiers';
import type { ResumeBulletin, VisaBulletin } from '../core/types';
import {
  cleSection,
  htmlDossiers,
  htmlVerrou,
  htmlVisa,
  imageSignatureSure,
  estSectionFeuille,
  replisDepuisTexte,
  type VueVisa,
} from './bulletin-annexe';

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

describe('Signature du compte et verrou (retours de l’exploitant du 18/12/2026)', () => {
  it('tant que le bulletin n’est pas signé, AUCUNE signature dessinée ne s’affiche', () => {
    // Défaut constaté : après une modification, la signature électronique
    // disparaissait mais l'image de la signature du compte restait à l'écran.
    const html = htmlVisa(vue({ peutSigner: true, maSignature: PNG }));
    expect(html).not.toContain('<img');
    expect(html).not.toContain(PNG);
    expect(html).toContain('Ma signature : la modifier');
  });

  it('signé puis déverrouillé pour modification : ni nom ni image, et l’avertissement', () => {
    const html = htmlVisa(
      vue({
        visa: visa({ signe_le: '2026-12-18T15:52:00Z', signe_nom: 'X', signature_image: PNG }),
        enModification: true,
      }),
    );
    expect(html).not.toContain('<img');
    expect(html).not.toContain('Signé en ligne');
    expect(html).toContain('la signature de la version 1 sera retirée');
  });

  const verrou = (plus: Partial<Parameters<typeof htmlVerrou>[0]> = {}): string =>
    htmlVerrou({
      signe: true,
      definitif: false,
      deverrouille: false,
      confirmation: false,
      peutEcrire: true,
      ...plus,
    });

  it('TROIS COULEURS : orange à signer, vert signé encore modifiable, rouge définitif', () => {
    expect(verrou({ signe: false })).toContain('bj-verrou-orange');
    expect(verrou({ signe: false })).toContain('À signer');
    expect(verrou()).toContain('bj-verrou-vert');
    expect(verrou({ definitif: true })).toContain('bj-verrou-rouge');
    // Déverrouillé ou en confirmation : la signature va tomber, donc orange.
    expect(verrou({ deverrouille: true })).toContain('bj-verrou-orange');
    expect(verrou({ confirmation: true })).toContain('bj-verrou-orange');
    // Une seule couleur à la fois.
    for (const html of [verrou({ signe: false }), verrou(), verrou({ definitif: true })]) {
      expect(html.match(/bj-verrou-(orange|vert|rouge)/g)).toHaveLength(1);
    }
  });

  it('signé : cadenas fermé, et un seul geste proposé à qui peut écrire', () => {
    const html = verrou();
    expect(html).toContain('Signé · encore modifiable');
    expect(html).toContain('class="bj-cadenas"');
    expect(html).toContain('id="bj-deverrouiller"');
    const lecteur = verrou({ peutEcrire: false });
    expect(lecteur).toContain('Signé · encore modifiable');
    expect(lecteur).not.toContain('<button');
  });

  it('avant de modifier : « déjà signé, il faudra le faire signer de nouveau »', () => {
    const html = verrou({ confirmation: true });
    expect(html).toContain('Ce bulletin est déjà signé.');
    expect(html).toContain('il faudra la faire signer de nouveau');
    expect(html).toContain('id="bj-verrou-confirmer"');
    expect(html).toContain('id="bj-verrou-annuler"');
  });

  it('déverrouillé : le rappel reste affiché tant que la signature tient', () => {
    const html = verrou({ deverrouille: true });
    expect(html).toContain('Déverrouillé');
    expect(html).not.toContain('<button');
  });

  it('journée passée : verrou DÉFINITIF, aucun bouton, pour personne', () => {
    // Même si l'écran croyait le bulletin déverrouillé ou en confirmation.
    for (const html of [
      verrou({ definitif: true }),
      verrou({ definitif: true, deverrouille: true }),
      verrou({ definitif: true, confirmation: true }),
    ]) {
      expect(html).toContain('verrouillé définitivement');
      expect(html).toContain('ne se modifie plus');
      expect(html).not.toContain('<button');
    }
  });

  it('journée passée : le visa ne propose plus ni de re-signer ni de retirer la signature', () => {
    const html = htmlVisa(
      vue({
        visa: visa({ signe_le: '2026-12-13T15:52:00Z', signe_nom: 'CROIZAT Jean' }),
        peutSigner: true,
        changeDepuisSignature: true,
        fige: true,
      }),
    );
    expect(html).toContain('CROIZAT Jean');
    expect(html).toContain('définitivement verrouillés');
    expect(html).not.toContain('<button');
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

  it('le verrou est AUSSI dans la liste, aux mêmes couleurs, avec l’icône de téléchargement', () => {
    const lignes = lignesDuMois(
      '2026-12',
      [
        { ...resumes[0]!, date: '2026-12-16' },
        { ...resumes[0]!, date: '2026-12-19' },
        { ...resumes[1]!, date: '2026-12-18' },
      ],
      '2026-12-18',
      '2026-12-19',
    );
    const liste = htmlDossiers({
      arbre: arborescence(['2026-12-16'], []),
      ouvertes: new Set(['H2026']),
      mois: '2026-12',
      lignes: [...lignes, ...lignesDuMois('2026-12', [], '2026-12-20', '')],
      date: '2026-12-19',
    });
    // Rouge : signé, journée passée. Orange : à signer. Vert : signé, à venir.
    expect(liste).toMatch(
      /bj-etat-fige">\s*<svg class="bj-cadenas"[\s\S]*?Signé · définitif · version 2/,
    );
    expect(liste).toMatch(
      /bj-etat-a-signer">\s*<svg class="bj-cadenas"[\s\S]*?À signer · version 1/,
    );
    expect(liste).toMatch(/bj-etat-signe">\s*<svg class="bj-cadenas"[\s\S]*?Signé · version 2/);
    // Un bulletin enregistré se télécharge ; un bulletin « à préparer » non.
    expect(liste).toContain(
      'data-telecharge="2026-12-16" aria-label="Télécharger le Word du 16 déc 26"',
    );
    expect(liste).toContain('data-telecharge="2026-12-18"');
    expect(liste).not.toContain('data-telecharge="2026-12-20"');
    expect(liste).toMatch(/bj-etat-a-preparer">À préparer/);
  });

  it('une ligne par bulletin, avec son état et son signataire', () => {
    expect(html).toContain('data-date="2026-12-18">18 déc 26');
    // Signé le jour même : définitif dès minuit (21/12/2026).
    expect(html).toContain('Signé · définitif · version 2');
    expect(html).toContain('CROIZAT Jean');
    expect(html).toContain('<th scope="col">Word</th>');
    expect(html).toContain('data-date="2026-12-19">19 déc 26');
    expect(html).toContain('À préparer');
    expect(html).toMatch(/<tr class="on bj-dos-demain">/);
  });
});

describe('Sections repliables', () => {
  it('une section se nomme d’après son titre, espaces rangés', () => {
    expect(cleSection('\n   A — Équipages du jour  ')).toBe('A — Équipages du jour');
    expect(cleSection('La   feuille')).toBe('La feuille');
  });

  it('le choix gardé sur le poste se relit, et un contenu abîmé vaut « aucun choix »', () => {
    expect([...replisDepuisTexte('{"La feuille":true,"D — Affectations du jour":false}')]).toEqual([
      ['La feuille', true],
      ['D — Affectations du jour', false],
    ]);
    expect(replisDepuisTexte(null).size).toBe(0);
    expect(replisDepuisTexte('{oups').size).toBe(0);
    expect(replisDepuisTexte('{"a":1}').size).toBe(0);
    // L'ancienne forme (liste des sections repliées) n'est plus relue.
    expect(replisDepuisTexte('["La feuille"]').size).toBe(0);
  });

  it('seule la feuille est ouverte par défaut', () => {
    expect(estSectionFeuille('La feuille')).toBe(true);
    expect(estSectionFeuille('Tous les bulletins')).toBe(false);
    expect(estSectionFeuille('B — Graphique d’exploitation')).toBe(false);
  });
});

describe('visa — bulletin pas encore enregistré', () => {
  it('le dit, au lieu d’annoncer une version 1 à signer', () => {
    const html = htmlVisa(vue({ nonEnregistre: true }));
    expect(html).toContain('Bulletin pas encore enregistré');
    expect(html).not.toContain('version 1');
    expect(html).not.toContain('bj-prevenir');
  });
  it('laisse le responsable signer d’emblée (signer enregistre)', () => {
    const html = htmlVisa(vue({ nonEnregistre: true, peutSigner: true }));
    expect(html).toContain('id="bj-signer"');
  });
});
