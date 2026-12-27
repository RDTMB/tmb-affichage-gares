// Courriel de retour « bulletin signé » (demande de l'exploitant du
// 27/12/2026). La fonction Edge est COMPILÉE et EXÉCUTÉE ici, base et Brevo
// simulés : aucun courriel ne part.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { aAvertir, type LigneVisa } from '../core/retour-signature';

const lire = (f: string): string =>
  readFileSync(fileURLToPath(new URL(`../../${f}`, import.meta.url)), 'utf-8').replace(
    /\r\n/g,
    '\n',
  );
const FONCTION = lire('supabase/functions/prevenir-responsable/index.ts');

function entre(texte: string, debut: string, fin: string): string {
  const i = texte.indexOf(debut);
  const j = texte.indexOf(fin);
  expect(i, debut).toBeGreaterThanOrEqual(0);
  expect(j, fin).toBeGreaterThan(i);
  return texte.slice(i, j);
}

const l = (id: number, evenement: string, par: string | null): LigneVisa => ({
  id,
  evenement,
  par,
});

describe('Qui avertir', () => {
  it('chaque personne qui a prévenu, une seule fois, sans le signataire', () => {
    expect(
      aAvertir([
        l(1, 'prevenu', 'a@x'),
        l(2, 'prevenu', 'A@x '),
        l(3, 'prevenu', 'b@x'),
        l(4, 'prevenu', 'resp@x'),
        l(5, 'signature', 'Resp@x'),
      ]),
    ).toEqual({ signature: 5, par: 'resp@x', adresses: ['a@x', 'b@x'] });
  });

  it('personne n’a prévenu : personne à avertir ; pas de signature : null', () => {
    expect(aAvertir([l(1, 'signature', 'resp@x')])?.adresses).toEqual([]);
    expect(aAvertir([l(1, 'prevenu', 'a@x')])).toBeNull();
  });

  it('signé de nouveau : seulement si on a prévenu de nouveau', () => {
    const debut = [
      l(1, 'prevenu', 'a@x'),
      l(2, 'signature', 'resp@x'),
      l(3, 'invalidation', 'b@x'),
    ];
    expect(aAvertir([...debut, l(4, 'signature', 'resp@x')])?.adresses).toEqual([]);
    expect(
      aAvertir([...debut, l(4, 'prevenu', 'b@x'), l(5, 'signature', 'resp@x')])?.adresses,
    ).toEqual(['b@x']);
  });

  it('la copie de la fonction Edge est la règle du dépôt', () => {
    const copie = entre(FONCTION, '/** Ce que la règle lit', '// <<< RÈGLE DU RETOUR');
    const source = lire('src/core/retour-signature.ts');
    expect(copie.trim()).toBe(
      source
        .slice(source.indexOf('/** Ce que la règle lit'))
        .replace(/export (interface|function)/g, '$1')
        .trim(),
    );
  });
});

describe('Le SQL', () => {
  it('schema.sql et la migration disent la même chose ; aucun accès pour les comptes', () => {
    const bornes = ['-- >>> RETOUR DE SIGNATURE', '-- <<< RETOUR DE SIGNATURE'] as const;
    const migration = lire('supabase/migrations/2026-12-bulletin-retour-signature.sql');
    const bloc = entre(migration, ...bornes);
    expect(entre(lire('supabase/schema.sql'), ...bornes)).toBe(bloc);
    expect(bloc).toContain('enable row level security');
    expect(bloc).toContain('revoke all on public.bulletins_retours from anon, authenticated');
    expect(bloc).not.toMatch(/create policy|to authenticated|to anon/);
    expect(bloc).toContain('signature_id bigint primary key');
  });
});

describe('La fonction Edge, exécutée', () => {
  type Ligne = Record<string, unknown>;

  function monte(o: { brevo?: number; journal?: Ligne[]; signe?: boolean; sansTable?: boolean }) {
    const base: Record<string, Ligne[]> = {
      profils: [
        { user_id: 'r', nom: 'Resp Un', email: 'resp@x', actif: true },
        { user_id: 's', nom: 'Sup Deux', email: 'sup@x', actif: true },
        { user_id: 'p', nom: 'Parti', email: 'parti@x', actif: false },
      ],
      profils_roles: [
        { user_id: 'r', role: 'responsable' },
        { user_id: 's', role: 'supervision' },
      ],
      bulletins: [
        {
          date: '2026-12-28',
          signe_le: o.signe === false ? null : '2026-12-27T10:46:03Z',
          signe_par: 'resp@x',
          signe_nom: 'Resp <Un>',
          version: 2,
        },
      ],
      bulletins_journal: (
        o.journal ?? [
          { id: 1, evenement: 'prevenu', par: 'sup@x' },
          { id: 2, evenement: 'prevenu', par: 'parti@x' },
          { id: 3, evenement: 'signature', par: 'resp@x' },
        ]
      ).map((x) => ({ date: '2026-12-28', ...x })),
      bulletins_retours: [],
    };
    const envois: { to: { email: string }[]; subject: string; htmlContent: string }[] = [];

    const requete = (table: string) => {
      const filtres: [string, unknown][] = [];
      let action = (): { data: unknown; error: unknown } => ({ data: lignes(), error: null });
      const lignes = (): Ligne[] =>
        (base[table] ?? []).filter((x) => filtres.every(([c, v]) => x[c] === v));
      const q = {
        select: () => q,
        order: () => q,
        eq: (c: string, v: unknown) => (filtres.push([c, v]), q),
        maybeSingle: () => Promise.resolve({ data: lignes()[0] ?? null, error: null }),
        insert: (v: Ligne) => {
          action = () => {
            if (o.sansTable) return { data: null, error: { code: '42P01', message: 'absente' } };
            if (base[table]!.some((x) => x.signature_id === v.signature_id)) {
              return { data: null, error: { code: '23505', message: 'doublon' } };
            }
            base[table]!.push({ ...v });
            return { data: null, error: null };
          };
          return q;
        },
        update: (v: Ligne) => {
          action = () => {
            for (const x of lignes()) Object.assign(x, v);
            return { data: null, error: null };
          };
          return q;
        },
        then: (ok: (r: unknown) => unknown) => Promise.resolve(action()).then(ok),
      };
      return q;
    };

    let recoit: ((req: Request) => Promise<Response>) | undefined;
    const env: Record<string, string> = {
      SUPABASE_URL: 'https://essai.supabase.co',
      SUPABASE_SECRET_KEYS: '{"default":"s"}',
      SUPABASE_PUBLISHABLE_KEYS: '{"default":"p"}',
      BREVO_API_KEY: 'k',
      BREVO_EXPEDITEUR: 'no-reply@x',
    };
    const js = ts.transpileModule(FONCTION.replace(/^import .*$/m, ''), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    }).outputText;
    new Function('Deno', 'createClient', 'fetch', 'console', js)(
      { env: { get: (c: string) => env[c] }, serve: (f: typeof recoit) => (recoit = f) },
      () => ({
        from: requete,
        auth: {
          getUser: (jwt: string) =>
            Promise.resolve({
              data: { user: { id: jwt, email: jwt === 'r' ? 'Resp@x' : 'sup@x' } },
            }),
        },
      }),
      (_url: string, init: { body: string }) => {
        envois.push(JSON.parse(init.body));
        return Promise.resolve(new Response('', { status: o.brevo ?? 201 }));
      },
      { error: () => undefined },
    );
    const appelle = async (qui: 'r' | 's') => {
      const rep = await recoit!(
        new Request('https://f', {
          method: 'POST',
          headers: { Authorization: `Bearer ${qui}` },
          body: JSON.stringify({ date: '2026-12-28', signature: true }),
        }),
      );
      return { statut: rep.status, corps: (await rep.json()) as Ligne };
    };
    return { appelle, envois, retours: base.bulletins_retours! };
  }

  it('écrit à qui a prévenu, compte actif seulement, et une seule fois', async () => {
    const { appelle, envois } = monte({});
    expect(await appelle('r')).toEqual({ statut: 200, corps: { destinataires: ['Sup Deux'] } });
    expect(await appelle('r')).toEqual({ statut: 200, corps: { destinataires: [] } });
    expect(envois).toHaveLength(1);
    expect(envois[0]!.to).toEqual([{ email: 'sup@x' }]);
    expect(envois[0]!.subject).toBe('Bulletin journalier du lundi 28 décembre 2026 : signé');
    expect(envois[0]!.htmlContent).toContain(
      'a été signé par Resp &lt;Un&gt; le 27/12/2026 à 11:46 (version 2).',
    );
  });

  it('refuse qui n’est pas le signataire, et un bulletin non signé', async () => {
    const a = monte({});
    expect((await a.appelle('s')).statut).toBe(403);
    const b = monte({ signe: false });
    expect((await b.appelle('r')).statut).toBe(400);
    expect([...a.envois, ...b.envois]).toEqual([]);
  });

  it('personne n’avait prévenu : rien ne part, rien n’est inscrit', async () => {
    const { appelle, envois, retours } = monte({
      journal: [{ id: 1, evenement: 'signature', par: 'resp@x' }],
    });
    expect((await appelle('r')).corps).toEqual({ destinataires: [] });
    expect([envois, retours]).toEqual([[], []]);
  });

  it('Brevo refuse : 502, et la raison est gardée', async () => {
    const { appelle, retours } = monte({ brevo: 401 });
    expect((await appelle('r')).statut).toBe(502);
    expect(retours[0]!.echec).toContain('401');
  });

  it('table absente : aucun courriel, plutôt qu’un courriel sans trace', async () => {
    const { appelle, envois } = monte({ sansTable: true });
    expect((await appelle('r')).statut).toBe(500);
    expect(envois).toEqual([]);
  });
});
