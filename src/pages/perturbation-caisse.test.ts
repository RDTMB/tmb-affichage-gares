// GUICHET : retarder, supprimer, rétablir un train du jour (docs/01 §2.14).
//
// Le refus réel vit en base (supabase/tests/caisse-retard-suppression.sql) ;
// ici : la matrice, les deux calculs purs, et l'accord des copies du SQL.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { aLeDroit, ongletsVisibles, ROLES } from '../core/roles';
import type { Perturbation } from '../core/types';
import {
  BANDEAU_JOURNEE_A_OUVRIR_CAISSE,
  BANDEAU_JOURNEE_NON_OUVERTE,
  encoreModifiable,
  refusPerturbation,
  refusRetard,
  retardAjuste,
  saisieAffluence,
} from './supervision-logique';
import { ECRITURES } from './voir-comme';

const source = (chemin: string): string =>
  readFileSync(fileURLToPath(new URL(`../../${chemin}`, import.meta.url)), 'utf-8').replace(
    /\r\n/g,
    '\n',
  );
const MIGRATION = 'supabase/migrations/2026-12-caisse-retard-suppression.sql';

describe('Le droit du guichet', () => {
  it('est porté par la caisse seule, sans l’onglet Circulations', () => {
    expect(ROLES.filter((r) => aLeDroit([r], 'circulations.perturbation'))).toEqual(['caisse']);
    expect(ongletsVisibles(['caisse'])).not.toContain('circulations');
  });

  it('est neutralisé pendant un aperçu « voir comme »', () => {
    expect(ECRITURES).toContain('declarerPerturbation');
  });
});

describe('La fenêtre du guichet', () => {
  const base: Perturbation = {
    numeros: [9],
    statut: 'retard',
    retard_min: 15,
    motif: null,
  };
  it('refuse un retard hors bornes', () => {
    expect(refusPerturbation(base)).toBeNull();
    for (const retard_min of [0, -5, 181, 2.5, NaN]) {
      expect(refusPerturbation({ ...base, retard_min }), String(retard_min)).toContain('retard');
    }
    expect(refusPerturbation({ ...base, statut: 'supprime', retard_min: 0 })).toBeNull();
  });

  it('un train reste modifiable 60 min après son départ, retard compris', () => {
    const depart = 10 * 3600;
    expect(encoreModifiable(depart, 0, depart + 3600)).toBe(true);
    expect(encoreModifiable(depart, 0, depart + 3601)).toBe(false);
    expect(encoreModifiable(depart, 20, depart + 3600 + 1200)).toBe(true);
  });
});

describe('Journée pas encore ouverte', () => {
  const e = { aujourdhui: '2026-12-27', enregistre: false, peutOuvrirLaJournee: false };
  it('le guichet ouvre le jour même, et lui seul', () => {
    expect(saisieAffluence({ ...e, date: '2026-12-27', guichetPeutOuvrir: true })).toEqual({
      saisie: false,
      bandeau: BANDEAU_JOURNEE_A_OUVRIR_CAISSE,
    });
    expect(saisieAffluence({ ...e, date: '2026-12-28', guichetPeutOuvrir: true }).bandeau).toBe(
      BANDEAU_JOURNEE_NON_OUVERTE,
    );
  });
});

describe('Le SQL', () => {
  const bloc = (fichier: string): string => {
    const t = source(fichier);
    const debut = t.indexOf('-- >>> CAISSE RETARD SUPPRESSION');
    const fin = t.indexOf('-- <<< CAISSE RETARD SUPPRESSION');
    expect(debut, fichier).toBeGreaterThanOrEqual(0);
    expect(fin, fichier).toBeGreaterThan(debut);
    return t.slice(debut, fin);
  };
  it('schema.sql et la migration portent le même bloc', () => {
    expect(bloc('supabase/schema.sql')).toBe(bloc(MIGRATION));
  });
  it('n’écrit que trois colonnes, et n’ouvre que des insertions', () => {
    const b = bloc(MIGRATION);
    expect(b).toContain('set statut = p_statut, retard_min = v_retard, motif = v_motif\n');
    expect(b.match(/update public\./g)).toHaveLength(1);
    expect(b.match(/create policy[^;]*for insert/g)).toHaveLength(2);
    expect(b.match(/create policy/g)).toHaveLength(2);
  });
});

describe('Le retard en supervision, à la minute comme au guichet', () => {
  it('− et + avancent d’une minute, sans sortir de 1 à 180', () => {
    expect(retardAjuste(5, 1)).toBe(6);
    expect(retardAjuste(5, -1)).toBe(4);
    expect(retardAjuste(1, -1)).toBe(1);
    expect(retardAjuste(180, 1)).toBe(180);
  });

  it('un nombre tapé suit les mêmes bornes que la caisse', () => {
    for (const minutes of [1, 4, 23, 180]) expect(refusRetard(minutes)).toBeNull();
    for (const minutes of [0, -5, 181, 2.5, NaN]) {
      expect(refusRetard(minutes), String(minutes)).toContain('entre 1 et 180');
    }
  });

  it('un passage en retard ne relève plus un retard de 1 à 4 minutes', () => {
    const code = source('src/pages/supervision.ts');
    expect(code).toContain("statut === 'retard' && c.retard_min < RETARD_MIN");
    expect(code).not.toMatch(/retard_min < 5|Math\.max\(5, c\.retard_min/);
  });
});
