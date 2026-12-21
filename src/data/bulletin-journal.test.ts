// Journal des visas, « responsable prévenu » et verrou dès minuit
// (décisions de l'exploitant du 21/12/2026).
//
// La garantie réelle — la base refuse d'effacer une ligne, la chaîne
// d'empreintes trahit une retouche — a été éprouvée sur un PostgreSQL 16 avec
// le schéma entier. Ces tests tiennent le TEXTE du SQL et le comportement du
// mock, comme le reste du dépôt.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import type { Role, SaisieBulletin } from '../core/types';
import { dateBulletinDuLien } from '../pages/supervision-logique';
import { htmlJournalVisa, htmlVisa, type VueVisa } from '../pages/bulletin-annexe';
import { accesBulletinMock } from './bulletin-mock';
import type { EtatMock } from './mock';

const lire = (f: string): string =>
  readFileSync(fileURLToPath(new URL(`../../supabase/${f}`, import.meta.url)), 'utf-8').replace(
    /\r\n/g,
    '\n',
  );
const sansCommentaires = (t: string): string =>
  t
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('--'))
    .join('\n');

const MIGRATION = 'migrations/2026-12-bulletin-journal.sql';

function bloc(fichier: string): string {
  const t = lire(fichier);
  const debut = t.indexOf('-- >>> JOURNAL DES VISAS');
  const fin = t.indexOf('-- <<< JOURNAL DES VISAS');
  expect(debut, fichier).toBeGreaterThanOrEqual(0);
  expect(fin, fichier).toBeGreaterThan(debut);
  return t.slice(debut, fin);
}

describe('Journal des visas : le SQL', () => {
  const code = sansCommentaires(bloc(MIGRATION));

  it('schema.sql et la migration disent la même chose ; la migration est transactionnelle', () => {
    expect(bloc('schema.sql')).toBe(bloc(MIGRATION));
    expect(lire(MIGRATION)).toMatch(/^begin;/m);
    expect(lire(MIGRATION)).toMatch(/^commit;/m);
    // Le bloc vient APRÈS celui de la signature : sa fonction de visa l'emporte.
    const schema = lire('schema.sql');
    expect(schema.indexOf('-- >>> JOURNAL DES VISAS')).toBeGreaterThan(
      schema.indexOf('-- <<< BULLETIN SIGNATURE'),
    );
  });

  it('personne n’écrit dans le journal : lecture seule pour les comptes, rien pour anon', () => {
    expect(code).toMatch(/alter table public\.bulletins_journal enable row level security/);
    expect(code).toMatch(/revoke all on public\.bulletins_journal from anon, authenticated/);
    expect(code).toMatch(/grant select on public\.bulletins_journal to authenticated/);
    expect(code).not.toMatch(/grant (insert|update|delete|all)[^;]*bulletins_journal/);
    expect(code).not.toMatch(/to anon/);
    const politiques = [...code.matchAll(/create policy[\s\S]*?;/g)].map((m) => m[0]);
    expect(politiques).toHaveLength(1);
    expect(politiques[0]).toContain('for select to authenticated');
  });

  it('ni modification, ni suppression, ni vidage : refusé par déclencheur, même au service', () => {
    expect(code).toMatch(
      /create trigger trg_bulletins_journal_immuable\s+before update or delete on public\.bulletins_journal/,
    );
    expect(code).toMatch(
      /create trigger trg_bulletins_journal_sans_vidage\s+before truncate on public\.bulletins_journal/,
    );
  });

  it('les lignes sont chaînées par SHA-256, sous verrou, et la chaîne se vérifie', () => {
    expect(code).toContain("pg_advisory_xact_lock(hashtext('bulletins_journal'))");
    expect(code).toMatch(/order by j\.id desc limit 1/);
    expect(code).toMatch(/encode\(sha256\(convert_to\(/);
    expect(code).toContain('create or replace function private.bulletins_journal_verifier()');
  });

  it('le visa alimente le journal APRÈS son déclencheur : la vérité est celle de la base', () => {
    expect(code).toMatch(
      /create trigger trg_bulletin_visa_journal\s+after insert or update on public\.bulletins/,
    );
    for (const e of ['signature', 'invalidation', 'retrait']) expect(code).toContain(`'${e}'`);
  });

  it('« prévenu » : la fonction vérifie elle-même le droit d’écrire le bulletin', () => {
    const f = /create or replace function public\.bulletin_prevenu[\s\S]*?\$fn\$;/.exec(code)?.[0];
    expect(f).toBeDefined();
    expect(f).toContain("private.a_un_des_roles(array['admin','supervision','responsable'])");
    expect(f).toContain('Aucun bulletin enregistré à cette date.');
  });

  it('verrou définitif dès MINUIT le jour même (<=), et non plus le lendemain', () => {
    const f = code.slice(code.indexOf('create or replace function private.bulletin_visa()'));
    expect(f).toContain(
      "if old.signe_le is not null and old.date <= (now() at time zone 'Europe/Paris')::date then",
    );
    expect(f).not.toContain('old.date < (now()');
    expect(f).toContain('journée commencée');
  });
});

describe('Fonction prevenir-responsable', () => {
  const src = readFileSync(
    fileURLToPath(
      new URL('../../supabase/functions/prevenir-responsable/index.ts', import.meta.url),
    ),
    'utf-8',
  );

  it('inscrit le geste avec le JETON de l’agent, et refuse un bulletin non enregistré ou signé', () => {
    expect(src).toContain("appelant.rpc('bulletin_prevenu'");
    expect(src).toContain('clePubliable(), {');
    expect(src).toContain('Enregistrez le bulletin avant de prévenir.');
    expect(src).toContain('Ce bulletin est déjà signé.');
    // Le courriel ne porte que la date et le lien : aucun contenu du bulletin.
    expect(src).toContain('?bulletin=${date}');
    expect(src).not.toMatch(/consignes|lignes_d|equipage/);
  });
});

describe('Lien du courriel', () => {
  const p = (q: string): URLSearchParams => new URLSearchParams(q);
  it('ouvre une date valide, ignore le reste', () => {
    expect(dateBulletinDuLien(p('?bulletin=2026-12-22'))).toBe('2026-12-22');
    expect(dateBulletinDuLien(p('?bulletin=2026-02-30'))).toBeNull();
    expect(dateBulletinDuLien(p('?bulletin=demain'))).toBeNull();
    expect(dateBulletinDuLien(p('?bulletin=2026-12-22<script>'))).toBeNull();
    expect(dateBulletinDuLien(p(''))).toBeNull();
  });
});

describe('Historique et bouton dans le visa', () => {
  const base: VueVisa = {
    visa: {
      version: 1,
      signe_le: null,
      signe_par: null,
      signe_nom: null,
      signature_image: null,
      signe_contenu: null,
    },
    peutSigner: false,
    blocage: '',
    changeDepuisSignature: false,
    maSignature: null,
    padOuvert: false,
    attendu: 'CROIZAT Jean',
  };

  it('le bouton n’apparaît qu’à qui peut prévenir, et jamais sur un bulletin figé', () => {
    expect(htmlVisa(base)).not.toContain('bj-prevenir');
    expect(htmlVisa({ ...base, peutPrevenir: true, journal: [] })).toContain(
      'id="bj-prevenir">Prévenir le responsable',
    );
    expect(htmlVisa({ ...base, peutSigner: true, peutPrevenir: true, journal: [] })).toContain(
      'bj-prevenir',
    );
    expect(htmlVisa({ ...base, peutPrevenir: true, fige: true, journal: [] })).not.toContain(
      'bj-prevenir',
    );
  });

  it('l’historique dit chaque geste, échappé, avec l’empreinte de la feuille signée', () => {
    const html = htmlJournalVisa([
      {
        id: 1,
        date: '2026-12-22',
        version: 1,
        evenement: 'prevenu',
        le: '2026-12-21T05:52:00Z',
        par: 'a@b',
        nom: 'Sup <b>',
        empreinte_contenu: null,
        empreinte: 'x',
        destinataires: ['resp@x'],
      },
      {
        id: 2,
        date: '2026-12-22',
        version: 1,
        evenement: 'signature',
        le: '2026-12-21T06:10:00Z',
        par: 'resp@x',
        nom: 'CROIZAT Jean',
        empreinte_contenu: 'f9d86028abcdef0123456789',
        empreinte: 'y',
        destinataires: [],
      },
    ]);
    expect(html).toContain('Historique du visa (2)');
    expect(html).toContain('Responsable prévenu par Sup &lt;b&gt; → resp@x');
    expect(html).toContain('Signé par CROIZAT Jean');
    expect(html).toContain('empreinte f9d86028abcd…');
    expect(htmlJournalVisa([])).toBe('');
    expect(htmlJournalVisa(null)).toBe('');
  });

  it('après un envoi, le bouton devient « Prévenir de nouveau » et dit quand', () => {
    const html = htmlVisa({
      ...base,
      peutPrevenir: true,
      journal: [
        {
          id: 1,
          date: '2026-12-22',
          version: 1,
          evenement: 'prevenu',
          le: '2026-12-21T05:52:00Z',
          par: 'a@b',
          nom: 'Sup',
          empreinte_contenu: null,
          empreinte: 'x',
          destinataires: ['resp@x'],
        },
      ],
    });
    expect(html).toContain('Responsable prévenu le 21/12/2026 à 06:52 par Sup.');
    expect(html).toContain('Prévenir de nouveau');
  });
});

describe('Démonstration : même règles que la base', () => {
  function acces(roles: Role[], aujourdhui = '2026-12-21') {
    let etat = {} as EtatMock;
    let r = roles;
    const a = accesBulletinMock({
      litEtat: () => structuredClone(etat),
      ecritEtat: (e) => {
        etat = e;
      },
      emailSession: () => 'moi@x',
      roles: () => r,
      aujourdhui: () => aujourdhui,
    });
    return { a, joue: (nouveaux: Role[]) => (r = nouveaux) };
  }
  const saisie = (date: string, texte_b: string): SaisieBulletin =>
    ({
      date,
      service: null,
      consignes: {},
      notes_trains: {},
      lignes_d: {},
      equipage: {},
      texte_b,
      redacteur: null,
      exporte_le: null,
      export_instantane: null,
    }) as unknown as SaisieBulletin;

  it('prévenir, signer, modifier : une ligne par geste ; signé aujourd’hui = figé', async () => {
    const { a, joue } = acces(['supervision']);
    await a.saveBulletin(saisie('2026-12-22', 'demain'));
    await a.saveBulletin(saisie('2026-12-21', 'aujourdhui'));
    expect((await a.prevenirResponsable('2026-12-22')).tous).toBe(true);
    await expect(a.prevenirResponsable('2026-12-25')).rejects.toThrow('Enregistrez');
    joue(['responsable']);
    await a.signerBulletin('2026-12-22', { a: 1 });
    await a.signerBulletin('2026-12-21', { b: 2 });
    await expect(a.prevenirResponsable('2026-12-22')).rejects.toThrow('déjà signé');
    joue(['supervision']);
    await a.saveBulletin(saisie('2026-12-22', 'demain modifié'));
    await expect(a.saveBulletin(saisie('2026-12-21', 'modifié'))).rejects.toThrow(
      'journée commencée',
    );
    expect((await a.getJournalBulletin('2026-12-22')).map((l) => l.evenement)).toEqual([
      'prevenu',
      'signature',
      'invalidation',
    ]);
    expect((await a.getJournalBulletin('2026-12-21')).map((l) => l.evenement)).toEqual([
      'signature',
    ]);
  });
});
