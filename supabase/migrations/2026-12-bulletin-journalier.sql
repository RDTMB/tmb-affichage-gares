-- =============================================================================
-- BULLETIN JOURNALIER — planning d'exploitation, saisies du bulletin, table
-- des roulements, onglet « Bulletin journalier » (docs/01 §2.13)
--
-- À EXÉCUTER À LA MAIN, dans l'éditeur SQL Supabase, sur la base de TEST
-- d'abord, puis en production APRÈS fusion. Rejouable. Transactionnel : une
-- erreur en plein milieu n'installe rien.
--
-- Le bloc entre les deux marqueurs « BULLETIN JOURNALIER » est recopié TEL
-- QUEL dans supabase/schema.sql (src/data/securite.test.ts compare les deux).
-- La contrainte et le seed de `onglets_par_role` y sont, eux, modifiés en
-- place, comme pour l'onglet Places.
--
-- ⚠ L'éditeur SQL de Supabase n'affiche pas les `notice` : « Success. No rows
-- returned » ne prouve rien. Le bloc VÉRIFICATION en fin de script, lui,
-- prouve.
--
-- CE QUE FAIT CE SCRIPT.
--  1. Admet l'onglet « bulletin » dans `onglets_par_role` et l'accorde aux
--     trois rôles qui portent `bulletin` ou `bulletin.lire` (admin,
--     supervision, caisse) — PAS au technique.
--  2. Crée trois tables, TOUTES fermées à `anon` : elles portent des noms du
--     personnel (planning) ou le travail de l'exploitation. Les écrans de gare
--     ne doivent jamais pouvoir lire un nom.
--       planning_affectations  une ligne par (date, agent, code) ;
--       bulletins              UNIQUEMENT ce que l'humain a saisi ou forcé ;
--       roulements             table RÉGLABLE « roulement → train(s) » par
--                              service (hiver, petit service, grand service).
--  3. Écriture : admin et supervision (droit `bulletin`). Lecture : admin,
--     supervision, caisse (droit `bulletin.lire`). Technique seul : rien.
--     Miroir : src/core/roles.ts.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Onglet « bulletin » : la contrainte qui énumère les onglets admis.
--    Nom lu dans le catalogue, jamais deviné (même forme que
--    2026-09-onglet-affluence.sql).
-- -----------------------------------------------------------------------------
do $$
declare
  v_nom text;
begin
  for v_nom in
    select con.conname
      from pg_constraint con
      join pg_class c on c.oid = con.conrelid
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relname = 'onglets_par_role'
       and con.contype = 'c'
       and pg_get_constraintdef(con.oid) ilike '%onglet%'
  loop
    execute format('alter table public.onglets_par_role drop constraint %I', v_nom);
  end loop;
end $$;

alter table public.onglets_par_role
  add constraint onglets_par_role_onglet_check
  check (onglet in (
    'circulations','affluence','bulletin','horaires','bandeau','medias','ecrans',
    'parametres','utilisateurs','journal'));

-- `do nothing`, jamais `do update` : rejouer ne rend pas un onglet que
-- l'exploitant aurait masqué depuis.
insert into public.onglets_par_role (role, onglet) values
  ('admin', 'bulletin'),
  ('supervision', 'bulletin'),
  ('caisse', 'bulletin')
on conflict (role, onglet) do nothing;

-- >>> BULLETIN JOURNALIER ------------------------------------------------------
-- Planning d'exploitation : une ligne par (date, agent, code), importée
-- depuis le .xlsx d'hiver par l'onglet Bulletin journalier. Un import
-- REMPLACE les dates présentes dans le fichier, et seulement celles-là.
-- Pas de fonction RPC : la règle du dépôt n'admet aucune fonction dans le
-- schéma `public` hors liste (src/data/securite.test.ts). Le remplacement se
-- fait donc en trois temps côté fournisseur — relire, supprimer, insérer —
-- et RESTAURE ce qu'il a relu si l'insertion échoue (src/data/supabase.ts).
create table if not exists public.planning_affectations (
  date date not null,
  -- Nom TEL QU'ÉCRIT dans l'Excel : aucune table de prénoms.
  nom text not null check (length(btrim(nom)) between 1 and 120),
  section text not null
    check (section in ('conducteurs','chefs_de_bord','caisses','responsables')),
  code text not null check (length(btrim(code)) between 1 and 12),
  -- Code en italique dans l'Excel : agent en double (formation).
  formation boolean not null default false,
  -- Rang de la ligne dans l'onglet du mois : ordre des noms dans le bulletin.
  rang smallint not null default 0,
  source text check (source is null or length(source) <= 200),
  -- Posées par déclencheur depuis le jeton, jamais par le client.
  importe_le timestamptz not null default now(),
  importe_par text,
  primary key (date, nom, code)
);

-- Bulletins : UNIQUEMENT ce que l'humain a saisi ou forcé. Tout ce qui se
-- déduit de l'affichage (grille, section, rames, spéciaux, complets) ne
-- s'écrit PAS ici : il est recalculé à chaque ouverture et à chaque export,
-- si bien que le bulletin suit tout seul un train supprimé ou une rame
-- changée.
create table if not exists public.bulletins (
  date date primary key,
  -- Service du jour (rubrique D) ; null = pas encore choisi.
  service text check (service is null or service in ('hiver','petit-service','grand-service')),
  consignes jsonb not null default '{}'::jsonb check (jsonb_typeof(consignes) = 'object'),
  notes_trains jsonb not null default '{}'::jsonb check (jsonb_typeof(notes_trains) = 'object'),
  lignes_d jsonb not null default '{}'::jsonb check (jsonb_typeof(lignes_d) = 'object'),
  equipage jsonb not null default '{}'::jsonb check (jsonb_typeof(equipage) = 'object'),
  texte_b text check (texte_b is null or length(texte_b) <= 4000),
  redacteur text check (redacteur is null or length(redacteur) <= 10),
  -- Dernier export. `exporte_par` est posé par déclencheur depuis le jeton.
  exporte_le timestamptz,
  exporte_par text,
  -- Photographie de la journée publiée à l'export : « la journée a changé
  -- depuis le dernier export (T7 supprimé…) ».
  export_instantane jsonb
    check (export_instantane is null or jsonb_typeof(export_instantane) = 'array'),
  maj_le timestamptz not null default now(),
  maj_par text
);

-- Roulements : table RÉGLABLE « roulement → train(s) » par service. Les
-- libellés sont FIXES (posés ci-dessous) ; l'exploitation ne règle que la
-- liste ordonnée des trains : [{"numero":1,"sens":"montee"}, …].
create table if not exists public.roulements (
  service text not null check (service in ('hiver','petit-service','grand-service')),
  libelle text not null check (length(btrim(libelle)) between 1 and 30),
  ordre smallint not null default 0,
  trains jsonb not null default '[]'::jsonb check (jsonb_typeof(trains) = 'array'),
  maj_le timestamptz not null default now(),
  maj_par text,
  primary key (service, libelle)
);

alter table public.planning_affectations enable row level security;
alter table public.bulletins enable row level security;
alter table public.roulements enable row level security;

-- AUCUN droit pour `anon` : les écrans de gare ne lisent jamais un nom du
-- personnel. TRUNCATE n'est accordé à personne (RLS ne le filtre pas).
revoke all on public.planning_affectations from anon, authenticated;
revoke all on public.bulletins from anon, authenticated;
revoke all on public.roulements from anon, authenticated;
-- Pas d'UPDATE sur le planning : un import remplace (delete + insert).
grant select, delete on public.planning_affectations to authenticated;
grant insert (date, nom, section, code, formation, rang, source)
  on public.planning_affectations to authenticated;
-- Bulletins : `date` dans l'UPDATE, parce que le front fait un UPSERT (même
-- leçon que `affluence`, 10/09/2026). Les signatures ne sont accordées à
-- personne : le déclencheur les pose.
grant select on public.bulletins to authenticated;
grant insert (date, service, consignes, notes_trains, lignes_d, equipage, texte_b,
              redacteur, exporte_le, export_instantane)
  on public.bulletins to authenticated;
grant update (date, service, consignes, notes_trains, lignes_d, equipage, texte_b,
              redacteur, exporte_le, export_instantane)
  on public.bulletins to authenticated;
-- Roulements : les libellés sont fixes, seule la liste des trains se règle.
grant select on public.roulements to authenticated;
grant update (trains) on public.roulements to authenticated;

drop policy if exists "roles: planning lecture" on public.planning_affectations;
create policy "roles: planning lecture" on public.planning_affectations
  for select to authenticated
  using ((select private.a_un_des_roles(array['admin','supervision','caisse'])));
drop policy if exists "roles: planning ecriture" on public.planning_affectations;
create policy "roles: planning ecriture" on public.planning_affectations
  for insert to authenticated
  with check ((select private.a_un_des_roles(array['admin','supervision'])));
drop policy if exists "roles: planning retrait" on public.planning_affectations;
create policy "roles: planning retrait" on public.planning_affectations
  for delete to authenticated
  using ((select private.a_un_des_roles(array['admin','supervision'])));

drop policy if exists "roles: bulletins lecture" on public.bulletins;
create policy "roles: bulletins lecture" on public.bulletins
  for select to authenticated
  using ((select private.a_un_des_roles(array['admin','supervision','caisse'])));
drop policy if exists "roles: bulletins ecriture" on public.bulletins;
create policy "roles: bulletins ecriture" on public.bulletins
  for insert to authenticated
  with check ((select private.a_un_des_roles(array['admin','supervision'])));
drop policy if exists "roles: bulletins modification" on public.bulletins;
create policy "roles: bulletins modification" on public.bulletins
  for update to authenticated
  using ((select private.a_un_des_roles(array['admin','supervision'])))
  with check ((select private.a_un_des_roles(array['admin','supervision'])));

drop policy if exists "roles: roulements lecture" on public.roulements;
create policy "roles: roulements lecture" on public.roulements
  for select to authenticated
  using ((select private.a_un_des_roles(array['admin','supervision','caisse'])));
drop policy if exists "roles: roulements reglage" on public.roulements;
create policy "roles: roulements reglage" on public.roulements
  for update to authenticated
  using ((select private.a_un_des_roles(array['admin','supervision'])))
  with check ((select private.a_un_des_roles(array['admin','supervision'])));

-- Signatures, depuis le JETON de l'appelant (email_appelant), jamais du
-- client — une signature écrite par le navigateur se forgerait.
create or replace function private.planning_signe()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  new.importe_par := private.email_appelant();
  new.importe_le := now();
  return new;
end $fn$;
revoke all on function private.planning_signe() from public;

drop trigger if exists trg_planning_signe on public.planning_affectations;
create trigger trg_planning_signe
  before insert on public.planning_affectations
  for each row execute function private.planning_signe();

-- `exporte_par` suit `exporte_le` : il n'est réécrit que quand l'export
-- change, et vidé quand l'export l'est.
create or replace function private.bulletin_signe()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  new.maj_par := private.email_appelant();
  new.maj_le := now();
  if new.exporte_le is null then
    new.exporte_par := null;
  elsif tg_op = 'INSERT' or new.exporte_le is distinct from old.exporte_le then
    new.exporte_par := private.email_appelant();
  else
    new.exporte_par := old.exporte_par;
  end if;
  return new;
end $fn$;
revoke all on function private.bulletin_signe() from public;

drop trigger if exists trg_bulletin_signe on public.bulletins;
create trigger trg_bulletin_signe
  before insert or update on public.bulletins
  for each row execute function private.bulletin_signe();

create or replace function private.roulement_signe()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  new.maj_par := private.email_appelant();
  new.maj_le := now();
  return new;
end $fn$;
revoke all on function private.roulement_signe() from public;

drop trigger if exists trg_roulement_signe on public.roulements;
create trigger trg_roulement_signe
  before update on public.roulements
  for each row execute function private.roulement_signe();

-- VALEURS INITIALES des roulements (décision de l'exploitant du 13/12/2026),
-- miroir de ROULEMENTS_INITIAUX (src/core/bulletin.ts). HIVER : R1-CB1 → T1,
-- R2-CB2 → T3, R3-CB3 → T5, OL → T20 à la DESCENTE (le TRAIN 20 du samedi
-- est assuré par l'ouverture de ligne, départ Col de Voza). PETIT et GRAND
-- SERVICE : libellés seuls, AUCUN train — à remplir par l'exploitation.
-- `do nothing` : rejouer n'écrase jamais un réglage fait depuis.
insert into public.roulements (service, libelle, ordre, trains) values
  ('hiver', 'OL', 1, '[{"numero":20,"sens":"descente"}]'),
  ('hiver', 'R1-CB1', 2, '[{"numero":1,"sens":"montee"}]'),
  ('hiver', 'R2-CB2', 3, '[{"numero":3,"sens":"montee"}]'),
  ('hiver', 'R3-CB3', 4, '[{"numero":5,"sens":"montee"}]'),
  ('hiver', 'PM1/PM2', 5, '[]'),
  ('hiver', 'RV', 6, '[]'),
  ('petit-service', 'OL', 1, '[]'),
  ('petit-service', 'R1-CB1', 2, '[]'),
  ('petit-service', 'R2-CB2', 3, '[]'),
  ('petit-service', 'R3-CB3', 4, '[]'),
  ('petit-service', 'R4-CB4', 5, '[]'),
  ('petit-service', 'AT R5-CB5', 6, '[]'),
  ('petit-service', 'AT R6-CB6', 7, '[]'),
  ('petit-service', 'Voie', 8, '[]'),
  ('grand-service', 'OL', 1, '[]'),
  ('grand-service', 'R1-CB1', 2, '[]'),
  ('grand-service', 'R2-CB2', 3, '[]'),
  ('grand-service', 'R3-CB3', 4, '[]'),
  ('grand-service', 'R4-CB4', 5, '[]'),
  ('grand-service', 'AT R5-CB5', 6, '[]'),
  ('grand-service', 'AT R6-CB6', 7, '[]'),
  ('grand-service', 'Voie', 8, '[]')
on conflict (service, libelle) do nothing;
-- <<< BULLETIN JOURNALIER ------------------------------------------------------

commit;

-- -----------------------------------------------------------------------------
-- VÉRIFICATION APRÈS — lecture seule.
--
-- 1. Les trois tables, RLS active. TROIS lignes, rls = true.
-- -----------------------------------------------------------------------------
select c.relname as table_, c.relrowsecurity as rls
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname in ('planning_affectations','bulletins','roulements')
 order by 1;

-- -----------------------------------------------------------------------------
-- 2. AUCUN droit pour anon sur ces tables. ZÉRO ligne attendue.
-- -----------------------------------------------------------------------------
select table_name, privilege_type
  from information_schema.role_table_grants
 where grantee = 'anon'
   and table_name in ('planning_affectations','bulletins','roulements');

-- -----------------------------------------------------------------------------
-- 3. Qui voit l'onglet. TROIS lignes : admin, caisse, supervision.
-- -----------------------------------------------------------------------------
select role from public.onglets_par_role where onglet = 'bulletin' order by role;

-- -----------------------------------------------------------------------------
-- 4. Les roulements posés. 22 lignes (6 hiver, 8 petit service, 8 grand
--    service) ; seuls quatre libellés d'hiver portent un train.
-- -----------------------------------------------------------------------------
select service, count(*) as libelles,
       count(*) filter (where jsonb_array_length(trains) > 0) as avec_train
  from public.roulements group by service order by service;
