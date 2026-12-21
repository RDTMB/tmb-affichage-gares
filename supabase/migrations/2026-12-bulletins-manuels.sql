-- =============================================================================
-- BULLETIN JOURNALIER — bulletins faits à la main, « signés manuellement »
-- (demande de l'exploitant du 21/12/2026)
--
-- À EXÉCUTER À LA MAIN, dans l'éditeur SQL Supabase, sur la base de TEST
-- d'abord, puis en production AVANT la fusion vers `main`. Rejouable.
--
-- Le bloc entre les deux marqueurs « BULLETINS MANUELS » est recopié TEL QUEL
-- dans supabase/schema.sql (src/data/securite.test.ts compare les deux).
--
-- APRÈS : verser les Word d'origine depuis l'onglet Bulletin journalier
-- (« Verser des bulletins faits à la main », plusieurs fichiers à la fois).
-- =============================================================================

begin;

-- >>> BULLETINS MANUELS ----------------------------------------------------------
-- Bulletins faits À LA MAIN avant la mise en service de l'onglet (hiver
-- 2026-2027, jusqu'au 20/12/2026) : le Word d'origine, rangé dans les mêmes
-- dossiers, marqué « signé manuellement » (demande de l'exploitant du
-- 21/12/2026). Lecture pour tous les rôles qui voient le bulletin. Versés
-- depuis l'onglet par ceux qui ÉCRIVENT le bulletin (droit `bulletin` :
-- admin, supervision, responsable) ; ni modifiés ni supprimés par
-- l'interface : une erreur se corrige par le SQL.
create table if not exists public.bulletins_manuels (
  date date primary key,
  fichier text not null check (length(btrim(fichier)) between 1 and 200),
  -- Le .docx d'origine, en base64 (≈ 260 Ko pour un bulletin de 190 Ko).
  contenu text not null check (length(contenu) between 1 and 4000000),
  ajoute_le timestamptz not null default now()
);

alter table public.bulletins_manuels enable row level security;
revoke all on public.bulletins_manuels from anon, authenticated;
grant select, insert on public.bulletins_manuels to authenticated;

drop policy if exists "roles: bulletins manuels lecture" on public.bulletins_manuels;
create policy "roles: bulletins manuels lecture" on public.bulletins_manuels
  for select to authenticated
  using ((select private.a_un_des_roles(array['admin','supervision','caisse','technique','responsable'])));
drop policy if exists "roles: bulletins manuels versement" on public.bulletins_manuels;
create policy "roles: bulletins manuels versement" on public.bulletins_manuels
  for insert to authenticated
  with check ((select private.a_un_des_roles(array['admin','supervision','responsable'])));
-- <<< BULLETINS MANUELS ----------------------------------------------------------

commit;
