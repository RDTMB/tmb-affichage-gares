// Rubrique D : la phrase du jour suit les machines, l'ajout de l'agent reste
// (demande de l'exploitant du 28/12/2026). Textes des bulletins réels de
// décembre 2026, noms d'agents retirés.
import { describe, expect, it } from 'vitest';

import {
  developpePhrase,
  memorisePhrase,
  phrasesCourantes,
  posePhrase,
  suitLaPhrase,
} from './bulletin-phrases';

const JEANNE = 'Départ sur T5 à 11h avec JEANNE.';
const MARIE = 'Départ sur T5 à 11h avec MARIE.';
const MACHINES = [
  { nom: 'Marie', couleur: '#2E74B5', en_service: true },
  { nom: 'Anne', couleur: '#7FA51E', en_service: false },
];

describe('la phrase du jour dans le texte de l’agent', () => {
  it.each([
    [
      'Départ sur T5 à 11h avec JEANNE. Nettoyage de MARIE',
      'Départ sur T5 à 11h avec MARIE. Nettoyage de MARIE',
    ],
    [
      'Nettoyage de MARGUERITE puis départ sur T5 à 11h avec JEANNE.',
      'Nettoyage de MARGUERITE puis départ sur T5 à 11h avec MARIE.',
    ],
    [
      'Nettoyage des communs au vapeur. Départ sur T5 à 11h avec jeanne',
      'Nettoyage des communs au vapeur. Départ sur T5 à 11h avec MARIE',
    ],
    [
      '[[Départ sur T5 à 11h avec JEANNE.]] Poubelles',
      '[[Départ sur T5 à 11h avec MARIE.]] Poubelles',
    ],
  ])('%s', (ecrit, attendu) => {
    const memo = memorisePhrase(ecrit, JEANNE);
    expect(suitLaPhrase(memo)).toBe(true);
    expect(developpePhrase(memo, MARIE)).toBe(attendu);
  });

  it('relu avec les mêmes machines, le texte est celui de l’agent', () => {
    const t = 'Départ sur T5 à 11h avec JEANNE.\nNettoyage de MARIE';
    expect(developpePhrase(memorisePhrase(t, JEANNE), JEANNE)).toBe(t);
  });

  it('la phrase seule : rien à enregistrer', () => {
    expect(memorisePhrase(JEANNE, JEANNE)).toBe('');
    expect(memorisePhrase(' Départ sur T5 à 11h avec JEANNE ', JEANNE)).toBe('');
  });

  it('phrase réécrite, ou aucune phrase ce jour-là : le texte est gardé tel quel', () => {
    for (const [t, p] of [
      ['T1/T2 supprimés.', JEANNE],
      ['Départ sur T5 à 11h', JEANNE],
      ['Départ sur T5 à 11h avec JEANNETTE', JEANNE],
      ['Vidage des poubelles', null],
    ] as const) {
      expect(memorisePhrase(t, p)).toBe(t);
      expect(suitLaPhrase(memorisePhrase(t, p))).toBe(false);
    }
  });

  it('plus de train ce jour-là : il reste l’ajout, sans liaison orpheline', () => {
    expect(developpePhrase('{{Phrase}}. Nettoyage de MARIE', null)).toBe('Nettoyage de MARIE');
    expect(developpePhrase('Nettoyage de MARIE puis {{phrase}}.', null)).toBe('Nettoyage de MARIE');
    expect(developpePhrase('[[{{Phrase}}.]]', null)).toBe('');
  });
});

describe('phrases courantes', () => {
  const r1 = phrasesCourantes({
    libelle: 'R1-CB1',
    phrase: 'Préparer MARIE pour départ sur T1 à 9h.',
    premierTrain: 1,
    machines: MACHINES,
  });
  const choix = (debut: string) => r1.find((p) => p.texte.startsWith(debut))!;

  it('R1 : phrase du jour, suppression, ajouts ; machines en service seulement', () => {
    expect(r1.map((p) => p.texte)).toEqual([
      'Préparer MARIE pour départ sur T1 à 9h.',
      'T1/T2 supprimés.',
      'Nettoyage de MARIE.',
      'Nettoyage des communs vapeur.',
      'Vidage des poubelles.',
    ]);
  });

  it('RV et Voie : aucune', () => {
    for (const libelle of ['RV', 'Voie'])
      expect(
        phrasesCourantes({ libelle, phrase: null, premierTrain: null, machines: MACHINES }),
      ).toEqual([]);
  });

  it('un ajout se met à la suite, avec le point qui manque', () => {
    expect(posePhrase('Vidage des poubelles', choix('Nettoyage de'), null)).toBe(
      'Vidage des poubelles. Nettoyage de MARIE.',
    );
    expect(posePhrase('/', choix('Nettoyage de'), null)).toBe('Nettoyage de MARIE.');
    expect(posePhrase('[[Attention.]]', choix('Nettoyage de'), null)).toBe(
      '[[Attention.]] Nettoyage de MARIE.',
    );
  });

  it('« T1/T2 supprimés » remplace la phrase de T1, garde l’ajout, et se défait', () => {
    const p = 'Préparer MARIE pour départ sur T1 à 9h.';
    const annule = posePhrase(`${p} Vidage des poubelles.`, choix('T1/T2'), p);
    expect(annule).toBe('T1/T2 supprimés. Vidage des poubelles.');
    expect(posePhrase(annule, choix('T1/T2'), p)).toBe(annule);
    expect(posePhrase(annule, choix('Préparer'), p)).toBe(`${p} Vidage des poubelles.`);
  });

  it('T1 déjà supprimé dans Circulations : la phrase du T7 reste, et le T11 n’est pas le T1', () => {
    for (const p of [
      'Préparer MARIE pour départ sur T7 à 12h.',
      'Préparer MARIE pour départ sur T11 à 14h.',
    ])
      expect(posePhrase(p, choix('T1/T2'), p)).toBe(`T1/T2 supprimés. ${p}`);
  });

  it('OL : l’ouverture change, la suite écrite par l’agent reste', () => {
    const ol = phrasesCourantes({
      libelle: 'OL',
      phrase: null,
      premierTrain: null,
      machines: MACHINES,
    });
    const etrave = ol.find((p) => p.texte.includes('ETRAVE'))!;
    expect(
      posePhrase('Ouverture de ligne avec MARIE57 puis graissage des crocos.', etrave, null),
    ).toBe('Ouverture de ligne avec D31 + ETRAVE puis graissage des crocos.');
    expect(posePhrase('', etrave, null)).toBe('Ouverture de ligne avec D31 + ETRAVE');
  });
});
