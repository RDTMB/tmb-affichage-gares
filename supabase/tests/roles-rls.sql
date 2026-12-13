-- =============================================================================
-- TMB — RECETTE de la matrice des rôles, EN BASE (RLS + déclencheurs)
-- À exécuter dans l'éditeur SQL du projet de TEST, d'un seul bloc, APRÈS
-- supabase/migrations/2026-09-roles-multiples.sql.
--
-- CE SCRIPT NE LAISSE AUCUNE TRACE. Il crée six comptes fictifs, éprouve la
-- matrice, puis les supprime lui-même. Tout tient dans UN SEUL bloc `do $$ … $$`
-- — donc dans une seule instruction, donc dans une seule transaction : si un
-- cas échoue, le bloc lève et TOUT est annulé, comptes de test compris.
--
-- ⚠ POURQUOI UN SEUL BLOC. L'éditeur SQL de Supabase valide les instructions
--   une à une : un `begin; … rollback;` n'y annule rien du tout (constaté le
--   05/09/2026 avec une table temporaire évaporée entre deux instructions).
--   Une recette qui compterait sur un `rollback` final laisserait donc ses six
--   comptes fictifs dans l'annuaire. D'où cette forme, la seule sûre ici.
--
-- LECTURE DU RÉSULTAT. Chaque cas affiche « OK — … » dans l'onglet des
-- messages. Le premier cas qui ne se comporte pas comme prévu lève une erreur
-- « ÉCHEC — … » et arrête tout. Il n'y a donc rien à dépouiller : il suffit de
-- vérifier qu'aucune erreur n'apparaît et que la dernière ligne annonce la
-- recette complète.
--
-- POURQUOI CE FICHIER PLUTÔT QU'UN TEST AUTOMATISÉ. Les tests Vitest du dépôt
-- (npm test) ne voient que le TEXTE des scripts et le miroir de confort
-- src/core/roles.ts ; l'intégration continue publique n'a ni base ni secret.
-- La garantie réelle — « la base refuse » — ne se démontre que sur une base.
-- =============================================================================

do $$
declare
  -- Identifiants fixes, faciles à repérer dans un rapport.
  u_technique constant uuid := '11111111-1111-1111-1111-111111111111';
  u_admin     constant uuid := '22222222-2222-2222-2222-222222222222';
  u_sup       constant uuid := '33333333-3333-3333-3333-333333333333';
  u_caisse    constant uuid := '44444444-4444-4444-4444-444444444444';
  u_cumul     constant uuid := '55555555-5555-5555-5555-555555555555';
  u_sansrole  constant uuid := '66666666-6666-6666-6666-666666666666';
  tous uuid[];
  touchees int;
  roles_vus text[];
  n bigint;
begin
  tous := array[u_technique, u_admin, u_sup, u_caisse, u_cumul, u_sansrole];

  -------------------------------------------------------------------------
  -- 0. Comptes de test
  -------------------------------------------------------------------------
  insert into auth.users (id, email, aud, role, created_at, updated_at) values
    (u_technique, 'test-technique@exemple.invalid',   'authenticated', 'authenticated', now(), now()),
    (u_admin,     'test-admin@exemple.invalid',       'authenticated', 'authenticated', now(), now()),
    (u_sup,       'test-supervision@exemple.invalid', 'authenticated', 'authenticated', now(), now()),
    (u_caisse,    'test-caisse@exemple.invalid',      'authenticated', 'authenticated', now(), now()),
    (u_cumul,     'test-cumul@exemple.invalid',       'authenticated', 'authenticated', now(), now()),
    (u_sansrole,  'test-sans-role@exemple.invalid',   'authenticated', 'authenticated', now(), now());

  insert into public.profils (user_id, nom, email, actif) values
    (u_technique, 'Test Technique',   'test-technique@exemple.invalid',   true),
    (u_admin,     'Test Admin',       'test-admin@exemple.invalid',       true),
    (u_sup,       'Test Supervision', 'test-supervision@exemple.invalid', true),
    (u_caisse,    'Test Caisse',      'test-caisse@exemple.invalid',      true),
    (u_cumul,     'Test Cumul',       'test-cumul@exemple.invalid',       true),
    (u_sansrole,  'Test Sans rôle',   'test-sans-role@exemple.invalid',   true);

  -- Attributions d'amorçage : écriture « sans visage », donc revendiquée.
  perform set_config('tmb.attribution_systeme', 'secours', true);
  insert into public.profils_roles (user_id, role) values
    (u_technique, 'technique'),
    (u_admin,     'admin'),
    (u_sup,       'supervision'),
    (u_caisse,    'caisse'),
    (u_cumul,     'technique'),
    (u_cumul,     'admin');
  perform set_config('tmb.attribution_systeme', '', true);
  raise notice 'OK — six comptes de test créés';

  -------------------------------------------------------------------------
  -- 1. Les rôles vus par chacun
  -------------------------------------------------------------------------
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_cumul, 'role', 'authenticated',
                      'email', 'test-cumul@exemple.invalid')::text, true);
  execute 'set local role authenticated';

  roles_vus := private.roles_courants();
  if roles_vus @> array['technique','admin'] and not private.a_le_role('supervision') then
    raise notice 'OK — cumul : private.roles_courants() renvoie technique ET admin, pas supervision';
  else
    raise exception 'ÉCHEC — cumul : rôles = %', roles_vus;
  end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', u_sup, 'role', 'authenticated')::text, true);
  if private.roles_courants() = array['supervision'] then
    raise notice 'OK — supervision : un seul rôle, aucun héritage';
  else
    raise exception 'ÉCHEC — supervision : rôles = %', private.roles_courants();
  end if;

  execute 'reset role';

  -- Un profil DÉSACTIVÉ perd tout, immédiatement.
  update public.profils set actif = false where user_id = u_caisse;
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_caisse, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  if private.roles_courants() = array[]::text[] then
    raise notice 'OK — compte désactivé : aucun rôle, donc aucun droit';
  else
    raise exception 'ÉCHEC — compte désactivé : rôles = %', private.roles_courants();
  end if;
  execute 'reset role';
  update public.profils set actif = true where user_id = u_caisse;

  -------------------------------------------------------------------------
  -- 2. Attribution : qui donne quoi
  -------------------------------------------------------------------------
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_admin, 'role', 'authenticated',
                      'email', 'test-admin@exemple.invalid')::text, true);
  execute 'set local role authenticated';

  -- (a) Un administrateur ne fabrique pas un technique.
  begin
    insert into public.profils_roles (user_id, role) values (u_sansrole, 'technique');
    raise exception 'ÉCHEC — un admin a pu attribuer « technique »';
  exception when insufficient_privilege or check_violation then
    raise notice 'OK — un admin ne peut pas attribuer « technique »';
  end;

  -- (b) …mais il attribue bien les rôles d'exploitation.
  insert into public.profils_roles (user_id, role) values (u_sansrole, 'supervision');
  raise notice 'OK — un admin attribue « supervision »';

  -- (c) L'attribution est signée par le JETON, pas par le client.
  if (select attribue_par from public.profils_roles
       where user_id = u_sansrole and role = 'supervision') = 'test-admin@exemple.invalid'
  then
    raise notice 'OK — l''auteur de l''attribution vient du jeton';
  else
    raise exception 'ÉCHEC — attribue_par n''a pas été renseigné depuis le jeton';
  end if;

  -- (d) Personne ne se donne un rôle à soi-même.
  begin
    insert into public.profils_roles (user_id, role) values (u_admin, 'caisse');
    raise exception 'ÉCHEC — un admin a pu modifier ses propres rôles';
  exception when insufficient_privilege or check_violation then
    raise notice 'OK — personne ne modifie ses propres rôles';
  end;

  -- (e) Une ligne d'attribution est immuable.
  begin
    update public.profils_roles set role = 'caisse'
     where user_id = u_sansrole and role = 'supervision';
    raise exception 'ÉCHEC — une attribution a pu être modifiée par UPDATE';
  exception when insufficient_privilege or check_violation then
    raise notice 'OK — une attribution est immuable (retirer puis attribuer)';
  end;

  -- (f) Une attribution manuelle ne peut pas se déguiser en SSO.
  begin
    insert into public.profils_roles (user_id, role, source)
      values (u_sansrole, 'caisse', 'entra');
    raise exception 'ÉCHEC — une attribution manuelle a pu se déclarer « entra »';
  exception when insufficient_privilege or check_violation then
    raise notice 'OK — la source « entra » est refusée à un client';
  end;

  -- (g) Retrait d'un rôle non protégé : accepté.
  delete from public.profils_roles where user_id = u_sansrole and role = 'supervision';
  raise notice 'OK — un admin retire « supervision »';

  -- (h) Le catalogue n'est pas empoisonnable : sans lui, toute la matrice tombe.
  begin
    update public.roles set attribuable_par = array['caisse'] where code = 'technique';
    raise exception 'ÉCHEC — la matrice d''attribution a pu être modifiée depuis l''API';
  exception when insufficient_privilege then
    raise notice 'OK — le catalogue des rôles est en lecture seule pour les clients';
  end;

  -- (i) La supervision n'attribue rien du tout.
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_sup, 'role', 'authenticated')::text, true);
  begin
    insert into public.profils_roles (user_id, role) values (u_sansrole, 'caisse');
    raise exception 'ÉCHEC — un superviseur a pu attribuer un rôle';
  exception when insufficient_privilege or check_violation then
    raise notice 'OK — un superviseur n''attribue aucun rôle';
  end;

  execute 'reset role';

  -------------------------------------------------------------------------
  -- 3. Gestion des comptes : règle STRICTE
  -------------------------------------------------------------------------
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_admin, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  -- (a) Un admin ne renomme pas un compte technique : RLS FILTRE la ligne,
  --     elle ne lève pas — c'est pourquoi le front compte les lignes écrites.
  update public.profils set nom = 'Renommé par un admin' where user_id = u_technique;
  get diagnostics touchees = row_count;
  if touchees = 0 then
    raise notice 'OK — un admin ne gère pas un compte « technique »';
  else
    raise exception 'ÉCHEC — un admin a pu renommer un compte technique';
  end if;

  -- (b) …mais il gère les comptes d'exploitation.
  update public.profils set nom = 'Renommé' where user_id = u_sup;
  get diagnostics touchees = row_count;
  if touchees = 1 then
    raise notice 'OK — un admin renomme un compte « supervision »';
  else
    raise exception 'ÉCHEC — un admin n''a pas pu renommer un compte supervision';
  end if;

  -- (c) On ne se modifie pas soi-même.
  update public.profils set nom = 'Moi-même' where user_id = u_admin;
  get diagnostics touchees = row_count;
  if touchees = 0 then
    raise notice 'OK — personne ne modifie son propre profil';
  else
    raise exception 'ÉCHEC — un admin a pu modifier son propre profil';
  end if;

  -- (d) La colonne de compatibilité n'est plus écrivable (tant qu'elle existe).
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'profils' and column_name = 'role')
  then
    begin
      execute format('update public.profils set role = %L where user_id = %L', 'admin', u_sup);
      raise exception 'ÉCHEC — la colonne miroir profils.role a pu être écrite';
    exception when insufficient_privilege then
      raise notice 'OK — la colonne miroir profils.role est en lecture seule';
    end;
  else
    raise notice 'OK — colonne miroir déjà retirée (script de nettoyage passé)';
  end if;

  -- (e) Un technique ne gère pas davantage les comptes d'exploitation.
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_technique, 'role', 'authenticated')::text, true);
  update public.profils set nom = 'Renommé par le technique' where user_id = u_admin;
  get diagnostics touchees = row_count;
  if touchees = 0 then
    raise notice 'OK — un technique ne gère pas un compte « admin »';
  else
    raise exception 'ÉCHEC — un technique a pu renommer un administrateur';
  end if;

  execute 'reset role';

  -------------------------------------------------------------------------
  -- 4. Matrice des écritures d'exploitation
  -------------------------------------------------------------------------
  -- Une journée d'essai, très éloignée du service réel.
  insert into public.jours (date, grille_version) values ('2099-12-31', 'recette-roles')
    on conflict (date) do nothing;
  -- Une circulation d'essai : `affluence` la référence par clé étrangère, on
  -- ne peut donc pas déclarer complet un train qui n'existe pas.
  insert into public.circulations (date, numero, sens, rame)
    values ('2099-12-31', 9, 'montee', 'Marie')
    on conflict (date, numero) do nothing;
  insert into public.ecrans (id, gare, type) values ('recette-roles-1', 'le-fayet', 'ecran')
    on conflict (id) do nothing;

  execute 'set local role authenticated';

  -- (a) La supervision écrit l'exploitation.
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_sup, 'role', 'authenticated')::text, true);

  update public.jours set terminus_bellevue_a_partir_du_train = 9 where date = '2099-12-31';
  get diagnostics touchees = row_count;
  if touchees = 1 then raise notice 'OK — supervision : écrit une journée';
  else raise exception 'ÉCHEC — supervision : n''a pas pu écrire une journée'; end if;

  update public.params set valeur = '{"t":3,"ciel_fr":"Dégagé","ciel_en":"Clear"}'::jsonb
   where cle = 'meteo_sommet';
  get diagnostics touchees = row_count;
  if touchees = 1 then raise notice 'OK — supervision : écrit la météo du sommet';
  else raise exception 'ÉCHEC — supervision : n''a pas pu écrire la météo'; end if;

  update public.params set valeur = '{"debut":"20:00","fin":"05:00"}'::jsonb where cle = 'veille_nuit';
  get diagnostics touchees = row_count;
  if touchees = 0 then raise notice 'OK — supervision : la veille de nuit globale lui est refusée';
  else raise exception 'ÉCHEC — supervision : a pu écrire la veille de nuit globale'; end if;

  update public.machines set couleur = '#000000' where nom = 'Marie';
  get diagnostics touchees = row_count;
  if touchees = 0 then raise notice 'OK — supervision : les rames lui sont refusées';
  else raise exception 'ÉCHEC — supervision : a pu modifier une rame'; end if;

  -- Périodes d'ouverture du site web : au chef d'exploitation seul. L'UPSERT
  -- que le front envoie (`saveParams`), pas un UPDATE qui toucherait zéro
  -- ligne sans rien prouver.
  begin
    insert into public.params (cle, valeur)
      values ('periodes_exploitation', '[{"du":"2026-01-01","au":"2026-01-02"}]'::jsonb)
      on conflict (cle) do update set valeur = excluded.valeur;
    raise exception 'ÉCHEC — supervision : a pu écrire les périodes d''ouverture';
  exception when insufficient_privilege then
    raise notice 'OK — supervision : les périodes d''ouverture lui sont refusées';
  end;

  -- Grilles et écrans : PARTAGÉS avec l'exploitation.
  update public.grilles set commentaire = coalesce(commentaire, '') where version is not null;
  get diagnostics touchees = row_count;
  if touchees > 0 then raise notice 'OK — supervision : charge et modifie les grilles';
  else raise exception 'ÉCHEC — supervision : les grilles lui sont refusées'; end if;

  update public.ecrans set recharger_demande_at = now() where id = 'recette-roles-1';
  get diagnostics touchees = row_count;
  if touchees = 1 then raise notice 'OK — supervision : recharge un écran';
  else raise exception 'ÉCHEC — supervision : n''a pas pu recharger un écran'; end if;

  begin
    update public.ecrans set gare = 'bellevue' where id = 'recette-roles-1';
    raise exception 'ÉCHEC — supervision : a pu déplacer un écran';
  exception when insufficient_privilege then
    raise notice 'OK — supervision : changer la gare d''un écran lui est refusé';
  end;

  begin
    insert into public.ecrans (id, gare, type) values ('recette-roles-2', 'bellevue', 'ecran');
    raise exception 'ÉCHEC — supervision : a pu déclarer un écran';
  exception when insufficient_privilege then
    raise notice 'OK — supervision : déclarer un écran lui est refusé';
  end;

  -- (a bis) TRAIN SPÉCIAL — l'ADMIN, et le spécial SEUL (décision du
  --          10/09/2026). C'est le point le plus risqué du lot : on ouvre une
  --          écriture sur la table d'où sortent tous les horaires de gare.
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_admin, 'role', 'authenticated')::text, true);

  -- L'UPSERT, et pas un INSERT à la main : c'est ce que le bouton envoie
  -- (`on conflict (date, numero) do update`). Une politique écrite « for
  -- insert » seule passerait l'INSERT ici et échouerait sur le vrai bouton —
  -- la forme exacte de l'incident `affluence` du 10/09/2026.
  insert into public.circulations (date, numero, sens, rame, nature, passages, commanditaire)
    values ('2099-12-31', 201, 'montee', 'Marie', 'special',
            '[{"gare":"le-fayet","d":"09:00:00"},{"gare":"nid-daigle","a":"10:10:00"}]'::jsonb,
            'Comité d''entreprise')
    on conflict (date, numero) do update
      set nature = excluded.nature,
          passages = excluded.passages,
          commanditaire = excluded.commanditaire;
  get diagnostics touchees = row_count;
  if touchees = 1 then raise notice 'OK — admin : crée un train spécial (upsert du front)';
  else raise exception 'ÉCHEC — admin : n''a pas pu créer un train spécial'; end if;

  -- Périodes d'ouverture : l'admin les écrit, par l'upsert du front. Il
  -- réécrit la valeur EN PLACE (rien ne change pour le site), ou les valeurs
  -- initiales de la migration si la clé manque.
  insert into public.params (cle, valeur)
    values ('periodes_exploitation', coalesce(
      (select valeur from public.params where cle = 'periodes_exploitation'),
      '[{"du":"2026-06-13","au":"2026-09-27"},{"du":"2026-12-12","au":"2027-03-29"}]'::jsonb))
    on conflict (cle) do update set valeur = excluded.valeur;
  get diagnostics touchees = row_count;
  if touchees = 1 then raise notice 'OK — admin : écrit les périodes d''ouverture (upsert du front)';
  else raise exception 'ÉCHEC — admin : n''a pas pu écrire les périodes d''ouverture'; end if;

  -- Le même upsert une SECONDE fois : la branche de conflit s'exécute, et
  -- c'est elle qui exige le `using` de la politique d'UPDATE. Sans lui, le
  -- premier passage réussit et le second échoue — un défaut qui ne se
  -- montrerait qu'à la deuxième modification d'un train affrété.
  insert into public.circulations (date, numero, sens, rame, nature, passages, commanditaire)
    values ('2099-12-31', 201, 'montee', 'Marie', 'special',
            '[{"gare":"le-fayet","d":"09:05:00"},{"gare":"nid-daigle","a":"10:15:00"}]'::jsonb,
            'Comité d''entreprise')
    on conflict (date, numero) do update
      set passages = excluded.passages;
  get diagnostics touchees = row_count;
  if touchees = 1 then raise notice 'OK — admin : REMODIFIE son train spécial (branche UPDATE)';
  else raise exception 'ÉCHEC — admin : la seconde écriture du spécial est refusée'; end if;

  -- ⚠ LE TEST QUI COMPTE. Celui qui vérifie qu'admin crée un spécial ne
  --   protège rien : c'est celui-ci qui échoue si la politique a été élargie
  --   par mégarde. La séparation « admin gère les comptes et l'exploitation,
  --   l'exploitation gère les circulations » (docs/01 §5.5) tient ou tombe
  --   ici.
  begin
    update public.circulations set statut = 'retard', retard_min = 5
     where date = '2099-12-31' and numero = 9;
    get diagnostics touchees = row_count;
    if touchees > 0 then
      raise exception 'ÉCHEC — admin : a pu modifier une circulation de GRILLE';
    end if;
    raise notice 'OK — admin : la circulation de grille lui est invisible en écriture';
  exception when insufficient_privilege then
    raise notice 'OK — admin : modifier une circulation de grille lui est refusé';
  end;

  -- …et il ne peut pas davantage en CRÉER une, ni convertir son spécial en
  -- circulation de grille (c'est le `with check` de l'UPDATE).
  begin
    insert into public.circulations (date, numero, sens, rame, nature)
      values ('2099-12-31', 11, 'montee', 'Marie', 'grille');
    raise exception 'ÉCHEC — admin : a pu créer une circulation de grille';
  exception when insufficient_privilege then
    raise notice 'OK — admin : créer une circulation de grille lui est refusé';
  end;

  begin
    update public.circulations set nature = 'grille', passages = null
     where date = '2099-12-31' and numero = 201;
    get diagnostics touchees = row_count;
    if touchees > 0 then
      raise exception 'ÉCHEC — admin : a converti son spécial en circulation de grille';
    end if;
    raise notice 'OK — admin : la conversion en grille ne trouve aucune ligne';
  exception when insufficient_privilege then
    raise notice 'OK — admin : convertir un spécial en grille lui est refusé';
  end;

  -- =========================================================================
  -- ACCÈS D'UNE COURSE (docs/01 §2.12) — le contrôle du 12/09/2026
  -- =========================================================================
  -- Le lot ouvre à l'admin la privatisation d'un train de GRILLE. Un droit
  -- dont personne ne connaît l'étendue réelle n'est pas un droit, c'est un
  -- pari : ce bloc mesure l'étendue, pas l'intention.
  --
  -- Ce qui doit MARCHER : admin privatise le TRAIN 11 par `definir_acces`.
  -- Ce qui doit RESTER REFUSÉ, et qui est le vrai sujet : tout le reste de la
  -- ligne. La fonction est SECURITY DEFINER — si elle écrivait une colonne de
  -- trop, ou si une politique RLS avait été ajoutée « pour faire simple »,
  -- c'est ici que ça se verrait.
  begin
    if public.definir_acces('2099-12-31', 11, 'prive', 'Comité d''entreprise') = 1 then
      raise notice 'OK — admin : privatise le TRAIN 11 de grille par definir_acces';
    else
      raise exception 'ÉCHEC — admin : definir_acces n''a touché aucune ligne';
    end if;
  end;

  -- La colonne a bien changé — la fonction n'a pas rendu 1 sans écrire.
  if (select acces from public.circulations where date = '2099-12-31' and numero = 11) = 'prive'
  then raise notice 'OK — l''accès du TRAIN 11 est bien « prive » en base';
  else raise exception 'ÉCHEC — definir_acces a rendu 1 sans changer l''accès'; end if;

  -- …et la course APPARIÉE n'a pas bougé : montée et descente se privatisent
  -- séparément (décision du 12/09/2026). Une propagation « serviable » ferait
  -- disparaître du guichet une descente que personne n'a affrétée.
  if (select acces from public.circulations where date = '2099-12-31' and numero = 12) = 'public'
  then raise notice 'OK — la descente appariée (12) reste publique';
  else raise exception 'ÉCHEC — definir_acces a propagé à la course appariée'; end if;

  -- ⚠ LE TEST QUI COMPTE, deuxième moitié. Admin a gagné le droit de
  --   privatiser ; il ne doit RIEN avoir gagné d'autre sur cette ligne. Les
  --   quatre colonnes ci-dessous sont celles qui décident de ce qui s'affiche
  --   dans les six gares.
  begin
    update public.circulations set statut = 'retard', retard_min = 5, terminus = 'bellevue'
     where date = '2099-12-31' and numero = 11;
    get diagnostics touchees = row_count;
    if touchees > 0 then
      raise exception 'ÉCHEC — admin : privatiser lui a ouvert le STATUT d''un train de grille';
    end if;
    raise notice 'OK — admin : le statut du TRAIN 11 lui reste invisible en écriture';
  exception when insufficient_privilege then
    raise notice 'OK — admin : modifier le statut d''un train de grille lui est refusé';
  end;

  begin
    update public.circulations set passages = '[]'::jsonb
     where date = '2099-12-31' and numero = 11;
    get diagnostics touchees = row_count;
    if touchees > 0 then
      raise exception 'ÉCHEC — admin : a pu réécrire les PASSAGES d''un train de grille';
    end if;
    raise notice 'OK — admin : les passages du TRAIN 11 lui restent fermés';
  exception when insufficient_privilege then
    raise notice 'OK — admin : réécrire les passages lui est refusé';
  end;

  -- Un UPDATE DIRECT de `acces`, hors de la fonction, doit échouer lui aussi :
  -- c'est ce qui prouve qu'AUCUNE politique RLS n'a été ajoutée et que la
  -- fonction est bien la seule porte.
  begin
    update public.circulations set acces = 'mixte'
     where date = '2099-12-31' and numero = 11;
    get diagnostics touchees = row_count;
    if touchees > 0 then
      raise exception 'ÉCHEC — admin : a écrit `acces` en direct, une politique RLS a été ajoutée';
    end if;
    raise notice 'OK — admin : l''écriture directe de `acces` ne trouve aucune ligne';
  exception when insufficient_privilege then
    raise notice 'OK — admin : l''écriture directe de `acces` lui est refusée';
  end;

  -- Valeur hors des trois états : refusée par la fonction, avant la contrainte.
  begin
    perform public.definir_acces('2099-12-31', 11, 'gratuit', null);
    raise exception 'ÉCHEC — definir_acces a accepté un accès inconnu';
  exception when others then
    raise notice 'OK — definir_acces refuse un accès hors des trois états';
  end;

  -- -----------------------------------------------------------------------
  -- LE COMMANDITAIRE NE S'EFFACE PAS PAR OMISSION (relecture du 12/09/2026)
  -- -----------------------------------------------------------------------
  -- La fonction écrit DEUX colonnes. Tant que `p_commanditaire` portait
  -- `default null`, un appel à trois arguments réussissait et effaçait la
  -- seconde — sans erreur, sans trace lisible, et sans que rien ne le montre
  -- avant le jour où l'on chercherait qui avait affrété la course.
  --
  -- (a) La valeur transmise est CONSERVÉE.
  perform public.definir_acces('2099-12-31', 11, 'prive', 'Comité d''entreprise');
  if (select commanditaire from public.circulations where date = '2099-12-31' and numero = 11)
     = 'Comité d''entreprise'
  then raise notice 'OK — le commanditaire transmis est conservé';
  else raise exception 'ÉCHEC — definir_acces a effacé le commanditaire qu''on lui a passé'; end if;

  -- (b) Changer l'accès en REPASSANT le commanditaire courant ne le perd pas.
  perform public.definir_acces('2099-12-31', 11, 'mixte',
    (select commanditaire from public.circulations where date = '2099-12-31' and numero = 11));
  if (select commanditaire from public.circulations where date = '2099-12-31' and numero = 11)
     = 'Comité d''entreprise'
  then raise notice 'OK — changer l''accès laisse le commanditaire intact';
  else raise exception 'ÉCHEC — definir_acces a effacé le commanditaire en changeant l''accès'; end if;

  -- (c) …et l'EFFACEMENT VOULU reste possible : un train qui cesse d'être
  --     affrété doit pouvoir perdre son commanditaire. On ne remplace pas une
  --     perte silencieuse par une valeur ineffaçable — une trace FAUSSE est
  --     pire qu'une trace absente.
  perform public.definir_acces('2099-12-31', 11, 'public', null);
  if (select commanditaire from public.circulations where date = '2099-12-31' and numero = 11) is null
  then raise notice 'OK — un commanditaire peut être effacé quand on le demande';
  else raise exception 'ÉCHEC — le commanditaire est devenu ineffaçable'; end if;

  -- (d) LA MOITIÉ QUI COMPTE : l'appel à trois arguments ne doit plus
  --     EXISTER. `pronargdefaults` le dit sans avoir à tenter l'appel — un
  --     `perform` à trois arguments échouerait de la même façon avant et
  --     après le correctif (avant : il réussit et efface ; après : « function
  --     does not exist »), et ne distinguerait donc rien.
  if (select pronargdefaults from pg_proc
       where oid = 'public.definir_acces(date, int, text, text)'::regprocedure) = 0
  then raise notice 'OK — definir_acces n''a aucun paramètre à valeur par défaut';
  else raise exception 'ÉCHEC — definir_acces accepte un appel qui OMET le commanditaire : cet appel l''efface';
  end if;

  -- On remet la course dans l'état attendu par la suite de la recette.
  perform public.definir_acces('2099-12-31', 11, 'prive', 'Comité d''entreprise');

  -- La SUPERVISION, elle, garde tout : elle écrit les spéciaux comme le reste.
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_sup, 'role', 'authenticated')::text, true);
  update public.circulations set commanditaire = 'Affrètement (recette)'
   where date = '2099-12-31' and numero = 201;
  get diagnostics touchees = row_count;
  if touchees = 1 then raise notice 'OK — supervision : modifie aussi un train spécial';
  else raise exception 'ÉCHEC — supervision : le train spécial lui échappe'; end if;

  -- Elle emprunte la MÊME porte que l'admin pour l'accès, bien qu'elle pût
  -- écrire directement : deux chemins pour la même commande, ce sont deux
  -- règles à tenir d'accord, et l'une des deux finit par dériver.
  if public.definir_acces('2099-12-31', 11, 'mixte', 'Comité d''entreprise') = 1
  then raise notice 'OK — supervision : passe le TRAIN 11 en mixte par definir_acces';
  else raise exception 'ÉCHEC — supervision : definir_acces lui est refusé'; end if;

  -- La CAISSE n'écrit toujours rien dans cette table, spécial compris.
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_caisse, 'role', 'authenticated')::text, true);
  begin
    update public.circulations set commanditaire = 'Caisse'
     where date = '2099-12-31' and numero = 201;
    get diagnostics touchees = row_count;
    if touchees > 0 then
      raise exception 'ÉCHEC — caisse : a pu modifier un train spécial';
    end if;
    raise notice 'OK — caisse : le train spécial lui est invisible en écriture';
  exception when insufficient_privilege then
    raise notice 'OK — caisse : modifier un train spécial lui est refusé';
  end;

  -- …ET elle ne privatise rien non plus (§3 du lot du 12/09/2026). C'est la
  -- raison d'être de la table `affluence` : le guichet n'écrit JAMAIS dans
  -- `circulations`, d'où sortent tous les horaires affichés en gare. Le
  -- refus vient du CORPS de la fonction, qui s'exécute avec les droits de son
  -- propriétaire — RLS ne la protège plus, c'est donc le seul endroit où ce
  -- contrôle puisse vivre, et le seul endroit où son absence se verrait.
  begin
    perform public.definir_acces('2099-12-31', 11, 'prive', 'Caisse');
    raise exception 'ÉCHEC — caisse : a pu privatiser une course';
  exception
    when insufficient_privilege then
      raise notice 'OK — caisse : privatiser une course lui est refusé';
    when others then
      if sqlerrm like '%permission denied: definir_acces%' then
        raise notice 'OK — caisse : privatiser une course lui est refusé';
      else
        raise;
      end if;
  end;

  -- (b) La caisse : le bandeau, les médias, la COMMANDE de son écran — et
  --     rien de l'exploitation ni des comptes (élargissement du 06/09/2026).
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_caisse, 'role', 'authenticated')::text, true);

  update public.params set valeur = '90'::jsonb where cle = 'vitesse_ticker_px_s';
  get diagnostics touchees = row_count;
  if touchees = 1 then raise notice 'OK — caisse : règle la vitesse du bandeau';
  else raise exception 'ÉCHEC — caisse : n''a pas pu régler la vitesse du bandeau'; end if;

  -- CE QU'ELLE GAGNE. Médias : la FICHE…
  insert into public.medias (nom, type, chemin, duree_s)
    values ('recette-roles-media', 'image', 'recette-roles/essai.png', 8);
  get diagnostics touchees = row_count;
  if touchees = 1 then raise notice 'OK — caisse : dépose un média';
  else raise exception 'ÉCHEC — caisse : n''a pas pu déposer un média'; end if;

  update public.medias set actif = false where nom = 'recette-roles-media';
  get diagnostics touchees = row_count;
  if touchees = 1 then raise notice 'OK — caisse : retire un média de l''affichage';
  else raise exception 'ÉCHEC — caisse : n''a pas pu retirer un média'; end if;

  delete from public.medias where nom = 'recette-roles-media';
  get diagnostics touchees = row_count;
  if touchees = 1 then raise notice 'OK — caisse : supprime un média';
  else raise exception 'ÉCHEC — caisse : n''a pas pu supprimer un média'; end if;

  -- …et le CYCLE d'affichage, l'autre moitié du même droit. On vise
  -- `duree_horaires_s` et non `mode_medias` : seule la première est amorcée
  -- par seed.sql, et un UPDATE sur une clé ABSENTE toucherait zéro ligne —
  -- ce qui se lirait comme un refus RLS alors que la politique est correcte.
  update public.params set valeur = '20'::jsonb where cle = 'duree_horaires_s';
  get diagnostics touchees = row_count;
  if touchees = 1 then raise notice 'OK — caisse : règle la durée du cycle des médias';
  else raise exception 'ÉCHEC — caisse : n''a pas pu régler la durée du cycle'; end if;

  -- AFFLUENCE : le guichet constate au comptoir qu'il ne vend plus. C'est
  -- pour cette écriture-là que la table est séparée de `circulations`, qui
  -- lui reste fermée (contrôlé quelques lignes plus bas).
  insert into public.affluence (date, numero, niveau) values ('2099-12-31', 9, 'limite');
  get diagnostics touchees = row_count;
  if touchees = 1 then raise notice 'OK — caisse : déclare un train aux dernières places';
  else raise exception 'ÉCHEC — caisse : n''a pas pu déclarer l''affluence'; end if;

  -- La signature vient du JETON, jamais du client : le déclencheur l'impose.
  select count(*) into n from public.affluence
   where date = '2099-12-31' and numero = 9 and maj_par = 'test-caisse@exemple.invalid';
  if n = 1 then raise notice 'OK — affluence : signée avec l''adresse du jeton';
  else raise exception 'ÉCHEC — affluence : maj_par ne porte pas l''adresse de l''appelant'; end if;

  -- LA FORME EXACTE QUE LE FRONT ENVOIE, et non un `update` simple. Le code
  -- fait un UPSERT, que PostgREST traduit en `on conflict … do update set
  -- date = …, numero = …, niveau = …` : les colonnes de CLÉ sont réécrites.
  -- Cette recette est passée au vert le 10/09/2026 avec un `update set
  -- niveau` pendant que la production refusait l'écriture — elle éprouvait
  -- une instruction que l'application n'émet jamais.
  insert into public.affluence (date, numero, niveau) values ('2099-12-31', 9, 'complet')
    on conflict (date, numero) do update
    set date = excluded.date, numero = excluded.numero, niveau = excluded.niveau;
  get diagnostics touchees = row_count;
  if touchees = 1 then raise notice 'OK — caisse : passe le train à complet (upsert du front)';
  else raise exception 'ÉCHEC — caisse : n''a pas pu passer le train à complet'; end if;

  -- L'ÉCRAN DE GARE lit sans compte. C'est la moitié qui casserait l'affichage
  -- en gare si elle manquait, et elle n'était contrôlée pour aucune table.
  execute 'set local role anon';
  select count(*) into n from public.affluence where date = '2099-12-31' and numero = 9;
  if n = 1 then raise notice 'OK — anonyme : l''écran de gare lit l''affluence';
  else raise exception 'ÉCHEC — anonyme : l''écran ne lit pas l''affluence (% ligne(s))', n; end if;

  -- …mais PAS l'adresse de l'agent qui a déclaré. `anon`, c'est la clé
  -- publiable : tout Internet. Relevé le 10/09/2026 sur la base, après
  -- exécution — le script accordait la lecture de TOUTES les colonnes.
  begin
    perform maj_par from public.affluence where date = '2099-12-31' and numero = 9;
    raise exception 'ÉCHEC — anonyme : a pu lire l''adresse de l''agent (maj_par)';
  exception when insufficient_privilege then
    raise notice 'OK — anonyme : l''adresse de l''agent lui est refusée';
  end;

  begin
    insert into public.affluence (date, numero, niveau) values ('2099-12-31', 9, 'limite');
    raise exception 'ÉCHEC — anonyme : a pu déclarer un train complet';
  exception when insufficient_privilege then
    raise notice 'OK — anonyme : l''écriture de l''affluence lui est refusée';
  end;

  -- CIRCULATIONS : l'écran de gare lit la journée sans compte. Deux critères
  -- SÉPARÉS, et c'est leur confusion qui avait laissé passer la fuite de
  -- `affluence.maj_par` : « la colonne n'apparaît nulle part » n'est PAS le
  -- critère — elle doit apparaître pour `authenticated`, c'est la supervision.
  --
  -- (a) l'écran lit ce qu'il affiche. Les colonnes sont énumérées comme le
  --     front les énumère : un `select *` passerait ici et échouerait en gare.
  select count(*) into n from (
    select date, numero, sens, express, facultatif, facultatif_actif, velos, rame,
           terminus, statut, retard_min, motif, sans_voyageurs, supplementaire,
           passages, depart_reel
      from public.circulations where date = '2099-12-31' and numero = 9
  ) x;
  if n = 1 then raise notice 'OK — anonyme : l''écran de gare lit la circulation';
  else raise exception 'ÉCHEC — anonyme : l''écran ne lit pas la circulation (% ligne(s))', n; end if;

  -- (b) …mais PAS le commanditaire du train spécial. `anon`, c'est la clé
  --     publiable : tout Internet saurait pour qui roule un train affrété.
  begin
    perform commanditaire from public.circulations where date = '2099-12-31' and numero = 9;
    raise exception 'ÉCHEC — anonyme : a pu lire le commanditaire d''un train';
  exception when insufficient_privilege then
    raise notice 'OK — anonyme : le commanditaire lui est refusé';
  end;

  -- (c) `select *` doit ÉCHOUER pour l'anonyme, et c'est voulu : c'est ce qui
  --     garantit qu'aucune colonne ajoutée plus tard ne lui parviendra par
  --     inadvertance. Si ce contrôle passe un jour, c'est que le `revoke` a
  --     été perdu — et le commanditaire avec lui.
  begin
    perform * from public.circulations where date = '2099-12-31' and numero = 9;
    raise exception 'ÉCHEC — anonyme : lit la table entière (le revoke a disparu)';
  exception when insufficient_privilege then
    raise notice 'OK — anonyme : la lecture en bloc lui est refusée';
  end;

  execute 'set local role authenticated';
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_caisse, 'role', 'authenticated')::text, true);

  -- Le COMMANDITAIRE, lui, se lit et s'écrit depuis un compte : c'est la
  -- moitié qu'un contrôle « la colonne n'apparaît nulle part » aurait cassée
  -- sans que rien ne le dise. On repasse sous les droits de la SUPERVISION —
  -- la caisse n'écrit jamais dans `circulations`, et ce refus-là est déjà
  -- contrôlé plus haut.
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_sup, 'role', 'authenticated')::text, true);
  update public.circulations set commanditaire = 'Recette RLS'
   where date = '2099-12-31' and numero = 9;
  get diagnostics touchees = row_count;
  if touchees = 1 then raise notice 'OK — supervision : renseigne le commanditaire';
  else raise exception 'ÉCHEC — supervision : n''a pas pu renseigner le commanditaire'; end if;

  select count(*) into n from public.circulations
   where date = '2099-12-31' and numero = 9 and commanditaire = 'Recette RLS';
  if n = 1 then raise notice 'OK — supervision : relit le commanditaire';
  else raise exception 'ÉCHEC — supervision : ne relit pas le commanditaire'; end if;

  -- Et le journal l'a tracé : c'est la donnée qu'on cherchera le jour où l'on
  -- se demandera qui a demandé quoi.
  select count(*) into n from public.journal_exploitation
   where table_cible = 'circulations' and champ = 'commanditaire';
  if n >= 1 then raise notice 'OK — journal : le commanditaire est tracé';
  else raise exception 'ÉCHEC — journal : le changement de commanditaire n''est pas tracé'; end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', u_caisse, 'role', 'authenticated')::text, true);

  -- Retour à la normale = SUPPRESSION : l'absence de ligne vaut « places
  -- disponibles », il n'y a pas de troisième niveau.
  delete from public.affluence where date = '2099-12-31' and numero = 9;
  get diagnostics touchees = row_count;
  if touchees = 1 then raise notice 'OK — caisse : remet le train à places disponibles';
  else raise exception 'ÉCHEC — caisse : n''a pas pu remettre le train à la normale'; end if;

  -- Commander son écran : recharger, mettre en veille, ajuster sa vitesse.
  update public.ecrans set recharger_demande_at = now() where id = 'recette-roles-1';
  get diagnostics touchees = row_count;
  if touchees = 1 then raise notice 'OK — caisse : recharge un écran';
  else raise exception 'ÉCHEC — caisse : n''a pas pu recharger un écran'; end if;

  update public.ecrans set veille_debut = '21:00', veille_fin = '06:00'
    where id = 'recette-roles-1';
  get diagnostics touchees = row_count;
  if touchees = 1 then raise notice 'OK — caisse : règle la veille de son poste';
  else raise exception 'ÉCHEC — caisse : n''a pas pu régler la veille du poste'; end if;

  -- CE QU'ELLE NE GAGNE PAS. Cette moitié compte autant : un élargissement
  -- qui ouvre trop est un incident, pas un détail de finition.
  update public.jours set terminus_bellevue_a_partir_du_train = 1 where date = '2099-12-31';
  get diagnostics touchees = row_count;
  if touchees = 0 then raise notice 'OK — caisse : les circulations lui sont refusées';
  else raise exception 'ÉCHEC — caisse : a pu écrire une journée'; end if;

  -- Paramètres d'EXPLOITATION : le délai « à quai » reste au chef d'exploitation.
  update public.params set valeur = '300'::jsonb where cle = 'a_quai_origine_s';
  get diagnostics touchees = row_count;
  if touchees = 0 then raise notice 'OK — caisse : le délai « à quai » lui est refusé';
  else raise exception 'ÉCHEC — caisse : a pu régler le délai « à quai »'; end if;

  -- …comme les périodes d'ouverture du site web (même upsert que le front).
  begin
    insert into public.params (cle, valeur)
      values ('periodes_exploitation', '[{"du":"2026-01-01","au":"2026-01-02"}]'::jsonb)
      on conflict (cle) do update set valeur = excluded.valeur;
    raise exception 'ÉCHEC — caisse : a pu écrire les périodes d''ouverture';
  exception when insufficient_privilege then
    raise notice 'OK — caisse : les périodes d''ouverture lui sont refusées';
  end;

  -- Paramètres TECHNIQUES : la veille GLOBALE n'est pas la veille d'un poste.
  update public.params set valeur = '{"debut":"22:00","fin":"05:00"}'::jsonb
    where cle = 'veille_nuit';
  get diagnostics touchees = row_count;
  if touchees = 0 then raise notice 'OK — caisse : la veille de nuit globale lui est refusée';
  else raise exception 'ÉCHEC — caisse : a pu régler la veille de nuit globale'; end if;

  -- Listes d'exploitation : machines, motifs, états du ciel.
  -- ⚠ Sur une table VIDE, un UPDATE touche zéro ligne et ce contrôle passerait
  -- sans rien contrôler. On exige donc d'abord qu'il y ait quelque chose à
  -- refuser (la lecture, elle, est publique).
  select count(*) into touchees from public.machines;
  if touchees = 0 then
    raise exception 'RECETTE INVALIDE — aucune rame en base : le refus testé ci-dessous serait vide. Jouer supabase/seed.sql d''abord.';
  end if;
  update public.machines set en_service = true where nom is not null;
  get diagnostics touchees = row_count;
  if touchees = 0 then raise notice 'OK — caisse : les rames lui sont refusées';
  else raise exception 'ÉCHEC — caisse : a pu modifier une rame'; end if;

  -- IDENTITÉ d'un écran : commander n'est pas déclarer.
  begin
    update public.ecrans set gare = 'bellevue' where id = 'recette-roles-1';
    raise exception 'ÉCHEC — caisse : a pu déplacer un écran';
  exception when insufficient_privilege then
    raise notice 'OK — caisse : changer la gare d''un écran lui est refusé';
  end;

  begin
    insert into public.ecrans (id, gare, type) values ('recette-roles-3', 'bellevue', 'ecran');
    raise exception 'ÉCHEC — caisse : a pu déclarer un écran';
  exception when insufficient_privilege then
    raise notice 'OK — caisse : déclarer un écran lui est refusé';
  end;

  delete from public.ecrans where id = 'recette-roles-1';
  get diagnostics touchees = row_count;
  if touchees = 0 then raise notice 'OK — caisse : oublier un écran lui est refusé';
  else raise exception 'ÉCHEC — caisse : a pu oublier un écran'; end if;

  -- COMPTES et rôles : rien, comme avant.
  update public.profils set nom = 'Renommé par la caisse' where user_id = u_sup;
  get diagnostics touchees = row_count;
  if touchees = 0 then raise notice 'OK — caisse : renommer un compte lui est refusé';
  else raise exception 'ÉCHEC — caisse : a pu renommer un compte'; end if;

  begin
    insert into public.profils_roles (user_id, role) values (u_sansrole, 'caisse');
    raise exception 'ÉCHEC — caisse : a pu attribuer un rôle';
  exception when insufficient_privilege or check_violation then
    raise notice 'OK — caisse : attribuer un rôle lui est refusé';
  end;

  -- (c) Le technique protège la base, il ne conduit pas l'exploitation.
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_technique, 'role', 'authenticated')::text, true);

  update public.params set valeur = '{"debut":"20:00","fin":"05:00"}'::jsonb where cle = 'veille_nuit';
  get diagnostics touchees = row_count;
  if touchees = 1 then raise notice 'OK — technique : règle la veille de nuit globale';
  else raise exception 'ÉCHEC — technique : n''a pas pu régler la veille de nuit'; end if;

  update public.jours set terminus_bellevue_a_partir_du_train = 1 where date = '2099-12-31';
  get diagnostics touchees = row_count;
  if touchees = 0 then raise notice 'OK — technique : modifier un terminus lui est refusé';
  else raise exception 'ÉCHEC — technique : a pu modifier un terminus'; end if;

  -- Affluence : c'est un fait d'exploitation commerciale, pas un réglage
  -- d'infrastructure. Contrôlé AVANT la réinitialisation ci-dessous, qui
  -- supprime la journée et donc la circulation référencée.
  begin
    insert into public.affluence (date, numero, niveau) values ('2099-12-31', 9, 'complet');
    raise exception 'ÉCHEC — technique : a pu déclarer un train complet';
  exception when insufficient_privilege then
    raise notice 'OK — technique : déclarer l''affluence lui est refusé';
  end;

  -- Privatiser une course non plus : c'est une décision commerciale, pas un
  -- réglage d'infrastructure (décision du 12/09/2026 — admin et supervision,
  -- ni la caisse ni le technique).
  begin
    perform public.definir_acces('2099-12-31', 9, 'prive', null);
    raise exception 'ÉCHEC — technique : a pu privatiser une course';
  exception
    when insufficient_privilege then
      raise notice 'OK — technique : privatiser une course lui est refusé';
    when others then
      if sqlerrm like '%permission denied: definir_acces%' then
        raise notice 'OK — technique : privatiser une course lui est refusé';
      else
        raise;
      end if;
  end;

  -- …mais il réinitialise une journée (supprimer puis régénérer).
  delete from public.jours where date = '2099-12-31';
  get diagnostics touchees = row_count;
  if touchees = 1 then raise notice 'OK — technique : réinitialise une journée';
  else raise exception 'ÉCHEC — technique : n''a pas pu supprimer une journée'; end if;

  insert into public.jours (date, grille_version) values ('2099-12-31', 'recette-roles');
  raise notice 'OK — technique : régénère la journée supprimée';

  -- …et il ne touche pas au bandeau voyageurs.
  begin
    insert into public.messages (texte_fr) values ('Message posé par le technique');
    raise exception 'ÉCHEC — technique : a pu écrire un message voyageurs';
  exception when insufficient_privilege then
    raise notice 'OK — technique : le bandeau voyageurs lui est refusé';
  end;

  -- (d) Journal : les lignes de rôles ne regardent que ceux qui gèrent les comptes.
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_sup, 'role', 'authenticated')::text, true);
  select count(*) into n from public.journal_exploitation where table_cible = 'profils_roles';
  if n = 0 then
    raise notice 'OK — supervision : ne lit pas les lignes de rôles du journal';
  else
    raise exception 'ÉCHEC — supervision : a lu % ligne(s) de rôles du journal', n;
  end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', u_admin, 'role', 'authenticated')::text, true);
  select count(*) into n from public.journal_exploitation where table_cible = 'profils_roles';
  if n > 0 then
    raise notice 'OK — admin : lit les lignes de rôles du journal (% ligne(s))', n;
  else
    raise exception 'ÉCHEC — admin : ne voit aucune ligne de rôle alors que la recette en a créé';
  end if;

  -- (e) La purge du journal est réservée au technique.
  begin
    perform private.purge_journal_exploitation(999);
    raise exception 'ÉCHEC — un admin a pu lancer la purge du journal';
  exception when insufficient_privilege then
    raise notice 'OK — la purge du journal est refusée hors rôle technique';
  end;

  -------------------------------------------------------------------------
  -- 4 bis. ONGLETS VISIBLES PAR RÔLE — l'invariant, démontré en base
  -------------------------------------------------------------------------
  -- CE QU'IL FAUT PROUVER : masquer un onglet ne change RIEN à ce que RLS
  -- accepte ou refuse. C'est un rangement d'interface, pas une permission.
  -- Si un seul de ces cas basculait, la table serait devenue une barrière de
  -- sécurité par accident — et une barrière que l'exploitant règle lui-même,
  -- sans revue, est la pire de toutes.

  -- Cette section suppose la migration 2026-09-onglets-par-role.sql. Sur une
  -- base qui ne l'a pas encore reçue, on le DIT et on saute — plutôt que
  -- d'échouer sur « relation inexistante », message qui n'apprend rien.
  if to_regclass('public.onglets_par_role') is null then
    raise notice 'IGNORÉ — table onglets_par_role absente : jouer supabase/migrations/2026-09-onglets-par-role.sql pour éprouver cette section.';
  else

  -- (a) Le réglage est réservé au technique.
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_admin, 'role', 'authenticated')::text, true);
  begin
    insert into public.onglets_par_role (role, onglet) values ('caisse', 'parametres');
    raise exception 'ÉCHEC — un admin a pu régler la visibilité des onglets';
  exception when insufficient_privilege then
    raise notice 'OK — régler les onglets est refusé hors rôle technique';
  end;

  -- (b) Référence : ce que la caisse peut écrire AVANT tout masquage. Sans ce
  --     témoin, le cas (d) ne prouverait rien — il passerait aussi si la
  --     caisse n'avait JAMAIS pu écrire.
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_caisse, 'role', 'authenticated')::text, true);
  update public.params set valeur = '95'::jsonb where cle = 'vitesse_ticker_px_s';
  get diagnostics touchees = row_count;
  if touchees <> 1 then
    raise exception 'RECETTE INVALIDE — la caisse ne peut déjà plus régler le bandeau ; le cas (d) ne prouverait rien.';
  end if;

  -- (c) Le technique masque à la caisse l'onglet Bandeau, celui de son métier.
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_technique, 'role', 'authenticated')::text, true);
  delete from public.onglets_par_role where role = 'caisse' and onglet = 'bandeau';
  get diagnostics touchees = row_count;
  if touchees = 1 then raise notice 'OK — technique : masque un onglet';
  else raise exception 'ÉCHEC — technique : n''a pas pu masquer un onglet (ligne absente du seed ?)'; end if;

  -- (d) LE POINT DE TOUTE LA SECTION : la caisse écrit toujours.
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_caisse, 'role', 'authenticated')::text, true);
  update public.params set valeur = '85'::jsonb where cle = 'vitesse_ticker_px_s';
  get diagnostics touchees = row_count;
  if touchees = 1 then
    raise notice 'OK — masquer un onglet ne retire AUCUN droit : la caisse règle toujours le bandeau';
  else
    raise exception 'ÉCHEC — masquer un onglet a retiré un droit : la table est devenue une barrière de sécurité';
  end if;

  -- (e) …et l'inverse : ACCORDER un onglet hors plafond n'ouvre rien.
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_technique, 'role', 'authenticated')::text, true);
  insert into public.onglets_par_role (role, onglet) values ('caisse', 'circulations')
    on conflict do nothing;

  perform set_config('request.jwt.claims',
    json_build_object('sub', u_caisse, 'role', 'authenticated')::text, true);
  update public.jours set terminus_bellevue_a_partir_du_train = 3 where date = '2099-12-31';
  get diagnostics touchees = row_count;
  if touchees = 0 then
    raise notice 'OK — accorder l''onglet Circulations à la caisse n''ouvre AUCUNE écriture';
  else
    raise exception 'ÉCHEC — une ligne d''onglet a ouvert une écriture : l''invariant est rompu';
  end if;

  -- (f) L'auteur du réglage vient du JETON, pas du client.
  if exists (
    select 1 from public.onglets_par_role
     where role = 'caisse' and onglet = 'circulations'
       and regle_par is distinct from 'test-technique@exemple.invalid'
  ) then
    raise exception 'ÉCHEC — regle_par n''a pas été posée depuis le jeton';
  end if;
  raise notice 'OK — l''auteur du réglage est tracé depuis le jeton';

  -- (g) ANTI-ENFERMEMENT : masquer le dernier accès à Utilisateurs est refusé.
  --     Le déclencheur est DIFFÉRÉ : il tombe à la fin du bloc englobant, pas
  --     sur le DELETE lui-même. D'où le sous-bloc, qui joue le rôle du COMMIT.
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_technique, 'role', 'authenticated')::text, true);
  begin
    delete from public.onglets_par_role where role = 'technique' and onglet = 'utilisateurs';
    -- Force la vérification des contraintes différées SANS clore la
    -- transaction : c'est exactement ce que ferait le COMMIT.
    set constraints all immediate;
    raise exception 'ÉCHEC — le dernier accès à l''onglet Utilisateurs a pu être masqué';
  exception when check_violation then
    raise notice 'OK — masquer le dernier accès à Utilisateurs est refusé';
  end;
  set constraints all deferred;

  -- (h) Remise en état de ce que cette section a bousculé : la recette ne
  --     laisse RIEN derrière elle, réglages compris.
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_technique, 'role', 'authenticated')::text, true);
  delete from public.onglets_par_role where role = 'caisse' and onglet = 'circulations';
  insert into public.onglets_par_role (role, onglet) values ('caisse', 'bandeau')
    on conflict do nothing;
  end if;

  execute 'reset role';

  -------------------------------------------------------------------------
  -- 4 ter. Bulletin journalier (13/12/2026) — trois tables qui portent des
  --        noms du personnel : `anon` ne lit RIEN, la caisse lit et n'écrit
  --        pas, le technique seul ne voit rien. Après
  --        migrations/2026-12-bulletin-journalier.sql.
  -------------------------------------------------------------------------
  -- (a) La supervision importe une ligne de planning et écrit un bulletin.
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_sup, 'role', 'authenticated',
                      'email', 'test-supervision@exemple.invalid')::text, true);
  execute 'set local role authenticated';
  insert into public.planning_affectations (date, nom, section, code, formation, rang, source)
    values ('2099-12-31', 'AGENT RECETTE', 'conducteurs', 'R1', false, 3, 'recette');
  insert into public.bulletins (date, service, redacteur, exporte_le)
    values ('2099-12-31', 'hiver', 'TS', now())
    on conflict (date) do update set date = excluded.date, service = excluded.service,
      redacteur = excluded.redacteur, exporte_le = excluded.exporte_le;
  if (select importe_par from public.planning_affectations
       where date = '2099-12-31' and nom = 'AGENT RECETTE') = 'test-supervision@exemple.invalid'
     and (select exporte_par from public.bulletins where date = '2099-12-31')
         = 'test-supervision@exemple.invalid'
  then raise notice 'OK — supervision : importe et exporte, signatures posées depuis le jeton';
  else raise exception 'ÉCHEC — supervision : signature du planning ou du bulletin absente'; end if;
  update public.roulements set trains = trains where service = 'hiver' and libelle = 'RV';
  get diagnostics touchees = row_count;
  if touchees = 1 then raise notice 'OK — supervision : règle la table des roulements';
  else raise exception 'ÉCHEC — supervision : ne peut pas régler les roulements'; end if;
  execute 'reset role';

  -- (b) La caisse LIT…
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_caisse, 'role', 'authenticated',
                      'email', 'test-caisse@exemple.invalid')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.planning_affectations where date = '2099-12-31';
  if n = 1 and exists (select 1 from public.bulletins where date = '2099-12-31')
     and exists (select 1 from public.roulements where service = 'hiver')
  then raise notice 'OK — caisse : lit le planning, le bulletin et les roulements';
  else raise exception 'ÉCHEC — caisse : ne lit pas le bulletin (% ligne(s) de planning)', n; end if;
  -- …et la BASE lui refuse toute écriture (pas seulement l'interface).
  begin
    insert into public.planning_affectations (date, nom, section, code)
      values ('2099-12-31', 'AGENT CAISSE', 'caisses', 'FA');
    raise exception 'ÉCHEC — caisse : a pu écrire dans le planning';
  exception when insufficient_privilege then
    raise notice 'OK — caisse : écrire dans le planning lui est refusé';
  end;
  delete from public.planning_affectations where date = '2099-12-31';
  get diagnostics touchees = row_count;
  if touchees = 0 then raise notice 'OK — caisse : supprimer le planning lui est refusé (0 ligne)';
  else raise exception 'ÉCHEC — caisse : a supprimé % ligne(s) du planning', touchees; end if;
  update public.bulletins set redacteur = 'XX' where date = '2099-12-31';
  get diagnostics touchees = row_count;
  if touchees = 0 then raise notice 'OK — caisse : modifier le bulletin lui est refusé (0 ligne)';
  else raise exception 'ÉCHEC — caisse : a modifié le bulletin'; end if;
  begin
    insert into public.bulletins (date, redacteur) values ('2099-12-30', 'XX');
    raise exception 'ÉCHEC — caisse : a pu créer un bulletin';
  exception when insufficient_privilege then
    raise notice 'OK — caisse : créer un bulletin lui est refusé';
  end;
  update public.roulements set trains = '[]' where service = 'hiver';
  get diagnostics touchees = row_count;
  if touchees = 0 then raise notice 'OK — caisse : régler les roulements lui est refusé (0 ligne)';
  else raise exception 'ÉCHEC — caisse : a modifié % roulement(s)', touchees; end if;
  execute 'reset role';

  -- (c) Le technique SEUL ne voit rien.
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_technique, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select (select count(*) from public.planning_affectations)
       + (select count(*) from public.bulletins)
       + (select count(*) from public.roulements) into n;
  if n = 0 then raise notice 'OK — technique seul : ne voit ni planning, ni bulletin, ni roulements';
  else raise exception 'ÉCHEC — technique seul : voit % ligne(s) du bulletin', n; end if;
  execute 'reset role';

  -- (d) L'anonyme (les écrans de gare) : RIEN, pas même la forme.
  execute 'set local role anon';
  begin
    perform 1 from public.planning_affectations limit 1;
    raise exception 'ÉCHEC — anonyme : a pu lire le planning (des noms du personnel)';
  exception when insufficient_privilege then
    raise notice 'OK — anonyme : le planning lui est refusé';
  end;
  begin
    perform 1 from public.bulletins limit 1;
    raise exception 'ÉCHEC — anonyme : a pu lire les bulletins';
  exception when insufficient_privilege then
    raise notice 'OK — anonyme : les bulletins lui sont refusés';
  end;
  begin
    perform 1 from public.roulements limit 1;
    raise exception 'ÉCHEC — anonyme : a pu lire les roulements';
  exception when insufficient_privilege then
    raise notice 'OK — anonyme : les roulements lui sont refusés';
  end;
  execute 'reset role';

  -------------------------------------------------------------------------
  -- 5. Garde-fou : il reste toujours un technique et un admin
  -------------------------------------------------------------------------
  -- ⚠ REDEVENIR « SANS VISAGE ». `reset role` remet le rôle Postgres, mais
  --   LAISSE le jeton posé : `auth.uid()` désigne encore le dernier compte
  --   incarné, et le déclencheur d'attribution lui applique la matrice — un
  --   administrateur ne retire pas un rôle « technique », fût-ce depuis
  --   l'éditeur SQL. C'est le bon comportement du modèle, et c'est ce qui
  --   faisait échouer cette section : il faut effacer le jeton, PUIS
  --   revendiquer l'écriture système, comme le ferait un dépannage réel.
  perform set_config('request.jwt.claims', '', true);
  perform set_config('tmb.attribution_systeme', 'secours', true);

  -- Les déclencheurs de quorum sont DIFFÉRÉS (vérifiés au commit) : on force
  -- leur évaluation avec « set constraints all immediate ».
  begin
    delete from public.profils_roles where role = 'technique';
    execute 'set constraints all immediate';
    raise exception 'ÉCHEC — tous les rôles « technique » ont pu être retirés';
  exception when check_violation then
    raise notice 'OK — impossible de retirer le DERNIER rôle « technique »';
  end;

  begin
    delete from public.profils_roles where role = 'admin';
    execute 'set constraints all immediate';
    raise exception 'ÉCHEC — tous les rôles « admin » ont pu être retirés';
  exception when check_violation then
    raise notice 'OK — impossible de retirer le DERNIER rôle « admin »';
  end;

  -- Retirer UN détenteur quand il en reste d'autres : accepté.
  begin
    delete from public.profils_roles where user_id = u_cumul and role = 'technique';
    execute 'set constraints all immediate';
    raise notice 'OK — retirer un technique quand il en reste un autre : accepté';
  exception when check_violation then
    raise exception 'ÉCHEC — le retrait d''un technique non-dernier a été refusé';
  end;

  -- Désactiver tous les comptes techniques : refusé.
  begin
    update public.profils set actif = false
     where user_id in (select user_id from public.profils_roles where role = 'technique');
    execute 'set constraints all immediate';
    raise exception 'ÉCHEC — tous les comptes techniques ont pu être désactivés';
  exception when check_violation then
    raise notice 'OK — impossible de désactiver le DERNIER compte technique';
  end;

  -- Supprimer le compte Auth du dernier technique : la cascade rencontre le
  -- même garde-fou (c'est le chemin du tableau de bord Supabase).
  -- ⚠ Ce cas vise TOUS les comptes techniques, VOTRE compte réel compris. Il
  --   s'exécute dans une sous-transaction que l'exception annule : le compte
  --   est rétabli avant la ligne suivante, et le contrôle qui suit le vérifie.
  begin
    delete from auth.users
     where id in (select user_id from public.profils_roles where role = 'technique');
    execute 'set constraints all immediate';
    raise exception 'ÉCHEC — le dernier compte technique a pu être supprimé';
  exception when check_violation then
    raise notice 'OK — impossible de supprimer le DERNIER compte technique (cascade comprise)';
  end;

  -- Ceinture : le compte réel doit être intact. S'il ne l'était pas, on lève
  -- ici — et le bloc entier étant atomique, rien ne serait conservé.
  if not exists (
    select 1 from public.profils_roles pr
    join public.profils p on p.user_id = pr.user_id
    where pr.role = 'technique' and p.actif and not (pr.user_id = any (tous))
  ) then
    raise exception 'ÉCHEC — le compte technique réel n''a pas été rétabli après le test de cascade';
  end if;
  raise notice 'OK — le compte technique réel est intact après les tests de garde-fou';

  -------------------------------------------------------------------------
  -- 6. Écriture « sans visage » : elle doit être revendiquée
  -------------------------------------------------------------------------
  -- On lève la revendication posée en §5 : c'est précisément son ABSENCE que
  -- ce cas éprouve.
  perform set_config('tmb.attribution_systeme', '', true);
  begin
    insert into public.profils_roles (user_id, role) values (u_sansrole, 'technique');
    raise exception 'ÉCHEC — une attribution sans utilisateur connecté est passée sans être revendiquée';
  exception when check_violation then
    raise notice 'OK — une attribution sans utilisateur connecté doit être revendiquée';
  end;

  perform set_config('tmb.attribution_systeme', 'secours', true);
  insert into public.profils_roles (user_id, role) values (u_sansrole, 'technique');
  raise notice 'OK — dépannage SQL revendiqué : attribution acceptée';

  -------------------------------------------------------------------------
  -- 6 bis. Supprimer une grille DÉSACTIVÉE (lot « la correction remplace »)
  -------------------------------------------------------------------------
  -- Aucune migration : la politique « roles: grilles » est `for all`, la
  -- suppression y est donc déjà comprise. Ce bloc le PROUVE, avec l'instruction
  -- EXACTE du front (`supprimerGrille`, src/data/supabase.ts) :
  --   delete from grilles where version = … and actif = false  → returning version
  -- Une politique RLS ne LÈVE pas, elle FILTRE : « refusé » veut dire zéro ligne
  -- (ou, si le droit de table manquait, insufficient_privilege) — le front
  -- passe par exigeLignes() et en fait une erreur lisible par l'agent.
  execute 'reset role';

  -- Quatre grilles de test, DÉSACTIVÉES, posées par le propriétaire de la base.
  insert into public.grilles (version, libelle, contenu, actif, cree_par)
  select v, 'Recette suppression ' || v,
         '{"montees":[],"descentes":[],"gares":[],"periodes":[]}'::jsonb,
         false, 'recette-roles'
    from unnest(array[
      'recette-roles-suppr-technique', 'recette-roles-suppr-admin',
      'recette-roles-suppr-sup', 'recette-roles-suppr-caisse',
      'recette-roles-suppr-anon']) as v;
  -- … et une ACTIVE, pour le garde-fou de la course (le front ajoute `actif = false`).
  insert into public.grilles (version, libelle, contenu, actif, cree_par)
  values ('recette-roles-suppr-active', 'Recette suppression active',
          '{"montees":[],"descentes":[],"gares":[],"periodes":[]}'::jsonb, true, 'recette-roles');

  -- Les trois rôles autorisés : le delete PASSE.
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_technique, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  delete from public.grilles where version = 'recette-roles-suppr-technique' and actif = false;
  get diagnostics touchees = row_count;
  if touchees = 1 then raise notice 'OK — technique : supprime une grille désactivée';
  else raise exception 'ÉCHEC — technique : n''a pas pu supprimer une grille désactivée'; end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', u_admin, 'role', 'authenticated')::text, true);
  delete from public.grilles where version = 'recette-roles-suppr-admin' and actif = false;
  get diagnostics touchees = row_count;
  if touchees = 1 then raise notice 'OK — admin : supprime une grille désactivée';
  else raise exception 'ÉCHEC — admin : n''a pas pu supprimer une grille désactivée'; end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', u_sup, 'role', 'authenticated')::text, true);
  delete from public.grilles where version = 'recette-roles-suppr-sup' and actif = false;
  get diagnostics touchees = row_count;
  if touchees = 1 then raise notice 'OK — supervision : supprime une grille désactivée';
  else raise exception 'ÉCHEC — supervision : n''a pas pu supprimer une grille désactivée'; end if;

  -- La condition `actif = false` protège une grille réactivée entre-temps.
  delete from public.grilles where version = 'recette-roles-suppr-active' and actif = false;
  get diagnostics touchees = row_count;
  if touchees = 0 then raise notice 'OK — supervision : une grille ACTIVE n''est pas supprimée (actif = false)';
  else raise exception 'ÉCHEC — supervision : a supprimé une grille active'; end if;

  -- Sans droit (caisse) : le delete est REFUSÉ — zéro ligne, la grille subsiste.
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_caisse, 'role', 'authenticated')::text, true);
  begin
    delete from public.grilles where version = 'recette-roles-suppr-caisse' and actif = false;
    get diagnostics touchees = row_count;
    if touchees = 0 then raise notice 'OK — caisse : supprimer une grille lui est refusé (0 ligne, RLS filtre)';
    else raise exception 'ÉCHEC — caisse : a pu supprimer une grille'; end if;
  exception when insufficient_privilege then
    raise notice 'OK — caisse : supprimer une grille lui est refusé';
  end;

  -- Le public (écrans, rôle anon) : même refus.
  execute 'set local role anon';
  begin
    delete from public.grilles where version = 'recette-roles-suppr-anon' and actif = false;
    get diagnostics touchees = row_count;
    if touchees = 0 then raise notice 'OK — anonyme : supprimer une grille lui est refusé (0 ligne)';
    else raise exception 'ÉCHEC — anonyme : a pu supprimer une grille'; end if;
  exception when insufficient_privilege then
    raise notice 'OK — anonyme : supprimer une grille lui est refusé';
  end;
  execute 'reset role';

  -- Les deux grilles refusées sont toujours là ; le déclencheur a tracé les trois suppressions.
  if (select count(*) from public.grilles
       where version in ('recette-roles-suppr-caisse', 'recette-roles-suppr-anon',
                         'recette-roles-suppr-active')) = 3
     and (select count(*) from public.grilles where version like 'recette-roles-suppr-%') = 3 then
    raise notice 'OK — les grilles refusées subsistent, les trois autorisées ont disparu';
  else raise exception 'ÉCHEC — l''état des grilles de test après suppression est inattendu'; end if;
  if (select count(distinct cle) from public.journal_exploitation
       where table_cible = 'grilles' and cle like 'recette-roles-suppr-%'
         and cle in ('recette-roles-suppr-technique', 'recette-roles-suppr-admin',
                     'recette-roles-suppr-sup')) = 3 then
    raise notice 'OK — trg_journal_grilles a tracé les trois suppressions';
  else raise exception 'ÉCHEC — une suppression de grille n''a pas été tracée au journal'; end if;

  -------------------------------------------------------------------------
  -- 7. Nettoyage — la recette ne laisse RIEN derrière elle
  -------------------------------------------------------------------------
  -- La revendication reste posée : supprimer un compte fait tomber ses lignes
  -- de `profils_roles` par cascade, et le déclencheur d'attribution s'applique
  -- à ce chemin comme à tout autre — c'est exactement ce que la §5 vient de
  -- démontrer.
  perform set_config('request.jwt.claims', '', true);
  perform set_config('tmb.attribution_systeme', 'secours', true);

  delete from public.jours where date = '2099-12-31';
  delete from public.planning_affectations where date = '2099-12-31';
  delete from public.bulletins where date in ('2099-12-30', '2099-12-31');
  -- Grilles de test du §6 bis : les trois autorisées sont déjà supprimées (c'est
  -- le cas testé) ; il reste celles que la recette a refusé de supprimer.
  delete from public.grilles where version like 'recette-roles-suppr-%';
  delete from public.ecrans where id like 'recette-roles-%';
  -- La caisse supprime elle-même son média au §4 (c'est le cas testé), et un
  -- échec annule tout le bloc : cette ligne ne rattrape donc rien aujourd'hui.
  -- Elle est là pour que le nettoyage reste COMPLET si le §4 change un jour.
  delete from public.medias where nom = 'recette-roles-media';
  -- Les comptes d'abord : la cascade emporte profils puis profils_roles. Le
  -- quorum reste satisfait, les comptes RÉELS de la base gardant leurs rôles.
  delete from auth.users where id = any (tous);
  delete from public.journal_exploitation
   where cle like 'test-%@exemple.invalid' or qui like 'test-%@exemple.invalid'
      or (table_cible = 'grilles' and cle like 'recette-roles-suppr-%');

  if exists (select 1 from public.profils where user_id = any (tous)) then
    raise exception 'ÉCHEC — des comptes de test subsistent après nettoyage';
  end if;
  perform set_config('tmb.attribution_systeme', '', true);

  raise notice '----------------------------------------------------------------';
  raise notice 'RECETTE COMPLÈTE : tous les cas de la matrice se comportent comme prévu.';
  raise notice 'Les six comptes de test ont été supprimés ; la base est intacte.';
  raise notice '----------------------------------------------------------------';
end $$;

-- =============================================================================
-- APRÈS LA RECETTE — contrôle que rien ne subsiste (0 ligne attendue partout).
-- =============================================================================
--
--   select count(*) from auth.users where email like 'test-%@exemple.invalid';
--   select count(*) from profils      where email like 'test-%@exemple.invalid';
--   select count(*) from jours        where date = '2099-12-31';
--   select count(*) from planning_affectations where date = '2099-12-31';
--   select count(*) from bulletins    where date in ('2099-12-30', '2099-12-31');
--   select count(*) from ecrans       where id like 'recette-roles-%';
--   select count(*) from grilles      where version like 'recette-roles-suppr-%';
--   select count(*) from journal_exploitation where cle like 'recette-roles-suppr-%';
--
-- Si la recette s'est ARRÊTÉE sur une erreur « ÉCHEC — … », tout a été annulé
-- d'un bloc : ces requêtes renvoient 0 elles aussi. Le message dit quel
-- cas a échoué ; corriger, puis relancer la recette entière.
