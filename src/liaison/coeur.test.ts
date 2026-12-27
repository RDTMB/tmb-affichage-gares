// La liaison SharePoint de bout en bout, contre un faux Microsoft Graph : le
// dépôt n'écrase rien, le planning est signalé sans être appliqué. Éprouve le
// fichier COMPILÉ, celui que Deno exécute.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

// @ts-expect-error script .mjs sans déclaration de types
import { construit } from '../../outils/construire-liaison.mjs';
import { ecritClasseur } from '../core/ecriture-xlsx';
import type { FeuilleCellules } from '../core/import-grille';
import type * as Coeur from './coeur';

const lire = (f: string): string =>
  readFileSync(fileURLToPath(new URL(`../../${f}`, import.meta.url)), 'utf-8').replace(
    /\r\n/g,
    '\n',
  );

const FICHIER = 'supabase/functions/liaison-sharepoint/coeur.js';
const compile = (await import(
  /* @vite-ignore */ new URL(`../../${FICHIER}`, import.meta.url).href
)) as typeof Coeur;
const { ClientGraph, ecartsAEcrire, litPlanning, rangeBulletin, wordSigne } = compile;

const BULLETIN: Coeur.BulletinSigne = {
  date: '2026-12-24',
  version: 1,
  redacteur: 'AB',
  signe_le: '2026-12-23T14:59:00Z',
  signe_nom: 'NOM Prénom',
  signe_par: null,
  signature_image: null,
  signe_contenu: {
    dateTitre: 'JEUDI 24 DECEMBRE 2026',
    equipage: [{ libelle: 'Supervision', valeur: 'AGENT 01' }],
    b: ['Graphique'],
    c: ['1 : MARIE'],
    d: [{ libelle: 'R1-CB1', texte: 'Préparer.' }],
    consignes: {},
    f: [{ train: 'T1', gare: '', texte: '' }],
    visa: 'NOM Prénom',
  },
};

type Fichier = { nom: string; octets: Uint8Array };

/** Faux Graph : `contenu[dossier]` ; un nom sans octets est un sous-dossier. */
function faux(contenu: Record<string, (Fichier | string)[]>, statutDepot = 201) {
  const depots: { url: string; octets: Uint8Array }[] = [];
  const aller = (async (entree: string | URL, init?: RequestInit) => {
    const url = decodeURIComponent(String(entree));
    if (url.includes('/oauth2/')) return Response.json({ access_token: 'jeton' });
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer jeton');
    if (init?.method === 'PUT') {
      depots.push({ url, octets: init.body as unknown as Uint8Array });
      return Response.json({ size: 1 }, { status: statutDepot });
    }
    const [, id = '', suite = ''] = /\/items\/(.+)\/(children|content)/.exec(url) ?? [];
    if (suite === 'children') {
      return Response.json({
        value: (contenu[id] ?? []).map((e) =>
          typeof e === 'string' ? { id: e, name: e, folder: {} } : { id: e.nom, name: e.nom },
        ),
      });
    }
    const f = Object.values(contenu)
      .flat()
      .find((e): e is Fichier => typeof e !== 'string' && e.nom === id);
    return f ? new Response(f.octets as BodyInit) : new Response(null, { status: 404 });
  }) as typeof fetch;
  const graph = new ClientGraph(
    { locataire: 'l', application: 'a', secret: 's', drive: 'd' },
    aller,
  );
  return { graph, depots };
}

it('le fichier compilé est à jour : sinon « npm run liaison »', async () => {
  expect(lire(FICHIER)).toBe(((await construit()) as string).replace(/\r\n/g, '\n'));
}, 30_000);

describe('Dépôt du bulletin', () => {
  const MOIS = '1-Décembre 2026';

  it('range le Word SIGNÉ dans le dossier du mois, sans jamais écraser', async () => {
    const { graph, depots } = faux({ B: [MOIS, '2-Janvier 2027'], [MOIS]: [] });
    const r = await rangeBulletin(graph, 'B', BULLETIN, []);
    expect(r).toEqual({ statut: 'depose', fichier: '2026-12-23-AB-24 DECEMBRE 2026.docx' });
    expect(depots).toHaveLength(1);
    expect(depots[0]!.url).toContain(
      `/items/${MOIS}:/2026-12-23-AB-24 DECEMBRE 2026.docx:/content`,
    );
    expect(depots[0]!.url).toContain('conflictBehavior=fail');
    const xml = strFromU8(unzipSync(depots[0]!.octets)['word/document.xml']!);
    expect(xml).toContain('signé en ligne le 23/12/2026 à 15:59');
  });

  it('déjà déposé à la main, même sous d’autres initiales : reconnu, rien d’écrit', async () => {
    const nom = '2026-12-23-ZZ-24 DECEMBRE 2026.docx';
    const { graph, depots } = faux({
      B: [MOIS],
      [MOIS]: [{ nom, octets: wordSigne(BULLETIN, []) }],
    });
    expect(await rangeBulletin(graph, 'B', BULLETIN, [])).toEqual({
      statut: 'deja_present',
      fichier: nom,
    });
    expect(depots).toEqual([]);
  });

  it('un fichier du même nom sans la bonne signature : signalé, pas remplacé', async () => {
    const autre = wordSigne({ ...BULLETIN, signe_le: '2026-12-23T10:00:00Z' }, []);
    const { graph } = faux(
      { B: [MOIS], [MOIS]: [{ nom: '2026-12-23-AB-24 DECEMBRE 2026.docx', octets: autre }] },
      409,
    );
    await expect(rangeBulletin(graph, 'B', BULLETIN, [])).rejects.toThrow(/existe déjà/);
  });

  it('dossier du mois absent, ou contenu signé illisible : rien n’est écrit', async () => {
    const sans = faux({ B: ['2-Janvier 2027'] });
    await expect(rangeBulletin(sans.graph, 'B', BULLETIN, [])).rejects.toThrow(/introuvable/);
    const { graph, depots } = faux({ B: [MOIS], [MOIS]: [] });
    await expect(
      rangeBulletin(graph, 'B', { ...BULLETIN, signe_contenu: null }, []),
    ).rejects.toThrow(/illisible/);
    expect([...sans.depots, ...depots]).toEqual([]);
  });
});

describe('Contrôle du planning', () => {
  const feuilles = JSON.parse(
    lire('src/core/__fixtures__/planning-exploitation-hiver-2026.anonyme.json'),
  ) as FeuilleCellules[];
  const hiver = { nom: 'hiver.xlsx', octets: ecritClasseur(feuilles) };
  const ete = { nom: 'ete.xlsx', octets: ecritClasseur([{ nom: 'Été', lignes: [['x']] }]) };
  const JOUR = '2026-12-24';

  it('retient le classeur qui couvre aujourd’hui ; zéro ou deux : lève', async () => {
    const p = await litPlanning(faux({ P: [ete, hiver] }).graph, 'P', JOUR);
    expect(p.fichier).toBe('hiver.xlsx');
    await expect(litPlanning(faux({ P: [ete] }).graph, 'P', JOUR)).rejects.toThrow(
      /Aucun planning/,
    );
    await expect(
      litPlanning(faux({ P: [hiver, { ...hiver, nom: 'copie.xlsx' }] }).graph, 'P', JOUR),
    ).rejects.toThrow(/Plusieurs plannings/);
  });

  it('identique : aucun écart. Un agent changé : SA date seule, jamais le passé', async () => {
    const p = await litPlanning(faux({ P: [hiver] }).graph, 'P', JOUR);
    expect(ecartsAEcrire(p, p.affectations, JOUR)).toEqual([]);
    const change = (d: string) =>
      p.affectations.map((a) => (a.date === d ? { ...a, nom: `${a.nom} BIS` } : a));
    const [ecart, ...suite] = ecartsAEcrire(p, change('2026-12-26'), JOUR);
    expect(suite).toEqual([]);
    expect(ecart!.date).toBe('2026-12-26');
    expect(ecart!.affectations).toEqual(p.affectations.filter((a) => a.date === '2026-12-26'));
    expect(ecartsAEcrire(p, change('2026-12-20'), JOUR)).toEqual([]);
  });
});

describe('La fonction et sa base', () => {
  const index = lire('supabase/functions/liaison-sharepoint/index.ts');
  const MIGRATION = 'supabase/migrations/2026-12-liaison-sharepoint.sql';
  const bloc = (f: string): string => {
    const t = lire(f);
    const debut = t.indexOf('-- >>> LIAISON SHAREPOINT');
    const fin = t.indexOf('-- <<< LIAISON SHAREPOINT');
    expect(debut, f).toBeGreaterThanOrEqual(0);
    expect(fin, f).toBeGreaterThan(debut);
    return t.slice(debut, fin);
  };

  it('schema.sql et la migration disent la même chose', () => {
    expect(bloc('supabase/schema.sql')).toBe(bloc(MIGRATION));
  });

  it('les comptes lisent, personne n’écrit, anon ne voit rien', () => {
    const code = bloc(MIGRATION);
    expect(code.match(/enable row level security/g)).toHaveLength(3);
    expect(code.match(/revoke all on public\.\w+ from anon, authenticated/g)).toHaveLength(3);
    expect(code).not.toMatch(/grant (insert|update|delete|all)/);
    expect(code).not.toMatch(/ to anon/);
  });

  it('la migration n’active rien : planification et secrets restent commentés', () => {
    expect(lire(MIGRATION)).not.toMatch(/^\s*select (cron\.schedule|vault\.create_secret)/m);
  });

  it('la clé est vérifiée avant toute lecture ; le planning n’est jamais écrit', () => {
    const verrou = index.indexOf("req.headers.get('x-cle-liaison') !== attendu");
    expect(verrou).toBeGreaterThan(0);
    expect(index.indexOf('createClient(Deno')).toBeGreaterThan(verrou);
    expect(index).not.toMatch(/from\('planning_affectations'\)\s*\.(insert|upsert|update|delete)/);
    expect(index).not.toMatch(/from\('bulletins'\)\s*\.(insert|upsert|update|delete)/);
  });
});
