// Non-régression du bug exploitant du 25/08/2026 : une modification sur une
// date dont la journée n'existe pas encore doit CRÉER la journée puis
// persister — et une écriture qui n'affecte aucune ligne doit échouer
// bruyamment (PostgREST répond « succès » avec 0 ligne).
import { beforeEach, describe, expect, it, vi } from 'vitest';

import grandServiceJson from '../../docs/grilles-historique/2026-ete-grand-service.json';
import petitServiceJson from '../../docs/grilles-historique/2026-ete-petit-service.json';
import { ORDRE_GARES } from '../core/types';
import type { Grille } from '../core/types';

// --- Environnement navigateur minimal : MockProvider tourne ici sous Node
// localStorage FIDÈLE : setItem émet un événement `storage` comme le fait un
// navigateur pour les AUTRES onglets. Sans cela, le test « un heartbeat ne
// notifie personne » passait même avec le code bogué (le bug était justement
// inter-onglets, via `storage`).
const stockage = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (cle: string) => stockage.get(cle) ?? null,
  setItem: (cle: string, valeur: string) => {
    stockage.set(cle, valeur);
    globalThis.window.dispatchEvent({ type: 'storage', key: cle } as unknown as Event);
  },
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
// Vrai bus d'événements : indispensable pour vérifier qui notifie qui
const ecouteurs = new Map<string, Set<() => void>>();
vi.stubGlobal('window', {
  addEventListener: (type: string, cb: () => void) => {
    const set = ecouteurs.get(type) ?? new Set();
    set.add(cb);
    ecouteurs.set(type, set);
  },
  removeEventListener: (type: string, cb: () => void) => {
    ecouteurs.get(type)?.delete(cb);
  },
  dispatchEvent: (e: { type: string; key?: string }) => {
    for (const cb of ecouteurs.get(e.type) ?? []) (cb as (ev: unknown) => void)(e);
    return true;
  },
  setInterval: () => 0,
  clearTimeout: () => undefined,
  setTimeout: () => 0,
  location: { reload: () => undefined },
});
vi.stubGlobal(
  'Event',
  class {
    constructor(public readonly type: string) {}
  },
);
// FileReader n'existe pas sous Node : substitut minimal pour uploadMedia
class FileReaderStub {
  result: string | null = null;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readAsDataURL(): void {
    this.result = 'data:image/png;base64,AQID';
    this.onload?.();
  }
}
vi.stubGlobal('FileReader', FileReaderStub);

vi.stubGlobal(
  'fetch',
  async (url: string | URL) =>
    new Response(
      JSON.stringify(String(url).includes('petit') ? petitServiceJson : grandServiceJson),
    ),
);

const { MockProvider } = await import('./mock');
const { exigeLignes } = await import('./supabase');

/** Journée d'essai de l'affluence : le grand service, express en circulation. */
const DATE_AFFLUENCE = '2026-07-15';

describe('MockProvider — écritures sur une date non générée', () => {
  beforeEach(() => stockage.clear());

  it('saveCirculation enregistre la journée puis la modification persiste', async () => {
    const provider = new MockProvider();
    const date = '2026-07-20';
    const avant = await provider.getJour(date);
    expect(avant.enregistre).toBe(false); // aperçu théorique

    const t5 = avant.circulations.find((c) => c.numero === 5);
    if (!t5) throw new Error('TRAIN 5 absent du jour généré');
    await provider.saveCirculation({ ...t5, statut: 'retard', retard_min: 15, motif: 'Météo' });

    const apres = await provider.getJour(date);
    expect(apres.enregistre).toBe(true);
    expect(apres.circulations.find((c) => c.numero === 5)).toMatchObject({
      statut: 'retard',
      retard_min: 15,
      motif: 'Météo',
    });
  });

  it('setTerminusBellevue enregistre la journée et pré-remplit les rotations', async () => {
    const provider = new MockProvider();
    const date = '2026-07-21';
    await provider.setTerminusBellevue(date, { a_partir_du_train: 19 });

    const jour = await provider.getJour(date);
    expect(jour.enregistre).toBe(true);
    expect(jour.terminus_bellevue).toEqual({ a_partir_du_train: 19 });
    expect(jour.circulations.find((c) => c.numero === 19)?.terminus).toBe('bellevue');
    expect(jour.circulations.find((c) => c.numero === 15)?.terminus).toBe('nid-daigle');
  });

  it('une bascule au Col de Voza garde sa GARE à la relecture', async () => {
    // Sans la gare persistée, la relecture redevient « Bellevue » : l'écran
    // annoncerait Bellevue ouverte alors que la colonne limite au Col de Voza.
    const provider = new MockProvider();
    const date = '2026-07-21';
    await provider.setTerminusBellevue(date, { a_partir_du_train: 19, gare: 'col-de-voza' });
    const jour = await provider.getJour(date);
    expect(jour.terminus_bellevue).toEqual({ a_partir_du_train: 19, gare: 'col-de-voza' });
    expect(jour.circulations.find((c) => c.numero === 19)?.terminus).toBe('col-de-voza');
    // Passer la même plage à Bellevue : la colonne suit, la gare disparaît du drapeau.
    await provider.setTerminusBellevue(date, { a_partir_du_train: 19 });
    const apres = await provider.getJour(date);
    expect(apres.terminus_bellevue).toEqual({ a_partir_du_train: 19 });
    expect(apres.circulations.find((c) => c.numero === 19)?.terminus).toBe('bellevue');
  });
});

describe('Ouverture d’une date en supervision (amélioration exploitant du 25/08/2026)', () => {
  beforeEach(() => {
    stockage.clear();
    sessionStockage.clear();
  });

  it('date à venir en grand service : 26 trains créés d’emblée, modification immédiate', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.signIn('admin@demo', 'x'); // session supervision
    // L'option est ce que passe la SUPERVISION : la création est réservée aux
    // surfaces qui ont le droit d'écrire (§C). Une surface d'affichage ne la
    // passe pas et n'écrit donc rien, même avec une session.
    const jour = await provider.getJour('2026-08-28', { creerSiAbsent: true });
    expect(jour.enregistre).toBe(true); // créé à l'ouverture, sans action manuelle
    expect(jour.hors_saison).toBeUndefined();
    expect(jour.circulations).toHaveLength(26);

    const t5 = jour.circulations.find((c) => c.numero === 5);
    if (!t5) throw new Error('TRAIN 5 absent');
    await provider.saveCirculation({ ...t5, terminus: 'bellevue' });
    expect(
      (await provider.getJour('2026-08-28')).circulations.find((c) => c.numero === 5)?.terminus,
    ).toBe('bellevue');
  });

  it('date à venir en petit service : 16 trains créés', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.signIn('supervision@demo', 'x');
    const jour = await provider.getJour('2026-09-05', { creerSiAbsent: true });
    expect(jour.enregistre).toBe(true);
    expect(jour.circulations).toHaveLength(16);
  });

  it('hors saison : aucune circulation, aucune écriture, pas de repli sur une autre grille', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.signIn('admin@demo', 'x');
    const jour = await provider.getJour('2026-10-15');
    expect(jour.hors_saison).toBe(true);
    expect(jour.circulations).toHaveLength(0);
    expect(stockage.get('tmb-mock-etat') ?? '').not.toContain('2026-10-15');
  });

  it('date passée sans données : aperçu théorique, aucun historique fabriqué', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.signIn('admin@demo', 'x');
    const jour = await provider.getJour('2026-08-01');
    expect(jour.enregistre).toBe(false); // lecture seule côté supervision
    expect(jour.circulations).toHaveLength(26); // aperçu théorique complet
    expect(stockage.get('tmb-mock-etat') ?? '').not.toContain('2026-08-01');
  });

  it('écran anonyme (sans session) : pas de création automatique', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    const jour = await provider.getJour('2026-08-28');
    expect(jour.enregistre).toBe(false);
    expect(stockage.get('tmb-mock-etat') ?? '').not.toContain('2026-08-28');
  });

  // --- §C : une surface d'AFFICHAGE n'écrit jamais ------------------------
  //
  // Le défaut, vérifié le 08/09/2026. Le bouton « Aperçu » ouvre `ecran.html`
  // dans le MÊME navigateur, donc avec la session du superviseur. `?apercu=1`
  // ne coupe que le signal de vie ; il n'empêchait pas `getJour` de créer la
  // journée. Cliquer « Aperçu » sur une journée non ouverte la CRÉAIT donc, et
  // le bandeau « journée non confirmée » livré la veille n'était jamais
  // visible depuis l'aperçu — pire, le geste d'aller le chercher effaçait le
  // signal pour les vrais écrans en gare. Une alerte détruite en la regardant.
  //
  // La création est passée derrière une option dont le défaut est NON. Les
  // Raspberry n'étaient pas touchés (aucune session) : c'est la personne qui
  // pouvait agir sur l'alerte qui ne la voyait jamais.
  it('SESSION PRÉSENTE mais sans l’option : aucune création, aucune écriture', async () => {
    // Le cas de l'aperçu, et le seul qui prouve le correctif : c'est l'absence
    // d'option qui doit retenir l'écriture, pas l'absence de session.
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.signIn('admin@demo', 'x');
    const jour = await provider.getJour('2026-08-28');
    expect(jour.enregistre, 'journée déclarée non confirmée').toBe(false);
    expect(stockage.get('tmb-mock-etat') ?? '', 'rien écrit en base').not.toContain('2026-08-28');
    // L'aperçu théorique reste COMPLET : ne pas écrire n'est pas ne rien
    // afficher, l'écran montre la grille comme il le fera en gare.
    expect(jour.circulations).toHaveLength(26);
  });

  it('avec l’option, la supervision crée toujours la journée', async () => {
    // L'amélioration exploitant du 25/08 ne doit pas être perdue : ouvrir une
    // date à venir en supervision la crée d'emblée, sans action manuelle.
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.signIn('admin@demo', 'x');
    const jour = await provider.getJour('2026-08-28', { creerSiAbsent: true });
    expect(jour.enregistre).toBe(true);
    expect(stockage.get('tmb-mock-etat') ?? '').toContain('2026-08-28');
  });

  it('la CAISSE ne crée pas la journée, même avec l’option', async () => {
    // RLS ne laisse écrire dans `jours` que « supervision » (tout) et
    // « technique » (réinitialisation) : la caisse qui ouvre une date à venir
    // depuis l'onglet Places la voit en APERÇU, jamais créée. Le mock a
    // longtemps créé pour toute session ouverte ; la démonstration enseignait
    // donc un comportement que la production refuse (corrigé le 10/09/2026).
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.signIn('caisse@demo', 'x');
    const jour = await provider.getJour('2026-08-28', { creerSiAbsent: true });
    expect(jour.enregistre, 'la caisse a ouvert la journée').toBe(false);
    expect(stockage.get('tmb-mock-etat') ?? '', 'rien écrit en base').not.toContain('2026-08-28');
    // Refuser d'écrire n'est pas refuser d'afficher : la caisse doit voir les
    // trains de cette date pour comprendre qu'elle ne peut pas encore agir.
    expect(jour.circulations).toHaveLength(26);
  });

  it('l’ANNUAIRE fait foi : rôles retirés, la journée ne s’ouvre plus', async () => {
    // Le contrôle lit les rôles là où `getProfil()` les lit — une seule
    // source. S'il se contentait du préfixe de l'adresse, un compte dépouillé
    // dans l'onglet Utilisateurs continuerait d'ouvrir des journées.
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.signIn('admin@demo', 'x');
    await provider.setRolesUser('demo-sup', ['caisse']); // « supervision@demo » n'est plus superviseur
    await provider.signOut();

    await provider.signIn('supervision@demo', 'x');
    const jour = await provider.getJour('2026-08-28', { creerSiAbsent: true });
    expect(jour.enregistre, 'un compte dépouillé a ouvert la journée').toBe(false);
    expect(stockage.get('tmb-mock-etat') ?? '', 'journée écrite').not.toContain('2026-08-28');
  });

  it('le TECHNIQUE ouvre la journée : il a `journee.reinitialiser`', async () => {
    // Le miroir est celui de `peutEcrireExploitation()`, qui accepte les DEUX
    // droits. Ne garder que `circulations` passerait tous les autres tests.
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.signIn('technique@demo', 'x');
    const jour = await provider.getJour('2026-08-28', { creerSiAbsent: true });
    expect(jour.enregistre).toBe(true);
  });

  it('l’option ne donne AUCUN droit : sans session, rien n’est créé', async () => {
    // Elle autorise, elle n'habilite pas. Un écran qui la passerait par erreur
    // n'écrirait pas davantage — la session et RLS restent la frontière.
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    const jour = await provider.getJour('2026-08-28', { creerSiAbsent: true });
    expect(jour.enregistre).toBe(false);
    expect(stockage.get('tmb-mock-etat') ?? '').not.toContain('2026-08-28');
  });

  it('`creerSiAbsent: false` explicite vaut le défaut', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.signIn('admin@demo', 'x');
    const jour = await provider.getJour('2026-08-28', { creerSiAbsent: false });
    expect(jour.enregistre).toBe(false);
    expect(stockage.get('tmb-mock-etat') ?? '').not.toContain('2026-08-28');
  });

  it('une journée DÉJÀ créée est lue pareil, avec ou sans l’option', async () => {
    // Ne pas créer n'est pas ne pas lire : une journée existante doit
    // continuer à arriver complète et confirmée sur les écrans.
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.signIn('admin@demo', 'x');
    await provider.getJour('2026-08-28', { creerSiAbsent: true });
    const sansOption = await provider.getJour('2026-08-28');
    expect(sansOption.enregistre).toBe(true);
    expect(sansOption.circulations).toHaveLength(26);
  });

  it('réinitialisation : retour à l’horaire théorique de la grille en vigueur', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.signIn('admin@demo', 'x');
    const jour = await provider.getJour('2026-08-28');
    const t5 = jour.circulations.find((c) => c.numero === 5);
    if (!t5) throw new Error('TRAIN 5 absent');
    await provider.saveCirculation({ ...t5, statut: 'supprime', motif: 'Technique' });

    await provider.reinitialiseJour('2026-08-28');
    const apres = await provider.getJour('2026-08-28');
    expect(apres.enregistre).toBe(true);
    expect(apres.circulations.find((c) => c.numero === 5)).toMatchObject({
      statut: 'ok',
      motif: null,
    });
  });
});

describe('Résilience du cache de grilles (audit du 26/08/2026)', () => {
  beforeEach(() => {
    stockage.clear();
    sessionStockage.clear();
  });

  it('un échec réseau n’est pas mémorisé : la synchro suivante retente et réussit', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    const fetchOk = globalThis.fetch;
    vi.stubGlobal('fetch', async () => {
      throw new Error('réseau indisponible');
    });
    await expect(provider.getGrilles()).rejects.toThrow('réseau indisponible');

    // Retour du réseau : une promesse rejetée mémorisée figerait l'écran neutre
    vi.stubGlobal('fetch', fetchOk);
    const grilles = await provider.getGrilles();
    expect(grilles).toHaveLength(2);
  });

  it('la libération du terminus rétablit le Nid d’Aigle quand on décoche la bascule', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.signIn('admin@demo', 'x');
    await provider.setTerminusBellevue('2026-08-28', { a_partir_du_train: 19 });
    expect(
      (await provider.getJour('2026-08-28')).circulations.find((c) => c.numero === 19)?.terminus,
    ).toBe('bellevue');

    await provider.setTerminusBellevue('2026-08-28', false);
    const apres = await provider.getJour('2026-08-28');
    expect(apres.terminus_bellevue).toBe(false);
    for (const c of apres.circulations.filter((x) => x.sens === 'montee')) {
      expect(c.terminus).toBe('nid-daigle');
    }
  });

  it('rétrécir la plage libère les rotations qui en sortent', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.signIn('admin@demo', 'x');
    await provider.setTerminusBellevue('2026-08-28', { a_partir_du_train: 11 });
    await provider.setTerminusBellevue('2026-08-28', { a_partir_du_train: 21 });
    const jour = await provider.getJour('2026-08-28');
    expect(jour.circulations.find((c) => c.numero === 11)?.terminus).toBe('nid-daigle');
    expect(jour.circulations.find((c) => c.numero === 21)?.terminus).toBe('bellevue');
  });

  // --- M-21 : la libération effaçait des limitations posées à la main ------
  //
  // LE SCÉNARIO, un matin de montagne ordinaire. Mauvais temps au sommet :
  // « Terminus Bellevue à partir du TRAIN 1 », publié. Le temps se lève : on
  // ramène la plage au TRAIN 15, mais on laisse VOLONTAIREMENT le TRAIN 11
  // limité — geste que l'interface propose explicitement (colonne Terminus,
  // docs/01 §2.3). À la publication, la libération globale remettait TOUT au
  // Nid d'Aigle, TRAIN 11 compris, puis re-posait Bellevue sur les numéros
  // ≥ 15. Le TRAIN 11 était annoncé « Nid d'Aigle » sur les six écrans alors
  // qu'il s'arrête à Bellevue : des voyageurs restaient à bord pour un
  // tronçon qui ne circule pas ce jour-là.
  async function limiteALaMain(provider: InstanceType<typeof MockProvider>, numero: number) {
    const jour = await provider.getJour('2026-08-28');
    const c = jour.circulations.find((x) => x.numero === numero);
    if (!c) throw new Error(`TRAIN ${numero} absent`);
    await provider.saveCirculation({ ...c, terminus: 'bellevue' });
  }

  async function terminusDesMontees(provider: InstanceType<typeof MockProvider>) {
    const jour = await provider.getJour('2026-08-28');
    return new Map(
      jour.circulations.filter((c) => c.sens === 'montee').map((c) => [c.numero, c.terminus]),
    );
  }

  it('le matin de montagne : la plage rétrécit, le TRAIN 11 reste limité', async () => {
    // La PUBLICATION applique la bascule puis les circulations (l'ordre est
    // le correctif : la colonne reste prioritaire sur le pré-remplissage).
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.signIn('admin@demo', 'x');

    // Mauvais temps au sommet : journée entière limitée, publié.
    await provider.setTerminusBellevue('2026-08-28', { a_partir_du_train: 1 });
    expect((await terminusDesMontees(provider)).get(11)).toBe('bellevue');

    // Le temps se lève. Dans UNE publication : plage ramenée au TRAIN 15, et
    // le TRAIN 11 laissé limité à la main.
    await provider.setTerminusBellevue('2026-08-28', { a_partir_du_train: 15 });
    await limiteALaMain(provider, 11);

    const apres = await terminusDesMontees(provider);
    expect(apres.get(11), 'TRAIN 11 limité à la main, hors plage').toBe('bellevue');
    expect(apres.get(15), 'TRAIN 15 dans la plage').toBe('bellevue');
    expect(apres.get(13), 'TRAIN 13 jamais limité').toBe('nid-daigle');
  });

  it('réappliquer la MÊME plage n’écrit rien et n’efface aucun geste', async () => {
    // Le second verrou. Sans la différence avec la plage précédente, une
    // bascule rejouée — l'agent recoche la même valeur — recalculait la
    // colonne entière et effaçait le TRAIN 11.
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.signIn('admin@demo', 'x');
    await provider.setTerminusBellevue('2026-08-28', { a_partir_du_train: 15 });
    await limiteALaMain(provider, 11);
    await provider.setTerminusBellevue('2026-08-28', { a_partir_du_train: 15 });
    expect((await terminusDesMontees(provider)).get(11)).toBe('bellevue');
  });

  it('DÉCOCHER libère tout, y compris ce qui a été posé à la main', async () => {
    // Décocher est une décision explicite — « plus aucune limitation
    // aujourd'hui » — et doit tout emporter, sinon un train resterait limité
    // sans que la bascule l'indique.
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.signIn('admin@demo', 'x');
    await provider.setTerminusBellevue('2026-08-28', { a_partir_du_train: 15 });
    await limiteALaMain(provider, 11);
    await provider.setTerminusBellevue('2026-08-28', false);
    for (const [numero, terminus] of await terminusDesMontees(provider)) {
      expect(terminus, `TRAIN ${numero}`).toBe('nid-daigle');
    }
  });

  it('élargir la plage n’a rien à libérer', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.signIn('admin@demo', 'x');
    await provider.setTerminusBellevue('2026-08-28', { a_partir_du_train: 21 });
    await provider.setTerminusBellevue('2026-08-28', { a_partir_du_train: 11 });
    for (const [numero, terminus] of await terminusDesMontees(provider)) {
      expect(terminus, `TRAIN ${numero}`).toBe(numero >= 11 ? 'bellevue' : 'nid-daigle');
    }
  });

  it('appliquer DEUX FOIS la même plage ne change rien : l’opération converge', async () => {
    // Réponse au §5.D. Les trois écritures ne sont pas transactionnelles, mais
    // elles sont IDEMPOTENTES : rejouer depuis n'importe quel état partiel
    // ramène à l'état correct. C'est ce qui fait que le bouton « Réessayer »
    // de la barre de publication RATTRAPE un échec au lieu d'empiler un
    // second défaut.
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.signIn('admin@demo', 'x');
    await provider.setTerminusBellevue('2026-08-28', { a_partir_du_train: 15 });
    const premier = [...(await terminusDesMontees(provider))];
    await provider.setTerminusBellevue('2026-08-28', { a_partir_du_train: 15 });
    expect([...(await terminusDesMontees(provider))]).toEqual(premier);
  });

  it('un média désactivé reste visible en supervision (listMedias) mais disparaît des écrans', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.signIn('admin@demo', 'x');
    const fichier = new File([new Uint8Array([1, 2, 3])], 'affiche.png', { type: 'image/png' });
    await provider.uploadMedia(fichier, { nom: 'affiche.png', type: 'image', duree_s: 8 });

    const media = (await provider.listMedias())[0];
    if (!media) throw new Error('média absent');
    await provider.saveMedia({ ...media, actif: false });

    expect(await provider.listMedias()).toHaveLength(1); // toujours gérable
    expect(await provider.getMedias('le-fayet')).toHaveLength(0); // retiré des écrans
  });
});

describe('Heartbeats et médias (reliquat d’audit du 26/08/2026)', () => {
  beforeEach(() => {
    stockage.clear();
    sessionStockage.clear();
  });

  it('un heartbeat ne notifie AUCUN abonné (pas de resynchro en boucle)', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    let notifications = 0;
    provider.onChange(() => {
      notifications += 1;
    });

    // 6 écrans × 2 battements : aucune notification ne doit partir
    for (const gare of ORDRE_GARES) {
      await provider.declareEcran({ id: `${gare}-ecran-1`, gare, type: 'ecran' });
    }
    notifications = 0; // la déclaration, elle, est une écriture d'exploitation
    for (let tour = 0; tour < 2; tour += 1) {
      for (const gare of ORDRE_GARES) {
        await provider.heartbeat({ id: `${gare}-ecran-1`, gare, type: 'ecran' });
      }
    }
    expect(notifications).toBe(0);

    // …alors qu'une écriture d'exploitation notifie bien
    await provider.saveMessage({
      id: '',
      texte_fr: 'test',
      texte_en: 'test',
      cible_type: 'toutes',
      priorite: 'normale',
      actif: true,
    });
    expect(notifications).toBeGreaterThan(0);
  });

  it('les écrans restent distincts par type et « Recharger » vise le bon poste', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.declareEcran({ id: 'le-fayet-ecran-1', gare: 'le-fayet', type: 'ecran' });
    await provider.declareEcran({ id: 'le-fayet-grille-1', gare: 'le-fayet', type: 'grille' });
    await provider.heartbeat({ id: 'le-fayet-ecran-1', gare: 'le-fayet', type: 'ecran' });
    await provider.heartbeat({ id: 'le-fayet-grille-1', gare: 'le-fayet', type: 'grille' });
    const ecrans = await provider.listEcrans();
    expect(ecrans).toHaveLength(2);
    expect(ecrans.map((e) => e.id).sort()).toEqual(['le-fayet-ecran-1', 'le-fayet-grille-1']);

    // La cible du rechargement est vérifiée : seul l'écran visé est marqué
    await provider.demanderRechargement('le-fayet-grille-1');
    const brut = JSON.parse(stockage.get('tmb-mock-ecrans') ?? '{}') as Record<
      string,
      { recharger_demande_at?: string | null }
    >;
    expect(brut['le-fayet-grille-1']?.recharger_demande_at).toBeTruthy();
    expect(brut['le-fayet-ecran-1']?.recharger_demande_at).toBeFalsy();
    await expect(provider.demanderRechargement('inconnu-1')).rejects.toThrow(/inconnu/);
  });

  it('le heartbeat conserve la preuve de fraîcheur (donnees_maj, date_affichee)', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    const maj = new Date('2026-08-25T09:30:00Z').toISOString();
    await provider.declareEcran({ id: 'motivon-ecran-1', gare: 'motivon', type: 'ecran' });
    await provider.heartbeat({
      id: 'motivon-ecran-1',
      gare: 'motivon',
      type: 'ecran',
      donnees_maj: maj,
      date_affichee: '2026-08-25',
    });
    const ecran = (await provider.listEcrans()).find((e) => e.id === 'motivon-ecran-1');
    expect(ecran?.donnees_maj).toBe(maj);
    expect(ecran?.date_affichee).toBe('2026-08-25');
    expect(ecran?.derniere_vue).toBeTruthy(); // horodaté par le provider
  });

  it('un écran obsolète peut être oublié (poste fantôme après changement d’identifiant)', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.declareEcran({ id: 'le-fayet-1', gare: 'le-fayet', type: 'ecran' }); // ancien format
    await provider.heartbeat({ id: 'le-fayet-1', gare: 'le-fayet', type: 'ecran' });
    expect(await provider.listEcrans()).toHaveLength(1);
    await provider.oublierEcran('le-fayet-1');
    expect(await provider.listEcrans()).toHaveLength(0);
    await expect(provider.oublierEcran('le-fayet-1')).rejects.toThrow(/inconnu/);
  });

  it('saveMedia sur un identifiant inconnu échoue bruyamment (pas de faux succès)', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await expect(
      provider.saveMedia({
        id: 'fantome',
        nom: 'x.png',
        type: 'image',
        url: '',
        duree_s: 8,
        ordre: 100,
        actif: true,
      }),
    ).rejects.toThrow(/introuvable/);
  });

  it('gares ciblées et expiration d’un média sont modifiables après création', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.signIn('admin@demo', 'x');
    const fichier = new File([new Uint8Array([1])], 'affiche.png', { type: 'image/png' });
    await provider.uploadMedia(fichier, { nom: 'affiche.png', type: 'image', duree_s: 8 });

    const media = (await provider.listMedias())[0];
    if (!media) throw new Error('média absent');
    const expire = new Date('2026-08-30T21:00:00Z').toISOString();
    await provider.saveMedia({ ...media, gares: ['motivon'], expire_at: expire });

    const maj = (await provider.listMedias())[0];
    expect(maj?.gares).toEqual(['motivon']);
    expect(maj?.expire_at).toBe(expire);
    // Ciblage effectif côté écrans
    expect(await provider.getMedias('motivon')).toHaveLength(1);
    expect(await provider.getMedias('le-fayet')).toHaveLength(0);
  });
});

describe('Bibliothèque de messages préenregistrés', () => {
  beforeEach(() => {
    stockage.clear();
    sessionStockage.clear();
  });

  it('fournit les 12 modèles validés par l’exploitant, bilingues et ordonnés', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    const liste = await provider.getModelesMessages();
    expect(liste).toHaveLength(12);
    for (const m of liste) {
      expect(m.texte_fr.trim()).not.toBe('');
      expect(m.texte_en.trim()).not.toBe(''); // bibliothèque livrée bilingue
      expect(m.categorie.trim()).not.toBe('');
    }
    // Ordonnée
    const ordres = liste.map((m) => m.ordre);
    expect([...ordres].sort((a, b) => a - b)).toEqual(ordres);
    // Catégories attendues
    expect(new Set(liste.map((m) => m.categorie))).toEqual(
      new Set(['Réservation', 'Sécurité', 'Météo', 'Exploitation', 'Confort', 'Travaux']),
    );
  });

  it('ajout, modification, désactivation et suppression', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.saveModeleMessage({
      id: '',
      titre: 'Chien tenu en laisse',
      categorie: 'Sécurité',
      ordre: 45,
      texte_fr: 'Les chiens doivent être tenus en laisse.',
      texte_en: 'Dogs must be kept on a lead.',
      actif: true,
    });
    let liste = await provider.getModelesMessages();
    expect(liste).toHaveLength(13);
    const ajoute = liste.find((m) => m.titre === 'Chien tenu en laisse');
    if (!ajoute) throw new Error('modèle ajouté introuvable');
    // L'ordre place le modèle entre 40 et 50
    expect(liste.indexOf(ajoute)).toBe(4);

    await provider.saveModeleMessage({ ...ajoute, actif: false });
    liste = await provider.getModelesMessages();
    expect(liste.find((m) => m.id === ajoute.id)?.actif).toBe(false);

    await provider.deleteModeleMessage(ajoute.id);
    expect(await provider.getModelesMessages()).toHaveLength(12);
    await expect(provider.deleteModeleMessage(ajoute.id)).rejects.toThrow(/introuvable/);
  });

  it('le paramètre de vitesse du bandeau est fourni et modifiable', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    expect((await provider.getParams()).vitesse_ticker_px_s).toBe(90);
    await provider.saveParams({ vitesse_ticker_px_s: 130 });
    expect((await provider.getParams()).vitesse_ticker_px_s).toBe(130);
  });
});

describe('exigeLignes — échec bruyant des écritures sans effet', () => {
  it('lève une erreur explicite quand 0 ligne est affectée', () => {
    expect(() => exigeLignes({ data: [], error: null }, 'journée absente en base')).toThrow(
      /Modification non enregistrée — journée absente en base/,
    );
    expect(() => exigeLignes({ data: null, error: null }, 'journée absente en base')).toThrow(
      /Modification non enregistrée/,
    );
  });

  it('relaie l’erreur PostgREST et laisse passer les écritures effectives', () => {
    expect(() => exigeLignes({ data: null, error: { message: 'RLS refus' } }, 'x')).toThrow(
      'RLS refus',
    );
    expect(() => exigeLignes({ data: [{}], error: null }, 'x')).not.toThrow();
  });
});

describe('Écriture groupée des facultatifs et courses à vide', () => {
  beforeEach(() => stockage.clear());

  it('saveCirculations crée la journée et persiste TOUS les trains d’un coup', async () => {
    const provider = new MockProvider();
    const date = '2026-07-22';
    const avant = await provider.getJour(date);
    expect(avant.enregistre).toBe(false);

    const facultatifs = avant.circulations.filter((c) => c.facultatif);
    expect(facultatifs.length).toBeGreaterThan(1);
    await provider.saveCirculations(facultatifs.map((c) => ({ ...c, facultatif_actif: true })));

    const apres = await provider.getJour(date);
    expect(apres.enregistre).toBe(true);
    for (const c of facultatifs) {
      expect(apres.circulations.find((x) => x.numero === c.numero)?.facultatif_actif).toBe(true);
    }
  });

  it('une écriture groupée coûte UNE écriture, pas une par train', async () => {
    // Le stub localStorage émet `storage` dans le même contexte (fidélité
    // voulue ailleurs) : on compare donc au coût d'une écriture UNITAIRE
    // plutôt qu'à un nombre absolu.
    const provider = new MockProvider();
    const jour = await provider.getJour('2026-07-23');
    const t1 = jour.circulations[0];
    if (!t1) throw new Error('journée vide');

    let unitaire = 0;
    let stop = provider.onChange(() => (unitaire += 1));
    await provider.saveCirculation({ ...t1, motif: 'Météo' });
    stop();

    const facultatifs = jour.circulations.filter((c) => c.facultatif);
    expect(facultatifs.length).toBeGreaterThan(1);
    let groupee = 0;
    stop = provider.onChange(() => (groupee += 1));
    await provider.saveCirculations(facultatifs.map((c) => ({ ...c, facultatif_actif: true })));
    stop();

    expect(unitaire).toBeGreaterThan(0);
    expect(groupee).toBe(unitaire); // et surtout PAS unitaire × facultatifs.length
  });

  it('le drapeau « sans voyageurs » persiste et n’est pas emporté par l’action groupée', async () => {
    const provider = new MockProvider();
    const date = '2026-07-24';
    const jour = await provider.getJour(date);
    const facultatifs = jour.circulations.filter((c) => c.facultatif);
    const cible = facultatifs[0];
    if (!cible) throw new Error('aucun facultatif');

    await provider.saveCirculation({ ...cible, sans_voyageurs: true });
    // Action groupée : elle ne réécrit que facultatif_actif, à partir de l'état relu
    const relu = await provider.getJour(date);
    expect(relu.circulations.find((c) => c.numero === cible.numero)?.sans_voyageurs).toBe(true);
    await provider.saveCirculations(
      relu.circulations.filter((c) => c.facultatif).map((c) => ({ ...c, facultatif_actif: true })),
    );

    const apres = await provider.getJour(date);
    const apresCible = apres.circulations.find((c) => c.numero === cible.numero);
    expect(apresCible?.sans_voyageurs).toBe(true);
    expect(apresCible?.facultatif_actif).toBe(true);
  });

  it('saveCirculations sur une liste vide n’écrit rien et ne notifie personne', async () => {
    const provider = new MockProvider();
    let notifications = 0;
    const stop = provider.onChange(() => (notifications += 1));
    await provider.saveCirculations([]);
    stop();
    expect(notifications).toBe(0);
  });
});

describe('Écrans pré-déclarés (correctifs Security Advisors)', () => {
  beforeEach(() => {
    stockage.clear();
    sessionStockage.clear();
  });

  it('un écran NON déclaré ne s’inscrit pas tout seul et le dit', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await expect(
      provider.heartbeat({ id: 'pirate-1', gare: 'le-fayet', type: 'ecran' }),
    ).rejects.toThrow(/non déclaré/);
    expect(await provider.listEcrans()).toHaveLength(0);
  });

  it('une fois déclaré, le même écran met à jour sa dernière vue', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.declareEcran({ id: 'bellevue-ecran-1', gare: 'bellevue', type: 'ecran' });
    const avant = (await provider.listEcrans())[0];
    expect(avant?.derniere_vue).toBeFalsy(); // déclaré, pas encore vu

    await provider.heartbeat({ id: 'bellevue-ecran-1', gare: 'bellevue', type: 'ecran' });
    const apres = (await provider.listEcrans())[0];
    expect(apres?.derniere_vue).toBeTruthy();
    expect(apres?.gare).toBe('bellevue');
  });

  it('la surveillance d’un poste se coupe et se remet, et le réglage TIENT', async () => {
    // Un poste déclaré est un poste qu'on attend : la surveillance est donc
    // active d'emblée. La décocher est ce qui évite au Nid d'Aigle d'alerter
    // tout l'hiver — un réglage qui ne se conserverait pas la rallumerait au
    // rechargement suivant, sans que personne ne comprenne pourquoi les
    // courriels reviennent.
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.declareEcran({ id: 'nid-daigle-ecran-1', gare: 'nid-daigle', type: 'ecran' });
    expect((await provider.listEcrans())[0]?.surveille).not.toBe(false);

    await provider.saveSurveillanceEcran('nid-daigle-ecran-1', false);
    expect((await provider.listEcrans())[0]?.surveille).toBe(false);

    await provider.saveSurveillanceEcran('nid-daigle-ecran-1', true);
    expect((await provider.listEcrans())[0]?.surveille).toBe(true);

    await expect(provider.saveSurveillanceEcran('inconnu-1', false)).rejects.toThrow(/inconnu/);
  });

  it('une déclaration en double est refusée', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.declareEcran({ id: 'motivon-ecran-1', gare: 'motivon', type: 'ecran' });
    await expect(
      provider.declareEcran({ id: 'motivon-ecran-1', gare: 'motivon', type: 'ecran' }),
    ).rejects.toThrow(/déjà déclaré/);
  });

  it('le signal de vie ne touche PAS l’ordre de rechargement ni l’identité du poste', async () => {
    // Reflet applicatif des GRANT de colonnes : anon n'a la main que sur
    // derniere_vue / donnees_maj / date_affichee / version_app / reseau.
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.declareEcran({ id: 'voza-ecran-1', gare: 'col-de-voza', type: 'ecran' });
    await provider.demanderRechargement('voza-ecran-1');
    const ordre = (await provider.listEcrans())[0]?.recharger_demande_at;
    expect(ordre).toBeTruthy();

    // Un écran qui tenterait de se réattribuer une autre gare/type échoue :
    // ces champs viennent de la déclaration, pas du battement.
    await provider.heartbeat({ id: 'voza-ecran-1', gare: 'le-fayet', type: 'grille' });
    const apres = (await provider.listEcrans())[0];
    expect(apres?.gare).toBe('col-de-voza');
    expect(apres?.type).toBe('ecran');
    // …et l'ordre de rechargement est intact : l'écran ne peut pas l'effacer.
    expect(apres?.recharger_demande_at).toBe(ordre);
  });

  it('un écran oublié ne réapparaît pas de lui-même', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.declareEcran({ id: 'nid-daigle-ecran-1', gare: 'nid-daigle', type: 'ecran' });
    await provider.oublierEcran('nid-daigle-ecran-1');
    await expect(
      provider.heartbeat({ id: 'nid-daigle-ecran-1', gare: 'nid-daigle', type: 'ecran' }),
    ).rejects.toThrow(/non déclaré/);
    expect(await provider.listEcrans()).toHaveLength(0);
  });
});

describe('Veille propre à un écran et heure du relevé météo', () => {
  beforeEach(() => {
    stockage.clear();
    sessionStockage.clear();
  });

  it('un écran neuf suit le réglage global : le signal de vie ne renvoie rien', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.declareEcran({ id: 'bellevue-ecran-1', gare: 'bellevue', type: 'ecran' });
    const reglages = await provider.heartbeat({
      id: 'bellevue-ecran-1',
      gare: 'bellevue',
      type: 'ecran',
    });
    // Le signal de vie rend TOUS les réglages propres au poste : ni veille,
    // ni vitesse de bandeau pour un écran neuf.
    expect(reglages).toEqual({ veille: null, vitesse_ticker_px_s: null });
  });

  it('une veille propre est rendue au poste par son signal de vie', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.declareEcran({ id: 'bellevue-ecran-1', gare: 'bellevue', type: 'ecran' });
    await provider.saveVeilleEcran('bellevue-ecran-1', '19:00', '06:30');

    const reglages = await provider.heartbeat({
      id: 'bellevue-ecran-1',
      gare: 'bellevue',
      type: 'ecran',
    });
    expect(reglages.veille).toEqual({ debut: '19:00', fin: '06:30' });
    // …et les autres postes ne sont pas touchés
    await provider.declareEcran({ id: 'motivon-ecran-1', gare: 'motivon', type: 'ecran' });
    expect(
      (await provider.heartbeat({ id: 'motivon-ecran-1', gare: 'motivon', type: 'ecran' })).veille,
    ).toBeNull();
  });

  it('la VITESSE propre au poste voyage par le même signal de vie', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.declareEcran({ id: 'nid-daigle-ecran-1', gare: 'nid-daigle', type: 'ecran' });
    await provider.saveVitesseEcran('nid-daigle-ecran-1', 60);
    const bat = async (id: string) => provider.heartbeat({ id, gare: 'nid-daigle', type: 'ecran' });
    expect((await bat('nid-daigle-ecran-1')).vitesse_ticker_px_s).toBe(60);

    // Champ vidé = retour au réglage global.
    await provider.saveVitesseEcran('nid-daigle-ecran-1', null);
    expect((await bat('nid-daigle-ecran-1')).vitesse_ticker_px_s).toBeNull();

    // Un poste inconnu ne se crée pas au passage.
    await expect(provider.saveVitesseEcran('fantome-ecran-1', 90)).rejects.toThrow(/inconnu/);
  });

  it('le retour au réglage global efface les deux bornes', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.declareEcran({ id: 'voza-ecran-1', gare: 'col-de-voza', type: 'ecran' });
    await provider.saveVeilleEcran('voza-ecran-1', '19:00', '06:30');
    await provider.saveVeilleEcran('voza-ecran-1', null, null);
    const ecran = (await provider.listEcrans())[0];
    expect(ecran?.veille_debut).toBeNull();
    expect(ecran?.veille_fin).toBeNull();
  });

  it('la veille d’un écran inconnu échoue bruyamment', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await expect(provider.saveVeilleEcran('fantome-1', '19:00', '06:30')).rejects.toThrow(
      /inconnu/,
    );
  });

  it('l’heure du relevé météo est enregistrée et relue', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.saveParams({
      meteo_sommet: { t: -3, ciel_fr: 'Neige', ciel_en: 'Snow', heure_releve: '09:15' },
    });
    const params = await provider.getParams();
    expect(params.meteo_sommet).toMatchObject({ t: -3, heure_releve: '09:15' });
  });
});

describe('Journal d’exploitation : trace permanente de chaque écriture', () => {
  beforeEach(() => {
    stockage.clear();
    sessionStockage.clear();
  });

  it('8 → 12 → 8 : DEUX écritures au journal, même si l’écart net est nul', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    const meteo = (t: number) => ({
      meteo_sommet: { t, ciel_fr: 'Dégagé', ciel_en: 'Clear', heure_releve: '08:00' },
    });
    await provider.saveParams(meteo(12));
    await provider.saveParams(meteo(8));

    const journal = await provider.listJournal({});
    const surT = journal.filter((e) => e.cle === 'meteo_sommet' && e.champ === 't');
    expect(surT).toHaveLength(2);
    // Antéchronologique : le retour à 8 en premier
    expect(surT[0]).toMatchObject({ avant: '12', apres: '8' });
    expect(surT[1]).toMatchObject({ avant: '9', apres: '12' }); // 9 = valeur de démo
  });

  it('un retard posé puis retiré laisse deux entrées', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    const date = '2026-08-25';
    const jour = await provider.getJour(date);
    const t5 = jour.circulations.find((c) => c.numero === 5);
    if (!t5) throw new Error('TRAIN 5 absent');

    await provider.saveCirculation({ ...t5, statut: 'retard', retard_min: 10 });
    await provider.saveCirculation({ ...t5, statut: 'ok', retard_min: 0 });

    const surStatut = (await provider.listJournal({})).filter((e) => e.champ === 'statut');
    expect(surStatut).toHaveLength(2);
    expect(surStatut[0]).toMatchObject({ avant: 'retard', apres: 'ok', cle: '2026-08-25 5' });
    expect(surStatut[1]).toMatchObject({ avant: 'ok', apres: 'retard' });
    // La journée d'exploitation concernée est renseignée
    expect(surStatut[0]?.date_service).toBe(date);
  });

  it('une seule ligne par CHAMP réellement modifié', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    const jour = await provider.getJour('2026-08-25');
    const t5 = jour.circulations.find((c) => c.numero === 5);
    if (!t5) throw new Error('TRAIN 5 absent');

    await provider.saveCirculation({ ...t5, statut: 'retard', retard_min: 10, motif: 'Météo' });
    const journal = await provider.listJournal({});
    expect(journal.map((e) => e.champ).sort()).toEqual(['motif', 'retard_min', 'statut']);

    // Réécrire la MÊME valeur n'ajoute rien
    await provider.saveCirculation({ ...t5, statut: 'retard', retard_min: 10, motif: 'Météo' });
    expect(await provider.listJournal({})).toHaveLength(3);
  });

  it('un signal de vie n’écrit RIEN au journal', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.declareEcran({ id: 'le-fayet-ecran-1', gare: 'le-fayet', type: 'ecran' });
    const apresDeclaration = (await provider.listJournal({})).length;
    expect(apresDeclaration).toBeGreaterThan(0); // la déclaration, elle, est tracée

    for (let i = 0; i < 5; i += 1) {
      await provider.heartbeat({
        id: 'le-fayet-ecran-1',
        gare: 'le-fayet',
        type: 'ecran',
        donnees_maj: new Date().toISOString(),
        date_affichee: '2026-08-25',
      });
    }
    expect(await provider.listJournal({})).toHaveLength(apresDeclaration);
  });

  it('la veille propre à un écran est tracée, pas sa dernière vue', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.declareEcran({ id: 'bellevue-ecran-1', gare: 'bellevue', type: 'ecran' });
    await provider.saveVeilleEcran('bellevue-ecran-1', '19:00', '06:30');
    const champs = (await provider.listJournal({ table_cible: 'ecrans' })).map((e) => e.champ);
    expect(champs).toContain('veille_debut');
    expect(champs).toContain('veille_fin');
    expect(champs).not.toContain('derniere_vue');
    expect(champs).not.toContain('donnees_maj');
  });

  it('les filtres et la pagination fonctionnent', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.saveMotif({ fr: 'Vent', en: 'Wind' });
    await provider.saveMachine({ nom: 'Marie', couleur: '#000000', en_service: true });

    // Création : le déclencheur consigne chaque champ renseigné (OLD est vide)
    const surMotifs = await provider.listJournal({ table_cible: 'motifs' });
    expect(surMotifs.map((e) => e.champ).sort()).toEqual(['en', 'fr']);
    expect(await provider.listJournal({ table_cible: 'machines' })).not.toHaveLength(0);
    expect(await provider.listJournal({ table_cible: 'messages' })).toHaveLength(0);
    // Pagination : une page d'une seule ligne
    const page1 = await provider.listJournal({ limite: 1, depuis: 0 });
    expect((await provider.listJournal({})).length).toBeGreaterThan(1);
    const page2 = await provider.listJournal({ limite: 1, depuis: 1 });
    expect(page1).toHaveLength(1);
    expect(page2).toHaveLength(1);
    expect(page1[0]?.id).not.toBe(page2[0]?.id);
  });

  it('une publication ne touche pas au journal des écritures', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.saveMotif({ fr: 'Vent', en: 'Wind' });
    const avant = (await provider.listJournal({})).length;
    await provider.logPublication('motif Vent — traduction modifiée');
    expect(await provider.listJournal({})).toHaveLength(avant);
    expect(await provider.dernierePublication()).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// Grilles en base (chantier import des horaires, étape 1) : le mock se
// comporte comme la table `grilles` — versions jamais réécrites, la plus
// récente l'emporte, désactiver = retour arrière, tout est journalisé.
// ---------------------------------------------------------------------------
describe('MockProvider — grilles : import, activation, retour arrière', () => {
  beforeEach(() => {
    stockage.clear();
    sessionStockage.clear();
  });

  const GRAND = grandServiceJson as unknown as Grille;
  const PETIT = petitServiceJson as unknown as Grille;

  it('listGrilles renvoie les deux grilles de référence, actives et datées du document', async () => {
    const provider = new MockProvider();
    const grilles = await provider.listGrilles();
    expect(grilles.map((g) => g.version)).toEqual([
      '2026-ete-grand-service',
      '2026-ete-petit-service',
    ]);
    expect(grilles.every((g) => g.actif === true && typeof g.cree_le === 'string')).toBe(true);
    expect(await provider.getGrilles()).toHaveLength(2);
  });

  it('saveGrille : une grille plus récente l’emporte sur ses dates ; la désactiver redonne la main', async () => {
    const provider = new MockProvider();
    await provider.signIn('admin@demo', 'x');
    const v2: Grille = {
      ...GRAND,
      version: '2026-ete-grand-service-v2',
      libelle: 'Grand service — été 2026 (v2)',
    };
    await provider.saveGrille(v2, { commentaire: 'heures corrigées' });

    expect((await provider.getJour('2026-07-15')).grille_version).toBe('2026-ete-grand-service-v2');
    expect((await provider.listGrilles()).find((g) => g.version === v2.version)).toMatchObject({
      actif: true,
      cree_par: 'admin@demo',
      commentaire: 'heures corrigées',
    });

    await provider.setGrilleActive(v2.version, false);
    expect((await provider.getJour('2026-07-15')).grille_version).toBe('2026-ete-grand-service');
    expect((await provider.getGrilles()).map((g) => g.version)).not.toContain(v2.version);
    expect((await provider.listGrilles()).find((g) => g.version === v2.version)?.actif).toBe(false);

    await provider.setGrilleActive(v2.version, true);
    expect((await provider.getJour('2026-07-15')).grille_version).toBe('2026-ete-grand-service-v2');
  });

  it('une version existante n’est jamais écrasée', async () => {
    const provider = new MockProvider();
    await expect(provider.saveGrille(GRAND)).rejects.toThrow(/existe déjà/);
    expect(await provider.listGrilles()).toHaveLength(2);
  });

  it('désactiver une grille sans remplaçante : hors saison, jamais de repli sur une autre grille', async () => {
    const provider = new MockProvider();
    await provider.setGrilleActive('2026-ete-petit-service', false);
    expect((await provider.getJour('2026-06-20')).hors_saison).toBe(true);
    expect((await provider.getJour('2026-07-15')).hors_saison).toBeUndefined();
    await provider.setGrilleActive('2026-ete-petit-service', true);
    expect((await provider.getJour('2026-06-20')).hors_saison).toBeUndefined();
  });

  it('une grille enregistrée inactive n’a aucun effet tant qu’elle n’est pas activée', async () => {
    const provider = new MockProvider();
    await provider.saveGrille({ ...PETIT, version: 'petit-v2' }, { actif: false });
    expect((await provider.getJour('2026-06-20')).grille_version).toBe('2026-ete-petit-service');
    await provider.setGrilleActive('petit-v2', true);
    expect((await provider.getJour('2026-06-20')).grille_version).toBe('petit-v2');
  });

  it('listJoursGeneres ne renvoie que les journées existantes de la plage, triées', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-07-01' });
    await provider.genererJour('2026-07-20');
    await provider.genererJour('2026-07-10');
    await provider.genererJour('2026-08-05');
    expect(await provider.listJoursGeneres('2026-07-01', '2026-07-31')).toEqual([
      '2026-07-10',
      '2026-07-20',
    ]);
    expect(await provider.listJoursGeneres('2026-09-01', '2026-09-30')).toEqual([]);
  });

  it('import et activation laissent une trace au journal d’exploitation, jamais le contenu', async () => {
    const provider = new MockProvider();
    await provider.signIn('admin@demo', 'x');
    await provider.saveGrille({ ...PETIT, version: 'petit-v3' });
    await provider.setGrilleActive('petit-v3', false);
    const journal = await provider.listJournal({ table_cible: 'grilles' });
    expect(journal.map((e) => e.champ).sort()).toEqual(['actif', 'actif', 'libelle', 'periodes']);
    expect(
      journal.some(
        (e) =>
          e.cle === 'petit-v3' && e.champ === 'actif' && e.avant === 'true' && e.apres === 'false',
      ),
    ).toBe(true);
    expect(journal.every((e) => e.qui === 'admin@demo')).toBe(true);
  });

  it('updateGrilleMetadonnees : nom, dates et commentaire en place, contenu intact, trace au journal', async () => {
    const provider = new MockProvider();
    await provider.signIn('admin@demo', 'x');
    await provider.updateGrilleMetadonnees('2026-ete-petit-service', {
      libelle: 'Petit service — été 2026 (prolongé)',
      periodes: [
        { du: '2026-06-13', au: '2026-07-03' },
        { du: '2026-08-24', au: '2026-09-27' },
      ],
      commentaire: 'saison prolongée d’une semaine',
    });
    const g = (await provider.listGrilles()).find((x) => x.version === '2026-ete-petit-service');
    expect(g).toMatchObject({
      libelle: 'Petit service — été 2026 (prolongé)',
      commentaire: 'saison prolongée d’une semaine',
      actif: true,
    });
    expect(g?.periodes).toEqual([
      { du: '2026-06-13', au: '2026-07-03' },
      { du: '2026-08-24', au: '2026-09-27' },
    ]);
    expect(g?.montees).toEqual(PETIT.montees); // le contenu n'a pas bougé
    expect((await provider.getJour('2026-09-27')).grille_version).toBe('2026-ete-petit-service');
    const journal = await provider.listJournal({ table_cible: 'grilles' });
    expect(journal.map((e) => e.champ).sort()).toEqual(['commentaire', 'libelle', 'periodes']);
    expect(journal.every((e) => e.qui === 'admin@demo')).toBe(true);
    await expect(
      provider.updateGrilleMetadonnees('inconnue', {
        libelle: 'x',
        periodes: [],
        commentaire: null,
      }),
    ).rejects.toThrow(/introuvable/);
  });
});

// ---------------------------------------------------------------------------
// Rôles multiples : le mock applique les MÊMES règles que la base
// ---------------------------------------------------------------------------
// Sans cela, la démonstration enseignerait des gestes que la production refuse,
// et le poste de développement laisserait passer une régression que seule la
// recette SQL (supabase/tests/roles-rls.sql) rattraperait.
describe('Rôles multiples (mock)', () => {
  beforeEach(() => {
    stockage.clear();
    sessionStockage.clear();
  });

  /** Ouvre une session mock : le préfixe de l'adresse fixe les rôles. */
  async function connecte(provider: InstanceType<typeof MockProvider>, email: string) {
    await provider.signIn(email, 'mdp');
    return provider;
  }

  it('la session porte les rôles cumulés du préfixe', async () => {
    const provider = await connecte(new MockProvider(), 'technique+admin@demo');
    expect(await provider.getRoles()).toEqual(['technique', 'admin']);
    expect((await provider.getProfil()).roles).toEqual(['technique', 'admin']);
  });

  it('un préfixe inconnu retombe sur la supervision', async () => {
    const provider = await connecte(new MockProvider(), 'marie.dupond@tmb.fr');
    expect(await provider.getRoles()).toEqual(['supervision']);
  });

  it('les comptes de démonstration portent des rôles multiples', async () => {
    const provider = await connecte(new MockProvider(), 'admin@demo');
    const liste = await provider.listUsers();
    expect(liste.find((u) => u.email === 'technique+admin@demo')?.roles).toEqual([
      'technique',
      'admin',
    ]);
    expect(liste.find((u) => u.email === 'caisse@demo')?.roles).toEqual(['caisse']);
  });

  it('un administrateur attribue les rôles d’exploitation, jamais « technique »', async () => {
    const provider = await connecte(new MockProvider(), 'admin@demo');
    await provider.setRolesUser('demo-caisse', ['caisse', 'supervision']);
    const liste = await provider.listUsers();
    expect(liste.find((u) => u.user_id === 'demo-caisse')?.roles).toEqual([
      'supervision',
      'caisse',
    ]);

    await expect(provider.setRolesUser('demo-sup', ['supervision', 'technique'])).rejects.toThrow(
      /Technique/,
    );
  });

  it('un technique n’attribue que « technique »', async () => {
    const provider = await connecte(new MockProvider(), 'technique@demo');
    await expect(provider.setRolesUser('demo-sup', ['supervision', 'admin'])).rejects.toThrow(
      /Admin/,
    );
    await provider.setRolesUser('demo-sup', ['supervision', 'technique']);
    expect((await provider.listUsers()).find((u) => u.user_id === 'demo-sup')?.roles).toEqual([
      'technique',
      'supervision',
    ]);
  });

  it('la supervision et la caisse n’attribuent rien', async () => {
    for (const email of ['supervision@demo', 'caisse@demo']) {
      const provider = await connecte(new MockProvider(), email);
      await expect(provider.setRolesUser('demo-sup', ['caisse'])).rejects.toThrow();
    }
  });

  it('personne ne modifie ses propres rôles', async () => {
    const provider = await connecte(new MockProvider(), 'admin@demo');
    await expect(provider.setRolesUser('demo-admin', ['admin'])).rejects.toThrow(/propres rôles/);
  });

  it('retirer un rôle protégé passe tant qu’il reste un autre détenteur actif', async () => {
    const provider = await connecte(new MockProvider(), 'technique+admin@demo');
    // Deux comptes portent « technique » : en dépouiller un est permis.
    await provider.setRolesUser('demo-technique', []);
    expect((await provider.listUsers()).find((u) => u.user_id === 'demo-technique')?.roles).toEqual(
      [],
    );
    // Le compte connecté est désormais le SEUL technique — et personne ne
    // modifie ses propres rôles : par construction de la matrice, l'interface
    // ne peut pas vider un rôle protégé (seul son détenteur pourrait le
    // retirer, ce qui lui est interdit). Le garde-fou n'en reste pas moins
    // indispensable pour l'éditeur SQL et le tableau de bord Supabase, où il
    // est éprouvé par supabase/tests/roles-rls.sql §5.
    await expect(provider.setRolesUser('demo-technique-admin', ['admin'])).rejects.toThrow(
      /propres rôles/,
    );
  });

  it('un compte portant un rôle qu’on n’attribue pas n’est ni désactivé ni supprimé', async () => {
    const provider = await connecte(new MockProvider(), 'admin@demo');
    const technique = (await provider.listUsers()).find((u) => u.user_id === 'demo-technique');
    if (!technique) throw new Error('compte technique de démonstration absent');
    await expect(provider.saveUser({ ...technique, actif: false })).rejects.toThrow(
      /rôle que vous n/,
    );
    await expect(provider.deleteUser('demo-technique')).rejects.toThrow(/rôle que vous n/);
  });

  it('l’invitation exige au moins un rôle, et seulement des rôles attribuables', async () => {
    const provider = await connecte(new MockProvider(), 'admin@demo');
    await expect(provider.inviteUser('x@tmb.fr', 'X', [])).rejects.toThrow(/au moins un rôle/i);
    await expect(provider.inviteUser('x@tmb.fr', 'X', ['technique'])).rejects.toThrow(/Technique/);
    await provider.inviteUser('nouvelle@tmb.fr', 'Nouvelle', ['supervision', 'caisse']);
    expect((await provider.listUsers()).find((u) => u.email === 'nouvelle@tmb.fr')?.roles).toEqual([
      'supervision',
      'caisse',
    ]);
  });

  it('chaque rôle accordé ou retiré laisse une ligne au journal', async () => {
    const provider = await connecte(new MockProvider(), 'admin@demo');
    await provider.setRolesUser('demo-caisse', ['caisse', 'supervision']);
    await provider.setRolesUser('demo-caisse', ['caisse']);
    const journal = await provider.listJournal({ table_cible: 'profils_roles' });
    expect(journal).toHaveLength(2);
    expect(journal.map((e) => [e.avant, e.apres])).toEqual([
      ['supervision', null], // le retrait, en tête : le journal est antéchronologique
      [null, 'supervision'],
    ]);
    expect(journal.every((e) => e.cle === 'caisse@demo')).toBe(true);
    expect(journal.every((e) => e.qui === 'admin@demo')).toBe(true);
  });
});

describe('MockProvider — affluence : écrire, remplacer, supprimer', () => {
  beforeEach(() => {
    stockage.clear();
    sessionStockage.clear();
  });

  it('la démonstration porte les deux pastilles d’emblée', async () => {
    // Le jeu d'exemples des maquettes validées : sans lui, la démo ne
    // montrerait la fonctionnalité qu’après une déclaration manuelle.
    const liste = await new MockProvider().getAffluence(DATE_AFFLUENCE);
    expect(liste.map((a) => [a.numero, a.niveau]).sort()).toEqual([
      [11, 'limite'],
      [5, 'complet'],
    ]);
  });

  it('déclarer, puis remplacer le niveau du même train', async () => {
    const provider = new MockProvider();
    await provider.setAffluence(DATE_AFFLUENCE, 7, 'limite');
    expect((await provider.getAffluence(DATE_AFFLUENCE)).find((a) => a.numero === 7)?.niveau).toBe(
      'limite',
    );
    await provider.setAffluence(DATE_AFFLUENCE, 7, 'complet');
    const liste = await provider.getAffluence(DATE_AFFLUENCE);
    expect(liste.filter((a) => a.numero === 7)).toHaveLength(1);
    expect(liste.find((a) => a.numero === 7)?.niveau).toBe('complet');
  });

  it('`null` SUPPRIME la ligne — il n’y a pas de troisième niveau', async () => {
    const provider = new MockProvider();
    await provider.setAffluence(DATE_AFFLUENCE, 5, null);
    expect((await provider.getAffluence(DATE_AFFLUENCE)).some((a) => a.numero === 5)).toBe(false);
  });

  it('tout remettre à la normale ne fait PAS revenir le jeu de démonstration', async () => {
    // Distinction absence / vide, la même qu’en base : une journée dont on a
    // tout levé reste vide. Sans elle, un train rouvert à la vente
    // redeviendrait « complet » tout seul au rechargement suivant.
    const provider = new MockProvider();
    await provider.setAffluence(DATE_AFFLUENCE, 5, null);
    await provider.setAffluence(DATE_AFFLUENCE, 11, null);
    expect(await provider.getAffluence(DATE_AFFLUENCE)).toEqual([]);
  });

  it('chaque journée a son propre remplissage', async () => {
    const provider = new MockProvider();
    await provider.setAffluence(DATE_AFFLUENCE, 7, 'complet');
    expect((await provider.getAffluence('2026-07-16')).some((a) => a.numero === 7)).toBe(false);
  });

  it('l’écriture laisse une ligne de journal, comme le déclencheur en base', async () => {
    const provider = new MockProvider();
    await provider.setAffluence(DATE_AFFLUENCE, 7, 'complet');
    const ligne = (await provider.listJournal({})).find((j) => j.table_cible === 'affluence');
    expect(ligne, 'aucune ligne de journal pour l’affluence').toBeDefined();
    expect(ligne?.champ).toBe('niveau');
    expect(ligne?.apres).toBe('complet');
    expect(ligne?.date_service).toBe(DATE_AFFLUENCE);
    expect(ligne?.cle).toBe(`${DATE_AFFLUENCE} 7`);
  });

  it('reposer le même niveau n’écrit rien : pas de bruit dans le journal', async () => {
    const provider = new MockProvider();
    await provider.setAffluence(DATE_AFFLUENCE, 7, 'complet');
    await provider.setAffluence(DATE_AFFLUENCE, 7, 'complet');
    expect(
      (await provider.listJournal({})).filter((j) => j.table_cible === 'affluence'),
    ).toHaveLength(1);
  });
});

describe('Commanditaire : le mock reproduit le droit de colonne (11/09/2026)', () => {
  // La production ne RETIRE pas la colonne : elle ne la lit pas, faute de
  // droit de SELECT pour `anon`. Le mock, lui, n'a pas de droits — s'il la
  // servait à tout le monde, l'aperçu écran de la démo montrerait un nom
  // d'affréteur que la gare ne verra jamais, et on ne s'en apercevrait qu'en
  // production. Les tests de texte de src/data/commanditaire.test.ts ne
  // suffisent pas : ils ont laissé survivre la mutation `if (true) return`.

  // Pas d'annotation de retour : `MockProvider` arrive par `await import()`,
  // c'est donc une VALEUR ici et non un type — l'inférence, elle, donne le bon.
  async function avecUnCommanditaire() {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.signIn('supervision@demo', 'x');
    const jour = await provider.getJour('2026-08-28', { creerSiAbsent: true });
    const t5 = jour.circulations.find((c) => c.numero === 5);
    if (!t5) throw new Error('TRAIN 5 absent');
    await provider.saveCirculation({ ...t5, commanditaire: 'Comité d’entreprise' });
    return provider;
  }

  it('sans l’option, la colonne n’est pas servie — comme pour un écran', async () => {
    const provider = await avecUnCommanditaire();
    const lu = await provider.getJour('2026-08-28');
    const t5 = lu.circulations.find((c) => c.numero === 5);
    expect(t5, 'TRAIN 5 absent de la relecture').toBeDefined();
    expect(t5?.commanditaire, 'le commanditaire est servi sans être demandé').toBeUndefined();
    // …et le reste de la circulation arrive normalement : on retire une
    // colonne, on ne casse pas la lecture.
    expect(t5?.numero).toBe(5);
    expect(t5?.sens).toBe('montee');
  });

  it('avec l’option, la supervision la lit', async () => {
    const provider = await avecUnCommanditaire();
    const lu = await provider.getJour('2026-08-28', { avecCommanditaire: true });
    expect(lu.circulations.find((c) => c.numero === 5)?.commanditaire).toBe('Comité d’entreprise');
  });

  it('une circulation SANS commanditaire est rendue telle quelle', async () => {
    // Le filtre ne doit pas recopier tout le tableau pour rien, ni inventer
    // une clé `commanditaire: undefined` là où il n'y en avait pas.
    //
    // ⚠ CE TEST A CHANGÉ DE SUJET le 13/09/2026, et il VERROUILLAIT LE DÉFAUT.
    // Il exigeait que la clé soit ABSENTE (`'commanditaire' in t7` faux) d'une
    // journée fraîchement générée — c'est exactement ce qui faisait refuser un
    // changement d'accès en recette, la garde `commanditairePourAcces()` lisant
    // `undefined` comme « colonne non chargée ». Écrit dans l'autre sens, il
    // aurait attrapé le défaut ; écrit ainsi, il le protégeait.
    //
    // Ce qu'il tient désormais : la clé EXISTE et vaut `null`, et le filtre
    // rend l'objet SANS LE RECOPIER quand il n'y a rien à retirer.
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.signIn('supervision@demo', 'x');
    const jour = await provider.getJour('2026-08-28', { creerSiAbsent: true });
    const t7 = jour.circulations.find((c) => c.numero === 7);
    expect(t7 && 'commanditaire' in t7, 'la clé a de nouveau disparu').toBe(true);
    expect(t7?.commanditaire, 'un commanditaire est apparu de nulle part').toBeNull();
    // …et aucune clé `undefined` fabriquée par le filtre.
    expect(Object.values(t7 ?? {}).includes(undefined)).toBe(false);
  });
});

describe('Paramètres corrigés à la lecture : le fournisseur RETIENT le signal', () => {
  // Survivantes de la campagne du 13/09 : remplacer `this.corrections =
  // lu.corriges` par `[]` ne faisait tomber personne — les tests ne lisaient
  // que le TEXTE des deux fournisseurs. Or c'est ce report qui porte tout le
  // point : sans lui, `paramsAvecCorrections()` calcule une liste que
  // personne ne voit jamais, et l'assainissement redevient muet.
  it('une valeur aberrante en base ressort dans `correctionsParams()`', async () => {
    stockage.clear();
    stockage.set(
      'tmb-mock-etat',
      JSON.stringify({ paramsSimples: { duree_horaires_s: 9000, duree_cache_min: 9999 } }),
    );
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    const params = await provider.getParams();
    // La lecture rend une valeur SÛRE…
    expect(params.duree_horaires_s).toBe(600);
    // …et dit à quel prix.
    const cles = provider.correctionsParams().map((c) => c.cle);
    expect(cles, 'le fournisseur n’a rien retenu').toContain('duree_horaires_s');
    expect(cles).toContain('duree_cache_min');
  });

  it('une base saine ne produit AUCUN signal', async () => {
    stockage.clear();
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.getParams();
    expect(provider.correctionsParams()).toEqual([]);
  });

  it('la liste suit la DERNIÈRE lecture : corriger la base éteint le signal', async () => {
    // Sinon l'avertissement resterait affiché après la correction, et
    // l'agent ne saurait pas si son geste a servi.
    stockage.clear();
    stockage.set('tmb-mock-etat', JSON.stringify({ paramsSimples: { duree_horaires_s: 9000 } }));
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.getParams();
    expect(provider.correctionsParams()).toHaveLength(1);
    stockage.set('tmb-mock-etat', JSON.stringify({ paramsSimples: { duree_horaires_s: 30 } }));
    await provider.getParams();
    expect(provider.correctionsParams(), 'le signal survit à la correction').toEqual([]);
  });
});

describe('MockProvider — supprimer une grille : deux garde-fous, comme la base', () => {
  beforeEach(() => {
    stockage.clear();
    sessionStockage.clear();
    vi.useRealTimers();
  });

  const GRAND = grandServiceJson as unknown as Grille;
  const V2: Grille = { ...GRAND, version: '2026-ete-grand-service-v2' };

  /** Grand service corrigé : v2 active, v1 désactivée, une journée du 15/07 générée par v1. */
  async function avecJourSurV1(provider: InstanceType<typeof MockProvider>): Promise<void> {
    await provider.signIn('admin@demo', 'x');
    await provider.getJour('2026-07-15', { creerSiAbsent: true });
    await provider.saveGrille(V2);
    await provider.setGrilleActive(GRAND.version, false);
  }

  it('garde-fou 1 : une grille ACTIVE ne se supprime pas, et rien ne bouge', async () => {
    const provider = new MockProvider();
    await expect(provider.supprimerGrille(GRAND.version)).rejects.toThrow(
      'La grille « Grand service — été 2026 » est active : désactivez-la avant de la supprimer.',
    );
    expect(await provider.listGrilles()).toHaveLength(2);
  });

  it('une grille inconnue est refusée par son nom', async () => {
    await expect(new MockProvider().supprimerGrille('absente')).rejects.toThrow(/introuvable/);
  });

  it('désactivée et sans journée : supprimée pour de bon, y compris une grille de référence', async () => {
    const provider = new MockProvider();
    await provider.setGrilleActive(GRAND.version, false);
    await provider.supprimerGrille(GRAND.version);
    expect((await provider.listGrilles()).map((g) => g.version)).toEqual([
      '2026-ete-petit-service',
    ]);
    // Même en la réactivant : elle n'existe plus.
    await expect(provider.setGrilleActive(GRAND.version, true)).rejects.toThrow(/introuvable/);
  });

  it('une grille importée se supprime aussi, et la suppression est tracée au journal', async () => {
    const provider = new MockProvider();
    await provider.signIn('admin@demo', 'x');
    await provider.saveGrille(V2, { actif: false });
    await provider.supprimerGrille(V2.version);
    expect((await provider.listGrilles()).map((g) => g.version)).not.toContain(V2.version);
    const traces = (await provider.listJournal({})).filter(
      (e) => e.table_cible === 'grilles' && e.cle === V2.version,
    );
    // Une suppression : « avant » renseigné, « après » vide (comme trg_journal_grilles).
    expect(traces.some((e) => e.champ === 'libelle' && e.avant !== null && e.apres === null)).toBe(
      true,
    );
  });

  it('garde-fou 2 : une journée d’AUJOURD’HUI qui la référence bloque, dates à l’appui', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-07-15' });
    await avecJourSurV1(provider);
    await expect(provider.supprimerGrille(GRAND.version)).rejects.toThrow(
      /1 journée d'aujourd'hui ou à venir \(15\/07\/2026\)/,
    );
    expect(await provider.listJoursUtilisantGrille(GRAND.version, '2026-07-15')).toEqual([
      '2026-07-15',
    ]);
  });

  it('garde-fou 2 : une journée à venir bloque aussi', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-07-10' });
    await avecJourSurV1(provider);
    await expect(provider.supprimerGrille(GRAND.version)).rejects.toThrow(/15\/07\/2026/);
  });

  it('une journée de HIER ne bloque pas', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-07-16' });
    await avecJourSurV1(provider);
    await provider.supprimerGrille(GRAND.version);
    expect((await provider.listGrilles()).map((g) => g.version)).not.toContain(GRAND.version);
  });

  it('garde-fou 2 : le jour se lit à PARIS — 23:59 locale bloque, 00:00 le lendemain ne bloque plus', async () => {
    // Jour d'été : minuit à Paris = 22:00 UTC. Une comparaison sur la date UTC
    // lèverait ou lèverait pas le garde-fou deux heures trop tôt ou trop tard.
    vi.useFakeTimers({ toFake: ['Date'] });
    const provider = new MockProvider();
    vi.setSystemTime(new Date('2026-07-15T21:59:59Z')); // 23:59:59 à Paris : le 15 est aujourd'hui
    await avecJourSurV1(provider);
    await expect(provider.supprimerGrille(GRAND.version)).rejects.toThrow(/15\/07\/2026/);
    vi.setSystemTime(new Date('2026-07-15T22:00:00Z')); // 00:00 le 16 : le 15 est passé
    await provider.supprimerGrille(GRAND.version);
    expect((await provider.listGrilles()).map((g) => g.version)).not.toContain(GRAND.version);
  });

  it('réinitialiser la journée la fait renvoyer à la grille en vigueur : le blocage tombe', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-07-15' });
    await avecJourSurV1(provider);
    await provider.reinitialiseJour('2026-07-15');
    expect(await provider.listJoursUtilisantGrille(GRAND.version, '2026-07-15')).toEqual([]);
    expect(await provider.listJoursUtilisantGrille(V2.version, '2026-07-15')).toEqual([
      '2026-07-15',
    ]);
    await provider.supprimerGrille(GRAND.version);
  });

  it('une journée créée par une écriture directe porte elle aussi sa grille', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-07-15' });
    await provider.signIn('admin@demo', 'x');
    await provider.setTerminusBellevue('2026-07-20', { a_partir_du_train: 19 });
    expect(await provider.listJoursUtilisantGrille(GRAND.version, '2026-07-15')).toEqual([
      '2026-07-20',
    ]);
  });

  it('la journée garde la grille qui l’a GÉNÉRÉE, même si une plus récente est enregistrée ensuite', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-07-15' });
    await provider.signIn('admin@demo', 'x');
    await provider.genererJour('2026-07-15');
    await provider.saveGrille(V2);
    expect(await provider.listJoursUtilisantGrille(GRAND.version, '2026-07-15')).toEqual([
      '2026-07-15',
    ]);
    expect(await provider.listJoursUtilisantGrille(V2.version, '2026-07-15')).toEqual([]);
  });

  it('une journée RÉINITIALISÉE renvoie à la grille en vigueur à ce moment-là, puis la garde', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-07-15' });
    // Horloge figée, avancée entre deux enregistrements : à la même milliseconde, la
    // grille la plus récente ne se distinguerait pas de l'autre (serviceActif).
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-07-01T08:00:00Z'));
    await provider.signIn('admin@demo', 'x');
    await provider.saveGrille(V2);
    await provider.reinitialiseJour('2026-07-15');
    vi.setSystemTime(new Date('2026-07-01T09:00:00Z'));
    await provider.saveGrille({ ...GRAND, version: '2026-ete-grand-service-v3' });
    expect(await provider.listJoursUtilisantGrille(V2.version, '2026-07-15')).toEqual([
      '2026-07-15',
    ]);
    expect(
      await provider.listJoursUtilisantGrille('2026-ete-grand-service-v3', '2026-07-15'),
    ).toEqual([]);
  });

  it('recréer la MÊME référence après suppression : grille neuve, active, sans réglages hérités', async () => {
    const provider = new MockProvider();
    await provider.signIn('admin@demo', 'x');
    await provider.updateGrilleMetadonnees(GRAND.version, {
      libelle: 'Ancien nom',
      periodes: GRAND.periodes,
      commentaire: 'ancien commentaire',
    });
    await provider.setGrilleActive(GRAND.version, false);
    await provider.supprimerGrille(GRAND.version);
    await provider.saveGrille(GRAND);
    const relue = (await provider.listGrilles()).find((g) => g.version === GRAND.version);
    expect(relue).toMatchObject({ actif: true, libelle: GRAND.libelle, commentaire: null });
    expect(relue?.cree_par).not.toBe('grilles de référence (démo)');
  });

  it('supprimerGrilleRemplacee : retire l’ancienne si le successeur est la correction', async () => {
    const provider = new MockProvider();
    await provider.signIn('admin@demo', 'x');
    await provider.saveGrille(V2);
    await provider.supprimerGrilleRemplacee(GRAND.version, V2.version);
    expect((await provider.listGrilles()).map((g) => g.version)).toEqual([
      '2026-ete-petit-service',
      V2.version,
    ]);
  });

  it('supprimerGrilleRemplacee : une grille active n’est pas supprimable en citant une autre', async () => {
    const provider = new MockProvider();
    await provider.signIn('admin@demo', 'x');
    await expect(
      provider.supprimerGrilleRemplacee(GRAND.version, '2026-ete-petit-service'),
    ).rejects.toThrow(/pas le remplacement/);
    await provider.saveGrille(V2, { actif: false });
    await expect(provider.supprimerGrilleRemplacee(GRAND.version, V2.version)).rejects.toThrow(
      /pas active/,
    );
    expect(await provider.listGrilles()).toHaveLength(3);
  });
});

describe('Bulletin journalier en démonstration : le mock refuse ce que la base refuse', () => {
  beforeEach(() => {
    stockage.clear();
    sessionStockage.clear();
  });

  const ligne = {
    date: '2026-12-13',
    nom: 'AGENT 01',
    section: 'conducteurs' as const,
    code: 'R1',
    formation: false,
    rang: 3,
  };

  it('la supervision importe, et l’import ne remplace QUE les dates du fichier', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-12-12' });
    await provider.signIn('supervision@demo', 'x');
    await provider.remplacerAffectationsPlanning(
      ['2026-12-13', '2026-12-14'],
      [ligne, { ...ligne, date: '2026-12-14' }],
    );
    await provider.remplacerAffectationsPlanning(
      ['2026-12-14'],
      [{ ...ligne, date: '2026-12-14', code: 'R2' }],
    );
    const toutes = await provider.listAffectationsPlanning('2026-12-01', '2026-12-31');
    expect(toutes.map((a) => `${a.date} ${a.code}`)).toEqual(['2026-12-13 R1', '2026-12-14 R2']);
    expect(toutes[0]?.importe_par).toBe('supervision@demo');
  });

  it('la caisse LIT et n’écrit pas', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-12-12' });
    await provider.signIn('caisse@demo', 'x');
    expect(await provider.listRoulements()).toHaveLength(22);
    await expect(provider.remplacerAffectationsPlanning(['2026-12-13'], [ligne])).rejects.toThrow(
      /bulletin/,
    );
    await expect(
      provider.saveRoulement('hiver', 'RV', [{ numero: 1, sens: 'montee' }]),
    ).rejects.toThrow(/bulletin/);
  });

  it('le technique lit, sans écrire (« consultable par tout le monde », 18/12/2026)', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-12-12' });
    await provider.signIn('technique@demo', 'x');
    await expect(provider.getBulletin('2026-12-13')).resolves.toBeNull();
  });

  it('visa : seul le responsable signe ; modifier un bulletin signé crée une version à signer', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-12-12' });
    await provider.signIn('supervision@demo', 'x');
    const { saisieVide } = await import('../core/bulletin');
    const saisie = { ...saisieVide('2026-12-13'), texte_b: 'Graphique hiver' };
    await provider.saveBulletin(saisie);
    expect(await provider.getVisaBulletin('2026-12-13')).toMatchObject({
      version: 1,
      signe_le: null,
    });
    await expect(provider.signerBulletin('2026-12-13', { a: 1 })).rejects.toThrow(/responsable/);
    await expect(provider.saveMaSignature('data:image/png;base64,AAAA')).rejects.toThrow(
      /responsable/,
    );

    await provider.signIn('responsable@demo', 'x');
    await provider.saveMaSignature('data:image/png;base64,AAAA');
    await provider.signerBulletin('2026-12-13', { a: 1 });
    const signe = await provider.getVisaBulletin('2026-12-13');
    expect(signe).toMatchObject({
      version: 1,
      signe_par: 'responsable@demo',
      signature_image: 'data:image/png;base64,AAAA',
      signe_contenu: { a: 1 },
    });
    expect(signe?.signe_le).not.toBeNull();
    expect((await provider.listResumesBulletins('2026-12-01', '2026-12-31'))[0]).toMatchObject({
      date: '2026-12-13',
      version: 1,
      signe_nom: 'responsable@demo',
    });

    // Réenregistrer À L'IDENTIQUE ne touche à rien ; modifier fait tomber le visa.
    await provider.saveBulletin(saisie);
    expect((await provider.getVisaBulletin('2026-12-13'))?.signe_le).not.toBeNull();
    await provider.saveBulletin({ ...saisie, texte_b: 'Bellevue fermée' });
    expect(await provider.getVisaBulletin('2026-12-13')).toMatchObject({
      version: 2,
      signe_le: null,
      signe_contenu: null,
    });

    await provider.signerBulletin('2026-12-13', { a: 2 });
    await provider.retirerSignatureBulletin('2026-12-13');
    expect(await provider.getVisaBulletin('2026-12-13')).toMatchObject({
      version: 2,
      signe_le: null,
    });
    expect(await provider.getVisaBulletin('2026-12-25')).toBeNull();
  });

  it('journée passée : un bulletin signé ne change plus, pour personne ; non signé, il reste ouvert', async () => {
    // Signé la veille pour le lendemain, comme en exploitation.
    const veille = new MockProvider({ aujourdhui: '2026-12-12' });
    await veille.signIn('responsable@demo', 'x');
    const { saisieVide } = await import('../core/bulletin');
    const saisie = { ...saisieVide('2026-12-13'), texte_b: 'Graphique hiver' };
    await veille.saveBulletin(saisie);
    await veille.signerBulletin('2026-12-13', { a: 1 });
    await veille.saveBulletin({ ...saisieVide('2026-12-14'), texte_b: 'Non signé' });

    // Le surlendemain : la journée du 13 est passée.
    const apres = new MockProvider({ aujourdhui: '2026-12-15' });
    await apres.signIn('responsable@demo', 'x');
    await expect(apres.saveBulletin({ ...saisie, texte_b: 'Réécrit' })).rejects.toThrow(
      /définitivement verrouillé/,
    );
    await expect(apres.retirerSignatureBulletin('2026-12-13')).rejects.toThrow(
      /définitivement verrouillé/,
    );
    await expect(apres.signerBulletin('2026-12-13', { a: 2 })).rejects.toThrow(
      /définitivement verrouillé/,
    );
    // L'export (réenregistrement à l'identique) reste possible, la signature tient.
    await apres.saveBulletin({ ...saisie, exporte_le: '2026-12-15T08:00:00Z' });
    expect(await apres.getVisaBulletin('2026-12-13')).toMatchObject({
      version: 1,
      signe_contenu: { a: 1 },
    });
    // Un bulletin passé resté NON signé se complète et se signe encore.
    await apres.saveBulletin({ ...saisieVide('2026-12-14'), texte_b: 'Complété après coup' });
    await apres.signerBulletin('2026-12-14', { b: 1 });
    expect((await apres.getVisaBulletin('2026-12-14'))?.signe_le).not.toBeNull();
  });

  it('roulements initiaux, réglage, et signature de l’export', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-12-12' });
    await provider.signIn('admin@demo', 'x');
    const hiver = (await provider.listRoulements()).filter((r) => r.service === 'hiver');
    expect(hiver.find((r) => r.libelle === 'OL')?.trains).toEqual([
      { numero: 20, sens: 'descente' },
    ]);
    await provider.saveRoulement('hiver', 'RV', [{ numero: 7, sens: 'montee' }]);
    expect(
      (await provider.listRoulements()).find((r) => r.service === 'hiver' && r.libelle === 'RV')
        ?.trains,
    ).toEqual([{ numero: 7, sens: 'montee' }]);
    const { saisieVide } = await import('../core/bulletin');
    await provider.saveBulletin({
      ...saisieVide('2026-12-13'),
      exporte_le: '2026-12-12T17:00:00Z',
    });
    expect((await provider.getBulletin('2026-12-13'))?.exporte_par).toBe('admin@demo');
    expect((await provider.getBulletinPrecedent('2026-12-14'))?.date).toBe('2026-12-13');
  });
});

// ---------------------------------------------------------------------------
// MACHINES DU JOUR (13/12/2026) — reprise à la création, droit d'écrire.
// ---------------------------------------------------------------------------

describe('MockProvider — machines du jour', () => {
  beforeEach(() => stockage.clear());

  it('une journée créée reprend les machines de la dernière journée antérieure, et ses rames en découlent', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.signIn('supervision@demo', 'x');
    await provider.getJour('2026-09-01', { creerSiAbsent: true });
    await provider.setMachinesJour('2026-09-01', ['Jeanne', 'Anne']);
    // Une journée intermédiaire SANS machines ne coupe pas la chaîne.
    const jour = await provider.getJour('2026-09-03', { creerSiAbsent: true });
    expect(jour.machines).toEqual(['Jeanne', 'Anne']);
    const rames = new Set(jour.circulations.filter((c) => c.sens === 'montee').map((c) => c.rame));
    rames.delete('');
    expect([...rames].every((r) => r === 'Jeanne' || r === 'Anne')).toBe(true);
    expect(jour.circulations.find((c) => c.numero === 1)?.rame).toBe('Jeanne');
  });

  it('sans aucune journée antérieure choisie : tour de rôle d’avant, machines null', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    await provider.signIn('supervision@demo', 'x');
    const jour = await provider.getJour('2026-09-02', { creerSiAbsent: true });
    expect(jour.machines ?? null).toBeNull();
    expect(jour.circulations.find((c) => c.numero === 1)?.rame).toBe('Marie');
  });

  it('l’admin ne peut pas écrire les machines du jour (RLS de `jours` rejouée)', async () => {
    const provider = new MockProvider({ aujourdhui: '2026-08-25' });
    // `admin@demo` cumule admin ET supervision dans l'annuaire de démo : un
    // compte admin SEUL se forge par l'adresse (`rolesDemoDepuisEmail`).
    await provider.signIn('admin+essai@demo', 'x');
    await expect(provider.setMachinesJour('2026-09-01', ['Jeanne'])).rejects.toThrow(
      /row-level security/,
    );
  });
});
