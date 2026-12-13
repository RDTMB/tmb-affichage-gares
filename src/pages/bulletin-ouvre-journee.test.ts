// BULLETIN × JOURNÉE PAS ENCORE OUVERTE (décision de l'exploitant du 13/12/2026).
//
// « Si je prends une nouvelle journée et que je veux faire le bulletin, je ne
// peux pas choisir les machines, c'est grisé. » La règle tranchée :
// REGARDER le bulletin ne crée rien ; le PREMIER GESTE VOLONTAIRE sur les
// machines (ou « Ouvrir la journée ») ouvre la journée.
//
// La première moitié est le défaut du 08/09/2026 — « une alerte détruite en
// la regardant » (src/data/mock.test.ts, §C) — rejoué sur la lecture du
// bulletin : elle ne doit toujours rien écrire. Tests écrits AVANT
// l'implémentation.
import { beforeEach, describe, expect, it, vi } from 'vitest';

import grandServiceJson from '../../docs/grilles-historique/2026-ete-grand-service.json';
import petitServiceJson from '../../docs/grilles-historique/2026-ete-petit-service.json';
import type { Jour, Role } from '../core/types';
import {
  etatControleMachines,
  htmlChoixMachines,
  listeApresGeste,
  premierGesteMachines,
  type GesteMachines,
  type VueChoixMachines,
} from './choix-machines';
import { lectureBulletin } from './onglet-bulletin';

// --- Environnement navigateur minimal (même substitut que mock.test.ts) ----
const stockage = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (cle: string) => stockage.get(cle) ?? null,
  setItem: (cle: string, valeur: string) => void stockage.set(cle, valeur),
  removeItem: (cle: string) => void stockage.delete(cle),
  clear: () => stockage.clear(),
});
const sessionStockage = new Map<string, string>();
vi.stubGlobal('sessionStorage', {
  getItem: (cle: string) => sessionStockage.get(cle) ?? null,
  setItem: (cle: string, valeur: string) => void sessionStockage.set(cle, valeur),
  removeItem: (cle: string) => void sessionStockage.delete(cle),
  clear: () => sessionStockage.clear(),
});
vi.stubGlobal('window', {
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
  dispatchEvent: () => true,
  setInterval: () => 0,
  clearTimeout: () => undefined,
  setTimeout: () => 0,
  location: { reload: () => undefined },
});
vi.stubGlobal(
  'fetch',
  async (url: string | URL) =>
    new Response(
      JSON.stringify(String(url).includes('petit') ? petitServiceJson : grandServiceJson),
    ),
);

const { MockProvider } = await import('../data/mock');
type MockProvider = InstanceType<typeof MockProvider>;

const AUJOURDHUI = '2026-08-25';
const VEILLE = '2026-09-01';
const CIBLE = '2026-09-02'; // à venir, jamais ouverte

/** Ce qui est écrit dans la base de démonstration. */
function etatEcrit(): string {
  return stockage.get('tmb-mock-etat') ?? '';
}

function jourTheorique(
  date: string,
  extra: Partial<Jour> = {},
): Pick<Jour, 'date' | 'hors_saison' | 'enregistre'> {
  return { date, enregistre: false, ...extra };
}

// ---------------------------------------------------------------------------

describe('Le contrôle « Machines du jour » sur une journée pas encore ouverte', () => {
  const etat = (
    roles: readonly Role[],
    jour: Pick<Jour, 'date' | 'hors_saison' | 'enregistre'>,
    apercu = false,
  ) => etatControleMachines({ roles, jour, apercu, aujourdhui: AUJOURDHUI });

  it('supervision, date à venir : PAS inerte, et à ouvrir au premier geste', () => {
    expect(etat(['supervision'], jourTheorique(CIBLE))).toEqual({ aOuvrir: true });
  });

  it('supervision, AUJOURD’HUI pas encore ouvert : pas inerte non plus', () => {
    expect(etat(['supervision'], jourTheorique(AUJOURDHUI))).toEqual({ aOuvrir: true });
  });

  it('journée déjà ouverte : ni inerte, ni à ouvrir', () => {
    expect(etat(['supervision'], { date: CIBLE, enregistre: true })).toEqual({ aOuvrir: false });
  });

  it('la CAISSE reste grisée, avec sa raison actuelle', () => {
    const e = etat(['caisse'], jourTheorique(CIBLE));
    expect(e.aOuvrir).toBe(false);
    expect(e.raison).toMatch(/droit « circulations »/);
  });

  it('l’ADMIN SEUL reste grisé (il n’a pas « circulations »)', () => {
    const e = etat(['admin'], jourTheorique(CIBLE));
    expect(e.aOuvrir).toBe(false);
    expect(e.raison).toMatch(/droit « circulations »/);
  });

  it('une date PASSÉE sans journée reste grisée, avec sa raison actuelle', () => {
    const e = etat(['supervision'], jourTheorique('2026-08-24'));
    expect(e.aOuvrir).toBe(false);
    expect(e.raison).toBe('Journée pas encore ouverte : ouvrez-la dans l’onglet Circulations.');
  });

  it('l’APERÇU « voir comme » reste grisé, même pour une date à venir', () => {
    const e = etat(['supervision'], jourTheorique(CIBLE), true);
    expect(e.aOuvrir).toBe(false);
    expect(e.raison).toBeDefined();
  });

  it('hors saison reste grisé', () => {
    const e = etat(['supervision'], jourTheorique(CIBLE, { hors_saison: true }));
    expect(e.aOuvrir).toBe(false);
    expect(e.raison).toBe('Aucun service ne circule à cette date.');
  });
});

describe('Le rendu dit que le premier choix ouvrira la journée', () => {
  const vue: VueChoixMachines = {
    choisies: null,
    machines: [{ nom: 'Marie', couleur: '#2E74B5', en_service: true }],
    lectureSeule: false,
    nonPubliees: false,
    alertes: [],
    aOuvrir: true,
  };

  it('contrôle actif, mention discrète, bouton « Ouvrir la journée »', () => {
    const html = htmlChoixMachines(vue, 'bj-cm');
    expect(html).toContain('journée pas encore ouverte : votre premier choix l’ouvrira');
    expect(html).toMatch(/<button[^>]*data-cm="ouvre"[^>]*>Ouvrir la journée<\/button>/);
    expect(html).not.toMatch(/id="bj-cm-ajoute"[^>]*disabled/);
  });

  it('journée déjà ouverte : ni mention, ni bouton', () => {
    const html = htmlChoixMachines({ ...vue, aOuvrir: false }, 'bj-cm');
    expect(html).not.toContain('Ouvrir la journée');
    expect(html).not.toContain('premier choix');
  });
});

// ---------------------------------------------------------------------------

describe('Regarder le bulletin ne crée rien (défaut du 08/09/2026)', () => {
  beforeEach(() => {
    stockage.clear();
    sessionStockage.clear();
  });

  it('ouvrir le bulletin d’une date à venir sans journée : RIEN n’est écrit', async () => {
    const provider = new MockProvider({ aujourdhui: AUJOURDHUI });
    await provider.signIn('supervision@demo', 'x');
    const lu = await lectureBulletin(provider, CIBLE);
    expect(lu.jour.enregistre, 'journée déclarée non ouverte').toBe(false);
    expect(etatEcrit(), 'rien écrit en base').not.toContain(CIBLE);
    // Ne pas écrire n'est pas ne rien afficher : la grille théorique est là.
    expect(lu.jour.circulations.length).toBeGreaterThan(0);
  });
});

describe('Le premier geste ouvre la journée, puis s’applique au brouillon', () => {
  beforeEach(() => {
    stockage.clear();
    sessionStockage.clear();
  });

  /** La veille a ses machines : la journée créée doit les reprendre (#92). */
  async function superviseurAvecVeille(): Promise<MockProvider> {
    const provider = new MockProvider({ aujourdhui: AUJOURDHUI });
    await provider.signIn('supervision@demo', 'x');
    await provider.getJour(VEILLE, { creerSiAbsent: true });
    await provider.setMachinesJour(VEILLE, ['Jeanne', 'Anne']);
    return provider;
  }

  /** Le brouillon des machines, tenu comme la supervision le tient. */
  function brouillon() {
    const machines = new Map<string, string[] | null>();
    const applique = (base: Jour, g: GesteMachines | 'recalcule'): void => {
      const avant = base.machines ?? null;
      const apres =
        g === 'recalcule'
          ? avant
          : listeApresGeste(
              avant,
              [
                { nom: 'Marie', couleur: '', en_service: true },
                { nom: 'Anne', couleur: '', en_service: true },
                { nom: 'Jeanne', couleur: '', en_service: true },
              ],
              g,
            );
      machines.set(base.date, apres);
    };
    return { machines, applique };
  }

  it('premier choix : la journée existe, machines de la veille, choix au brouillon', async () => {
    const provider = await superviseurAvecVeille();
    expect(etatEcrit()).not.toContain(CIBLE);
    const b = brouillon();
    const r = await premierGesteMachines(provider, CIBLE, { type: 'ajoute' }, b.applique);
    expect(r.erreur).toBeUndefined();
    // La journée existe EN BASE, relue sans l'option.
    const relue = await provider.getJour(CIBLE);
    expect(relue.enregistre).toBe(true);
    expect(relue.machines, 'reprises de la veille').toEqual(['Jeanne', 'Anne']);
    // Le geste est au BROUILLON, pas en base.
    expect(b.machines.get(CIBLE)).toEqual(['Jeanne', 'Anne', 'Marie']);
  });

  it('« Ouvrir la journée » : la journée existe, et RIEN n’est mis au brouillon', async () => {
    const provider = await superviseurAvecVeille();
    const b = brouillon();
    const r = await premierGesteMachines(provider, CIBLE, 'ouvre', b.applique);
    expect(r.erreur).toBeUndefined();
    expect(r.jour?.enregistre).toBe(true);
    expect((await provider.getJour(CIBLE)).machines).toEqual(['Jeanne', 'Anne']);
    expect(b.machines.size).toBe(0);
  });

  it('création refusée (caisse) : une erreur à dire, rien écrit, rien au brouillon', async () => {
    const provider = new MockProvider({ aujourdhui: AUJOURDHUI });
    await provider.signIn('caisse@demo', 'x');
    const b = brouillon();
    const r = await premierGesteMachines(provider, CIBLE, { type: 'ajoute' }, b.applique);
    expect(r.erreur).toMatch(/pas pu être ouverte/);
    expect(etatEcrit()).not.toContain(CIBLE);
    expect(b.machines.size).toBe(0);
  });

  it('lecture en échec (réseau) : l’erreur est rendue, pas levée', async () => {
    const enPanne = {
      getJour: () => Promise.reject(new Error('Failed to fetch')),
    };
    const b = brouillon();
    const r = await premierGesteMachines(enPanne, CIBLE, { type: 'ajoute' }, b.applique);
    expect(r.erreur).toMatch(/Failed to fetch/);
    expect(b.machines.size).toBe(0);
  });
});
