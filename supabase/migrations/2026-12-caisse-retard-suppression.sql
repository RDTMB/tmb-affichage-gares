-- =============================================================================
-- CAISSE : retarder, supprimer, rétablir un train du jour (27/12/2026)
--
-- À EXÉCUTER À LA MAIN dans l'éditeur SQL Supabase : D'ABORD sur la base de
-- TEST, puis en PRODUCTION AVANT la fusion vers `main` (mise-en-service.md §I).
-- Rejouable. Le bloc entre les marqueurs est recopié TEL QUEL dans
-- supabase/schema.sql (src/data/securite.test.ts compare les deux).
--
-- LE BESOIN. Sans supervision en service, une caisse seule en gare ne pouvait
-- ni retarder ni supprimer un train : les écrans restaient faux.
--
-- POURQUOI UNE FONCTION, et pas une politique « la caisse modifie
-- circulations » : RLS filtre des LIGNES, jamais des COLONNES. Une politique
-- ouvrirait aussi la rame, le terminus et les horaires. Ici, trois colonnes
-- s'écrivent (statut, retard_min, motif), et rien d'autre.
--
-- LES BORNES, toutes tenues par la base :
--  - rôle `caisse` ;
--  - la journée EN COURS (heure de Paris), jamais la veille ni le lendemain ;
--  - un train, ou une rotation (montée impaire + sa descente) d'un seul geste :
--    tout passe, ou rien ;
--  - retard de 1 à 180 minutes ; motif pris dans la liste `motifs`, puisqu'il
--    s'affiche aux voyageurs ;
--  - le NOM de l'agent est obligatoire : les postes de caisse partagent un
--    compte, l'adresse du journal ne dit donc pas QUI a agi. C'est une
--    déclaration, pas une preuve d'identité.
--
-- OUVRIR LA JOURNÉE. Une journée que personne n'a ouverte n'a aucune ligne à
-- modifier. La caisse peut donc CRÉER la journée en cours, et elle seule :
-- insertion uniquement, trains de grille à l'heure. Elle ne peut toujours ni
-- modifier ni supprimer une ligne de `jours` ou de `circulations`.
-- =============================================================================

begin;

-- >>> CAISSE RETARD SUPPRESSION
create or replace function private.aujourdhui_paris()
returns date language sql stable set search_path = '' as $fn$
  select (now() at time zone 'Europe/Paris')::date
$fn$;
revoke all on function private.aujourdhui_paris() from public;
grant execute on function private.aujourdhui_paris() to authenticated;

create or replace function public.declarer_perturbation(
  p_date date,
  p_numeros int[],
  p_statut text,
  p_retard_min int,
  p_motif text,
  p_agent text
)
returns int language plpgsql security definer set search_path = '' as $fn$
declare
  v_agent text := btrim(regexp_replace(coalesce(p_agent, ''), '\s+', ' ', 'g'));
  v_retard int := case when p_statut = 'retard' then p_retard_min else 0 end;
  v_motif text := case when p_statut = 'ok' then null else p_motif end;
  v_touchees int;
begin
  -- La fonction s'exécute avec les droits de son propriétaire : RLS ne la
  -- protège plus, le rôle se vérifie donc ICI.
  if not private.a_le_role('caisse') then
    raise exception 'permission denied: declarer_perturbation' using errcode = '42501';
  end if;
  if p_date is distinct from private.aujourdhui_paris() then
    raise exception 'Seuls les trains du jour peuvent être modifiés depuis la caisse'
      using errcode = '22023';
  end if;
  if p_statut is null or p_statut not in ('ok', 'retard', 'supprime') then
    raise exception 'Statut invalide' using errcode = '22023';
  end if;
  if p_statut = 'retard' and (v_retard is null or v_retard not between 1 and 180) then
    raise exception 'Le retard doit être compris entre 1 et 180 minutes' using errcode = '22023';
  end if;
  if char_length(v_agent) not between 2 and 60 then
    raise exception 'Indiquez votre nom (2 à 60 caractères)' using errcode = '22023';
  end if;
  if v_motif is not null and not exists (select 1 from public.motifs m where m.fr = v_motif) then
    raise exception 'Motif inconnu : rechargez la page' using errcode = '22023';
  end if;
  -- Un train, ou la rotation montée (impaire) + descente. Jamais une liste.
  if p_numeros is null or array_position(p_numeros, null) is not null
     or not (
       cardinality(p_numeros) = 1
       or (cardinality(p_numeros) = 2 and p_numeros[1] % 2 = 1
           and p_numeros[2] = p_numeros[1] + 1)
     ) then
    raise exception 'Choisissez un train, ou une montée et sa descente' using errcode = '22023';
  end if;

  update public.circulations
     set statut = p_statut, retard_min = v_retard, motif = v_motif
   where date = p_date and numero = any (p_numeros);
  get diagnostics v_touchees = row_count;
  -- Tout ou rien : l'exception annule aussi la ligne déjà écrite.
  if v_touchees <> cardinality(p_numeros) then
    raise exception 'Train introuvable dans la journée : rechargez la page' using errcode = 'P0002';
  end if;

  -- QUI : le déclencheur du journal a déjà tracé les colonnes, avec l'adresse
  -- du compte. On y ajoute le nom de la personne.
  insert into public.journal_exploitation (qui, table_cible, cle, champ, avant, apres, date_service)
  select private.email_appelant(), 'circulations', p_date::text || ' ' || n::text,
         'agent de caisse', null, v_agent, p_date
    from unnest(p_numeros) as n;

  return v_touchees;
end $fn$;
revoke all on function public.declarer_perturbation(date, int[], text, int, text, text) from public;
revoke all on function public.declarer_perturbation(date, int[], text, int, text, text) from anon;
grant execute on function public.declarer_perturbation(date, int[], text, int, text, text) to authenticated;
-- Propriétaire NOMMÉ, comme `definir_acces` et pour les mêmes raisons.
alter function public.declarer_perturbation(date, int[], text, int, text, text) owner to postgres;

-- Ouvrir la journée EN COURS : insertion seule, trains de grille à l'heure.
drop policy if exists "roles: jours ouverture caisse" on public.jours;
create policy "roles: jours ouverture caisse" on public.jours for insert to authenticated
  with check ((select private.a_le_role('caisse')) and date = (select private.aujourdhui_paris()));
drop policy if exists "roles: circulations ouverture caisse" on public.circulations;
create policy "roles: circulations ouverture caisse" on public.circulations
  for insert to authenticated
  with check (
    (select private.a_le_role('caisse'))
    and date = (select private.aujourdhui_paris())
    and nature = 'grille' and statut = 'ok' and retard_min = 0 and motif is null
    and passages is null and depart_reel is null and commanditaire is null
    and libelle is null and acces = 'public'
  );
-- <<< CAISSE RETARD SUPPRESSION

commit;

-- VÉRIFICATION (l'éditeur n'affiche pas les `notice`) : 4 lignes « OK ».
with controles as (
  select 'fonction fermée à anon' as controle,
         not has_function_privilege('anon',
           'public.declarer_perturbation(date, int[], text, int, text, text)', 'execute') as ok
  union all
  select 'fonction ouverte aux comptes connectés',
         has_function_privilege('authenticated',
           'public.declarer_perturbation(date, int[], text, int, text, text)', 'execute')
  union all
  select 'fonction au propriétaire de circulations',
         (select proowner from pg_proc
           where oid = 'public.declarer_perturbation(date, int[], text, int, text, text)'::regprocedure)
         = (select relowner from pg_class where oid = 'public.circulations'::regclass)
  union all
  select 'caisse : insertion seule sur jours et circulations',
         (select count(*) from pg_policies
           where schemaname = 'public' and policyname like '%ouverture caisse' and cmd = 'INSERT') = 2
)
select case when ok then 'OK' else '*** ÉCHEC ***' end as resultat, controle from controles;
