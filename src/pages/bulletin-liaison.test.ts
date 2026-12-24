// Ce que l'onglet dit du SharePoint (24/12/2026).
import { describe, expect, it } from 'vitest';

import type { AffectationPlanning, LiaisonSharepoint } from '../core/types';
import { htmlDepot, htmlEcartsPlanning } from './bulletin-liaison';

const JOUR = '2026-12-24';
const agent = (nom: string, date = JOUR): AffectationPlanning => ({
  date,
  nom,
  section: 'conducteurs',
  code: 'SE',
  formation: false,
  rang: 0,
});
const LIAISON: LiaisonSharepoint = {
  derniere_execution: '2026-12-24T07:00:00Z',
  en_echec: false,
  depots_depuis: JOUR,
  depot: null,
  ecarts: [{ date: JOUR, affectations: [agent('AGENT <02>')], fichier: 'p.xlsx' }],
};

describe('Dépôt', () => {
  it('non activé, ou bulletin d’avant l’activation : la consigne manuelle reste', () => {
    expect(htmlDepot(null, JOUR)).toBeNull();
    expect(htmlDepot({ ...LIAISON, depots_depuis: null }, JOUR)).toBeNull();
    expect(htmlDepot(LIAISON, '2026-12-23')).toBeNull();
  });
  it('dit le fichier rangé, ou la raison de l’échec', () => {
    const depot = { statut: 'depose', fichier: 'a.docx', message: null, le: JOUR } as const;
    expect(htmlDepot({ ...LIAISON, depot }, JOUR)).toContain('a.docx');
    const echec = { statut: 'echec', fichier: null, message: 'Refus <1>.', le: JOUR } as const;
    expect(htmlDepot({ ...LIAISON, depot: echec }, JOUR)).toContain('Refus &lt;1&gt;.');
  });
});

describe('Écarts du planning', () => {
  const rendu = (connu: AffectationPlanning[], peut = true, signe = false, date = JOUR) =>
    htmlEcartsPlanning(LIAISON, date, JOUR, connu, peut, signe);

  it('montre l’avant et l’après, échappés, avec le bouton', () => {
    const html = rendu([agent('AGENT 01')]);
    expect(html).toContain('AGENT 01');
    expect(html).toContain('AGENT &lt;02&gt;');
    expect(html).toContain('bj-ecarts-accepter');
  });
  it('sans droit d’écrire ou bulletin signé : signalé, sans bouton', () => {
    const html = rendu([agent('AGENT 01')], false, true);
    expect(html).toContain('Le bulletin signé n’est pas modifié');
    expect(html).not.toContain('bj-ecarts-accepter');
  });
  it('mise à jour déjà acceptée : plus rien pour ce jour', () => {
    expect(rendu([agent('AGENT <02>')])).toBe('');
  });
  it('depuis une autre date : la liste des jours changés', () => {
    expect(rendu([], true, false, '2026-12-25')).toContain('le 24/12');
  });
  it('contrôle en défaut : dit, même sans écart', () => {
    const l = { ...LIAISON, ecarts: [], en_echec: true };
    expect(htmlEcartsPlanning(l, JOUR, JOUR, [], true, false)).toContain('en défaut');
  });
});
