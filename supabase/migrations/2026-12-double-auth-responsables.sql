-- =============================================================================
-- BULLETIN JOURNALIER — la base EXIGE la double authentification pour viser
-- (préparé le 21/12/2026, NE PAS EXÉCUTER pour l'instant : décision de
-- l'exploitant, « on la prépare, mais pas en ligne »).
--
-- ORDRE DE MISE EN SERVICE (voir src/core/double-auth.ts) :
--  1. TOTP activé dans Supabase (Authentication → Multi-Factor).
--  2. `DOUBLE_AUTH_ACTIVE = true` dans le front, mis en ligne.
--  3. Chaque responsable a signé une fois (il a donc enregistré son
--     application).
--  4. ALORS SEULEMENT ce script, sur TEST puis en production. Avant l'étape 2,
--     il bloquerait tout visa : le front ne saurait pas demander le code.
--
-- CE QUE FAIT CE SCRIPT. Un déclencheur, après celui du visa, refuse de
-- poser une signature si la session n'est pas au niveau `aal2` (mot de passe
-- + code de l'application). Retirer une signature, enregistrer, exporter :
-- inchangés. Le niveau est lu dans le jeton, que le navigateur ne peut pas
-- forger. Rejouable, transactionnel.
--
-- RETOUR ARRIÈRE : drop trigger trg_bulletin_visa_double_auth on public.bulletins;
-- =============================================================================

begin;

create or replace function private.bulletin_visa_double_auth()
returns trigger language plpgsql set search_path = '' as $fn$
begin
  if new.signe_le is not null
     and (tg_op = 'INSERT' or new.signe_le is distinct from old.signe_le)
     and coalesce((select auth.jwt()) ->> 'aal', 'aal1') <> 'aal2' then
    raise exception 'Double authentification requise pour signer : saisissez le code de votre application.'
      using errcode = '42501';
  end if;
  return new;
end $fn$;
revoke all on function private.bulletin_visa_double_auth() from public;

-- Nom choisi pour passer APRÈS `trg_bulletin_visa` (ordre alphabétique) : on
-- juge la signature telle que le visa l'a posée.
drop trigger if exists trg_bulletin_visa_double_auth on public.bulletins;
create trigger trg_bulletin_visa_double_auth
  before insert or update on public.bulletins
  for each row execute function private.bulletin_visa_double_auth();

commit;

-- VÉRIFICATION APRÈS — lecture seule. UNE ligne.
select tgname from pg_trigger where tgname = 'trg_bulletin_visa_double_auth';
