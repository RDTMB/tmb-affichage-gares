-- =============================================================================
-- BULLETIN JOURNALIER — signature en ligne, rôle « responsable », lecture pour
-- tous les comptes connectés (décisions de l'exploitant du 18/12/2026)
--
-- À EXÉCUTER À LA MAIN, dans l'éditeur SQL Supabase, sur la base de TEST
-- d'abord, puis en production APRÈS fusion vers `main`. Rejouable.
-- Transactionnel : une erreur en plein milieu n'installe rien.
-- PRÉREQUIS : 2026-12-bulletin-journalier.sql (tables `bulletins`,
-- `planning_affectations`, `roulements`).
--
-- Le bloc entre les deux marqueurs « BULLETIN SIGNATURE » est recopié TEL QUEL
-- dans supabase/schema.sql (src/data/securite.test.ts compare les deux).
--
-- CE QUE FAIT CE SCRIPT.
--  1. Crée le rôle `responsable` (responsable d'exploitation), attribuable par
--     l'admin, et lui ouvre l'onglet Bulletin.
--  2. Ouvre la LECTURE du bulletin à tous les comptes connectés (ajoute
--     technique et responsable aux lecteurs). `anon` ne lit toujours rien.
--  3. Donne au responsable les mêmes écritures que la supervision.
--  4. Ajoute le visa : version, signature horodatée, nom, image, contenu signé.
--     Seul un responsable signe ; modifier un bulletin signé retire la
--     signature et fait monter la version.
--  5. Crée `signatures` : l'image de signature de chaque responsable, liée à
--     son compte, lisible et modifiable par lui seul.
-- =============================================================================

begin;

-- >>> BULLETIN SIGNATURE -------------------------------------------------------
-- Rôle « responsable » (responsable d'exploitation) : il lit, modifie et SIGNE
-- le bulletin journalier. Attribué par l'admin, comme supervision et caisse.
insert into public.roles (code, libelle, protege, attribuable_par, ordre) values
  ('responsable', 'Responsable d''exploitation', false, array['admin'], 35)
on conflict (code) do nothing;

-- Onglet Bulletin : visible du responsable, et du technique qui le LIT
-- désormais (« consultable par tout le monde », décision du 18/12/2026).
-- `do nothing` : rejouer ne rend pas un onglet masqué depuis.
insert into public.onglets_par_role (role, onglet) values
  ('responsable', 'bulletin'),
  ('technique', 'bulletin')
on conflict (role, onglet) do nothing;

-- LECTURE POUR TOUS LES COMPTES CONNECTÉS. Les politiques du 13/12/2026
-- (admin, supervision, caisse) restent telles quelles ; celles-ci s'y
-- AJOUTENT (les politiques RLS se cumulent). `anon` ne lit toujours rien :
-- les écrans de gare ne voient aucun nom du personnel.
drop policy if exists "roles: planning lecture tous" on public.planning_affectations;
create policy "roles: planning lecture tous" on public.planning_affectations
  for select to authenticated
  using ((select private.a_un_des_roles(array['technique','responsable'])));
drop policy if exists "roles: bulletins lecture tous" on public.bulletins;
create policy "roles: bulletins lecture tous" on public.bulletins
  for select to authenticated
  using ((select private.a_un_des_roles(array['technique','responsable'])));
drop policy if exists "roles: roulements lecture tous" on public.roulements;
create policy "roles: roulements lecture tous" on public.roulements
  for select to authenticated
  using ((select private.a_un_des_roles(array['technique','responsable'])));

-- ÉCRITURE du responsable : les mêmes gestes que la supervision.
drop policy if exists "roles: planning ecriture responsable" on public.planning_affectations;
create policy "roles: planning ecriture responsable" on public.planning_affectations
  for insert to authenticated
  with check ((select private.a_le_role('responsable')));
drop policy if exists "roles: planning retrait responsable" on public.planning_affectations;
create policy "roles: planning retrait responsable" on public.planning_affectations
  for delete to authenticated
  using ((select private.a_le_role('responsable')));
drop policy if exists "roles: bulletins ecriture responsable" on public.bulletins;
create policy "roles: bulletins ecriture responsable" on public.bulletins
  for insert to authenticated
  with check ((select private.a_le_role('responsable')));
drop policy if exists "roles: bulletins modification responsable" on public.bulletins;
create policy "roles: bulletins modification responsable" on public.bulletins
  for update to authenticated
  using ((select private.a_le_role('responsable')))
  with check ((select private.a_le_role('responsable')));
drop policy if exists "roles: roulements reglage responsable" on public.roulements;
create policy "roles: roulements reglage responsable" on public.roulements
  for update to authenticated
  using ((select private.a_le_role('responsable')))
  with check ((select private.a_le_role('responsable')));

-- SIGNATURE DU COMPTE : l'image que le responsable a dessinée ou importée,
-- une fois, et qui se pose sur chaque bulletin qu'il signe. PNG en « data: »
-- (la CSP admet `img-src data:`), bornée en taille. Chacun ne voit et n'écrit
-- QUE la sienne ; seul un responsable en enregistre une.
create table if not exists public.signatures (
  user_id uuid primary key references auth.users(id) on delete cascade,
  image text not null
    check (image like 'data:image/png;base64,%' and length(image) <= 300000),
  maj_le timestamptz not null default now()
);
alter table public.signatures enable row level security;
revoke all on public.signatures from anon, authenticated;
grant select, delete on public.signatures to authenticated;
grant insert (user_id, image) on public.signatures to authenticated;
grant update (user_id, image) on public.signatures to authenticated;
drop policy if exists "signatures: la sienne lecture" on public.signatures;
create policy "signatures: la sienne lecture" on public.signatures
  for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists "signatures: la sienne ecriture" on public.signatures;
create policy "signatures: la sienne ecriture" on public.signatures
  for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.a_le_role('responsable')));
drop policy if exists "signatures: la sienne modification" on public.signatures;
create policy "signatures: la sienne modification" on public.signatures
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and (select private.a_le_role('responsable')));
drop policy if exists "signatures: la sienne retrait" on public.signatures;
create policy "signatures: la sienne retrait" on public.signatures
  for delete to authenticated
  using (user_id = (select auth.uid()));

create or replace function private.signature_datee()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  new.maj_le := now();
  return new;
end $fn$;
revoke all on function private.signature_datee() from public;

drop trigger if exists trg_signature_datee on public.signatures;
create trigger trg_signature_datee
  before insert or update on public.signatures
  for each row execute function private.signature_datee();

-- VISA DU BULLETIN. Le client n'écrit que DEUX colonnes : `signe_le` (la
-- demande de signature) et `signe_contenu` (ce qui est signé : exactement ce
-- que la feuille imprime). Tout le reste — qui, quand, sous quel nom, avec
-- quelle image, quelle version — est posé par le déclencheur depuis le jeton.
alter table public.bulletins add column if not exists version smallint not null default 1;
alter table public.bulletins add column if not exists signe_le timestamptz;
alter table public.bulletins add column if not exists signe_par text;
alter table public.bulletins add column if not exists signe_nom text;
alter table public.bulletins add column if not exists signature_image text;
alter table public.bulletins add column if not exists signe_contenu jsonb;
alter table public.bulletins drop constraint if exists bulletins_version_forme;
alter table public.bulletins
  add constraint bulletins_version_forme check (version between 1 and 999);
alter table public.bulletins drop constraint if exists bulletins_signe_contenu_forme;
alter table public.bulletins
  add constraint bulletins_signe_contenu_forme
  check (signe_contenu is null or jsonb_typeof(signe_contenu) = 'object');

grant insert (signe_le, signe_contenu) on public.bulletins to authenticated;
grant update (signe_le, signe_contenu) on public.bulletins to authenticated;

-- Les règles du visa, tenues par la base :
--  1. SIGNER (`signe_le` posé) : réservé au rôle `responsable`, sur un
--     bulletin déjà enregistré tel quel (pas de contenu modifié dans le même
--     geste), avec le contenu signé joint.
--  2. MODIFIER le contenu d'un bulletin signé, par qui que ce soit : la
--     signature tombe et la version monte — la version suivante est à signer.
--     Re-signer une feuille qui a changé fait aussi monter la version.
--  3. RETIRER sa signature sans rien changer : responsable seulement, la
--     version ne bouge pas.
--  4. Un export Word ou un simple réenregistrement identique ne touchent ni
--     la signature ni la version.
--  5. Journée PASSÉE et bulletin signé : plus rien ne change, pour personne
--     (ni contenu, ni signature). Un bulletin passé resté NON signé peut
--     encore être complété et signé : l'heure de signature fait foi.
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

  -- VERROU DÉFINITIF : un bulletin signé dont la journée est PASSÉE ne change
  -- plus, pour personne. C'est la trace qu'on doit retrouver telle quelle en
  -- cas d'accident. Seul l'export (téléchargement du Word) reste possible.
  if old.signe_le is not null and old.date < (now() at time zone 'Europe/Paris')::date then
    if v_contenu_change or new.signe_le is distinct from old.signe_le then
      raise exception 'Bulletin signé d''une journée passée : il est définitivement verrouillé.'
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

drop trigger if exists trg_bulletin_visa on public.bulletins;
create trigger trg_bulletin_visa
  before insert or update on public.bulletins
  for each row execute function private.bulletin_visa();
-- <<< BULLETIN SIGNATURE -------------------------------------------------------

commit;

-- -----------------------------------------------------------------------------
-- VÉRIFICATION APRÈS — lecture seule.
-- 1. Le rôle. UNE ligne.
-- -----------------------------------------------------------------------------
select code, libelle, attribuable_par from public.roles where code = 'responsable';

-- 2. Les colonnes du visa. SIX lignes.
select column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'bulletins'
   and column_name in ('version','signe_le','signe_par','signe_nom','signature_image','signe_contenu')
 order by 1;

-- 3. AUCUN droit pour anon. ZÉRO ligne.
select table_name, privilege_type from information_schema.role_table_grants
 where grantee = 'anon' and table_name in ('bulletins','signatures');

-- 4. Les politiques ajoutées. DOUZE lignes.
select tablename, policyname from pg_policies
 where schemaname = 'public'
   and (policyname like '%lecture tous' or policyname like '%responsable' or policyname like 'signatures:%')
 order by 1, 2;
