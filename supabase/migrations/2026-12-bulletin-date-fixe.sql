-- =============================================================================
-- Bulletin journalier : la date d'un bulletin enregistré est fixe, et le
-- journal d'exploitation suit le bulletin (24/12/2026).
--
-- À passer dans l'éditeur SQL de Supabase, sur la base de TEST d'abord, puis
-- sur la production. Rejouable sans risque (create or replace, drop if exists).
-- Aucune donnée n'est modifiée ; aucun droit ni aucune politique ne change.
-- Le journal ne reçoit rien au passage : il se remplit aux écritures suivantes.
--
-- Recopié TEL QUEL dans supabase/schema.sql (src/data/securite.test.ts le
-- vérifie).
-- =============================================================================
begin;

-- >>> BULLETIN DATE FIXE ---------------------------------------------------------
-- La date est la CLÉ du bulletin (clé primaire) : un bulletin enregistré garde
-- sa date. L'application ne la modifie jamais — elle enregistre PAR date
-- (`upsert … on conflict (date)`), ce qui oblige à garder le droit UPDATE sur
-- la colonne : c'est donc un déclencheur, et non un retrait de droit, qui
-- tient la règle. Il vaut pour tous, clé secrète et éditeur SQL compris : une
-- erreur de date se corrige en enregistrant le bulletin à la bonne date.
create or replace function private.bulletin_date_fixe()
returns trigger language plpgsql set search_path = '' as $fn$
begin
  raise exception 'La date d''un bulletin enregistré ne se modifie pas.'
    using errcode = '42501';
end $fn$;
revoke all on function private.bulletin_date_fixe() from public;

drop trigger if exists trg_bulletin_date_fixe on public.bulletins;
create trigger trg_bulletin_date_fixe
  before update on public.bulletins
  for each row when (new.date is distinct from old.date)
  execute function private.bulletin_date_fixe();

-- JOURNAL D'EXPLOITATION : le bulletin y laisse une ligne par champ modifié,
-- comme les circulations ou les messages — création, saisie, signature posée
-- ou tombée, et suppression (que seul l'éditeur SQL permet). Les champs
-- composés (consignes, notes des trains, lignes D, équipage) se consignent
-- rubrique par rubrique. NE SONT PAS SUIVIS : l'image de signature et le
-- contenu signé — volumineux, et déjà gardés à vie par le journal des visas —
-- ni l'export Word, qui ne change rien au bulletin. Aucun lecteur nouveau :
-- les quatre rôles qui lisent le journal lisent déjà le bulletin.
drop trigger if exists trg_journal_bulletins on public.bulletins;
create trigger trg_journal_bulletins
  after insert or update or delete on public.bulletins
  for each row execute function private.tracer_ecriture(
    'date', 'date',
    'date', 'service', 'consignes', 'notes_trains', 'lignes_d', 'equipage',
    'texte_b', 'redacteur', 'signe_le'
  );
-- <<< BULLETIN DATE FIXE ---------------------------------------------------------

commit;

-- -----------------------------------------------------------------------------
-- VÉRIFICATION APRÈS — lecture seule. DEUX lignes.
-- -----------------------------------------------------------------------------
select tgname, tgenabled from pg_trigger
 where tgname in ('trg_bulletin_date_fixe', 'trg_journal_bulletins')
 order by tgname;
