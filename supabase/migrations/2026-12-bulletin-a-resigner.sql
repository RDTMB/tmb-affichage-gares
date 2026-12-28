-- =============================================================================
-- BULLETIN JOURNALIER — une journée modifiée retire la signature
-- (demande de l'exploitant du 28/12/2026)
--
-- À EXÉCUTER sur la base de TEST d'abord, puis en production. Rejouable et
-- transactionnel. PRÉREQUIS : 2026-12-bulletin-journal.sql.
--
-- Le bloc entre les deux marqueurs « BULLETIN À RE-SIGNER » est recopié TEL
-- QUEL dans supabase/schema.sql (src/data/bulletin-a-resigner.test.ts compare).
--
-- Ne retire AUCUNE signature existante : seuls les changements à venir comptent.
-- =============================================================================

begin;

-- >>> BULLETIN À RE-SIGNER -------------------------------------------------------
-- LA JOURNÉE CHANGE, LA SIGNATURE TOMBE (demande de l'exploitant du
-- 28/12/2026). Le bulletin imprime aussi ce qui n'est pas saisi dans l'onglet :
-- machines, trains, terminus, équipages. Constaté le 28/12 : bulletin signé à
-- 13h33, machines changées à 13h45 — la base le disait encore signé, et la
-- feuille montrait toujours les anciennes machines. Désormais, changer l'un
-- d'eux retire la signature, pour tout le monde, comme le fait déjà une saisie
-- dans l'onglet : nouvelle version, ligne « invalidation » au journal.
--
-- Rien ne bouge pour une journée COMMENCÉE : le bulletin signé y est verrouillé
-- (décision du 21/12/2026), et une rame changée le jour même ne l'atteint pas.
--
-- NE FONT PAS TOMBER la signature : un retard, son motif, un train marqué
-- complet (la vente continue la veille au soir), ni l'ouverture de la journée,
-- qui enregistre ce que la feuille montrait déjà. L'onglet signale les écarts
-- qui restent.
create or replace function private.bulletin_a_resigner(p_date date)
returns void language sql security definer set search_path = '' as $fn$
  update public.bulletins set signe_le = null
   where date = p_date and signe_le is not null
     and date > (now() at time zone 'Europe/Paris')::date;
$fn$;
revoke all on function private.bulletin_a_resigner(date) from public;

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
  elsif new.signe_le is null and pg_trigger_depth() > 1 then
    -- La JOURNÉE du bulletin a changé (`bulletin_a_resigner`) : le visa tombe
    -- comme si le bulletin avait été modifié, quel que soit le rôle de
    -- l'agent. Un compte ne peut pas forger ce cas : son écriture directe
    -- arrive toujours à la profondeur 1.
    new.version := least(old.version + 1, 999);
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

-- Trains : ce que le bulletin en imprime (B, C, D et F).
create or replace function private.bulletin_suit_circulations()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  if tg_op = 'UPDATE' then
    if new.rame is distinct from old.rame
       or new.terminus is distinct from old.terminus
       or (new.statut = 'supprime') is distinct from (old.statut = 'supprime')
       or new.facultatif is distinct from old.facultatif
       or new.facultatif_actif is distinct from old.facultatif_actif
       or new.sans_voyageurs is distinct from old.sans_voyageurs
       or new.express is distinct from old.express
       or new.nature is distinct from old.nature
       or new.passages is distinct from old.passages
       or new.libelle is distinct from old.libelle
       or new.commanditaire is distinct from old.commanditaire
       or new.acces is distinct from old.acces then
      perform private.bulletin_a_resigner(new.date);
    end if;
  elsif tg_op = 'INSERT' then
    -- Un train de grille naît avec la journée, telle que la feuille la montrait.
    if new.nature <> 'grille' then perform private.bulletin_a_resigner(new.date); end if;
  elsif old.nature <> 'grille' then
    perform private.bulletin_a_resigner(old.date);
  end if;
  return null;
end $fn$;
revoke all on function private.bulletin_suit_circulations() from public;
drop trigger if exists trg_circulations_bulletin on public.circulations;
create trigger trg_circulations_bulletin
  after insert or update or delete on public.circulations
  for each row execute function private.bulletin_suit_circulations();

-- Journée : machines du jour, grille, terminus et section exploitée.
create or replace function private.bulletin_suit_jours()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  perform private.bulletin_a_resigner(old.date);
  return null;
end $fn$;
revoke all on function private.bulletin_suit_jours() from public;
drop trigger if exists trg_jours_bulletin on public.jours;
create trigger trg_jours_bulletin
  after update on public.jours
  for each row when (
    new.machines is distinct from old.machines
    or new.grille_version is distinct from old.grille_version
    or new.terminus_bellevue_a_partir_du_train is distinct from old.terminus_bellevue_a_partir_du_train
    or new.terminus_bascule_gare is distinct from old.terminus_bascule_gare
    or new.gare_debut is distinct from old.gare_debut
    or new.gare_fin is distinct from old.gare_fin)
  execute function private.bulletin_suit_jours();
-- Journée remise à zéro : ses retouches (rames, terminus) disparaissent.
drop trigger if exists trg_jours_bulletin_efface on public.jours;
create trigger trg_jours_bulletin_efface
  after delete on public.jours
  for each row execute function private.bulletin_suit_jours();

-- Équipages : un import EFFACE puis réécrit chaque date, en deux requêtes. On
-- ne peut donc pas comparer ligne à ligne : la signature retient l'empreinte du
-- planning de sa date, et l'import la compare. Réimporter le même planning ne
-- retire rien. NULL = signé avant ce bloc : on ne sait pas, on ne retire pas.
alter table public.bulletins add column if not exists signe_planning text;

create or replace function private.planning_empreinte(p_date date)
returns text language sql stable security definer set search_path = '' as $fn$
  select md5(coalesce(string_agg(
           concat_ws('|', a.nom, a.section, a.code, a.formation::text), ';'
           order by a.rang, a.nom, a.code), ''))
    from public.planning_affectations a where a.date = p_date
$fn$;
revoke all on function private.planning_empreinte(date) from public;

-- S'exécute APRÈS `trg_bulletin_visa` (ordre alphabétique) : la signature est
-- déjà jugée, posée ou retirée.
create or replace function private.bulletin_visa_planning()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  if new.signe_le is null then
    new.signe_planning := null;
  elsif tg_op = 'INSERT' or new.signe_le is distinct from old.signe_le then
    new.signe_planning := private.planning_empreinte(new.date);
  else
    new.signe_planning := old.signe_planning;
  end if;
  return new;
end $fn$;
revoke all on function private.bulletin_visa_planning() from public;
drop trigger if exists trg_bulletin_visa_planning on public.bulletins;
create trigger trg_bulletin_visa_planning
  before insert or update on public.bulletins
  for each row execute function private.bulletin_visa_planning();

create or replace function private.bulletin_suit_planning()
returns trigger language plpgsql security definer set search_path = '' as $fn$
declare
  v_date date;
begin
  for v_date in
    select b.date from public.bulletins b
     where b.signe_le is not null and b.signe_planning is not null
       and b.date in (select l.date from lignes l)
       and b.signe_planning <> private.planning_empreinte(b.date)
  loop
    perform private.bulletin_a_resigner(v_date);
  end loop;
  return null;
end $fn$;
revoke all on function private.bulletin_suit_planning() from public;
drop trigger if exists trg_planning_bulletin on public.planning_affectations;
create trigger trg_planning_bulletin
  after insert on public.planning_affectations
  referencing new table as lignes
  for each statement execute function private.bulletin_suit_planning();
-- <<< BULLETIN À RE-SIGNER -------------------------------------------------------

notify pgrst, 'reload schema';

commit;

-- -----------------------------------------------------------------------------
-- VÉRIFICATION APRÈS — lecture seule. CINQ lignes attendues, toutes à « O ».
-- -----------------------------------------------------------------------------
select tgname, tgenabled from pg_trigger
 where tgname in ('trg_circulations_bulletin', 'trg_jours_bulletin', 'trg_jours_bulletin_efface',
                  'trg_bulletin_visa_planning', 'trg_planning_bulletin')
 order by tgname;
