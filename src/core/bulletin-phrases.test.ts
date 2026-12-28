// Rubrique D : la phrase du jour suit les machines, l'ajout de l'agent reste
// (demande de l'exploitant du 28/12/2026). Textes des bulletins réels de
// décembre 2026, noms d'agents retirés.
import { describe, expect, it } from 'vitest';

import { developpePhrase, memorisePhrase, suitLaPhrase } from './bulletin-phrases';

const JEANNE = 'Départ sur T5 à 11h avec JEANNE.';
const MARIE = 'Départ sur T5 à 11h avec MARIE.';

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
