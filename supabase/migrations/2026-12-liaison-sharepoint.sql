-- =============================================================================
-- BULLETIN JOURNALIER — liaison avec le SharePoint (demande de l'exploitant du
-- 24/12/2026) : dépôt des bulletins verrouillés, contrôle du planning
--
-- À EXÉCUTER À LA MAIN, sur la base de TEST d'abord, puis en production AVANT
-- la fusion vers `main`. La PARTIE 1 est rejouable et n'active rien. La PARTIE 2
-- se joue seulement après l'ouverture de l'accès Microsoft et le déploiement de
-- la fonction `liaison-sharepoint` avec ses secrets.
--
-- Le bloc entre les deux marqueurs « LIAISON SHAREPOINT » est recopié TEL QUEL
-- dans supabase/schema.sql (src/data/securite.test.ts compare les deux).
-- =============================================================================

-- PARTIE 1 ---------------------------------------------------------------------
begin;

-- >>> LIAISON SHAREPOINT ---------------------------------------------------------
-- Ce que la fonction `liaison-sharepoint` a fait et constaté (demande de
-- l'exploitant du 24/12/2026). ELLE SEULE écrit ici, avec la clé secrète ; les
-- comptes connectés lisent, `anon` ne lit rien (noms du personnel).
--
-- `liaison_sharepoint_etat` : UNE ligne. `depots_depuis` active le dépôt et
-- fixe le premier bulletin rangé ; null = aucun dépôt.
create table if not exists public.liaison_sharepoint_etat (
  id boolean primary key default true constraint liaison_sharepoint_etat_une_ligne check (id),
  depots_depuis date,
  derniere_execution timestamptz,
  dernier_resultat text
);
insert into public.liaison_sharepoint_etat (id) values (true) on conflict (id) do nothing;

-- Un bulletin verrouillé, une ligne. « echec » est retenté au passage suivant.
create table if not exists public.bulletins_depots (
  date date primary key,
  version smallint not null,
  statut text not null check (statut in ('depose','deja_present','echec')),
  fichier text,
  message text,
  le timestamptz not null default now()
);

-- Dates où le planning du SharePoint ne donne pas le même équipage. SIGNALÉ,
-- jamais appliqué (décision de l'exploitant) : `affectations` est ce que
-- l'agent écrira dans `planning_affectations` S'IL accepte, avec ses droits.
create table if not exists public.planning_ecarts (
  date date primary key,
  affectations jsonb not null check (jsonb_typeof(affectations) = 'array'),
  fichier text not null,
  modifie_le timestamptz,
  constate_le timestamptz not null default now()
);

alter table public.liaison_sharepoint_etat enable row level security;
alter table public.bulletins_depots enable row level security;
alter table public.planning_ecarts enable row level security;
revoke all on public.liaison_sharepoint_etat from anon, authenticated;
revoke all on public.bulletins_depots from anon, authenticated;
revoke all on public.planning_ecarts from anon, authenticated;
grant select on public.liaison_sharepoint_etat to authenticated;
grant select on public.bulletins_depots to authenticated;
grant select on public.planning_ecarts to authenticated;

drop policy if exists "roles: liaison sharepoint lecture" on public.liaison_sharepoint_etat;
create policy "roles: liaison sharepoint lecture" on public.liaison_sharepoint_etat
  for select to authenticated
  using ((select private.a_un_des_roles(array['admin','supervision','caisse','technique','responsable'])));
drop policy if exists "roles: bulletins depots lecture" on public.bulletins_depots;
create policy "roles: bulletins depots lecture" on public.bulletins_depots
  for select to authenticated
  using ((select private.a_un_des_roles(array['admin','supervision','caisse','technique','responsable'])));
drop policy if exists "roles: planning ecarts lecture" on public.planning_ecarts;
create policy "roles: planning ecarts lecture" on public.planning_ecarts
  for select to authenticated
  using ((select private.a_un_des_roles(array['admin','supervision','caisse','technique','responsable'])));
-- <<< LIAISON SHAREPOINT ---------------------------------------------------------

-- Déclencheur de la tâche planifiée. Il LÈVE si le coffre est incomplet : la
-- tâche apparaît alors en échec, au lieu de ne rien faire en silence.
create or replace function private.declenche_liaison_sharepoint()
returns bigint language plpgsql security definer set search_path = '' as $fn$
declare
  v_url text;
  v_cle text;
  v_requete bigint;
begin
  select decrypted_secret into v_url
    from vault.decrypted_secrets where name = 'url_liaison_sharepoint';
  select decrypted_secret into v_cle
    from vault.decrypted_secrets where name = 'cle_liaison';
  if v_url is null or v_cle is null then
    raise exception 'Liaison SharePoint : secret absent du coffre (url_liaison_sharepoint / cle_liaison).'
      using errcode = 'invalid_parameter_value';
  end if;
  select net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cle-liaison', v_cle),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  ) into v_requete;
  return v_requete;
end $fn$;
revoke all on function private.declenche_liaison_sharepoint() from public;

commit;

-- PARTIE 2 — ACTIVATION, ligne par ligne -----------------------------------------
-- a) Coffre (le second = le secret CLE_LIAISON de la fonction) :
-- select vault.create_secret('https://VOTRE-REF.supabase.co/functions/v1/liaison-sharepoint', 'url_liaison_sharepoint');
-- select vault.create_secret('LE-SECRET', 'cle_liaison');
--
-- b) Un passage à la main. Le planning est relu, aucun bulletin n'est déposé :
-- select private.declenche_liaison_sharepoint();
-- select * from public.liaison_sharepoint_etat;
--
-- c) Premier bulletin à ranger, puis un nouveau passage :
-- update public.liaison_sharepoint_etat set depots_depuis = 'AAAA-MM-JJ';
--
-- d) La tâche, toutes les quinze minutes (un bulletin verrouillé à minuit est
--    rangé au passage suivant ; un échec est retenté) :
-- select cron.schedule('liaison-sharepoint', '*/15 * * * *',
--   $cron$select private.declenche_liaison_sharepoint()$cron$);
--
-- ARRÊT : select cron.unschedule('liaison-sharepoint');
