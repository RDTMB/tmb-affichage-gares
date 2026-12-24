// Garde de session du poste partagé (24/12/2026).
import { describe, expect, it } from 'vitest';

import {
  ABSENCE_MAX_MS,
  BATTEMENT_MS,
  CLE_ACTIVITE,
  CLE_BATTEMENT,
  INACTIVITE_MAX_MS,
  PREAVIS_MS,
  SIGNES_ACTIVITE,
  compteDePoste,
  creeGarde,
  etatInactivite,
  messageFermeture,
  motifAuDemarrage,
  posteGarde,
} from './garde-session';

const T0 = 1_800_000_000_000;

describe('garde de session — quels appareils', () => {
  it('un ordinateur est gardé', () => {
    expect(
      posteGarde(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      ),
    ).toBe(true);
    expect(
      posteGarde('Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0'),
    ).toBe(true);
  });

  it('l’appli Android et le navigateur d’un téléphone ne le sont pas', () => {
    expect(
      posteGarde(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UD1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 TMBSupervision/1.2',
      ),
    ).toBe(false);
    // L'appli se reconnaît à sa signature seule, même sans « Android ».
    expect(posteGarde('Mozilla/5.0 TMBSupervision/1.2')).toBe(false);
    expect(
      posteGarde(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      ),
    ).toBe(false);
    expect(
      posteGarde(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      ),
    ).toBe(false);
  });
});

describe('garde de session — quels comptes', () => {
  it('un compte qui n’a que le rôle caisse n’est pas gardé', () => {
    expect(compteDePoste(['caisse'])).toBe(true);
  });

  it('tous les autres le sont, cumul avec caisse compris', () => {
    expect(compteDePoste(['supervision'])).toBe(false);
    expect(compteDePoste(['caisse', 'supervision'])).toBe(false);
    expect(compteDePoste(['responsable', 'supervision'])).toBe(false);
    // Un compte sans rôle n'est PAS un compte de poste : dans le doute, gardé.
    expect(compteDePoste([])).toBe(false);
  });
});

describe('garde de session — à l’ouverture de la page', () => {
  const frais = String(T0 - 5_000);

  it('rechargement d’un onglet vivant : rien à redemander', () => {
    expect(motifAuDemarrage(T0, frais, frais)).toBeNull();
    expect(motifAuDemarrage(T0, frais, String(T0 - ABSENCE_MAX_MS))).toBeNull();
  });

  it('plus aucun onglet depuis trop longtemps : le navigateur a été fermé', () => {
    expect(motifAuDemarrage(T0, frais, String(T0 - ABSENCE_MAX_MS - 1))).toBe('navigateur-ferme');
  });

  it('un autre onglet vit encore, mais personne n’a rien touché depuis une heure', () => {
    expect(motifAuDemarrage(T0, String(T0 - INACTIVITE_MAX_MS), frais)).toBe('inactivite');
  });

  it('valeur absente, illisible ou dans le futur : on redemande, jamais l’inverse', () => {
    expect(motifAuDemarrage(T0, null, null)).toBe('navigateur-ferme');
    expect(motifAuDemarrage(T0, frais, 'abc')).toBe('navigateur-ferme');
    expect(motifAuDemarrage(T0, frais, String(T0 + 60_000))).toBe('navigateur-ferme');
    expect(motifAuDemarrage(T0, null, frais)).toBe('inactivite');
    expect(motifAuDemarrage(T0, String(T0 + 60_000), frais)).toBe('inactivite');
    expect(motifAuDemarrage(T0, '-5', frais)).toBe('inactivite');
  });
});

describe('garde de session — le délai sans activité', () => {
  it('actif, puis préavis deux minutes avant, puis fermé', () => {
    expect(etatInactivite(T0, String(T0))).toBe('actif');
    expect(etatInactivite(T0 + INACTIVITE_MAX_MS - PREAVIS_MS - 1, String(T0))).toBe('actif');
    expect(etatInactivite(T0 + INACTIVITE_MAX_MS - PREAVIS_MS, String(T0))).toBe('preavis');
    expect(etatInactivite(T0 + INACTIVITE_MAX_MS - 1, String(T0))).toBe('preavis');
    expect(etatInactivite(T0 + INACTIVITE_MAX_MS, String(T0))).toBe('ferme');
  });

  it('sans repère fiable, c’est fermé', () => {
    expect(etatInactivite(T0, null)).toBe('ferme');
    expect(etatInactivite(T0, 'n’importe quoi')).toBe('ferme');
    expect(etatInactivite(T0, String(T0 + 1))).toBe('ferme');
  });

  it('les messages disent quoi faire', () => {
    expect(messageFermeture('inactivite')).toMatch(/une heure sans activité/);
    expect(messageFermeture('navigateur-ferme')).toMatch(/navigateur a été fermé/);
    expect(messageFermeture('session-fermee')).toMatch(/Reconnectez-vous/);
    // Le texte suit la constante : la changer sans le relire se verrait ici.
    expect(INACTIVITE_MAX_MS).toBe(60 * 60_000);
  });
});

/** Un poste de test : horloge, stockage et écouteurs à la main. */
function poste(stockagePartage?: Map<string, string>) {
  const valeurs = stockagePartage ?? new Map<string, string>();
  const ecouteurs = new Map<string, Set<() => void>>();
  const ecoutable = {
    addEventListener: (nom: string, fn: () => void) => {
      if (!ecouteurs.has(nom)) ecouteurs.set(nom, new Set());
      ecouteurs.get(nom)!.add(fn);
    },
    removeEventListener: (nom: string, fn: () => void) => {
      ecouteurs.get(nom)?.delete(fn);
    },
  };
  const etat = {
    maintenant: T0,
    preavis: [] as boolean[],
    fermetures: 0,
    tic: null as (() => void) | null,
    arrets: 0,
  };
  const garde = creeGarde({
    stockage: {
      getItem: (cle) => valeurs.get(cle) ?? null,
      setItem: (cle, valeur) => void valeurs.set(cle, valeur),
    },
    maintenant: () => etat.maintenant,
    cible: ecoutable,
    page: ecoutable,
    chaque: (fn, ms) => {
      expect(ms).toBe(BATTEMENT_MS);
      etat.tic = fn;
      return () => {
        etat.tic = null;
        etat.arrets += 1;
      };
    },
    surPreavis: (visible) => etat.preavis.push(visible),
    surFermeture: () => {
      etat.fermetures += 1;
    },
  });
  const emet = (nom: string): void => ecouteurs.get(nom)?.forEach((fn) => fn());
  const avance = (ms: number): void => {
    etat.maintenant += ms;
    etat.tic?.();
  };
  return { garde, etat, valeurs, ecouteurs, emet, avance };
}

describe('garde de session — en marche', () => {
  it('l’entrée compte comme une activité, et le battement suit', () => {
    const p = poste();
    p.garde.demarre();
    expect(p.valeurs.get(CLE_ACTIVITE)).toBe(String(T0));
    expect(p.valeurs.get(CLE_BATTEMENT)).toBe(String(T0));
    p.avance(BATTEMENT_MS);
    expect(p.valeurs.get(CLE_BATTEMENT)).toBe(String(T0 + BATTEMENT_MS));
    // Le battement n'est PAS une activité : un poste allumé n'est pas un poste occupé.
    expect(p.valeurs.get(CLE_ACTIVITE)).toBe(String(T0));
    for (const nom of SIGNES_ACTIVITE) expect(p.ecouteurs.get(nom)?.size).toBe(1);
  });

  it('sans personne : préavis à 58 minutes, fermeture à une heure', () => {
    const p = poste();
    p.garde.demarre();
    p.avance(INACTIVITE_MAX_MS - PREAVIS_MS - 1);
    expect(p.etat.preavis).toEqual([]);
    p.avance(1);
    expect(p.etat.preavis).toEqual([true]);
    p.avance(PREAVIS_MS - 1);
    expect(p.etat.fermetures).toBe(0);
    p.avance(1);
    expect(p.etat.fermetures).toBe(1);
  });

  it('un geste pendant le préavis le retire et repousse la fermeture', () => {
    const p = poste();
    p.garde.demarre();
    p.avance(INACTIVITE_MAX_MS - 60_000);
    expect(p.etat.preavis).toEqual([true]);
    p.emet('pointermove');
    expect(p.etat.preavis).toEqual([true, false]);
    p.avance(INACTIVITE_MAX_MS - PREAVIS_MS - 1);
    expect(p.etat.fermetures).toBe(0);
    expect(p.etat.preavis).toEqual([true, false]);
  });

  it('une saisie au clavier tient la session ouverte', () => {
    const p = poste();
    p.garde.demarre();
    for (let i = 0; i < 20; i += 1) {
      p.avance(10 * 60_000);
      p.emet('keydown');
    }
    expect(p.etat.fermetures).toBe(0);
    expect(p.etat.preavis).toEqual([]);
  });

  it('une souris qui bouge n’écrit pas à chaque pixel', () => {
    const p = poste();
    p.garde.demarre();
    p.etat.maintenant += 1_000;
    p.emet('pointermove');
    expect(p.valeurs.get(CLE_ACTIVITE)).toBe(String(T0));
    p.etat.maintenant += 5_000;
    p.emet('pointermove');
    expect(p.valeurs.get(CLE_ACTIVITE)).toBe(String(T0 + 6_000));
  });

  it('au réveil de l’ordinateur, le premier geste ne ressuscite pas une session échue', () => {
    const p = poste();
    p.garde.demarre();
    p.etat.maintenant += INACTIVITE_MAX_MS + 1; // veille : aucune minuterie n'a tourné
    p.emet('pointerdown');
    expect(p.etat.fermetures).toBe(1);
    expect(p.valeurs.get(CLE_ACTIVITE)).toBe(String(T0));
  });

  it('retour au premier plan : la vérification n’attend pas le battement suivant', () => {
    const p = poste();
    p.garde.demarre();
    p.etat.maintenant += INACTIVITE_MAX_MS;
    p.emet('visibilitychange');
    expect(p.etat.fermetures).toBe(1);
  });

  it('deux onglets : l’activité de l’un tient l’autre ouvert', () => {
    const partage = new Map<string, string>();
    const a = poste(partage);
    const b = poste(partage);
    a.garde.demarre();
    b.garde.demarre();
    a.etat.maintenant += INACTIVITE_MAX_MS - 10_000;
    a.emet('keydown'); // on travaille dans l'onglet A
    b.avance(INACTIVITE_MAX_MS); // l'onglet B, lui, n'a rien vu depuis une heure
    expect(b.etat.fermetures).toBe(0);
    expect(b.etat.preavis).toEqual([]);
  });

  it('arrêtée : plus d’écoute, plus de battement, préavis retiré', () => {
    const p = poste();
    p.garde.demarre();
    p.avance(INACTIVITE_MAX_MS - 60_000);
    p.garde.arrete();
    expect(p.etat.preavis).toEqual([true, false]);
    expect(p.etat.arrets).toBe(1);
    for (const nom of SIGNES_ACTIVITE) expect(p.ecouteurs.get(nom)?.size).toBe(0);
    // Redémarrage après reconnexion : un seul jeu d'écouteurs.
    p.garde.demarre();
    p.garde.demarre();
    for (const nom of SIGNES_ACTIVITE) expect(p.ecouteurs.get(nom)?.size).toBe(1);
  });

  it('une connexion réussie est une activité, même garde arrêtée (page qui va se recharger)', () => {
    const p = poste();
    p.garde.demarre();
    p.etat.maintenant += INACTIVITE_MAX_MS + 5_000;
    p.garde.arrete();
    expect(
      motifAuDemarrage(
        p.etat.maintenant,
        p.valeurs.get(CLE_ACTIVITE)!,
        p.valeurs.get(CLE_BATTEMENT)!,
      ),
    ).not.toBeNull();
    p.garde.marque();
    expect(
      motifAuDemarrage(
        p.etat.maintenant + 1_000,
        p.valeurs.get(CLE_ACTIVITE)!,
        p.valeurs.get(CLE_BATTEMENT)!,
      ),
    ).toBeNull();
    // …sans relancer l'écoute : c'est la page suivante qui la relancera.
    for (const nom of SIGNES_ACTIVITE) expect(p.ecouteurs.get(nom)?.size).toBe(0);
  });

  it('un stockage en panne ferme, il ne prolonge pas', () => {
    let fermetures = 0;
    let tic: (() => void) | null = null;
    const muet = { addEventListener: () => undefined, removeEventListener: () => undefined };
    const garde = creeGarde({
      stockage: {
        getItem: () => {
          throw new Error('interdit');
        },
        setItem: () => {
          throw new Error('plein');
        },
      },
      maintenant: () => T0,
      cible: muet,
      page: muet,
      chaque: (fn) => {
        tic = fn;
        return () => undefined;
      },
      surPreavis: () => undefined,
      surFermeture: () => {
        fermetures += 1;
      },
    });
    expect(() => garde.demarre()).not.toThrow();
    tic!();
    expect(fermetures).toBe(1);
  });
});
