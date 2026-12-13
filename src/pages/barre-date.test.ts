// Barre de date du bulletin : mêmes gestes et même aspect que Circulations
// (retouches du 13/12/2026), date indépendante.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { decaleDate, htmlBarreDate } from './barre-date';

const IDS = {
  precedent: 'bj-jour-prec',
  champ: 'bj-date',
  suivant: 'bj-jour-suiv',
  aujourdhui: 'bj-auj',
  demain: 'bj-dem',
};

describe('decaleDate', () => {
  it('passe les mois, les années et les changements d’heure', () => {
    expect(decaleDate('2026-12-13', 1)).toBe('2026-12-14');
    expect(decaleDate('2026-12-31', 1)).toBe('2027-01-01');
    expect(decaleDate('2027-03-01', -1)).toBe('2027-02-28');
    expect(decaleDate('2027-03-28', 1)).toBe('2027-03-29'); // passage à l'heure d'été
    expect(decaleDate('2026-10-25', -1)).toBe('2026-10-24'); // retour à l'heure d'hiver
  });
});

describe('htmlBarreDate', () => {
  it('reprend les commandes et les classes de la barre de Circulations', () => {
    const html = htmlBarreDate(IDS, '2026-12-14', '2026-12-13', '2026-12-14', 'Date du bulletin');
    const circulations = readFileSync(new URL('../../supervision.html', import.meta.url), 'utf8');
    for (const classe of ['nav-date', 'chips', 'chip-btn']) {
      expect(circulations).toContain(`class="${classe}`);
      expect(html).toContain(`class="${classe}`);
    }
    expect(html).toMatch(/id="bj-jour-prec"[^>]*>◀</);
    expect(html).toMatch(/id="bj-jour-suiv"[^>]*>▶</);
    expect(html).toMatch(/<input type="date" id="bj-date"[^>]*value="2026-12-14"/);
    // « Demain » allumé, « Aujourd'hui » éteint.
    expect(html).toContain('class="chip-btn on" id="bj-dem"');
    expect(html).toContain('class="chip-btn" id="bj-auj"');
    // Naviguer reste permis dans l'aperçu « voir comme ».
    expect(html.match(/data-apercu="lecture"/g)).toHaveLength(5);
  });
});
