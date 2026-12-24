-- =============================================================================
-- Sessions : fermeture automatique au bout de sept jours (24/12/2026).
--
-- À passer dans l'éditeur SQL de Supabase, sur la base de TEST d'abord, puis
-- sur la production. Rejouable sans risque (create or replace, tâche
-- replanifiée sous le même nom).
--
-- CE SCRIPT NE FERME RIEN LUI-MÊME : il pose la fonction et la tâche de nuit.
-- La première fermeture a lieu au passage suivant de la tâche (02h40 UTC).
-- CE MATIN-LÀ, tous les agents dont la session a plus de sept jours devront
-- retaper leur mot de passe : les prévenir la veille.
--
-- À LIRE AVANT, pour savoir combien de sessions partiront (lecture seule) :
--   select count(*) as sessions, count(distinct user_id) as comptes
--   from auth.sessions where created_at < now() - interval '7 days';
--
-- Le bloc est recopié TEL QUEL dans supabase/schema.sql
-- (src/data/securite.test.ts le vérifie). La planification, elle, ne vit que
-- dans cette migration, comme celle du guetteur d'écrans.
-- =============================================================================
begin;

-- >>> FERMETURE DES SESSIONS -----------------------------------------------------
-- Une session ouverte ne vit pas plus de N jours : au-delà, elle est fermée et
-- l'agent retape son mot de passe.
--
-- POURQUOI UNE TÂCHE ET NON UN RÉGLAGE : la durée de session se règle dans
-- Supabase à partir de l'offre Pro. Ici, c'est la base qui s'en charge, et
-- c'est donc une limite imposée par le SERVEUR : supprimer la ligne de
-- `auth.sessions` est ce que fait une déconnexion, et le serveur refuse
-- ensuite de renouveler le jeton.
--
-- CE QUE CELA NE FAIT PAS :
--   • le jeton d'accès déjà délivré reste valable jusqu'à son échéance (une
--     heure par défaut) — la fermeture n'est pas instantanée ;
--   • la tâche passe une fois par nuit : une session vit donc N jours, plus
--     au maximum une journée ;
--   • elle ne protège pas d'un mot de passe connu d'un tiers.
--
-- Pas de `security definer` : la fonction n'agit qu'avec les droits de qui
-- l'appelle, et seule la tâche planifiée (compte `postgres`) l'appelle.
-- Elle LÈVE sur une durée absurde plutôt que de fermer tout le monde.
--
-- Le journal d'exploitation reçoit une ligne par compte concerné : un agent
-- qui demande « pourquoi ai-je dû me reconnecter ? » y trouve la réponse.
create or replace function private.ferme_sessions_anciennes(jours integer)
returns integer language plpgsql set search_path = '' as $fn$
declare
  v_fermees integer := 0;
  ligne record;
begin
  if jours is null or jours < 1 or jours > 90 then
    raise exception 'Durée de session refusée : entre 1 et 90 jours.'
      using errcode = 'invalid_parameter_value';
  end if;

  for ligne in
    with fermees as (
      delete from auth.sessions s
      where s.created_at < now() - make_interval(days => jours)
      returning s.user_id, s.created_at
    )
    select coalesce(p.email, f.user_id::text) as compte,
           count(*)::integer as nb,
           min(f.created_at) as plus_ancienne
    from fermees f
    left join public.profils p on p.user_id = f.user_id
    group by 1
  loop
    insert into public.journal_exploitation (qui, table_cible, cle, champ, avant, apres)
    values (
      'tâche de nuit',
      'sessions',
      ligne.compte,
      'fermeture automatique',
      ligne.nb || ' session(s), la plus ancienne ouverte le '
        || to_char(ligne.plus_ancienne at time zone 'Europe/Paris', 'DD/MM/YYYY'),
      'fermée(s) : plus de ' || jours || ' jours'
    );
    v_fermees := v_fermees + ligne.nb;
  end loop;

  return v_fermees;
end $fn$;

revoke all on function private.ferme_sessions_anciennes(integer) from public;
-- <<< FERMETURE DES SESSIONS -----------------------------------------------------

-- LA TÂCHE DE NUIT. 02h40 UTC : 03h40 à Chamonix l'hiver, 04h40 l'été — aucun
-- train ne roule, personne ne saisit. `cron.unschedule` d'abord : rejouer ce
-- script ne doit pas empiler deux tâches.
--
-- LA DURÉE EST ICI, et nulle part ailleurs : sept jours, décision de
-- l'exploitant du 24/12/2026. La changer, c'est rejouer ces deux instructions
-- avec un autre nombre.
select cron.unschedule('fermeture-sessions')
where exists (select 1 from cron.job where jobname = 'fermeture-sessions');

select cron.schedule(
  'fermeture-sessions',
  '40 2 * * *',
  $cron$select private.ferme_sessions_anciennes(7)$cron$
);

commit;

-- -----------------------------------------------------------------------------
-- CONTRÔLES (lecture seule), à passer à la main après coup
-- -----------------------------------------------------------------------------
-- a) La tâche est-elle planifiée ?
-- select jobid, jobname, schedule, command, active
-- from cron.job where jobname = 'fermeture-sessions';
--
-- b) A-t-elle tourné, et qu'a-t-elle répondu ? (le lendemain matin)
-- select status, return_message, start_time
-- from cron.job_run_details
-- where jobid = (select jobid from cron.job where jobname = 'fermeture-sessions')
-- order by start_time desc limit 5;
--
-- c) Ce qu'elle a fermé :
-- select quand, cle, avant, apres from public.journal_exploitation
-- where table_cible = 'sessions' order by quand desc limit 30;
--
-- RETOUR ARRIÈRE (les sessions déjà fermées ne se rouvrent pas) :
-- select cron.unschedule('fermeture-sessions');
