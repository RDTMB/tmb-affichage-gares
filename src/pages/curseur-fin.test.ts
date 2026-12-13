// Défaut relevé par l'exploitant le 13/12/2026 : choisir une date dans l'onglet
// « Bulletin journalier » affichait « Lecture impossible : Failed to execute
// 'setSelectionRange' on 'HTMLInputElement': The input element's type ('date')
// does not support selection. »
//
// Après chaque redessin, l'onglet redonne le focus au champ qu'on venait de
// quitter et remet le curseur en fin de texte. Un <input type="date"> refuse
// `setSelectionRange` en LEVANT une exception (comportement des navigateurs,
// norme HTML) : l'appel optionnel `?.()` ne protège pas, la méthode existe.
//
// PAS DE jsdom dans ce projet : l'élément est un FACTICE qui reproduit ce que
// fait le navigateur pour les types qui n'admettent pas de sélection.
import { describe, expect, it } from 'vitest';
import { curseurEnFin } from './onglet-bulletin';

const SANS_SELECTION = ['date', 'number', 'email', 'checkbox', 'month', 'time'];

function champFactice(type: string, value: string) {
  const appels: Array<[number, number]> = [];
  return {
    type,
    value,
    appels,
    setSelectionRange(debut: number, fin: number) {
      if (SANS_SELECTION.includes(type)) {
        throw new DOMException(
          `Failed to execute 'setSelectionRange' on 'HTMLInputElement': The input element's type ('${type}') does not support selection.`,
          'InvalidStateError',
        );
      }
      appels.push([debut, fin]);
    },
  };
}

describe('curseurEnFin', () => {
  it('ne lève rien sur un champ de date (défaut du 13/12/2026)', () => {
    const el = champFactice('date', '2026-12-13');
    expect(() => curseurEnFin(el)).not.toThrow();
    expect(el.appels).toEqual([]);
  });

  it('ne lève rien sur les autres types sans sélection', () => {
    for (const type of ['number', 'email', 'time']) {
      expect(() => curseurEnFin(champFactice(type, '12'))).not.toThrow();
    }
  });

  it('place toujours le curseur en fin de texte sur un champ texte', () => {
    const el = champFactice('text', 'AGENT 01');
    curseurEnFin(el);
    expect(el.appels).toEqual([[8, 8]]);
  });

  it('place le curseur en fin de texte sur une zone de texte (pas de type « text »)', () => {
    const el = champFactice('textarea', 'Graphique hiver');
    curseurEnFin(el);
    expect(el.appels).toEqual([[15, 15]]);
  });
});
