-- =============================================================================
-- BULLETIN JOURNALIER — courriel de retour à la personne qui a prévenu
-- (demande de l'exploitant du 27/12/2026)
--
-- À EXÉCUTER sur la base de TEST d'abord, puis en production AVANT de déployer
-- la fonction `prevenir-responsable`. Rejouable et transactionnel.
-- PRÉREQUIS : 2026-12-bulletin-journal.sql (table `bulletins_journal`).
--
-- Le bloc entre les deux marqueurs « RETOUR DE SIGNATURE » est recopié TEL
-- QUEL dans supabase/schema.sql (src/data/bulletin-retour.test.ts compare).
--
-- Ne touche ni au journal des visas, ni à la signature : une table de plus.
-- =============================================================================

begin;

-- >>> RETOUR DE SIGNATURE -------------------------------------------------------
-- COURRIEL DE RETOUR (demande de l'exploitant du 27/12/2026) : quand le
-- bulletin est signé, la personne qui avait prévenu le responsable reçoit un
-- courriel. Une ligne par signature qui a donné lieu à un envoi : la clé
-- primaire interdit d'en envoyer deux pour la même signature. La ligne est
-- posée AVANT l'envoi ; `echec` dit pourquoi il n'est pas parti.
--
-- Écrite et lue par la seule fonction `prevenir-responsable` (clé secrète) :
-- aucun droit pour les comptes, aucune politique, donc aucun accès.
create table if not exists public.bulletins_retours (
  signature_id bigint primary key references public.bulletins_journal(id),
  destinataires text[] not null,
  le timestamptz not null default now(),
  echec text
);
alter table public.bulletins_retours enable row level security;
revoke all on public.bulletins_retours from anon, authenticated;
grant select, insert, update on public.bulletins_retours to service_role;
-- <<< RETOUR DE SIGNATURE -------------------------------------------------------

notify pgrst, 'reload schema';

commit;

-- -----------------------------------------------------------------------------
-- VÉRIFICATION APRÈS — lecture seule. ZÉRO ligne : aucun droit pour les comptes.
-- -----------------------------------------------------------------------------
select grantee, privilege_type from information_schema.role_table_grants
 where table_name = 'bulletins_retours' and grantee in ('anon', 'authenticated');
