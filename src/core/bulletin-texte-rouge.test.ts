import { describe, expect, it } from 'vitest';

import { aDuRouge, basculeRouge, sansRouge, segmentsRouge } from './bulletin-texte-rouge';

describe('texte en rouge du bulletin (rubriques B et D)', () => {
  it('découpe une phrase entière, quelques mots, ou rien', () => {
    expect(segmentsRouge('Le T1/T2 est supprimé')).toEqual([
      { texte: 'Le T1/T2 est supprimé', rouge: false },
    ]);
    expect(segmentsRouge('[[Le T1/T2 est supprimé]]')).toEqual([
      { texte: 'Le T1/T2 est supprimé', rouge: true },
    ]);
    expect(segmentsRouge('Terminus [[Col de Voza]] pour T15.')).toEqual([
      { texte: 'Terminus ', rouge: false },
      { texte: 'Col de Voza', rouge: true },
      { texte: ' pour T15.', rouge: false },
    ]);
    expect(segmentsRouge('')).toEqual([]);
  });

  it('laisse en texte une marque non refermée, ou refermée sur une autre ligne', () => {
    expect(sansRouge('note [[ouverte')).toBe('note [[ouverte');
    expect(aDuRouge('note [[ouverte')).toBe(false);
    expect(segmentsRouge('a [[b\nc]] d')).toEqual([{ texte: 'a [[b\nc]] d', rouge: false }]);
    expect(sansRouge('crochets ]] seuls')).toBe('crochets ]] seuls');
  });

  it('retire les marques pour la lecture', () => {
    expect(sansRouge('Hiver\n[[Le T1/T2 est supprimé]]')).toBe('Hiver\nLe T1/T2 est supprimé');
    expect(aDuRouge('Hiver\n[[Le T1/T2 est supprimé]]')).toBe(true);
  });

  it('passe la sélection en rouge et rend la sélection du même texte', () => {
    const v = 'Terminus Col de Voza pour T15.';
    const r = basculeRouge(v, 9, 20);
    expect(r.valeur).toBe('Terminus [[Col de Voza]] pour T15.');
    expect(r.valeur.slice(r.debut, r.fin)).toBe('Col de Voza');
  });

  it('retire le rouge quand toute la sélection est déjà rouge', () => {
    const v = 'Terminus [[Col de Voza]] pour T15.';
    expect(basculeRouge(v, 11, 22).valeur).toBe('Terminus Col de Voza pour T15.');
    // Sélection avec les marques : même effet.
    expect(basculeRouge(v, 9, 24).valeur).toBe('Terminus Col de Voza pour T15.');
    // Une partie seulement : le reste garde son rouge.
    expect(basculeRouge(v, 11, 14).valeur).toBe('Terminus Col [[de Voza]] pour T15.');
  });

  it('étend le rouge quand la sélection en déborde', () => {
    expect(basculeRouge('Terminus [[Col]] de Voza', 9, 24).valeur).toBe('Terminus [[Col de Voza]]');
  });

  it('ne franchit jamais un retour à la ligne (un paragraphe par ligne en B)', () => {
    const v = 'Hiver 2026-2027\nLe T1/T2 est supprimé';
    const r = basculeRouge(v, 0, v.length);
    expect(r.valeur).toBe('[[Hiver 2026-2027]]\n[[Le T1/T2 est supprimé]]');
    expect(
      segmentsRouge(r.valeur)
        .filter((s) => s.rouge)
        .map((s) => s.texte),
    ).toEqual(['Hiver 2026-2027', 'Le T1/T2 est supprimé']);
  });

  it('laisse les espaces des bords hors du rouge et ignore une sélection vide', () => {
    expect(basculeRouge('un  mot  ici', 2, 9).valeur).toBe('un  [[mot]]  ici');
    expect(basculeRouge('un mot', 3, 3)).toEqual({ valeur: 'un mot', debut: 3, fin: 3 });
    expect(basculeRouge('un   mot', 2, 5).valeur).toBe('un   mot');
  });

  it('est stable : relire puis réécrire ne change rien', () => {
    const v = 'a [[b c]] d\n[[e]]';
    const r = basculeRouge(v, 0, 0);
    expect(r.valeur).toBe(v);
    // Les espaces en bord de rouge sortent du rouge à la première réécriture.
    expect(basculeRouge('[[ mot ]] suite et fin', 15, 18).valeur).toBe(
      ' [[mot]]  suite [[et]] fin',
    );
  });
});
