-- =============================================================================
-- RECETTE — la caisse retarde, supprime, rétablit un train DU JOUR, et rien de
-- plus. À exécuter sur la base de TEST (jamais en production), d'un bloc.
--
-- NE LAISSE AUCUNE TRACE : tout tient dans un seul bloc `do`, qui se termine
-- TOUJOURS par une exception, donc par une annulation complète. Résultat
-- attendu : l'erreur « RECETTE REUSSIE … (tout est annulé) ». Toute autre
-- erreur est un échec.
-- =============================================================================
do $$
declare
  u_caisse constant uuid := '44444444-4444-4444-4444-4444444444c1';
  u_admin  constant uuid := '22222222-2222-2222-2222-2222222222c1';
  j date := (now() at time zone 'Europe/Paris')::date;
  n int;
  ok int := 0;
  m text;
  cas record;
begin
  insert into auth.users (id, email, aud, role, created_at, updated_at) values
    (u_caisse, 'recette-caisse@exemple.invalid', 'authenticated', 'authenticated', now(), now()),
    (u_admin, 'recette-admin@exemple.invalid', 'authenticated', 'authenticated', now(), now());
  insert into public.profils (user_id, nom, email, actif) values
    (u_caisse, 'Recette Caisse', 'recette-caisse@exemple.invalid', true),
    (u_admin, 'Recette Admin', 'recette-admin@exemple.invalid', true);
  perform set_config('tmb.attribution_systeme', 'secours', true);
  insert into public.profils_roles (user_id, role) values (u_caisse, 'caisse'), (u_admin, 'admin');
  delete from public.jours where date in (j, j + 1);
  insert into public.motifs (fr, en) values ('Recette', 'Test') on conflict do nothing;
  insert into public.jours (date, grille_version) values (j + 1, 'recette');
  insert into public.circulations (date, numero, sens, rame) values (j + 1, 1, 'montee', 'Marie');

  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', u_caisse,
    'role', 'authenticated', 'email', 'recette-caisse@exemple.invalid')::text, true);

  -- 1. Ouvrir la journée en cours, dans la forme qu'envoie le front (upsert).
  insert into public.jours (date, grille_version) values (j, 'recette') on conflict (date) do nothing;
  insert into public.circulations (date, numero, sens, rame) values
    (j, 1, 'montee', 'Marie'), (j, 2, 'descente', 'Marie'), (j, 3, 'montee', 'Anne')
    on conflict (date, numero) do nothing;
  select count(*) into n from public.circulations where date = j;
  if n <> 3 then raise exception 'ÉCHEC — ouverture de la journée (% trains)', n; end if;
  ok := ok + 1;

  -- 2. …mais pas une autre date, ni un train déjà perturbé ou hors grille.
  for cas in select * from (values
    ('ouvrir un autre jour', format('insert into public.jours (date, grille_version) values (%L, ''x'')', j + 2)),
    ('créer un train déjà supprimé', format('insert into public.circulations (date, numero, sens, rame, statut) values (%L, 5, ''montee'', ''Marie'', ''supprime'')', j)),
    ('créer un train spécial', format('insert into public.circulations (date, numero, sens, rame, nature, passages) values (%L, 201, ''montee'', ''Marie'', ''special'', ''[]'')', j)),
    ('retarder demain', format('select public.declarer_perturbation(%L, array[1], ''retard'', 10, null, ''Zoé'')', j + 1)),
    ('retarder hier', format('select public.declarer_perturbation(%L, array[1], ''retard'', 10, null, ''Zoé'')', j - 1)),
    ('agir sans nom', format('select public.declarer_perturbation(%L, array[1], ''retard'', 10, null, ''  '')', j)),
    ('retard nul', format('select public.declarer_perturbation(%L, array[1], ''retard'', 0, null, ''Zoé'')', j)),
    ('retard absent', format('select public.declarer_perturbation(%L, array[1], ''retard'', null, null, ''Zoé'')', j)),
    ('retard démesuré', format('select public.declarer_perturbation(%L, array[1], ''retard'', 181, null, ''Zoé'')', j)),
    ('statut inventé', format('select public.declarer_perturbation(%L, array[1], ''vole'', 0, null, ''Zoé'')', j)),
    ('motif inventé', format('select public.declarer_perturbation(%L, array[1], ''supprime'', 0, ''N''''importe quoi'', ''Zoé'')', j)),
    ('deux trains sans rapport', format('select public.declarer_perturbation(%L, array[1,3], ''supprime'', 0, null, ''Zoé'')', j)),
    ('une descente et la montée suivante', format('select public.declarer_perturbation(%L, array[2,3], ''supprime'', 0, null, ''Zoé'')', j)),
    ('liste vide', format('select public.declarer_perturbation(%L, array[]::int[], ''supprime'', 0, null, ''Zoé'')', j)),
    ('rotation à moitié absente', format('select public.declarer_perturbation(%L, array[3,4], ''supprime'', 0, null, ''Zoé'')', j))
  ) as t(nom, requete) loop
    begin
      execute cas.requete;
      raise exception 'ÉCHEC — la caisse a pu : %', cas.nom;
    exception when others then
      if sqlerrm like 'ÉCHEC%' then raise; end if;
    end;
    ok := ok + 1;
  end loop;
  select count(*) into n from public.circulations where date = j and statut <> 'ok';
  if n <> 0 then raise exception 'ÉCHEC — un refus a laissé % train(s) modifié(s)', n; end if;
  ok := ok + 1;

  -- 3. Écritures directes : toujours fermées (0 ligne touchée).
  update public.circulations set retard_min = 5, statut = 'retard' where date = j;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC — modification directe de circulations'; end if;
  delete from public.circulations where date = j; get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC — suppression directe de circulations'; end if;
  update public.jours set gare_fin = 'bellevue' where date = j; get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC — modification directe de jours'; end if;
  delete from public.jours where date = j; get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC — suppression directe de jours'; end if;
  ok := ok + 4;

  -- 4. Les trois gestes.
  perform public.declarer_perturbation(j, array[1], 'retard', 15, 'Recette', '  Zoé   Martin ');
  select statut || retard_min || motif into m from public.circulations where date = j and numero = 1;
  if m is distinct from 'retard15Recette' then raise exception 'ÉCHEC — retard : %', m; end if;
  perform public.declarer_perturbation(j, array[1, 2], 'supprime', 15, null, 'Zoé Martin');
  select count(*) into n from public.circulations
   where date = j and numero in (1, 2) and statut = 'supprime' and retard_min = 0;
  if n <> 2 then raise exception 'ÉCHEC — suppression de la rotation'; end if;
  perform public.declarer_perturbation(j, array[1], 'ok', 15, 'Recette', 'Zoé Martin');
  select count(*) into n from public.circulations
   where date = j and numero = 1 and statut = 'ok' and retard_min = 0 and motif is null;
  if n <> 1 then raise exception 'ÉCHEC — rétablissement'; end if;
  select count(*) into n from public.circulations where date = j and rame = 'Marie';
  if n <> 2 then raise exception 'ÉCHEC — une autre colonne a bougé'; end if;
  ok := ok + 4;

  -- 5. Les autres : un admin et un anonyme sont refusés.
  perform set_config('request.jwt.claims', json_build_object('sub', u_admin,
    'role', 'authenticated', 'email', 'recette-admin@exemple.invalid')::text, true);
  begin
    perform public.declarer_perturbation(j, array[1], 'supprime', 0, null, 'Zoé');
    raise exception 'ÉCHEC — un compte sans rôle caisse a pu agir';
  exception when insufficient_privilege then ok := ok + 1; end;
  execute 'set local role anon';
  begin
    perform public.declarer_perturbation(j, array[1], 'supprime', 0, null, 'Zoé');
    raise exception 'ÉCHEC — un anonyme a pu agir';
  exception when insufficient_privilege then ok := ok + 1; end;

  -- 6. Le journal dit quel compte ET quelle personne.
  execute 'reset role';
  select count(*) into n from public.journal_exploitation
   where date_service = j and qui = 'recette-caisse@exemple.invalid'
     and champ = 'agent de caisse' and apres = 'Zoé Martin';
  if n <> 4 then raise exception 'ÉCHEC — journal : % nom(s) au lieu de 4', n; end if;
  ok := ok + 1;

  raise exception 'RECETTE REUSSIE : % controles (tout est annulé)', ok;
end $$;
