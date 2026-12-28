// Une journée modifiée retire la signature du bulletin (demande de l'exploitant
// du 28/12/2026 : bulletin signé, machines changées, et la feuille montrait
// encore les anciennes).
//
// La garantie réelle — les déclencheurs — a été éprouvée sur un PostgreSQL 16
// avec le schéma entier (16 cas, droits réels). Ces tests tiennent le TEXTE du
// SQL, le comportement du mock et ce que l'onglet en dit.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { memeContenu } from '../core/bulletin-feuille';
import type { DonneesWord } from '../core/bulletin-docx';
import type { AffectationPlanning, LigneJournalBulletin, Role } from '../core/types';
import { htmlVerrou, htmlVisa, invalidationEnCours } from '../pages/bulletin-annexe';
import { accesBulletinMock } from './bulletin-mock';
import type { EtatMock } from './mock';
import { changeLeBulletin, visaTombe } from './visa-mock';

const lire = (f: string): string =>
  readFileSync(fileURLToPath(new URL(`../../${f}`, import.meta.url)), 'utf-8').replace(
    /\r\n/g,
    '\n',
  );
const MIGRATION = 'supabase/migrations/2026-12-bulletin-a-resigner.sql';
const bloc = (f: string): string => {
  const t = lire(f);
  const debut = t.indexOf('-- >>> BULLETIN À RE-SIGNER');
  const fin = t.indexOf('-- <<< BULLETIN À RE-SIGNER');
  expect(debut, f).toBeGreaterThanOrEqual(0);
  expect(fin, f).toBeGreaterThan(debut);
  return t.slice(debut, fin);
};
const visaDe = (t: string): string => {
  const i = t.lastIndexOf('create or replace function private.bulletin_visa()');
  return t.slice(i, t.indexOf('end $fn$;', i));
};

describe('le SQL', () => {
  const code = bloc(MIGRATION);

  it('schema.sql et la migration disent la même chose ; la migration est transactionnelle', () => {
    expect(bloc('supabase/schema.sql')).toBe(code);
    expect(lire(MIGRATION)).toMatch(/^begin;/m);
    expect(lire(MIGRATION)).toMatch(/^commit;/m);
  });

  it('une journée commencée n’est jamais touchée', () => {
    expect(code).toContain("date > (now() at time zone 'Europe/Paris')::date");
  });

  it('le visa ne diffère de celui du journal que par la branche ajoutée', () => {
    const avant = visaDe(bloc2());
    const apres = visaDe(code);
    const branche = apres.slice(
      apres.indexOf('  elsif new.signe_le is null and pg_trigger_depth() > 1 then'),
      apres.indexOf(
        "  elsif new.signe_le is null then\n    if not private.a_le_role('responsable')",
      ),
    );
    expect(branche.length).toBeGreaterThan(100);
    expect(apres.replace(branche, '')).toBe(avant);
    function bloc2(): string {
      const t = lire('supabase/schema.sql');
      return t.slice(t.indexOf('-- >>> JOURNAL DES VISAS'), t.indexOf('-- <<< JOURNAL DES VISAS'));
    }
  });

  it('un retard, son motif ou une heure de départ réelle ne retirent rien', () => {
    expect(code).not.toMatch(/new\.(retard_min|motif|depart_reel|velos|maj)\b/);
    expect(code).toContain("(new.statut = 'supprime') is distinct from (old.statut = 'supprime')");
  });

  it('aucune fonction n’est appelable par un compte', () => {
    const fonctions = [...code.matchAll(/create or replace function (private\.\w+)/g)].map(
      (m) => m[1],
    );
    expect(fonctions).toHaveLength(7);
    for (const f of fonctions) {
      expect(code).toContain(`revoke all on function ${f}(`);
    }
    expect(code).not.toMatch(/\bgrant\b/i);
  });
});

describe('le mock suit la base', () => {
  const DATE = '2026-12-29';
  const signe = (): EtatMock =>
    ({
      visas: {
        [DATE]: {
          version: 1,
          signe_le: '2026-12-28T12:33:16Z',
          signe_par: 'r@demo',
          signe_nom: 'R',
          signature_image: null,
          signe_contenu: {},
        },
      },
    }) as unknown as EtatMock;

  it('la signature tombe : version suivante, invalidation au nom de qui a modifié', () => {
    const etat = signe();
    visaTombe(etat, 's@demo', DATE, '2026-12-28');
    expect(etat.visas?.[DATE]).toMatchObject({ version: 2, signe_le: null, signe_contenu: null });
    expect(etat.journal_bulletins).toHaveLength(1);
    expect(etat.journal_bulletins?.[0]).toMatchObject({
      evenement: 'invalidation',
      version: 1,
      par: 's@demo',
    });
    // Déjà tombée : un second changement n'ajoute rien.
    visaTombe(etat, 's@demo', DATE, '2026-12-28');
    expect(etat.visas?.[DATE]?.version).toBe(2);
    expect(etat.journal_bulletins).toHaveLength(1);
  });

  it('journée commencée : rien ne bouge', () => {
    const etat = signe();
    visaTombe(etat, 's@demo', DATE, DATE);
    expect(etat.visas?.[DATE]?.signe_le).not.toBeNull();
  });

  it.each([
    ['jours', 'machines', '["Marie"]', '["Jeanne"]', true],
    ['circulations', 'rame', 'Marie', 'Jeanne', true],
    ['circulations', 'statut', 'ok', 'supprime', true],
    ['circulations', 'statut', 'ok', 'retard', false],
    ['circulations', 'retard_min', '0', '10', false],
    ['affluence', 'niveau', null, 'complet', false],
  ])('%s.%s : %s → %s', (table, champ, avant, apres, attendu) => {
    expect(changeLeBulletin(table, champ, avant, apres)).toBe(attendu);
  });

  it('planning : réimporté à l’identique, la signature reste ; changé, elle tombe', async () => {
    const ligne = (nom: string): AffectationPlanning => ({
      date: DATE,
      nom,
      section: 'conducteurs',
      code: 'R1',
      formation: false,
      rang: 1,
    });
    const etat = { ...signe(), planning: [ligne('AGENT 01')] } as EtatMock;
    const p = accesBulletinMock({
      litEtat: () => etat,
      ecritEtat: () => undefined,
      emailSession: () => 's@demo',
      roles: (): Role[] => ['supervision'],
      aujourdhui: () => '2026-12-28',
    });
    await p.remplacerAffectationsPlanning([DATE], [ligne('AGENT 01')]);
    expect(etat.visas?.[DATE]?.signe_le).not.toBeNull();
    await p.remplacerAffectationsPlanning([DATE], [ligne('AGENT 02')]);
    expect(etat.visas?.[DATE]?.signe_le).toBeNull();
  });
});

describe('ce que l’onglet en dit', () => {
  const ligne = (
    id: number,
    evenement: LigneJournalBulletin['evenement'],
    nom = 'Agent 01',
  ): LigneJournalBulletin => ({
    id,
    date: '2026-12-29',
    version: 1,
    evenement,
    le: '2026-12-28T12:45:16Z',
    par: 'a@exemple.invalid',
    nom,
    empreinte_contenu: null,
    empreinte: String(id),
    destinataires: [],
  });

  it('seule une invalidation RESTÉE sans suite compte ; prévenir n’y change rien', () => {
    const tombee = [ligne(1, 'signature'), ligne(2, 'invalidation')];
    expect(invalidationEnCours(tombee)?.id).toBe(2);
    expect(invalidationEnCours([...tombee, ligne(3, 'prevenu')])?.id).toBe(2);
    expect(invalidationEnCours([...tombee, ligne(3, 'signature')])).toBeNull();
    expect(invalidationEnCours([ligne(1, 'signature'), ligne(2, 'retrait')])).toBeNull();
    expect(invalidationEnCours(null)).toBeNull();
  });

  it('le visa dit qui a modifié, quand, et qu’il faut signer de nouveau', () => {
    const html = htmlVisa({
      visa: {
        version: 2,
        signe_le: null,
        signe_par: null,
        signe_nom: null,
        signature_image: null,
        signe_contenu: null,
      },
      peutSigner: true,
      blocage: '',
      changeDepuisSignature: false,
      maSignature: null,
      padOuvert: false,
      attendu: '',
      journal: [ligne(1, 'signature'), ligne(2, 'invalidation', '<b>X</b>')],
    });
    expect(html).toContain('Signé en version 1, puis modifié le 28/12/2026 à 13:45 par');
    expect(html).toContain('Il est à signer de nouveau.');
    expect(html).toContain('id="bj-signer"');
    expect(html).not.toContain('<b>X</b>');
  });

  it('le verrou, en haut, l’annonce', () => {
    const v = {
      signe: false,
      definitif: false,
      deverrouille: false,
      confirmation: false,
      peutEcrire: true,
    };
    expect(htmlVerrou({ ...v, aResigner: 'Signé en version 1, puis modifié.' })).toContain(
      'À signer de nouveau',
    );
    expect(htmlVerrou(v)).not.toContain('de nouveau');
  });

  it('le responsable attendu au visa ne compte pas comme un changement', () => {
    const d: DonneesWord = {
      dateTitre: 'MARDI 29 DECEMBRE 2026',
      equipage: [],
      b: [],
      c: ['1 : MARIE'],
      d: [],
      consignes: {},
      f: [],
      visa: 'AGENT 01',
    };
    expect(memeContenu(d, { ...d, visa: 'AGENT 02' })).toBe(true);
    expect(memeContenu(d, { ...d, c: ['1 : JEANNE'] })).toBe(false);
  });
});

describe('l’onglet ne signe pas une feuille dépassée', () => {
  const annexe = lire('src/pages/bulletin-annexe.ts');
  it.each(['signe_', 'previent'])('%s relit AVANT d’enregistrer', (f) => {
    const corps = annexe.slice(annexe.indexOf(`async function ${f}(`));
    const relit = corps.indexOf('ctx.verifieAJour()');
    expect(relit).toBeGreaterThan(0);
    expect(relit).toBeLessThan(corps.indexOf('ctx.enregistrer()'));
  });
});
