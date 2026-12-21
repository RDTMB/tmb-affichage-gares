-- =============================================================================
-- BULLETIN JOURNALIER — journal des visas, « responsable prévenu », verrou dès
-- minuit (décisions de l'exploitant du 21/12/2026)
--
-- À EXÉCUTER À LA MAIN, dans l'éditeur SQL Supabase, sur la base de TEST
-- d'abord, puis en production AVANT la fusion vers `main`. Rejouable.
-- Transactionnel : une erreur en plein milieu n'installe rien.
-- PRÉREQUIS : 2026-12-bulletin-signature.sql.
--
-- Le bloc entre les deux marqueurs « JOURNAL DES VISAS » est recopié TEL QUEL
-- dans supabase/schema.sql (src/data/securite.test.ts compare les deux).
--
-- CE QUE FAIT CE SCRIPT.
--  1. Crée `bulletins_journal` : une ligne par geste sur le visa (signature,
--     retrait, invalidation, responsable prévenu), gardée à vie, chaînée par
--     empreintes SHA-256, ni modifiable ni supprimable.
--  2. Ajoute le déclencheur qui l'alimente depuis le visa, et la fonction
--     `public.bulletin_prevenu()` qu'appelle `prevenir-responsable`.
--  3. Avance le verrou définitif d'un bulletin signé à MINUIT le jour même.
--
-- APRÈS : déployer la fonction `prevenir-responsable` (vérification du jeton
-- active). Elle lit BREVO_API_KEY et BREVO_EXPEDITEUR, déjà posés.
--
-- Les bulletins DÉJÀ signés avant ce script n'ont pas de ligne au journal :
-- leur signature reste dans `bulletins`. Le journal commence ici.
-- =============================================================================

begin;

-- >>> JOURNAL DES VISAS ----------------------------------------------------------
-- JOURNAL DES VISAS (décision de l'exploitant du 21/12/2026). Chaque geste sur
-- la signature d'un bulletin y laisse une ligne, GARDÉE À VIE, même quand le
-- bulletin change ensuite : on peut toujours montrer « la version 1, signée à
-- 7h02 par X, disait exactement ceci ».
--
--   signature    : un responsable a signé ; `contenu` = la feuille signée.
--   retrait      : le responsable a retiré sa signature, sans rien changer.
--   invalidation : le bulletin signé a été modifié, la signature est tombée.
--   prevenu      : un responsable a été prévenu par courriel que le bulletin
--                  est prêt à signer (`contenu` = les destinataires).
--
-- `empreinte_contenu` = SHA-256 du contenu signé (texte JSON de la base).
-- `empreinte` = SHA-256 de la ligne ENTIÈRE et de l'empreinte de la ligne
-- précédente : les lignes forment une chaîne. Retoucher ou retirer une ligne
-- passée casse toutes les empreintes suivantes, ce qui se VÉRIFIE
-- (`private.bulletins_journal_verifier()`).
--
-- PERSONNE n'écrit dans cette table directement : ni le navigateur (aucun
-- droit), ni un déclencheur oublié. Les lignes naissent du déclencheur du
-- visa et de `public.bulletin_prevenu()`. Modifier ou supprimer une ligne est
-- refusé par déclencheur, y compris à un compte de service.
create table if not exists public.bulletins_journal (
  id bigint generated always as identity primary key,
  date date not null,
  version smallint not null,
  evenement text not null
    check (evenement in ('signature','retrait','invalidation','prevenu')),
  le timestamptz not null default now(),
  par text,
  nom text,
  contenu jsonb,
  empreinte_contenu text,
  precedente text,
  empreinte text not null
);
create index if not exists bulletins_journal_date on public.bulletins_journal (date, id);

alter table public.bulletins_journal enable row level security;
revoke all on public.bulletins_journal from anon, authenticated;
grant select on public.bulletins_journal to authenticated;
drop policy if exists "bulletins_journal: lecture" on public.bulletins_journal;
create policy "bulletins_journal: lecture" on public.bulletins_journal
  for select to authenticated
  using ((select private.a_un_des_roles(
    array['technique','admin','supervision','responsable','caisse'])));

-- Empreinte d'une ligne : tout ce qu'elle dit, et l'empreinte précédente.
create or replace function private.bulletins_journal_empreinte(
  p_precedente text, p_date date, p_version smallint, p_evenement text,
  p_le timestamptz, p_par text, p_nom text, p_contenu jsonb)
returns text language sql immutable set search_path = '' as $fn$
  select encode(sha256(convert_to(concat_ws('|',
    coalesce(p_precedente, ''), p_date::text, p_version::text, p_evenement,
    to_char(p_le at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    coalesce(p_par, ''), coalesce(p_nom, ''), coalesce(p_contenu::text, '')), 'UTF8')), 'hex')
$fn$;
revoke all on function private.bulletins_journal_empreinte(text, date, smallint, text, timestamptz, text, text, jsonb) from public;

-- Seule porte d'entrée du journal. Le verrou consultatif sérialise les
-- écritures : deux signatures simultanées ne peuvent pas citer la même
-- empreinte précédente.
create or replace function private.bulletins_journal_ecrire(
  p_date date, p_version smallint, p_evenement text, p_par text, p_nom text, p_contenu jsonb)
returns void language plpgsql security definer set search_path = '' as $fn$
declare
  v_precedente text;
  v_le timestamptz := now();
begin
  perform pg_advisory_xact_lock(hashtext('bulletins_journal'));
  select j.empreinte into v_precedente
    from public.bulletins_journal j order by j.id desc limit 1;
  insert into public.bulletins_journal
    (date, version, evenement, le, par, nom, contenu, empreinte_contenu, precedente, empreinte)
  values (
    p_date, p_version, p_evenement, v_le, p_par, p_nom, p_contenu,
    case when p_contenu is null then null
      else encode(sha256(convert_to(p_contenu::text, 'UTF8')), 'hex') end,
    v_precedente,
    private.bulletins_journal_empreinte(
      v_precedente, p_date, p_version, p_evenement, v_le, p_par, p_nom, p_contenu));
end $fn$;
revoke all on function private.bulletins_journal_ecrire(date, smallint, text, text, text, jsonb) from public;

-- Le journal ne se réécrit pas : ni modification, ni suppression, ni vidage.
create or replace function private.bulletins_journal_immuable()
returns trigger language plpgsql set search_path = '' as $fn$
begin
  raise exception 'Le journal des visas ne se modifie pas et ne se supprime pas.'
    using errcode = '42501';
end $fn$;
revoke all on function private.bulletins_journal_immuable() from public;
drop trigger if exists trg_bulletins_journal_immuable on public.bulletins_journal;
create trigger trg_bulletins_journal_immuable
  before update or delete on public.bulletins_journal
  for each row execute function private.bulletins_journal_immuable();
drop trigger if exists trg_bulletins_journal_sans_vidage on public.bulletins_journal;
create trigger trg_bulletins_journal_sans_vidage
  before truncate on public.bulletins_journal
  for each statement execute function private.bulletins_journal_immuable();

-- Ce que le visa vient de faire, relu APRÈS le déclencheur `bulletin_visa`
-- (qui a posé qui, quand, quelle version) : c'est donc la vérité de la base.
create or replace function private.bulletin_visa_journal()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  if new.signe_le is not null
     and (tg_op = 'INSERT' or old.signe_le is distinct from new.signe_le) then
    perform private.bulletins_journal_ecrire(
      new.date, new.version, 'signature', new.signe_par, new.signe_nom, new.signe_contenu);
  elsif tg_op = 'UPDATE' and old.signe_le is not null and new.signe_le is null then
    perform private.bulletins_journal_ecrire(
      new.date, old.version,
      case when new.version <> old.version then 'invalidation' else 'retrait' end,
      private.email_appelant(),
      (select p.nom from public.profils p where p.user_id = (select auth.uid())),
      null);
  end if;
  return null;
end $fn$;
revoke all on function private.bulletin_visa_journal() from public;
drop trigger if exists trg_bulletin_visa_journal on public.bulletins;
create trigger trg_bulletin_visa_journal
  after insert or update on public.bulletins
  for each row execute function private.bulletin_visa_journal();

-- « Le responsable a été prévenu » : appelé par la fonction `prevenir-
-- responsable` APRÈS l'envoi du courriel, avec le jeton de l'agent. Réservé à
-- qui peut écrire le bulletin, sur un bulletin enregistré.
create or replace function public.bulletin_prevenu(p_date date, p_destinataires text[])
returns void language plpgsql security definer set search_path = '' as $fn$
declare
  v_version smallint;
begin
  if not private.a_un_des_roles(array['admin','supervision','responsable']) then
    raise exception 'Prévenir un responsable : droit d''écriture du bulletin requis.'
      using errcode = '42501';
  end if;
  select b.version into v_version from public.bulletins b where b.date = p_date;
  if v_version is null then
    raise exception 'Aucun bulletin enregistré à cette date.' using errcode = '22023';
  end if;
  if coalesce(array_length(p_destinataires, 1), 0) = 0
     or array_length(p_destinataires, 1) > 20 then
    raise exception 'Destinataires invalides.' using errcode = '22023';
  end if;
  perform private.bulletins_journal_ecrire(
    p_date, v_version, 'prevenu', private.email_appelant(),
    (select p.nom from public.profils p where p.user_id = (select auth.uid())),
    jsonb_build_object('destinataires', to_jsonb(p_destinataires)));
end $fn$;
revoke all on function public.bulletin_prevenu(date, text[]) from public;
revoke all on function public.bulletin_prevenu(date, text[]) from anon;
grant execute on function public.bulletin_prevenu(date, text[]) to authenticated;
-- Propriétaire NOMMÉ, comme `definir_acces` (même raison : `service_role` n'a
-- pas CREATE sur `public`). C'est la seconde dérogation à « aucune fonction
-- SECURITY DEFINER dans public » : PostgREST doit l'atteindre, elle vérifie
-- elle-même le rôle, et elle n'écrit que dans le journal.
alter function public.bulletin_prevenu(date, text[]) owner to postgres;

-- Vérification de la chaîne : ZÉRO ligne = journal intact. Sinon, les lignes
-- dont l'empreinte ne correspond plus à leur contenu ou à leur précédente.
create or replace function private.bulletins_journal_verifier()
returns table (id bigint, defaut text) language sql stable security definer
set search_path = '' as $fn$
  with j as (
    select l.*, lag(l.empreinte) over (order by l.id) as attendue
      from public.bulletins_journal l
  )
  select j.id,
         case when j.precedente is distinct from j.attendue then 'chaîne rompue'
              else 'empreinte fausse' end
    from j
   where j.precedente is distinct from j.attendue
      or j.empreinte <> private.bulletins_journal_empreinte(
           j.precedente, j.date, j.version, j.evenement, j.le, j.par, j.nom, j.contenu)
      or j.empreinte_contenu is distinct from
           case when j.contenu is null then null
             else encode(sha256(convert_to(j.contenu::text, 'UTF8')), 'hex') end
   order by j.id
$fn$;
revoke all on function private.bulletins_journal_verifier() from public;

-- VERROU À MINUIT (décision de l'exploitant du 21/12/2026) : « le bulletin de
-- la journée est encore modifiable alors que la journée a commencé ». Le
-- verrou définitif d'un bulletin SIGNÉ tombe désormais dès minuit le jour
-- même (`<=`), et non plus le lendemain (`<`). Un bulletin NON signé peut
-- toujours être complété et signé : l'heure de signature fait foi. Seule la
-- condition du verrou et son message changent ; le reste est la fonction du
-- bloc BULLETIN SIGNATURE, recopiée.
create or replace function private.bulletin_visa()
returns trigger language plpgsql security definer set search_path = '' as $fn$
declare
  v_contenu_change boolean;
begin
  if tg_op = 'INSERT' then
    new.version := 1;
    new.signe_le := null;
    new.signe_par := null;
    new.signe_nom := null;
    new.signature_image := null;
    new.signe_contenu := null;
    return new;
  end if;

  new.version := old.version;
  v_contenu_change :=
       new.service is distinct from old.service
    or new.consignes is distinct from old.consignes
    or new.notes_trains is distinct from old.notes_trains
    or new.lignes_d is distinct from old.lignes_d
    or new.equipage is distinct from old.equipage
    or new.texte_b is distinct from old.texte_b;

  -- VERROU DÉFINITIF : un bulletin signé dont la journée a COMMENCÉ (minuit,
  -- heure de Paris) ne change plus, pour personne. C'est la trace qu'on doit retrouver telle quelle en
  -- cas d'accident. Seul l'export (téléchargement du Word) reste possible.
  if old.signe_le is not null and old.date <= (now() at time zone 'Europe/Paris')::date then
    if v_contenu_change or new.signe_le is distinct from old.signe_le then
      raise exception 'Bulletin signé d''une journée commencée : il est définitivement verrouillé.'
        using errcode = '42501';
    end if;
    new.signe_par := old.signe_par;
    new.signe_nom := old.signe_nom;
    new.signature_image := old.signature_image;
    new.signe_contenu := old.signe_contenu;
    return new;
  end if;

  if new.signe_le is not null and new.signe_le is distinct from old.signe_le then
    if not private.a_le_role('responsable') then
      raise exception 'Seul un responsable d''exploitation peut signer le bulletin.'
        using errcode = '42501';
    end if;
    if v_contenu_change then
      raise exception 'Enregistrez le bulletin avant de le signer.' using errcode = '22023';
    end if;
    if new.signe_contenu is null then
      raise exception 'Le contenu signé est absent.' using errcode = '22023';
    end if;
    -- Re-signer un bulletin déjà signé dont la feuille a changé (machines,
    -- trains, planning) : c'est une nouvelle version.
    if old.signe_le is not null and new.signe_contenu is distinct from old.signe_contenu then
      new.version := least(old.version + 1, 999);
    end if;
    new.signe_le := now();
    new.signe_par := private.email_appelant();
    new.signe_nom := (select p.nom from public.profils p where p.user_id = (select auth.uid()));
    new.signature_image :=
      (select s.image from public.signatures s where s.user_id = (select auth.uid()));
    return new;
  end if;

  if old.signe_le is null then
    new.signe_le := null;
    new.signe_par := null;
    new.signe_nom := null;
    new.signature_image := null;
    new.signe_contenu := null;
    return new;
  end if;

  if v_contenu_change then
    new.version := least(old.version + 1, 999);
    new.signe_le := null;
    new.signe_par := null;
    new.signe_nom := null;
    new.signature_image := null;
    new.signe_contenu := null;
  elsif new.signe_le is null then
    if not private.a_le_role('responsable') then
      raise exception 'Seul un responsable d''exploitation peut retirer une signature.'
        using errcode = '42501';
    end if;
    new.signe_par := null;
    new.signe_nom := null;
    new.signature_image := null;
    new.signe_contenu := null;
  else
    new.signe_le := old.signe_le;
    new.signe_par := old.signe_par;
    new.signe_nom := old.signe_nom;
    new.signature_image := old.signature_image;
    new.signe_contenu := old.signe_contenu;
  end if;
  return new;
end $fn$;
revoke all on function private.bulletin_visa() from public;
-- <<< JOURNAL DES VISAS ----------------------------------------------------------

commit;

-- -----------------------------------------------------------------------------
-- VÉRIFICATION APRÈS — lecture seule.
-- 1. La table et ses déclencheurs. TROIS lignes.
-- -----------------------------------------------------------------------------
select tgname from pg_trigger
 where tgname in ('trg_bulletins_journal_immuable','trg_bulletins_journal_sans_vidage',
                  'trg_bulletin_visa_journal')
 order by 1;

-- 2. AUCUN droit pour anon, AUCUNE écriture pour authenticated. ZÉRO ligne.
select grantee, privilege_type from information_schema.role_table_grants
 where table_name = 'bulletins_journal'
   and (grantee = 'anon' or privilege_type in ('INSERT','UPDATE','DELETE','TRUNCATE'))
   and grantee in ('anon','authenticated');

-- 3. La chaîne est intacte. ZÉRO ligne.
select * from private.bulletins_journal_verifier();
