-- =============================================================================
-- Machines du jour (13/12/2026)
--
-- À EXÉCUTER À LA MAIN dans l'éditeur SQL Supabase : D'ABORD sur la base de
-- TEST, puis en PRODUCTION AVANT la fusion vers `main` (mise-en-service.md §I).
-- Rejouable. Le bloc entre les marqueurs est recopié TEL QUEL dans
-- supabase/schema.sql (src/data/securite.test.ts compare les deux).
--
-- QUOI. L'exploitation choisit, pour chaque journée, la liste ORDONNÉE des
-- machines qui roulent (« 1 : JEANNE », « 2 : ANNE » de la rubrique C du
-- bulletin). Les rames de la journée se recalculent depuis cette liste par la
-- règle « première revenue au Fayet » (src/core/machines-du-jour.ts) : le
-- calcul est fait par le front, la base ne garde que la liste.
--
-- POURQUOI CETTE FORME — UN SEUL AJOUT.
--  1. `jours.machines text[]`, NULL = pas encore choisies. Un ancien front lit
--     `jours` en `select *` et ne l'écrit jamais : il ne voit pas la colonne
--     et ne casse pas.
--  2. AUCUNE politique nouvelle : l'écriture passe par « roles: jours
--     ecriture » (supervision = droit `circulations`) et, à la création d'une
--     journée par le technique, par « roles: jours reinitialisation »
--     (insert seul). La lecture reste celle de toute la table (« lecture
--     publique ») : la liste des machines n'est pas sensible.
--  3. La forme est tenue par la base : liste non vide, sans élément NULL ni
--     vide. Les NOMS ne sont pas contraints (une clé étrangère sur un tableau
--     n'existe pas) : une machine renommée reste lisible telle qu'écrite.
--  4. Le journal des écritures suit la nouvelle colonne.
-- =============================================================================

begin;

-- >>> MACHINES DU JOUR
alter table public.jours add column if not exists machines text[];
alter table public.jours drop constraint if exists jours_machines_forme;
alter table public.jours
  add constraint jours_machines_forme
  check (
    machines is null
    or (
      cardinality(machines) between 1 and 12
      and array_position(machines, null) is null
      and array_position(machines, '') is null
    )
  );

drop trigger if exists trg_journal_jours on public.jours;
create trigger trg_journal_jours
  after insert or update or delete on public.jours
  for each row execute function private.tracer_ecriture(
    'date', 'date', 'terminus_bellevue_a_partir_du_train', 'terminus_bascule_gare', 'machines'
  );
-- <<< MACHINES DU JOUR

commit;

-- Contrôle (lecture seule) : doit rendre la colonne et sa contrainte.
select column_name, data_type
  from information_schema.columns
 where table_schema = 'public' and table_name = 'jours' and column_name = 'machines';
select conname, pg_get_constraintdef(oid)
  from pg_constraint
 where conname = 'jours_machines_forme';
