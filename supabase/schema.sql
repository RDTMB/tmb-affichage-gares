-- =============================================================================
-- TMB — Affichage voyageurs : schéma Supabase (phase 1) — docs/02 §2
-- À exécuter dans l'éditeur SQL du projet Supabase, puis seed.sql.
-- Sécurité : lecture publique (clé « publishable », RLS SELECT anon) ;
-- écritures réservées aux profils actifs selon leurs RÔLES, multiples et
-- cumulables (private.roles_courants(), private.a_le_role()).
-- =============================================================================

-- ---------------------------------------------------------------- tables
create table if not exists jours (
  date date primary key,
  grille_version text not null,                 -- ex : 2026-ete-grand-service
  -- Bascule « Terminus Bellevue à partir du TRAIN N » (docs/01 §2.3) :
  -- numéro de MONTÉE (impair, pair normalisé N-1) ; null = pas de bascule ;
  -- 1 = journée entière (régime hiver). La colonne `terminus` de chaque
  -- circulation reste l'unique source de vérité pour l'affichage.
  terminus_bellevue_a_partir_du_train int,
  -- GARE de cette bascule (« Terminus [gare] à partir du TRAIN N »,
  -- 20/10/2026). NULL = Bellevue : toute ligne d'avant, et tout ce qu'écrit
  -- un front qui ignore la colonne. Le nom de la colonne N est historique.
  terminus_bascule_gare text
    constraint jours_terminus_bascule_gare
    check (terminus_bascule_gare is null or terminus_bascule_gare in ('bellevue','col-de-voza')),
  -- SECTION DE LIGNE EXPLOITÉE ce jour, bornes INCLUSES (travaux, fermeture
  -- d'un tronçon). « Terminus Bellevue » n'en est qu'un cas particulier : la
  -- section est la borne EXTÉRIEURE, la colonne `terminus` d'une circulation
  -- ne peut que réduire davantage, jamais dépasser (docs/01 §2.2).
  gare_debut text not null default 'le-fayet',
  gare_fin   text not null default 'nid-daigle',
  -- Message des gares FERMÉES (hors section). NULL = défaut bilingue
  -- construit sur la section réelle : un écran ne reste jamais muet.
  message_troncon_fr text,
  message_troncon_en text,
  genere_le timestamptz default now(),
  -- L'ORDRE DE LA LIGNE est imposé par la base, pas seulement par
  -- l'interface : une section inversée viderait tous les écrans.
  constraint jours_section_valide check (
    gare_debut in ('le-fayet','saint-gervais','motivon','col-de-voza','bellevue','nid-daigle')
    and gare_fin in ('le-fayet','saint-gervais','motivon','col-de-voza','bellevue','nid-daigle')
    and array_position(
          array['le-fayet','saint-gervais','motivon','col-de-voza','bellevue','nid-daigle'], gare_debut)
      < array_position(
          array['le-fayet','saint-gervais','motivon','col-de-voza','bellevue','nid-daigle'], gare_fin)
  )
);

create table if not exists circulations (
  id uuid primary key default gen_random_uuid(),
  date date not null references jours(date) on delete cascade,
  numero int not null,
  sens text not null check (sens in ('montee','descente')),
  express boolean not null default false,
  facultatif boolean not null default false,
  facultatif_actif boolean not null default false,
  velos boolean not null default false,
  rame text not null,             -- portée par la MONTÉE ; la descente appariée (numero+1) hérite
  terminus text not null default 'nid-daigle'
    constraint circulations_terminus_check
    check (terminus in ('nid-daigle','bellevue','col-de-voza')),
                                  -- porté par la MONTÉE : « bellevue » / « col-de-voza »
                                  -- = rotation limitée ; « nid-daigle » = non limitée
                                  -- (sommet du jour : Bellevue en hiver)
                                  -- (montée express : jamais tronquée, signalée « à traiter »)
  statut text not null default 'ok' check (statut in ('ok','retard','supprime')),
  retard_min int not null default 0 check (retard_min >= 0),
  sans_voyageurs boolean not null default false,
                                  -- course à vide : conservée en exploitation,
                                  -- JAMAIS affichée aux voyageurs
  motif text,
  -- TRAIN SUPPLÉMENTAIRE : train de renfort absent de toute grille. Il porte
  -- donc SES PROPRES passages, au format des grilles JSON — sans quoi il
  -- serait invisible partout (docs/01 §2.7).
  -- NATURE de la circulation. UN SEUL champ : deux booléens côte à côte
  -- (`supplementaire` + `special`) rendraient représentable la combinaison
  -- « sup ET spécial », qui n'existe pas en exploitation.
  nature text not null default 'grille'
    check (nature in ('grille', 'supplementaire', 'special')),
  -- COLONNE DE COMPATIBILITÉ, dérivée de `nature` par `trg_circulations_nature`
  -- et tenue par `circulations_nature_supplementaire`. Le front ne la lit ni
  -- ne l'écrit plus depuis le 11/09/2026 ; RETRAIT PRÉVU saison 2027, quand
  -- plus aucun poste ne pourra servir l'ancien bundle.
  supplementaire boolean not null default false,
  passages jsonb,
  -- DÉPART RÉEL constaté depuis le terminus (descente d'une rotation
  -- supplémentaire). NULL = horaire estimé à la création ; renseignée =
  -- l'agent a constaté l'heure à laquelle le train est reparti, et les
  -- passages de la descente ont été recalculés depuis elle. Conserve aussi
  -- la trace du départ, utile à l'exploitation.
  depart_reel time,
  -- COMMANDITAIRE d'un train spécial : qui l'a affrété. INTERNE — jamais
  -- servi aux écrans (le droit de SELECT est retiré à `anon`, plus bas).
  -- Colonne PROPRE et non `motif` : celui-ci porte déjà la raison d'une
  -- suppression et celle d'un retard ; un troisième sens en ferait le piège
  -- qu'a été `terminus`, déjà payé par deux correctifs.
  commanditaire text,
  -- LIBELLÉ D'AFFICHAGE d'une course hors grille (facultatif, docs/01 §2.10).
  -- Remplace « SPÉ n » / « SUP n » partout où le train est nommé. Il MASQUE le
  -- numéro, il ne le remplace pas : celui-ci reste dans sa plage
  -- (circulations_nature_numero). Contrairement à commanditaire, il
  -- S'AFFICHE EN GARE — d'où sa présence dans le grant de anon.
  libelle text,
  -- ACCÈS de la course : à qui ses places sont vendues (docs/01 §2.12).
  -- AXE INDÉPENDANT de `nature`, et c'est tout le sujet : « privé » se
  -- DÉDUISAIT de nature = 'special' jusqu'au 12/09/2026, si bien qu'un
  -- spécial était forcément privé et un privé forcément spécial. Deux cas
  -- réels n'étaient pas représentables — un spécial dont une partie de la
  -- rame reste en vente, et un TRAIN 11 de GRILLE affrété pour la journée
  -- (impossible : circulations_nature_numero borne 'special' aux numéros
  -- ≥ 201, et cette plage porte le sens).
  -- Un champ à trois états, JAMAIS deux booléens : « privé ET mixte »
  -- n'existe pas en exploitation et rien ne l'empêcherait.
  -- La montée et la descente sont déjà deux lignes (numero, numero + 1) :
  -- « affrété à la montée seulement » se représente sans rien inventer.
  -- S'AFFICHE EN GARE (pastille « Privé / Private ») — d'où sa présence dans
  -- le grant de anon, contrairement à commanditaire.
  acces text not null default 'public',
  maj timestamptz not null default now(),
  unique (date, numero),
  -- Un train sup a forcément ses passages ; un train de grille n'en a jamais.
  constraint circulations_sup_passages
    check ((supplementaire and passages is not null) or (not supplementaire and passages is null)),
  constraint circulations_nature_supplementaire
    check (supplementaire = (nature <> 'grille')),
  -- PLAGES DE NUMÉROS, par nature. Ce n'était qu'une convention du front tant
  -- que seule la supervision écrivait cette table ; elle devient porteuse dès
  -- qu'admin peut y insérer des lignes 'special'. La parité reste liée au sens
  -- dans toutes les plages : impair = montée, pair = descente.
  constraint circulations_nature_numero
    check (
      (nature = 'grille' and numero between 1 and 99)
      or (nature = 'supplementaire' and numero between 101 and 199)
      or (nature = 'special' and numero >= 201)
    ),
  constraint circulations_acces check (acces in ('public', 'prive', 'mixte'))
);

-- AFFLUENCE : le remplissage constaté, par train et par jour. Table à part et
-- non colonne de `circulations`, pour deux raisons — ce n'est pas la même
-- nature de donnée (un fait commercial, indépendant de la ponctualité), et ce
-- n'est pas la même main (la caisse écrit ici, jamais dans `circulations`).
-- L'ABSENCE DE LIGNE VAUT « places disponibles » : pas de niveau 'ok',
-- remettre un train à la normale est un `delete`.
-- L'API de réservation, à terme, remplira cette table telle quelle.
-- Voir supabase/migrations/2026-09-affluence.sql pour une base existante.
create table if not exists affluence (
  date date not null,
  numero smallint not null,
  niveau text not null check (niveau in ('limite', 'complet')),
  -- Posées par le déclencheur `affluence_signe`, jamais par le client.
  maj_par text,
  maj_le timestamptz not null default now(),
  primary key (date, numero),
  -- `on delete cascade` : réinitialiser une journée efface AUSSI son
  -- affluence. Voulu — reconduire un « complet » sur un train qu'on vient de
  -- recréer affirmerait un fait que personne n'a constaté depuis.
  constraint affluence_circulation_fk
    foreign key (date, numero) references circulations (date, numero) on delete cascade
);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  texte_fr text not null,
  texte_en text not null default '',
  cible_type text not null default 'toutes' check (cible_type in ('toutes','gares','train')),
  gares text[],
  train_numero int,
  priorite text not null default 'normale' check (priorite in ('normale','importante')),
  actif boolean not null default true,
  expire_at timestamptz,
  cree_par text,
  cree_le timestamptz not null default now()
);

create table if not exists medias (
  id uuid primary key default gen_random_uuid(),
  nom text not null,
  type text not null check (type in ('image','video')),
  chemin text not null,                          -- clé Supabase Storage (bucket 'medias')
  duree_s int not null default 8 check (duree_s between 3 and 120),
  ordre int not null default 100,                -- ordre de passage croissant, cree_le à égalité
  gares text[],                                  -- null = toutes
  actif boolean not null default true,
  expire_at timestamptz,
  cree_par text,
  cree_le timestamptz default now()
);

create table if not exists machines (
  nom text primary key,
  couleur text not null,
  cercle text,                                   -- couleur d'anneau (Marguerite)
  en_service boolean not null default true
);

create table if not exists motifs (
  fr text primary key,
  en text not null default ''
);

-- États du ciel proposés dans le sélecteur météo (liste, plus de texte libre)
-- Ajout sur base existante : supabase/ajout-ciels.sql
create table if not exists ciels (
  fr text primary key,
  en text not null default '',
  ordre int not null default 0                   -- ordre d'affichage dans la liste
);

-- Bibliothèque de messages préenregistrés bilingues (docs/01 §2.4)
create table if not exists modeles_messages (
  id uuid primary key default gen_random_uuid(),
  titre text not null,
  texte_fr text not null,
  texte_en text not null default '',
  categorie text not null default 'Général',
  ordre int not null default 0,
  actif boolean not null default true
);
create unique index if not exists modeles_messages_titre_unique on modeles_messages (titre);

create table if not exists params (
  cle text primary key,
  valeur jsonb not null,
  maj timestamptz default now()
);
-- clés : meteo_sommet {t,ciel_fr,ciel_en}, veille_nuit {debut,fin},
--        duree_horaires_s, duree_cache_min

-- Forme des valeurs jsonb (correctif C-01, seconde barrière).
-- Base EXISTANTE : passer par supabase/migrations/2026-08-params-forme.sql,
-- qui contient les vérifications préalables à lancer avant chaque contrainte.
--
-- POURQUOI. `valeur` est du jsonb : la base n'impose aucune forme, et le rôle
-- `caisse` — le moins privilégié — écrit `meteo_sommet` et
-- `vitesse_ticker_px_s` via l'API REST (politique « roles: params affichage »).
-- Une chaîne contenant du HTML dans `meteo_sommet.t` était interpolée telle
-- quelle dans les écrans de gare. Le front valide déjà tout ce qu'il LIT
-- (src/core/params.ts, `paramsValides`) ; ces contraintes empêchent la valeur
-- aberrante d'ENTRER, ce que le front ne peut pas faire.
--
-- Chaque ligne de la table est une clé différente : d'où la forme
-- « cle <> '…' or (…) », qui laisse passer les autres clés sans les
-- contraindre. `?` teste la PRÉSENCE d'une clé — sans lui, `jsonb_typeof(NULL)`
-- vaut NULL, et PostgreSQL ACCEPTE une contrainte qui vaut NULL : `{}`
-- passerait. Le `case when` n'est pas une coquetterie : c'est le seul construit
-- dont PostgreSQL garantisse l'ordre d'évaluation, un cast écrit en clair
-- pouvant être évalué AVANT le test de type.
--
-- Bornes alignées sur src/core/params.ts. `duree_cache_min` exclut 0, qui
-- rendrait tout écran définitivement neutre ; le paramètre d'URL `?cache=`
-- est prévu pour tester l'écran neutre en gare. `duree_horaires_s` est
-- VOLONTAIREMENT absente : la supervision l'écrit sans bornage, et une
-- contrainte ici remonterait à l'agent une erreur PostgreSQL brute au lieu
-- d'un message clair. À traiter côté interface d'abord.
alter table params drop constraint if exists params_meteo_sommet_forme;
alter table params add constraint params_meteo_sommet_forme check (
  cle <> 'meteo_sommet' or (
    jsonb_typeof(valeur) = 'object'
    -- température : présente, numérique, plausible. Négative acceptée :
    -- il gèle au Nid d'Aigle.
    and (valeur ? 't') and jsonb_typeof(valeur -> 't') = 'number'
    and (case when jsonb_typeof(valeur -> 't') = 'number'
              then (valeur ->> 't')::numeric end) between -50 and 50
    -- état du ciel : les deux langues, en texte
    and (valeur ? 'ciel_fr') and jsonb_typeof(valeur -> 'ciel_fr') = 'string'
    and (valeur ? 'ciel_en') and jsonb_typeof(valeur -> 'ciel_en') = 'string'
    -- heure du relevé : facultative, mais « HH:MM » si présente
    and (not (valeur ? 'heure_releve')
         or (jsonb_typeof(valeur -> 'heure_releve') = 'string'
             and (valeur ->> 'heure_releve') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'))
  )
);

-- veille de nuit : deux heures « HH:MM ». AUCUN ordre imposé entre debut et
-- fin — la veille franchit minuit.
alter table params drop constraint if exists params_veille_nuit_forme;
alter table params add constraint params_veille_nuit_forme check (
  cle <> 'veille_nuit' or (
    jsonb_typeof(valeur) = 'object'
    and (valeur ? 'debut') and (valeur ? 'fin')
    and (valeur ->> 'debut') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    and (valeur ->> 'fin')   ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
  )
);

alter table params drop constraint if exists params_mode_medias_forme;
alter table params add constraint params_mode_medias_forme check (
  cle <> 'mode_medias' or (
    jsonb_typeof(valeur) = 'string' and (valeur #>> '{}') in ('alterne', 'serie')
  )
);

alter table params drop constraint if exists params_duree_cache_min_forme;
alter table params add constraint params_duree_cache_min_forme check (
  cle <> 'duree_cache_min' or (
    jsonb_typeof(valeur) = 'number'
    and (case when jsonb_typeof(valeur) = 'number'
              then (valeur #>> '{}')::numeric end) between 3 and 60
  )
);

alter table params drop constraint if exists params_a_quai_origine_s_forme;
alter table params add constraint params_a_quai_origine_s_forme check (
  cle <> 'a_quai_origine_s' or (
    jsonb_typeof(valeur) = 'number'
    and (case when jsonb_typeof(valeur) = 'number'
              then (valeur #>> '{}')::numeric end) between 0 and 1800
  )
);

alter table params drop constraint if exists params_vitesse_ticker_forme;
alter table params add constraint params_vitesse_ticker_forme check (
  cle <> 'vitesse_ticker_px_s' or (
    jsonb_typeof(valeur) = 'number'
    and (case when jsonb_typeof(valeur) = 'number'
              then (valeur #>> '{}')::numeric end) between 20 and 400
  )
);

create table if not exists profils (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nom text not null,
  email text,
  actif boolean not null default true
);

-- RÔLES MULTIPLES ET CUMULABLES (docs/01 §5.5, docs/02 §5). Une personne porte
-- un ENSEMBLE de rôles ; un droit est accordé si AU MOINS UN de ses rôles le
-- donne (union, jamais héritage). Aucun rôle n'en implique un autre :
-- « technique » (informatique) ne donne pas l'exploitation, et réciproquement.
-- Ajout sur base existante : supabase/migrations/2026-09-roles-multiples.sql
create table if not exists roles (
  code text primary key,
  libelle text not null,
  -- true : il doit TOUJOURS rester au moins un compte actif portant ce rôle.
  protege boolean not null default false,
  -- Rôles dont la détention permet d'attribuer (et de retirer) celui-ci : la
  -- règle est une DONNÉE lisible d'un simple SELECT, pas du code enfoui.
  attribuable_par text[] not null,
  ordre int not null default 0,
  -- Accroche SSO (Entra ID) : groupe qui portera ce rôle. NULL tant que le SSO
  -- n'est pas en service — voir docs/02 §7.
  groupe_entra text
);

-- Une ligne = une personne × un rôle. Une table de liaison plutôt qu'une
-- colonne `text[]` parce que RLS s'évalue LIGNE à ligne : « l'appelant peut-il
-- attribuer CE rôle ? » s'écrit alors directement dans la politique, et le
-- journal reçoit une ligne par rôle accordé ou retiré.
create table if not exists profils_roles (
  user_id uuid not null references profils(user_id) on delete cascade,
  role text not null references roles(code),
  -- 'manuel' : attribué en supervision ; 'entra' : dérivé d'un groupe du SSO.
  source text not null default 'manuel' check (source in ('manuel','entra')),
  attribue_le timestamptz not null default now(),
  -- Adresse de l'agent qui a accordé le rôle, FORCÉE par déclencheur depuis
  -- son jeton : jamais une valeur fournie par le client.
  attribue_par text,
  primary key (user_id, role)
);
create index if not exists idx_profils_roles_role on profils_roles (role);

-- ONGLETS VISIBLES PAR RÔLE (docs/01 §5.5). L'exploitant range lui-même la
-- barre de navigation, sans livraison de code.
-- Ajout sur base existante : supabase/migrations/2026-09-onglets-par-role.sql
--
-- ⚠ INVARIANT : cette table ne peut que RETRANCHER, jamais ÉTENDRE. La
-- matrice droit × rôle (src/core/roles.ts) et les politiques RLS restent le
-- PLAFOND ; le front intersecte ce qu'il lit ici avec ce que les droits
-- ouvrent (`ongletsVisibles()`), si bien qu'une ligne forgée accordant
-- « circulations » à la caisse ne produit RIEN.
--
-- Ce n'est donc PAS une barrière de sécurité, c'est du rangement d'interface.
-- Aucune écriture nouvelle ne devient possible ; RLS refuse exactement ce
-- qu'elle refusait. Ne jamais s'en servir pour accorder quoi que ce soit.
--
-- Une ligne = un onglet VISIBLE. Table de liaison, pas une colonne text[] :
-- RLS s'évalue ligne à ligne et le journal reçoit une ligne par onglet
-- accordé ou masqué.
--
-- AUCUNE LIGNE POUR UN RÔLE = aucun réglage, donc repli sur la matrice du
-- code — et non « ce rôle ne voit rien ». Sans ce repli, un rôle créé plus
-- tard naîtrait aveugle.
create table if not exists onglets_par_role (
  role text not null references roles(code) on delete cascade,
  onglet text not null check (onglet in (
    'circulations','affluence','bulletin','horaires','bandeau','medias','ecrans',
    'parametres','utilisateurs','journal')),
  regle_le timestamptz not null default now(),
  -- Adresse de l'agent, FORCÉE par déclencheur depuis son jeton : jamais une
  -- valeur fournie par le client (même règle que profils_roles.attribue_par).
  regle_par text,
  primary key (role, onglet)
);

insert into roles (code, libelle, protege, attribuable_par, ordre) values
  ('technique',   'Technique',      true,  array['technique'], 10),
  ('admin',       'Admin', true,  array['admin'],     20),
  ('supervision', 'Supervision',    false, array['admin'],     30),
  ('responsable', 'Responsable d''exploitation', false, array['admin'], 35),
  ('caisse',      'Caisse',         false, array['admin'],     40)
on conflict (code) do update set
  libelle = excluded.libelle,
  protege = excluded.protege,
  attribuable_par = excluded.attribuable_par,
  ordre = excluded.ordre;

-- ÉTAT DE DÉPART de la visibilité des onglets : la photographie EXACTE de ce
-- que la matrice droit × rôle produisait au 06/09/2026, à UNE exception près,
-- décidée par l'exploitant — l'onglet Horaires est masqué pour la CAISSE.
--
-- Cette exception est livrée comme une DONNÉE et non comme une ligne de code :
-- le jour où l'exploitant changera d'avis, il rendra l'onglet en trois clics,
-- sans livraison. C'est le cas d'usage qui motive toute cette table, et il lui
-- sert de recette.
--
-- ⚠ Conséquence à connaître : ces lignes FIGENT ce que chaque rôle voit. Si un
-- rôle gagne un droit plus tard (comme la caisse a gagné `medias` le
-- 06/09/2026), l'onglet correspondant n'apparaîtra pas tout seul — sa case
-- deviendra cochable dans la carte « Onglets visibles par rôle », et c'est là
-- que ça se voit. Aucune livraison n'est nécessaire pour autant.
--
-- `on conflict do nothing` : rejouable, et ne réécrit JAMAIS un réglage que
-- l'exploitant aurait changé depuis.
insert into onglets_par_role (role, onglet) values
  ('technique', 'bulletin'),
  ('technique', 'horaires'),
  ('technique', 'ecrans'),
  ('technique', 'utilisateurs'),
  ('technique', 'journal'),
  -- Onglet Circulations : l'admin y entre pour le TRAIN SPÉCIAL, et rien
  -- d'autre — le reste de l'onglet lui est en lecture seule (droit
  -- 'circulations.special', 11/09/2026).
  ('admin', 'circulations'),
  ('admin', 'affluence'),
  ('admin', 'bulletin'),
  ('admin', 'horaires'),
  ('admin', 'bandeau'),
  ('admin', 'medias'),
  ('admin', 'parametres'),
  ('admin', 'utilisateurs'),
  ('admin', 'journal'),
  ('supervision', 'circulations'),
  ('supervision', 'affluence'),
  ('supervision', 'bulletin'),
  ('supervision', 'horaires'),
  ('supervision', 'bandeau'),
  ('supervision', 'medias'),
  ('supervision', 'ecrans'),
  ('supervision', 'journal'),
  ('responsable', 'bulletin'),
  ('caisse', 'affluence'),
  ('caisse', 'bulletin'),
  ('caisse', 'bandeau'),
  ('caisse', 'medias'),
  ('caisse', 'ecrans'),
  ('caisse', 'journal')
on conflict (role, onglet) do nothing;

create table if not exists ecrans (
  id text primary key,
  gare text not null,
  type text,
  derniere_vue timestamptz,               -- signal de vie : la MACHINE tourne
  donnees_maj timestamptz,                -- dernière synchro RÉUSSIE : les DONNÉES sont fraîches
  date_affichee date,                     -- journée d'exploitation affichée
  version_app text,
  reseau text,
  -- Ordre de rechargement : un HORODATAGE, pas un booléen. L'écran compare
  -- la demande à sa propre heure de chargement — il n'a donc rien à
  -- réécrire (l'écriture anonyme lui est refusée) et ne boucle jamais.
  recharger_demande_at timestamptz,
  -- Veille de nuit propre à ce poste ; nulles = suit params.veille_nuit
  veille_debut time,
  veille_fin time,
  -- VITESSE DU BANDEAU PROPRE À CE POSTE, en px/s. NULL = il suit le réglage
  -- global. La bonne vitesse dépend de l'écran : taille, distance de lecture
  -- et quantité d'information diffusée ne sont pas les mêmes au Fayet et au
  -- Nid d'Aigle. Mêmes bornes que le moteur (src/core/ticker.ts).
  vitesse_ticker_px_s int,
  -- SURVEILLÉ PAR LE GUETTEUR (docs/02 §6, Edge Function `alerte-ecrans`).
  -- Faux = poste retiré du service : hors-saison, déposé, en atelier. C'est la
  -- SEULE colonne capable de dire « ce poste n'est pas censé tourner » — sans
  -- elle, le Nid d'Aigle, exploité l'été seulement, alerterait chaque jour
  -- pendant six mois, et l'alerte cesserait d'être lue.
  -- Vrai par défaut : un poste déclaré est un poste qu'on attend.
  surveille boolean not null default true,
  constraint ecrans_vitesse_ticker_valide
    check (vitesse_ticker_px_s is null or vitesse_ticker_px_s between 20 and 400)
);

create table if not exists publications (
  id bigint generated always as identity primary key,
  quand timestamptz not null default now(),
  qui text,
  resume text not null
);

-- GRILLES HORAIRES EN BASE (docs/01 §2.1, docs/import-grilles.md). Les grilles
-- sont des DONNÉES, chargées depuis l'Excel exploitation dans la Supervision →
-- onglet Horaires, avec aperçu et retour arrière ; les JSON de
-- docs/grilles-historique/ ne sont plus qu'une référence.
-- RÈGLES : une grille ne s'applique qu'à ses périodes (bornes incluses) ;
-- seules les ACTIVES comptent ; à égalité, la plus récemment chargée l'emporte ;
-- une version n'est jamais réécrite (recharger crée « …-v2 »).
-- Les textes de la bibliothèque et les deux grilles été 2026 restent dans
-- supabase/ajout-grilles.sql, à exécuter ensuite (docs/mise-en-service.md §B).
create table if not exists grilles (
  version text primary key,               -- ex : 2026-ete-grand-service
  libelle text not null,                  -- « Grand service — été 2026 »
  source text,                            -- fichier d'origine + date de mise à jour
  contenu jsonb not null,                 -- l'objet Grille complet (src/core/types.ts)
  periodes jsonb not null default '[]'::jsonb,  -- recopie de contenu.periodes, pour requêter
  actif boolean not null default true,
  cree_le timestamptz not null default now(),
  cree_par text,                          -- email de l'agent (ou nom du script)
  commentaire text
);

-- Forme minimale du contenu (seconde barrière, cf. migrations/2026-08-params-forme.sql).
-- L'opérateur ? teste la PRÉSENCE : jsonb_typeof(NULL) vaudrait NULL et la
-- contrainte, ni vraie ni fausse, laisserait passer.
alter table grilles drop constraint if exists grilles_contenu_forme;
alter table grilles add constraint grilles_contenu_forme check (
  jsonb_typeof(contenu) = 'object'
  and (contenu ? 'montees') and jsonb_typeof(contenu -> 'montees') = 'array'
  and (contenu ? 'descentes') and jsonb_typeof(contenu -> 'descentes') = 'array'
  and (contenu ? 'gares') and jsonb_typeof(contenu -> 'gares') = 'array'
  and (contenu ? 'periodes') and jsonb_typeof(contenu -> 'periodes') = 'array'
  and jsonb_typeof(periodes) = 'array'
);

-- --------------------------------------------- rôles de l'appelant + triggers
-- Les fonctions SECURITY DEFINER vivent dans `private`, schéma NON exposé
-- par PostgREST : elles ne sont pas appelables en RPC depuis le front, tout
-- en restant utilisables par les politiques et les triggers. search_path
-- vide + noms pleinement qualifiés (advisors Supabase).
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- Rôles de l'appelant. Tableau VIDE si le profil est absent ou inactif : une
-- personne désactivée perd tout, immédiatement, sans autre réglage.
create or replace function private.roles_courants()
returns text[] language sql stable security definer set search_path = '' as $fn$
  select coalesce(array_agg(pr.role order by pr.role), array[]::text[])
    from public.profils_roles pr
    join public.profils p on p.user_id = pr.user_id
   where pr.user_id = auth.uid() and p.actif
$fn$;
revoke all on function private.roles_courants() from public;
-- INDISPENSABLE : les politiques l'évaluent au nom de l'utilisateur
-- connecté — sans ce GRANT, toute écriture serait refusée.
grant execute on function private.roles_courants() to authenticated;

create or replace function private.a_le_role(p_role text)
returns boolean language sql stable security definer set search_path = '' as $fn$
  select p_role = any (private.roles_courants())
$fn$;
revoke all on function private.a_le_role(text) from public;
grant execute on function private.a_le_role(text) to authenticated;

-- UNION : vrai dès qu'un seul des rôles demandés est détenu.
create or replace function private.a_un_des_roles(p_roles text[])
returns boolean language sql stable security definer set search_path = '' as $fn$
  select private.roles_courants() && p_roles
$fn$;
revoke all on function private.a_un_des_roles(text[]) from public;
grant execute on function private.a_un_des_roles(text[]) to authenticated;

-- L'appelant peut-il accorder (ou retirer) CE rôle ? La règle vient du
-- catalogue : technique attribue technique, admin attribue les rôles
-- d'exploitation, personne d'autre n'attribue rien.
create or replace function private.peut_attribuer(p_role text)
returns boolean language sql stable security definer set search_path = '' as $fn$
  select exists (
    select 1 from public.roles r
     where r.code = p_role and private.roles_courants() && r.attribuable_par
  )
$fn$;
revoke all on function private.peut_attribuer(text) from public;
grant execute on function private.peut_attribuer(text) to authenticated;

-- Peut-on renommer, désactiver ou supprimer CE compte ? Règle STRICTE : il
-- faut pouvoir attribuer TOUS les rôles de la cible — un administrateur ne
-- touche donc pas au compte du prestataire informatique, et réciproquement.
-- Son PROPRE compte est toujours exclu : personne ne se modifie soi-même.
create or replace function private.peut_gerer_profil(p_cible uuid)
returns boolean language sql stable security definer set search_path = '' as $fn$
  select p_cible is distinct from auth.uid()
     and exists (select 1 from public.roles r where private.peut_attribuer(r.code))
     and not exists (
       select 1 from public.profils_roles pr
        where pr.user_id = p_cible and not private.peut_attribuer(pr.role)
     )
$fn$;
revoke all on function private.peut_gerer_profil(uuid) from public;
grant execute on function private.peut_gerer_profil(uuid) to authenticated;

-- Combien de comptes RÉELLEMENT utilisables portent ce rôle ? Un profil actif
-- dont le compte Auth est banni ou supprimé ne peut plus se connecter : le
-- compter satisferait l'invariant avec un fantôme. Les colonnes de auth.users
-- varient selon la version de GoTrue, d'où la construction dynamique.
do $$
declare
  filtre text := '';
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'auth' and table_name = 'users'
                and column_name = 'banned_until') then
    filtre := filtre || ' and (u.banned_until is null or u.banned_until <= now())';
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'auth' and table_name = 'users'
                and column_name = 'deleted_at') then
    filtre := filtre || ' and u.deleted_at is null';
  end if;
  execute format($corps$
create or replace function private.nb_detenteurs_actifs(p_role text)
returns int language sql stable security definer set search_path = '' as $fn$
  select count(*)::int
    from public.profils_roles pr
    join public.profils p on p.user_id = pr.user_id
    join auth.users u on u.id = pr.user_id
   where pr.role = p_role and p.actif %s
$fn$;
  $corps$, filtre);
end $$;
revoke all on function private.nb_detenteurs_actifs(text) from public;
grant execute on function private.nb_detenteurs_actifs(text) to authenticated;

-- Adresse de l'agent connecté, telle qu'elle figure dans SON JETON : une
-- identité que personne ne peut réécrire dans `profils` pour se faire passer
-- pour un collègue au journal.
create or replace function private.email_appelant()
returns text language sql stable security definer set search_path = '' as $fn$
  select coalesce(
    -- Les revendications du jeton, lues directement plutôt que par auth.jwt() :
    -- même source, sans dépendre d'une fonction du schéma auth dont la
    -- présence varie selon la version de GoTrue.
    nullif(
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'email',
      ''
    ),
    (select p.email from public.profils p where p.user_id = auth.uid())
  )
$fn$;
revoke all on function private.email_appelant() from public;
grant execute on function private.email_appelant() to authenticated;

-- NATURE : la colonne de compatibilité `supplementaire` en est dérivée, dans
-- les deux sens. Voir migrations/2026-09-train-special-A.sql pour le détail —
-- l'ancien front écrivait `supplementaire` sans connaître `nature`.
create or replace function private.circulations_nature()
returns trigger language plpgsql set search_path = '' as $fn$
begin
  if tg_op = 'INSERT' and new.nature = 'grille' and new.supplementaire then
    new.nature := 'supplementaire';
  end if;
  new.supplementaire := (new.nature <> 'grille');
  return new;
end $fn$;
revoke all on function private.circulations_nature() from public;

drop trigger if exists trg_circulations_nature on circulations;
create trigger trg_circulations_nature
  before insert or update on circulations
  for each row execute function private.circulations_nature();

-- Rotation : la rame d'une montée est recopiée sur sa descente appariée
-- (numero + 1) pour les exports — l'affichage la dérive déjà par jointure.
create or replace function private.sync_rame_descente()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  if new.sens = 'montee' then
    update public.circulations set rame = new.rame
      where date = new.date and numero = new.numero + 1 and rame is distinct from new.rame;
  end if;
  return new;
end $fn$;
revoke all on function private.sync_rame_descente() from public;
-- Pas de GRANT : EXECUTE d'une fonction de trigger est vérifié à la
-- CRÉATION du trigger, jamais à son déclenchement.

drop trigger if exists trg_sync_rame on circulations;
create trigger trg_sync_rame after insert or update of rame on circulations
  for each row execute function private.sync_rame_descente();

-- ---------------------------------------------------------------- RLS
alter table jours enable row level security;
alter table circulations enable row level security;
alter table affluence enable row level security;
alter table messages enable row level security;
alter table medias enable row level security;
alter table machines enable row level security;
alter table motifs enable row level security;
alter table ciels enable row level security;
alter table modeles_messages enable row level security;
alter table params enable row level security;
alter table profils enable row level security;
alter table roles enable row level security;
alter table profils_roles enable row level security;
alter table onglets_par_role enable row level security;
alter table ecrans enable row level security;
alter table publications enable row level security;
alter table grilles enable row level security;

-- Supabase accorde par défaut TOUS les droits de table à anon et
-- authenticated : sur les deux tables qui portent les habilitations, on retire
-- tout, puis on ne rend que le strict nécessaire. Sans cela, n'importe quel
-- compte connecté pourrait réécrire la matrice « qui attribue quoi » et
-- s'habiliter lui-même.
revoke all on roles from anon, authenticated;
grant select on roles to authenticated;
-- Affluence : mêmes raisons. Les deux colonnes de signature ne sont accordées
-- EN ÉCRITURE à personne, c'est le déclencheur qui les pose.
-- L'UPDATE porte sur les TROIS colonnes, clé comprise : le front fait un
-- UPSERT, que PostgREST traduit en `on conflict … do update set date = …,
-- numero = …, niveau = …`. Limiter l'UPDATE à `niveau` a cassé l'écriture en
-- production le 10/09/2026 (« permission denied for table affluence »).
revoke all on affluence from anon, authenticated;
-- Lecture ANONYME limitée à trois colonnes : les écrans n'ont besoin que de
-- (date, numéro, niveau). `maj_par` porte l'adresse de l'agent — accordée à
-- `anon`, elle serait lisible par quiconque détient la clé publiable. Même
-- posture que `profils` (révoquée à `anon`) et que `journal_exploitation`
-- (accordée au seul `authenticated`), qui porte la même donnée dans `qui`.
grant select (date, numero, niveau) on affluence to anon;
grant select on affluence to authenticated;
grant delete on affluence to authenticated;
grant insert (date, numero, niveau) on affluence to authenticated;
grant update (date, numero, niveau) on affluence to authenticated;
revoke all on profils_roles from anon, authenticated;
-- Pas d'UPDATE : une attribution est IMMUABLE — on retire un rôle, on en
-- attribue un autre, et chacun des deux gestes passe par sa politique et par
-- le journal. Les autres colonnes (source, attribue_par) sont posées par
-- déclencheur, jamais par le client.
grant select, delete on profils_roles to authenticated;
grant insert (user_id, role) on profils_roles to authenticated;
-- Onglets par rôle : même forme, mêmes raisons. Pas d'UPDATE — accorder et
-- masquer sont deux gestes, deux contrôles, deux lignes de journal. `regle_par`
-- est posée par déclencheur depuis le jeton, jamais par le client.
revoke all on onglets_par_role from anon, authenticated;
grant select, delete on onglets_par_role to authenticated;
grant insert (role, onglet) on onglets_par_role to authenticated;
-- L'annuaire du personnel ne garde QUE les droits dont il a besoin : `anon`
-- n'a rien à y faire (les écrans ne lisent jamais les comptes), et
-- `authenticated` n'écrit ni `role` — le miroir est tenu par un déclencheur —
-- ni `email`, qui sert d'identité au journal.
-- TRUNCATE mérite une mention à part : c'est le SEUL ordre d'écriture que RLS
-- ne filtre PAS. Tant qu'il est accordé, aucune politique ne protège la table
-- de son vidage.
revoke all on profils from anon, authenticated;
grant select, delete on profils to authenticated;
grant insert (user_id, nom, email, actif) on profils to authenticated;
grant update (nom, actif) on profils to authenticated;

-- CIRCULATIONS : la table la plus lue du projet, et la seule dont une colonne
-- doit rester INVISIBLE de la clé publiable. RLS ne filtre que des lignes ;
-- retirer une colonne à `anon` n'a qu'un moyen, les droits de colonne — même
-- traitement que `affluence.maj_par`. La liste est exactement celle que
-- `getJour` demande, et rien de plus : ni `id`, ni `maj`, ni
-- `commanditaire`. Toute colonne ajoutée à cette table devra être ajoutée
-- ICI, sinon elle sera invisible des écrans — ou les éteindra si le front la
-- demande. src/data/commanditaire.test.ts compare cette liste à celle du front.
revoke all on circulations from anon;
grant select (
  date, numero, sens, express, facultatif, facultatif_actif, velos, rame,
  terminus, statut, retard_min, motif, sans_voyageurs, nature,
  passages, depart_reel, libelle, acces
) on circulations to anon;
grant select, insert, update, delete on circulations to authenticated;

-- Lecture publique (les écrans lisent sans compte)
create policy "lecture publique" on jours for select using (true);
create policy "lecture publique" on circulations for select using (true);
create policy "lecture publique" on affluence for select using (true);
create policy "lecture publique" on messages for select using (true);
create policy "lecture publique" on medias for select using (true);
create policy "lecture publique" on machines for select using (true);
create policy "lecture publique" on motifs for select using (true);
create policy "lecture publique" on ciels for select using (true);
create policy "lecture publique" on params for select using (true);
create policy "lecture publique" on ecrans for select using (true);
create policy "lecture publique" on grilles for select using (true);

-- Forme retenue pour toutes les politiques : `(select private.a_le_role(…))`.
-- L'enveloppe `(select …)` fait évaluer la fonction UNE fois par requête et
-- non une fois par ligne ; la liste des rôles reste lisible telle quelle dans
-- `pg_policies`, sans indirection, pour qui reprendra le projet.

-- Journées et circulations : l'exploitation écrit tout. Le technique n'a que
-- la RÉINITIALISATION (supprimer la journée puis la régénérer depuis la
-- grille), jamais le droit de modifier un statut, un retard ou un terminus.
create policy "roles: jours ecriture" on jours for all to authenticated
  using ((select private.a_le_role('supervision')))
  with check ((select private.a_le_role('supervision')));
create policy "roles: jours reinitialisation" on jours for insert to authenticated
  with check ((select private.a_le_role('technique')));
create policy "roles: jours reinitialisation retrait" on jours for delete to authenticated
  using ((select private.a_le_role('technique')));

create policy "roles: circulations ecriture" on circulations for all to authenticated
  using ((select private.a_le_role('supervision')))
  with check ((select private.a_le_role('supervision')));
-- Régénération après réinitialisation : la suppression, elle, passe par la
-- cascade de `jours`.
create policy "roles: circulations regeneration" on circulations for insert to authenticated
  with check ((select private.a_le_role('technique')));

-- TRAIN SPÉCIAL — l'admin, et le spécial SEUL (décision du 10/09/2026).
--
-- TROIS politiques et non une « for all » : le `using` d'une `for all`
-- s'applique aussi au SELECT, ce qui affirmerait quelque chose de faux sur
-- l'objet de la politique (la lecture est publique et le reste).
--
-- INSERT n'évalue que `with check`, sur la ligne NOUVELLE. UPDATE évalue
-- `using` sur l'ANCIENNE et `with check` sur la nouvelle : les deux sont
-- nécessaires — `using` tient l'admin à l'écart des circulations de grille,
-- `with check` l'empêche de convertir un spécial en circulation de grille.
-- Omettre le second laisserait exactement ce trou.
--
-- ⚠ L'application écrit par UPSERT (`on conflict (date, numero) do update`).
-- La branche de conflit exige le `using` ET le `with check` de l'UPDATE : une
-- politique écrite `for insert` seule passerait un INSERT à la main dans la
-- recette et échouerait sur le vrai bouton. C'est la forme exacte de
-- l'incident `affluence` du 10/09/2026 — la recette rejoue donc l'upsert.
--
-- La contrainte `circulations_nature_numero` complète ces politiques : sans
-- elle, l'admin pourrait insérer un spécial numéroté 9, que l'écran
-- annoncerait « TRAIN 9 ». Le `using` ne l'attrape pas — il n'y a pas
-- d'ancienne ligne à l'INSERT.
create policy "roles: circulations special" on circulations for insert to authenticated
  with check (nature = 'special' and (select private.a_le_role('admin')));
create policy "roles: circulations special maj" on circulations for update to authenticated
  using (nature = 'special' and (select private.a_le_role('admin')))
  with check (nature = 'special' and (select private.a_le_role('admin')));
create policy "roles: circulations special retrait" on circulations for delete to authenticated
  using (nature = 'special' and (select private.a_le_role('admin')));

-- ACCÈS D'UNE COURSE (docs/01 §2.12) — AUCUNE POLITIQUE ICI, et c'est la
-- décision du lot du 12/09/2026.
--
-- `admin` doit pouvoir privatiser un TRAIN 11 de GRILLE. Aucune des trois
-- politiques ci-dessus ne le couvre — elles sont bornées à
-- `nature = 'special'` — et lui en ajouter une le mettrait en mesure de
-- changer `statut`, `retard_min`, `terminus` et `passages` sur les horaires
-- des six gares : une politique RLS filtre des LIGNES, jamais des COLONNES.
-- Les droits de colonne ne peuvent pas davantage servir : `admin`,
-- `supervision` et `caisse` sont le MÊME rôle PostgreSQL (`authenticated`),
-- seul `anon` s'en sépare.
--
-- L'écriture passe donc par `public.definir_acces`, SECURITY DEFINER, qui
-- vérifie le rôle applicatif et n'écrit que deux colonnes. La supervision
-- emprunte la même porte bien qu'elle pût écrire directement : deux chemins
-- pour la même commande, ce sont deux règles à tenir d'accord.

create or replace function public.definir_acces(
  p_date date,
  p_numero int,
  p_acces text,
  -- PAS DE VALEUR PAR DÉFAUT, et c'est le sujet. Avec `default null`, un
  -- appel à trois arguments réussissait et EFFAÇAIT le commanditaire : la
  -- perte ne se serait vue que le jour où l'on aurait cherché qui avait
  -- affrété la course. Sans défaut, ce même appel n'existe plus — PostgreSQL
  -- refuse « function does not exist », bruyamment et au premier essai.
  --
  -- `null` reste ÉCRIVABLE : un train qui cesse d'être affrété doit pouvoir
  -- perdre son commanditaire. Un `coalesce(p_commanditaire, commanditaire)`
  -- l'aurait rendu ineffaçable, et une trace FAUSSE est pire qu'une trace
  -- absente. Ce qu'on supprime, c'est l'OMISSION, pas l'effacement voulu.
  p_commanditaire text
)
returns int language plpgsql security definer set search_path = '' as $fn$
declare
  v_touchees int;
begin
  -- Le rôle applicatif se vérifie ICI : la fonction s'exécute avec les droits
  -- de son propriétaire, donc RLS ne la protège plus.
  if not private.a_un_des_roles(array['admin', 'supervision']) then
    raise exception 'permission denied: definir_acces' using errcode = '42501';
  end if;
  if p_acces not in ('public', 'prive', 'mixte') then
    raise exception 'acces invalide: %', p_acces using errcode = '22023';
  end if;
  -- UNE SEULE LIGNE : montée et descente se privatisent séparément.
  update public.circulations
     set acces = p_acces,
         commanditaire = p_commanditaire
   where date = p_date and numero = p_numero;
  get diagnostics v_touchees = row_count;
  -- Rendu au front : zéro n'est pas un succès silencieux.
  return v_touchees;
end $fn$;

revoke all on function public.definir_acces(date, int, text, text) from public;
revoke all on function public.definir_acces(date, int, text, text) from anon;
grant execute on function public.definir_acces(date, int, text, text) to authenticated;

-- PROPRIÉTAIRE EXPLICITE — quatrième garantie de la dérogation.
--
-- Une fonction SECURITY DEFINER s'exécute avec les droits de SON
-- PROPRIÉTAIRE. Sans la ligne ci-dessous, ce propriétaire serait « celui qui a
-- collé le script dans l'éditeur SQL » : la sécurité de la fonction
-- dépendrait d'une procédure de déploiement, pas du script. On le NOMME donc,
-- même quand la valeur nommée est celle qu'on aurait eue par défaut — c'est la
-- différence entre un choix et un hasard.
--
-- CE QUI A ÉTÉ TENTÉ, ET POURQUOI ÇA NE MARCHE PAS. Le candidat naturel était
-- `service_role`, plus étroit que `postgres` : NOLOGIN, ne POSSÉDANT aucun
-- objet — un corps qui dériverait vers un `drop`, un `alter` ou une lecture
-- de `auth.users` échouerait, là où `postgres` réussirait sans rien dire.
-- Il contourne bien RLS, ce dont la fonction a besoin puisque aucune politique
-- n'ouvre une circulation de grille à l'admin.
--
-- Mesuré sur la base de TEST le 13/09/2026 :
--
--     service_role_peut_creer_dans_public : false
--     service_role_peut_utiliser_public   : true
--     service_role_contourne_rls          : true
--
-- L'hypothèse est tombée, mais pas où on l'attendait : `bypassrls` est bien
-- là. C'est `CREATE` sur le schéma `public` qui manque, et PostgreSQL l'exige
-- DU NOUVEAU PROPRIÉTAIRE lors d'un `alter function … owner to`. Le script
-- s'arrêtait sur « permission denied for schema public » — message trompeur,
-- puisque l'exécutant, lui, a ce droit.
--
-- NE PAS ACCORDER `CREATE` SUR `public` À `service_role` pour faire passer ce
-- script : ce droit survivrait de loin à la raison qui l'aurait motivé, sur un
-- rôle qui contourne déjà RLS. Décision de l'exploitant du 13/09/2026 — le
-- propriétaire reste `postgres`.
--
-- DEUX RAISONS, et non une, font marcher l'UPDATE malgré RLS. Les écrire
-- toutes les deux n'est pas du zèle : qui changerait le propriétaire en se
-- fiant à une seule croirait que l'autre est acquise.
--
--   1. `postgres` POSSÈDE `circulations`, et un propriétaire de table n'est
--      pas soumis à ses propres politiques (aucun `force row level security`
--      dans ce schéma) ;
--   2. `postgres` porte `rolbypassrls = true` — MESURÉ le 13/09/2026 sur la
--      base de test. À lui seul, cet attribut suffirait.
--
-- Le bloc VÉRIFICATION contrôle la PREMIÈRE (l'égalité des propriétaires),
-- parce que c'est elle qu'un changement de propriétaire casserait le plus
-- discrètement. Il ne contrôle pas la seconde : un rôle qui posséderait la
-- table sans `bypassrls` ferait quand même marcher la fonction.
alter function public.definir_acces(date, int, text, text) owner to postgres;


-- Médias : ouverts au guichet depuis le 06/09/2026. Retirer une affiche
-- périmée ou en poser une n'a pas à remonter au chef d'exploitation. Cette
-- politique ne couvre que la FICHE (nom, durée, ordre, gares) : le fichier
-- lui-même dépend des trois politiques `storage.objects` en fin de script, et
-- le cycle d'affichage de « roles: params medias ». Les trois vont ensemble —
-- n'en élargir qu'une donne une interface qui promet ce que la base refuse.
create policy "roles: medias" on medias for all to authenticated
  using ((select private.a_un_des_roles(array['admin','supervision','caisse'])))
  with check ((select private.a_un_des_roles(array['admin','supervision','caisse'])));

-- Affluence : le guichet constate au comptoir qu'il ne vend plus, la
-- supervision doit pouvoir en faire autant sans dépendre de lui. C'est
-- précisément parce que cette écriture-là devait être ouverte à la caisse
-- qu'elle ne pouvait pas vivre dans `circulations`, fermée au guichet.
create policy "roles: affluence" on affluence for all to authenticated
  using ((select private.a_un_des_roles(array['admin','supervision','caisse'])))
  with check ((select private.a_un_des_roles(array['admin','supervision','caisse'])));

-- Bandeau voyageurs : la caisse le tient au quotidien et ne doit dépendre de
-- personne pour corriger un message ou une température.
create policy "roles: messages" on messages for all to authenticated
  using ((select private.a_un_des_roles(array['admin','supervision','caisse'])))
  with check ((select private.a_un_des_roles(array['admin','supervision','caisse'])));

-- Paramétrage d'exploitation : le chef d'exploitation.
create policy "roles: machines" on machines for all to authenticated
  using ((select private.a_le_role('admin'))) with check ((select private.a_le_role('admin')));
create policy "roles: motifs" on motifs for all to authenticated
  using ((select private.a_le_role('admin'))) with check ((select private.a_le_role('admin')));
create policy "roles: ciels" on ciels for all to authenticated
  using ((select private.a_le_role('admin'))) with check ((select private.a_le_role('admin')));

-- Params, clé par clé : quatre politiques PERMISSIVES qui se cumulent en OU.
-- Les clés inconnues ne sont ouvertes qu'au technique — une clé nouvelle est
-- un réglage d'infrastructure jusqu'à preuve du contraire.
create policy "roles: params affichage" on params for all to authenticated
  using (
    cle in ('meteo_sommet', 'vitesse_ticker_px_s')
    and (select private.a_un_des_roles(array['admin','supervision','caisse']))
  )
  with check (
    cle in ('meteo_sommet', 'vitesse_ticker_px_s')
    and (select private.a_un_des_roles(array['admin','supervision','caisse']))
  );
create policy "roles: params medias" on params for all to authenticated
  using (
    cle in ('mode_medias', 'duree_horaires_s')
    and (select private.a_un_des_roles(array['admin','supervision','caisse']))
  )
  with check (
    cle in ('mode_medias', 'duree_horaires_s')
    and (select private.a_un_des_roles(array['admin','supervision','caisse']))
  );
create policy "roles: params exploitation" on params for all to authenticated
  using (
    cle in ('a_quai_origine_s', 'periodes_exploitation')
    and (select private.a_le_role('admin'))
  )
  with check (
    cle in ('a_quai_origine_s', 'periodes_exploitation')
    and (select private.a_le_role('admin'))
  );
create policy "roles: params technique" on params for all to authenticated
  using ((select private.a_le_role('technique')))
  with check ((select private.a_le_role('technique')));

-- Bibliothèque de messages : proposée à la saisie pour tous, administrée par
-- le chef d'exploitation.
create policy "roles: modeles lecture" on modeles_messages for select to authenticated
  using ((select private.a_un_des_roles(array['technique','admin','supervision','caisse'])));
create policy "roles: modeles ecriture" on modeles_messages for all to authenticated
  using ((select private.a_le_role('admin'))) with check ((select private.a_le_role('admin')));

-- Comptes : chacun lit son profil ; ceux qui gèrent des comptes les lisent tous.
create policy "roles: profils lecture" on profils for select to authenticated
  using (user_id = auth.uid() or (select private.a_un_des_roles(array['technique','admin'])));
create policy "roles: profils creation" on profils for insert to authenticated
  with check ((select private.a_un_des_roles(array['technique','admin'])));
-- Renommer, activer, désactiver : règle STRICTE (tous les rôles de la cible).
create policy "roles: profils gestion" on profils for update to authenticated
  using ((select private.peut_gerer_profil(user_id)))
  with check ((select private.peut_gerer_profil(user_id)));
create policy "roles: profils suppression" on profils for delete to authenticated
  using ((select private.peut_gerer_profil(user_id)));

-- Catalogue des rôles : lisible par tout compte connecté (l'interface a besoin
-- des libellés et de la matrice pour griser les cases), modifiable seulement
-- depuis l'éditeur SQL — aucune politique d'écriture, volontairement.
create policy "roles: catalogue lecture" on roles for select to authenticated using (true);

-- Rôles d'un compte : visibles dès qu'on voit le compte.
create policy "roles: liaison lecture" on profils_roles for select to authenticated
  using (user_id = auth.uid() or (select private.a_un_des_roles(array['technique','admin'])));
-- Attribuer : jamais à soi-même, et seulement un rôle que l'on est habilité à
-- donner. `source = 'manuel'` interdit de déguiser une attribution en SSO.
create policy "roles: liaison attribution" on profils_roles for insert to authenticated
  with check (
    user_id <> auth.uid()
    and source = 'manuel'
    and (select private.peut_attribuer(role))
  );
-- Retirer : mêmes conditions. Le retrait du DERNIER détenteur d'un rôle
-- protégé est refusé par le déclencheur de contrainte (plus bas).
create policy "roles: liaison retrait" on profils_roles for delete to authenticated
  using (
    user_id <> auth.uid()
    and source = 'manuel'
    and (select private.peut_attribuer(role))
  );
-- ONGLETS VISIBLES PAR RÔLE. Lecture pour tout compte connecté : chacun a
-- besoin de savoir ce que SES rôles lui montrent, et la table ne dit rien de
-- confidentiel — quels onglets un rôle affiche, pas ce qu'il peut écrire.
create policy "onglets: lecture" on onglets_par_role for select to authenticated
  using (true);
-- Écriture réservée au droit `parametres.technique`, donc au rôle technique :
-- même logique que la veille de nuit globale ou la purge du journal, c'est un
-- réglage d'infrastructure. ⚠ Cette liste est le MIROIR de ROLES_QUI_ROUVRENT
-- (src/core/roles.ts) ; src/data/securite.test.ts compare les deux.
create policy "onglets: reglage" on onglets_par_role for insert to authenticated
  with check ((select private.a_le_role('technique')));
create policy "onglets: masquage" on onglets_par_role for delete to authenticated
  using ((select private.a_le_role('technique')));

-- Grilles horaires : PARTAGÉES entre l'informatique et l'exploitation. Un
-- horaire corrigé un matin de service ne doit pas attendre le prestataire.
create policy "roles: grilles" on grilles for all to authenticated
  using ((select private.a_un_des_roles(array['technique','admin','supervision'])))
  with check ((select private.a_un_des_roles(array['technique','admin','supervision'])));

-- Écrans : PRÉ-DÉCLARÉS par un administrateur (id, gare, type). L'écran ne
-- fait que donner signe de vie — jamais d'INSERT anonyme, et les colonnes
-- qu'il peut toucher sont verrouillées par des GRANT de colonnes.
revoke insert, update, delete, truncate on ecrans from anon;
grant update (derniere_vue, donnees_maj, date_affichee, version_app, reseau)
  on ecrans to anon;
grant select, insert, update, delete on ecrans to authenticated;

-- DÉCISION ASSUMÉE : le signal de vie reste ANONYME, sans identité propre à
-- chaque écran. Un poste en gare n'a pas de secret à protéger et n'aurait de
-- toute façon aucun moyen d'en garder un — la clé publishable est publique
-- par conception. Trois garde-fous encadrent cette ouverture :
--   1. la portée est bornée par les GRANT de COLONNES ci-dessus : un anonyme
--      ne touche que les colonnes du signal de vie, jamais
--      recharger_demande_at (il ne peut donc pas ordonner le rechargement des
--      écrans de la ligne), ni id, gare ou type ;
--   2. l'INSERT lui est interdit : les postes sont pré-déclarés par un
--      administrateur, une ligne inconnue n'écrit nulle part ;
--   3. un signal de vie ne peut être ni antidaté ni postdaté : toute écriture
--      qui MODIFIE derniere_vue voit sa valeur remplacée par now() côté
--      serveur (trg_signal_de_vie). L'horloge du Raspberry n'entre plus dans
--      le calcul de fraîcheur, et une date lointaine ne peut plus rendre un
--      poste « vivant » indéfiniment. Le déclencheur est CONDITIONNEL à
--      dessein : sans cela, une action de supervision (ordre de rechargement,
--      réglage de veille) réécrirait derniere_vue et ferait passer un écran
--      MORT pour vivant — l'inverse exact du but recherché.
--      donnees_maj, elle, n'est pas forcée mais BORNÉE : jamais postérieure à
--      l'instant présent, mais librement antérieure — c'est le cas normal
--      d'un écran vivant dont le réseau est coupé, et c'est cette information
--      qu'il faut préserver. Conséquence assumée : un tiers peut faire
--      paraître des données plus VIEILLES qu'elles ne sont, jamais plus
--      fraîches ; l'erreur possible va donc dans le sens de la fausse alerte,
--      pas du faux « tout va bien ».
-- Fermeture définitive en phase 2 : le micro-serveur interne de la Régie
-- prendra en charge les écritures des écrans et le rôle anon disparaîtra.
create policy "signal de vie" on ecrans for update to anon
  using (true) with check (true);
-- L'IDENTITÉ d'un poste (le déclarer, l'oublier) relève de l'informatique ;
-- le COMMANDER — recharger après une mise en ligne, régler sa veille un soir
-- de nocturne, ajuster la vitesse du bandeau de CE poste — relève de
-- l'exploitation, qui ne doit jamais attendre le prestataire. La CAISSE en
-- fait partie depuis le 06/09/2026 : l'agent est souvent seul en gare le
-- matin, et un écran resté sur la veille ne s'attrape pas par téléphone.
-- RLS ne sait pas quelles COLONNES changent : le déclencheur
-- `trg_roles_ecrans_identite` réserve `gare` et `type` au rôle technique —
-- il exige POSITIVEMENT `technique`, il n'énumère aucun rôle interdit, si
-- bien qu'élargir la politique ci-dessous ne peut pas l'affaiblir.
create policy "roles: ecrans declarer" on ecrans for insert to authenticated
  with check ((select private.a_le_role('technique')));
create policy "roles: ecrans commander" on ecrans for update to authenticated
  using ((select private.a_un_des_roles(array['technique','supervision','caisse'])))
  with check ((select private.a_un_des_roles(array['technique','supervision','caisse'])));
create policy "roles: ecrans oublier" on ecrans for delete to authenticated
  using ((select private.a_le_role('technique')));

-- LIMITE CONNUE : derniere_vue ne peut plus être remise à NULL par un UPDATE
-- (elle serait horodatée à now()). Un poste repart de NULL à sa déclaration
-- (INSERT, non concerné par le déclencheur) ; aucun usage d'exploitation n'a
-- besoin de cette remise à zéro.
-- Ajout sur base existante : supabase/migrations/2026-08-signal-de-vie-serveur.sql

-- Le serveur horodate le signal de vie : ni l'horloge d'un Raspberry, ni un
-- tiers muni de la clé publique ne décident plus de la fraîcheur d'un écran.
create or replace function private.horodate_signal_de_vie()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  -- Ne s'applique QU'aux écritures qui touchent ces colonnes : une action de
  -- supervision (veille, ordre de rechargement) ne fausse pas la dernière vue.
  if new.derniere_vue is distinct from old.derniere_vue then
    new.derniere_vue := now();
  end if;
  -- La dernière synchro réussie peut être ANTÉRIEURE (réseau coupé) mais
  -- jamais postérieure à maintenant.
  if new.donnees_maj is distinct from old.donnees_maj and new.donnees_maj is not null then
    new.donnees_maj := least(new.donnees_maj, now());
  end if;
  return new;
end;
$fn$;

revoke all on function private.horodate_signal_de_vie() from public;

drop trigger if exists trg_signal_de_vie on public.ecrans;
create trigger trg_signal_de_vie
  before update on public.ecrans
  for each row execute function private.horodate_signal_de_vie();

-- Publications : journal — écrit par tout rôle actif, lu par les connectés
create policy "roles: publications ecriture" on publications for insert to authenticated
  with check ((select private.a_un_des_roles(array['technique','admin','supervision','caisse'])));
create policy "roles: publications lecture" on publications for select to authenticated
  using ((select private.a_un_des_roles(array['technique','admin','supervision','caisse'])));

-- ------------------------------------------------- garde-fous des rôles
-- Ces déclencheurs s'appliquent à TOUS les chemins : l'application, une Edge
-- Function à clé secrète, l'éditeur SQL et la cascade déclenchée par la
-- suppression d'un compte depuis le tableau de bord Supabase. RLS, elle, ne
-- s'applique ni à `service_role` ni au propriétaire des tables — c'est le même
-- principe que le journal d'exploitation : rien ne doit y échapper.

-- (a) Attribution : la matrice du catalogue est REJOUÉE ici, en plus de la
--     politique RLS.
create or replace function private.proteger_profils_roles()
returns trigger language plpgsql security definer set search_path = '' as $fn$
declare
  cible uuid;
  role_vise text;
  contexte text := current_setting('tmb.attribution_systeme', true);
begin
  if tg_op = 'UPDATE' then
    raise exception 'Une attribution de rôle est immuable : retirez le rôle, puis attribuez-le.'
      using errcode = 'check_violation';
  end if;
  -- NEW n'existe pas sur un DELETE (et OLD pas sur un INSERT) : y toucher
  -- lèverait « record new is not assigned yet ».
  if tg_op = 'DELETE' then
    cible := old.user_id;
    role_vise := old.role;
  else
    cible := new.user_id;
    role_vise := new.role;
  end if;

  if auth.uid() is null then
    -- Écriture « sans visage » : installation, synchronisation SSO, dépannage.
    -- Elle doit être REVENDIQUÉE, sinon une Edge Function compromise ou une
    -- fausse manœuvre en SQL passerait pour un geste légitime.
    if contexte is null or contexte not in ('migration', 'entra', 'secours') then
      raise exception 'Attribution de rôle sans utilisateur connecté refusée.'
        using errcode = 'check_violation',
              hint = 'Depuis l''éditeur SQL : set local tmb.attribution_systeme = ''secours'';';
    end if;
    if tg_op = 'INSERT' then
      new.source := case when contexte = 'entra' then 'entra' else 'manuel' end;
      new.attribue_par := coalesce(new.attribue_par, 'script (' || contexte || ')');
      return new;
    end if;
    return old;
  end if;

  if cible = auth.uid() then
    raise exception 'Personne ne modifie ses propres rôles.'
      using errcode = 'check_violation';
  end if;
  if not private.peut_attribuer(role_vise) then
    raise exception 'Le rôle « % » ne fait pas partie de ceux que vous pouvez attribuer.', role_vise
      using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'INSERT' then
    new.source := 'manuel';
    new.attribue_par := private.email_appelant();
    return new;
  end if;
  return old;
end $fn$;
revoke all on function private.proteger_profils_roles() from public;

drop trigger if exists trg_roles_proteger on profils_roles;
create trigger trg_roles_proteger before insert or update or delete on profils_roles
  for each row execute function private.proteger_profils_roles();

-- TRUNCATE ne déclenche aucun déclencheur de LIGNE : il lui faut le sien.
create or replace function private.interdire_truncate_roles()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  raise exception 'TRUNCATE interdit sur %.', tg_table_name using errcode = 'check_violation';
end $fn$;
revoke all on function private.interdire_truncate_roles() from public;

drop trigger if exists trg_roles_pas_de_truncate on profils_roles;
create trigger trg_roles_pas_de_truncate before truncate on profils_roles
  for each statement execute function private.interdire_truncate_roles();

-- (b) Quorum : il reste toujours au moins un compte actif « technique » et un
--     « admin ». Sans technique, plus personne ne peut charger une grille ni
--     déclarer un écran ; sans admin, plus personne ne gère les comptes.
--     Déclencheur de CONTRAINTE DIFFÉRÉ, vérifié à la fin de la transaction :
--     depuis l'éditeur SQL, « retirer le rôle à A puis le donner à B » passe
--     dans un même begin/commit. Depuis la supervision (une transaction par
--     requête), il faut DONNER d'abord, RETIRER ensuite — le message le dit.
--     Le verrou consultatif sérialise deux retraits concurrents : sans lui,
--     deux transactions retirant chacune l'un des deux derniers détenteurs
--     réussiraient toutes les deux.
create or replace function private.verifier_quorum_roles()
returns trigger language plpgsql security definer set search_path = '' as $fn$
declare
  r record;
begin
  -- Sur un UPDATE de `profils`, seule la DÉSACTIVATION touche au quorum. Le
  -- test est imbriqué : NEW n'existe pas sur un DELETE, et PL/pgSQL évalue
  -- l'expression entière avant de la court-circuiter.
  if tg_op = 'UPDATE' then
    if not (old.actif and not new.actif) then
      return null;
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtext('tmb.quorum_roles'));

  for r in select code, libelle from public.roles where protege loop
    if private.nb_detenteurs_actifs(r.code) = 0 then
      raise exception 'Refusé : il doit toujours rester au moins un compte actif « % ».', r.libelle
        using errcode = 'check_violation',
              hint = 'Donnez d''abord ce rôle à un autre compte actif, puis recommencez.';
    end if;
  end loop;
  return null;
end $fn$;
revoke all on function private.verifier_quorum_roles() from public;

drop trigger if exists trg_roles_quorum_liaison on profils_roles;
create constraint trigger trg_roles_quorum_liaison
  after delete on profils_roles
  deferrable initially deferred
  for each row execute function private.verifier_quorum_roles();

-- Sur `profils` : couvre la désactivation, la suppression depuis l'interface,
-- ET la cascade déclenchée par `auth.users` (tableau de bord Supabase,
-- auth.admin.deleteUser) — la clé étrangère contourne RLS, jamais les
-- déclencheurs.
drop trigger if exists trg_roles_quorum_profils on profils;
create constraint trigger trg_roles_quorum_profils
  after update or delete on profils
  deferrable initially deferred
  for each row execute function private.verifier_quorum_roles();
-- (b bis) ONGLETS PAR RÔLE — deux garde-fous, en BASE et pas seulement dans
--     l'écran, parce que ni RLS ni l'interface ne couvrent `service_role` ni
--     le tableau de bord Supabase.
--
--     1. IDENTITÉ DE L'AUTEUR. `regle_par` est posée depuis le JETON, jamais
--        fournie par le client — le GRANT d'INSERT ne porte d'ailleurs que
--        sur (role, onglet). Contrairement à `profils_roles`, une écriture
--        « sans visage » n'a pas à être REVENDIQUÉE : cette table n'accorde
--        aucun droit, elle ne fait que ranger une barre de navigation. Exiger
--        un `set local` ici serait de la friction sans contrepartie.
create or replace function private.marquer_reglage_onglet()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  new.regle_par := coalesce(private.email_appelant(), 'script');
  new.regle_le := now();
  return new;
end $fn$;
revoke all on function private.marquer_reglage_onglet() from public;

drop trigger if exists trg_onglets_auteur on onglets_par_role;
create trigger trg_onglets_auteur before insert on onglets_par_role
  for each row execute function private.marquer_reglage_onglet();

--     2. ANTI-ENFERMEMENT. Le risque propre à ce réglage : masquer l'onglet
--        Utilisateurs à tout le monde et perdre le seul chemin qui permet de
--        le rouvrir. La carte « Onglets visibles par rôle » y vit, et elle
--        demande `parametres.technique`.
--
--        Règle MINIMALE : au moins un rôle capable de rouvrir la porte doit
--        continuer à voir l'onglet Utilisateurs. « Voir » a ici exactement le
--        sens de `ongletsVisibles()` côté front — un rôle SANS AUCUNE LIGNE
--        retombe sur la matrice du code, donc voit l'onglet : ce cas ne ferme
--        rien et n'a pas à être refusé. Tout supprimer se soigne donc tout
--        seul ; c'est le réglage PARTIEL qui enferme.
--
--        Un seul onglet est protégé, et un seul rôle en pratique : c'est
--        volontairement le strict nécessaire pour rouvrir la porte. Depuis
--        Utilisateurs, le technique rétablit tout le reste.
--
--        DIFFÉRÉ + VERROU CONSULTATIF, comme le quorum des rôles : différé
--        pour qu'un échange « masquer ici, accorder là » passe dans une même
--        transaction ; verrouillé pour que deux transactions supprimant
--        chacune l'un des deux derniers accès ne réussissent pas toutes deux.
create or replace function private.verifier_quorum_onglets()
returns trigger language plpgsql security definer set search_path = '' as $fn$
declare
  -- MIROIR de ROLES_QUI_ROUVRENT (src/core/roles.ts) : les rôles portant
  -- `parametres.technique`. Si un rôle gagne ce droit un jour, l'ajouter ici.
  rouvreurs constant text[] := array['technique'];
  onglet_secours constant text := 'utilisateurs';
  restants int;
begin
  perform pg_advisory_xact_lock(hashtext('tmb.quorum_onglets'));

  select count(*) into restants
    from unnest(rouvreurs) as r(code)
   where not exists (
           select 1 from public.onglets_par_role o where o.role = r.code)
      or exists (
           select 1 from public.onglets_par_role o
            where o.role = r.code and o.onglet = onglet_secours);

  if restants = 0 then
    raise exception
      'Refusé : au moins un rôle capable de rouvrir ce réglage doit garder l''onglet Utilisateurs.'
      using errcode = 'check_violation',
            hint = 'Rendez d''abord l''onglet Utilisateurs à un rôle technique, puis recommencez. Pour tout rouvrir depuis l''éditeur SQL : delete from onglets_par_role where role = ''technique'';';
  end if;
  return null;
end $fn$;
revoke all on function private.verifier_quorum_onglets() from public;

drop trigger if exists trg_onglets_quorum on onglets_par_role;
create constraint trigger trg_onglets_quorum
  after insert or delete on onglets_par_role
  deferrable initially deferred
  for each row execute function private.verifier_quorum_onglets();

-- TRUNCATE ne déclenche aucun déclencheur de ligne : il lui faut le sien.
-- Ici, vider la table RESTAURE le comportement du code (repli) et n'enferme
-- personne — mais l'interdire garde la trace au journal, qui ne verrait rien
-- passer autrement.
drop trigger if exists trg_onglets_pas_de_truncate on onglets_par_role;
create trigger trg_onglets_pas_de_truncate before truncate on onglets_par_role
  execute function private.interdire_truncate_roles();

-- (c) On ne se désactive pas soi-même (ceinture et bretelles : la politique
--     « roles: profils gestion » l'interdit déjà par peut_gerer_profil).
create or replace function private.interdire_auto_desactivation()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  if auth.uid() is not null and new.user_id = auth.uid()
     and old.actif and not new.actif then
    raise exception 'Vous ne pouvez pas désactiver votre propre compte.'
      using errcode = 'check_violation';
  end if;
  return new;
end $fn$;
revoke all on function private.interdire_auto_desactivation() from public;

drop trigger if exists trg_roles_auto_desactivation on profils;
create trigger trg_roles_auto_desactivation before update of actif on profils
  for each row when (old.actif is distinct from new.actif)
  execute function private.interdire_auto_desactivation();

-- (d) Identité d'un écran : la politique UPDATE ouvre la table au technique ET
--     à l'exploitation (supervision, caisse), mais RLS ne sait pas quelles
--     COLONNES changent. Seul le technique déplace un poste ou en change le
--     type.
--     ⚠ La condition est une LISTE BLANCHE d'un seul nom : elle exige
--     `a_le_role('technique')`, elle n'énumère pas les rôles à refuser.
--     Ajouter un rôle à la politique UPDATE ne l'affaiblit donc jamais, et
--     il ne faut PAS la réécrire en liste de rôles interdits — le prochain
--     rôle créé passerait à travers par défaut.
create or replace function private.proteger_identite_ecran()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  if (new.gare is distinct from old.gare or new.type is distinct from old.type)
     and auth.uid() is not null and not private.a_le_role('technique') then
    raise exception 'Changer la gare ou le type d''un écran relève du rôle technique.'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end $fn$;
revoke all on function private.proteger_identite_ecran() from public;

drop trigger if exists trg_roles_ecrans_identite on ecrans;
create trigger trg_roles_ecrans_identite before update of gare, type on ecrans
  for each row execute function private.proteger_identite_ecran();

-- (e) Colonnes `maj` HONNÊTES. `params.maj` et `circulations.maj` sont
--     déclarées `default now()`, or un défaut ne s'applique qu'à l'INSERT :
--     elles restaient donc FIGÉES à la date de création de la ligne, alors que
--     leur nom promet la dernière écriture. `saveParams` fait un upsert sans
--     jamais toucher `maj`, et aucun déclencheur ne la remontait.
--
--     Ce n'est pas cosmétique. Mesuré en production le 07/09/2026 :
--     `params.maj` de la clé `meteo_sommet` valait le 24/08 alors que la météo
--     avait été saisie le matin même — et la conclusion tirée de cette lecture
--     (« météo de quatorze jours ») a été annoncée à tort en gare. Une colonne
--     nommée « maj » qui ne bouge pas invite à croire périmée une donnée
--     fraîche : c'est un piège actif, et le prochain à la lire, humain ou
--     agent, y tombera pareil.
--
--     UN DÉCLENCHEUR PLUTÔT QUE LA SUPPRESSION, pour trois raisons. Le geste
--     est ADDITIF et réversible, là où `drop column` ne l'est pas en
--     production. `params` a UNE ligne par clé, donc `params.maj` de la ligne
--     `meteo_sommet` date réellement la météo — ce que `heure_releve`, saisi à
--     la main sans date, ne dira jamais seul, et c'est de quoi permettre un
--     jour aux écrans de savoir si la météo affichée est du jour. Enfin le
--     journal d'exploitation ne rend PAS ces colonnes redondantes : il ne
--     consigne que les valeurs CHANGÉES, donc une ligne réécrite à l'identique
--     n'y laisse aucune trace, là où `maj` la datera.
--
--     Ni `security definer` ni GRANT : la fonction ne touche que NEW, et
--     EXECUTE d'une fonction de déclencheur est vérifié à la création du
--     déclencheur, pas à chaque appel. `now()` reste résolu avec un
--     `search_path` vide, il vit dans `pg_catalog`.
--
--     Aucun bruit au journal : les deux déclencheurs de trace passent une
--     LISTE explicite de colonnes surveillées, dont `maj` ne fait pas partie.
create or replace function private.remonte_maj()
returns trigger language plpgsql set search_path = '' as $fn$
begin
  new.maj := now();
  return new;
end $fn$;
revoke all on function private.remonte_maj() from public;

drop trigger if exists trg_maj_params on params;
create trigger trg_maj_params before update on params
  for each row execute function private.remonte_maj();

drop trigger if exists trg_maj_circulations on circulations;
create trigger trg_maj_circulations before update on circulations
  for each row execute function private.remonte_maj();

-- ------------------------------------------- journal d'exploitation
-- Trace permanente de chaque ÉCRITURE, alimentée par DÉCLENCHEURS (rien
-- n'y échappe, pas même une correction faite directement en SQL). Distinct
-- du journal des PUBLICATIONS (table publications).
-- Ajout sur base existante : supabase/ajout-journal-exploitation.sql
-- ---------------------------------------------------------------------------
-- 1. La table
-- ---------------------------------------------------------------------------
create table if not exists journal_exploitation (
  id bigint generated always as identity primary key,
  quand timestamptz not null default now(),
  qui text,                       -- email de l'agent, résolu depuis profils
  table_cible text not null,
  cle text not null,              -- identifiant de la ligne (ou date + n° de train)
  champ text not null,
  avant text,
  apres text,
  date_service date               -- journée d'exploitation concernée, si connue
);

create index if not exists idx_journal_quand on journal_exploitation (quand desc);
create index if not exists idx_journal_date_service on journal_exploitation (date_service);

alter table journal_exploitation enable row level security;

-- Lecture : tout compte connecté et actif… SAUF les lignes qui tracent les
-- comptes et les rôles — l'annuaire des habilitations ne regarde que ceux qui
-- gèrent des comptes. Aucune écriture depuis les clients : seul le déclencheur
-- écrit, en SECURITY DEFINER.
drop policy if exists "roles: journal lecture" on journal_exploitation;
create policy "roles: journal lecture" on journal_exploitation for select to authenticated
  using (
    case
      when table_cible in ('profils', 'profils_roles', 'roles')
        then (select private.a_un_des_roles(array['technique','admin']))
      else (select private.a_un_des_roles(array['technique','admin','supervision','caisse']))
    end
  );

revoke insert, update, delete, truncate on journal_exploitation from anon, authenticated;
grant select on journal_exploitation to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Le déclencheur : une ligne par CHAMP réellement modifié
-- ---------------------------------------------------------------------------
-- Les colonnes à surveiller sont passées en ARGUMENTS du déclencheur : sur
-- `ecrans`, on ne veut surtout pas tracer derniere_vue / donnees_maj /
-- version_app / reseau, sinon les signaux de vie (6 écrans, toutes les 60 s,
-- soit ~8 600 lignes par jour) noieraient le journal.
--
-- TG_ARGV[0] = expression de la clé métier, TG_ARGV[1] = colonne de date de
-- service (ou ''), TG_ARGV[2..] = colonnes à surveiller. Si aucune colonne
-- n'est précisée, toutes les colonnes de la ligne sont comparées.
create or replace function private.tracer_ecriture()
returns trigger language plpgsql security definer set search_path = '' as $fn$
declare
  avant_json jsonb;
  apres_json jsonb;
  colonne text;
  colonnes text[];
  v_avant text;
  v_apres text;
  v_cle text;
  v_date date;
  v_qui text;
begin
  avant_json := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
  apres_json := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;

  -- Clé métier lisible : soit l'expression fournie, soit l'id de la ligne.
  v_cle := coalesce(
    (case when tg_op = 'DELETE' then avant_json else apres_json end) ->> tg_argv[0],
    '?'
  );
  -- Une clé composée (date + numéro) est fournie séparée par une virgule.
  if position(',' in tg_argv[0]) > 0 then
    v_cle := '';
    foreach colonne in array string_to_array(tg_argv[0], ',') loop
      v_cle := v_cle
        || case when v_cle = '' then '' else ' ' end
        || coalesce((case when tg_op = 'DELETE' then avant_json else apres_json end) ->> colonne, '?');
    end loop;
  end if;

  if tg_argv[1] <> '' then
    v_date := ((case when tg_op = 'DELETE' then avant_json else apres_json end) ->> tg_argv[1])::date;
  end if;

  -- Email de l'agent : jamais l'uuid brut, qui ne dit rien à l'exploitant.
  -- Il vient de SON JETON, non de `profils` : personne ne peut réécrire une
  -- adresse pour faire imputer ses écritures à un collègue.
  v_qui := private.email_appelant();

  if array_length(tg_argv, 1) > 2 then
    -- TG_ARGV est indexé à partir de 0 : les colonnes surveillées occupent
    -- donc les positions 2 à n-1, pas 3 à n.
    colonnes := tg_argv[2:array_length(tg_argv, 1) - 1];
  else
    colonnes := array(
      select k from jsonb_object_keys(apres_json || avant_json) k
      where k not in ('id', 'maj')
    );
  end if;

  foreach colonne in array colonnes loop
    v_avant := avant_json ->> colonne;
    v_apres := apres_json ->> colonne;
    if v_avant is not distinct from v_apres then
      continue;
    end if;

    -- Valeur JSON (table `params`) : on descend d'un cran pour consigner
    -- « t 8 → 12 » plutôt que l'objet météo entier, illisible au journal.
    if jsonb_typeof(avant_json -> colonne) = 'object'
       or jsonb_typeof(apres_json -> colonne) = 'object' then
      declare
        sous_cle text;
        a_sous text;
        b_sous text;
      begin
        -- On ne concatène que les côtés qui SONT des objets : passer d'un
        -- scalaire à un objet ferait sinon échouer l'opérateur ||.
        foreach sous_cle in array array(
          select k from jsonb_object_keys(
            (case when jsonb_typeof(apres_json -> colonne) = 'object'
                  then apres_json -> colonne else '{}'::jsonb end)
            ||
            (case when jsonb_typeof(avant_json -> colonne) = 'object'
                  then avant_json -> colonne else '{}'::jsonb end)
          ) k
        ) loop
          a_sous := avant_json -> colonne ->> sous_cle;
          b_sous := apres_json -> colonne ->> sous_cle;
          if a_sous is distinct from b_sous then
            insert into public.journal_exploitation
              (qui, table_cible, cle, champ, avant, apres, date_service)
            values (v_qui, tg_table_name, v_cle, sous_cle, a_sous, b_sous, v_date);
          end if;
        end loop;
      end;
    else
      insert into public.journal_exploitation
        (qui, table_cible, cle, champ, avant, apres, date_service)
      values (v_qui, tg_table_name, v_cle, colonne, v_avant, v_apres, v_date);
    end if;
  end loop;

  return null; -- AFTER trigger : la valeur de retour est ignorée
end $fn$;

revoke all on function private.tracer_ecriture() from public;

-- ---------------------------------------------------------------------------
-- 3. Pose des déclencheurs
-- ---------------------------------------------------------------------------
-- Note : tg_argv[0] = clé métier, tg_argv[1] = colonne de date de service,
-- le reste = colonnes surveillées (vide = toutes).

drop trigger if exists trg_journal_circulations on circulations;
create trigger trg_journal_circulations
  after insert or update or delete on circulations
  for each row execute function private.tracer_ecriture(
    'date,numero', 'date',
    'statut', 'retard_min', 'motif', 'rame', 'terminus', 'facultatif_actif',
    'sans_voyageurs', 'commanditaire', 'nature', 'libelle', 'acces'
  );

-- Affluence : « qui » et « quand », posés côté SERVEUR. L'adresse vient du
-- JETON de l'appelant (email_appelant), jamais du client — une signature
-- écrite par le navigateur se forgerait.
create or replace function private.affluence_signe()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  new.maj_par := private.email_appelant();
  new.maj_le := now();
  return new;
end $fn$;

drop trigger if exists trg_affluence_signe on affluence;
create trigger trg_affluence_signe
  before insert or update on affluence
  for each row execute function private.affluence_signe();

drop trigger if exists trg_journal_affluence on affluence;
create trigger trg_journal_affluence
  after insert or update or delete on affluence
  for each row execute function private.tracer_ecriture('date,numero', 'date', 'niveau');

-- MACHINES DU JOUR (13/12/2026) : la colonne `jours.machines` et le journal
-- de `jours`, qui la suit — bloc recopié TEL QUEL de
-- migrations/2026-12-machines-du-jour.sql (src/data/securite.test.ts).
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

drop trigger if exists trg_journal_messages on messages;
create trigger trg_journal_messages
  after insert or update or delete on messages
  for each row execute function private.tracer_ecriture('id', '');

drop trigger if exists trg_journal_medias on medias;
create trigger trg_journal_medias
  after insert or update or delete on medias
  for each row execute function private.tracer_ecriture('id', '');
-- Onglets par rôle : une ligne de journal par onglet accordé ou masqué, au
-- même titre qu'un changement de rôle. La clé métier « technique horaires »
-- se lit sans décodage.
drop trigger if exists trg_journal_onglets on onglets_par_role;
create trigger trg_journal_onglets
  after insert or delete on onglets_par_role
  for each row execute function private.tracer_ecriture('role,onglet', '');

drop trigger if exists trg_journal_params on params;
create trigger trg_journal_params
  after insert or update or delete on params
  for each row execute function private.tracer_ecriture('cle', '', 'valeur');

drop trigger if exists trg_journal_machines on machines;
create trigger trg_journal_machines
  after insert or update or delete on machines
  for each row execute function private.tracer_ecriture('nom', '');

drop trigger if exists trg_journal_motifs on motifs;
create trigger trg_journal_motifs
  after insert or update or delete on motifs
  for each row execute function private.tracer_ecriture('fr', '');

drop trigger if exists trg_journal_ciels on ciels;
create trigger trg_journal_ciels
  after insert or update or delete on ciels
  for each row execute function private.tracer_ecriture('fr', '');

drop trigger if exists trg_journal_modeles on modeles_messages;
create trigger trg_journal_modeles
  after insert or update or delete on modeles_messages
  for each row execute function private.tracer_ecriture('id', '');

-- ÉCRANS : uniquement ce qui relève de l'exploitation. Le déclencheur est
-- restreint par `update of` ET par la liste de colonnes — les signaux de vie
-- (derniere_vue, donnees_maj, version_app, reseau) ne déclenchent RIEN et ne
-- sont jamais consignés.
-- Grilles : import (INSERT) et activation/désactivation (UPDATE de `actif`).
-- Le contenu — des milliers de caractères — n'est volontairement PAS surveillé.
drop trigger if exists trg_journal_grilles on grilles;
create trigger trg_journal_grilles
  after insert or update or delete on grilles
  for each row execute function private.tracer_ecriture(
    'version', '', 'actif', 'libelle', 'periodes', 'commentaire'
  );

-- COMPTES : nom et activation. La liste des rôles a son propre déclencheur
-- ci-dessous, qui écrit une ligne lisible par rôle accordé ou retiré.
drop trigger if exists trg_journal_profils on profils;
create trigger trg_journal_profils
  after insert or delete or update of nom, actif on profils
  for each row execute function private.tracer_ecriture('email', '', 'nom', 'actif');

-- RÔLES : une ligne par rôle accordé ou retiré, avec l'adresse de la personne
-- concernée en clé — un uuid ne dirait rien à l'exploitant.
create or replace function private.tracer_role()
returns trigger language plpgsql security definer set search_path = '' as $fn$
declare
  cible uuid;
  email_cible text;
  suffixe text := '';
  auteur text;
  role_retire text;
  role_accorde text;
begin
  -- NEW n'est pas assigné sur un DELETE, OLD ne l'est pas sur un INSERT.
  if tg_op = 'DELETE' then
    cible := old.user_id;
    role_retire := old.role;
    auteur := coalesce(private.email_appelant(), 'script');
    if old.source = 'entra' then suffixe := ' (SSO)'; end if;
  else
    cible := new.user_id;
    role_accorde := new.role;
    auteur := coalesce(private.email_appelant(), new.attribue_par, 'script');
    if new.source = 'entra' then suffixe := ' (SSO)'; end if;
  end if;

  select p.email into email_cible from public.profils p where p.user_id = cible;
  insert into public.journal_exploitation (qui, table_cible, cle, champ, avant, apres)
  values (auteur, 'profils_roles', coalesce(email_cible, cible::text),
          'role' || suffixe, role_retire, role_accorde);
  return null;
end $fn$;
revoke all on function private.tracer_role() from public;

drop trigger if exists trg_journal_profils_roles on profils_roles;
create trigger trg_journal_profils_roles after insert or delete on profils_roles
  for each row execute function private.tracer_role();

drop trigger if exists trg_journal_ecrans on ecrans;
create trigger trg_journal_ecrans
  after insert or delete or
    update of veille_debut, veille_fin, vitesse_ticker_px_s, gare, type,
      recharger_demande_at, surveille
  on ecrans
  for each row execute function private.tracer_ecriture(
    'id', '', 'veille_debut', 'veille_fin', 'vitesse_ticker_px_s', 'gare', 'type',
    'recharger_demande_at', 'surveille'
  );

-- ---------------------------------------------------------------------------
-- 4. Rétention : purge manuelle au-delà de 12 mois
-- ---------------------------------------------------------------------------
-- Volume attendu : quelques dizaines de lignes par jour — sans effet sur
-- l'offre gratuite. À lancer à la main une fois par an :
--     select private.purge_journal_exploitation();          -- 12 mois
--     select private.purge_journal_exploitation(24);        -- 24 mois
-- La fonction retourne le nombre de lignes supprimées.
-- RÉSERVÉE AU RÔLE TECHNIQUE : effacer douze mois de traces n'est pas un geste
-- d'exploitation. Le GRANT EXECUTE reste ouvert (la fonction s'évalue au nom
-- de l'appelant), c'est le corps qui refuse.
create or replace function private.purge_journal_exploitation(mois int default 12)
returns bigint language plpgsql security definer set search_path = '' as $fn$
declare
  supprimees bigint;
begin
  if auth.uid() is not null and not private.a_le_role('technique') then
    raise exception 'La purge du journal est réservée au rôle technique.'
      using errcode = 'insufficient_privilege';
  end if;
  -- PARAMÈTRE BORNÉ (F-01, seconde moitié). `make_interval(months => 0)` donne
  -- un intervalle NUL : `quand < now()` efface alors le journal ENTIER, c'est-
  -- à-dire la trace de toutes les écritures depuis l'installation, sans retour
  -- possible. Une valeur négative fait pire, elle emporte aussi les lignes
  -- postdatées. Un zéro se tape d'un doigt qui glisse, et `-12` au lieu de
  -- `12` est l'erreur de frappe la plus banale du monde : on refuse, on
  -- n'interprète pas. `null` est refusé aussi — il ne supprimait rien, mais en
  -- silence, et un appel qui ne fait rien sans le dire se rejoue.
  if mois is null or mois < 1 then
    raise exception 'Purge refusée : le nombre de mois doit valoir au moins 1 (reçu : %).', mois
      using errcode = 'invalid_parameter_value',
            hint = 'Rétention normale : select private.purge_journal_exploitation(12);';
  end if;
  delete from public.journal_exploitation
    where quand < now() - make_interval(months => mois);
  get diagnostics supprimees = row_count;
  return supprimees;
end $fn$;

revoke all on function private.purge_journal_exploitation(int) from public;
grant execute on function private.purge_journal_exploitation(int) to authenticated;

-- ---------------------------------------------------------------- realtime
-- `profils`, `profils_roles` et `roles` restent HORS de la publication :
-- l'annuaire du personnel et ses habilitations n'ont pas à être diffusés.
-- `onglets_par_role` en reste également DEHORS, pour une autre raison : une
-- barre de navigation qui se réorganise sous les doigts de quelqu'un en train
-- de saisir est pire que le délai d'un rechargement. Le réglage prend effet au
-- chargement suivant de la supervision.
-- `affluence` en fait partie : le guichet déclare complet le train qui part
-- dans trois minutes, et les trente secondes du repli de sondage seraient
-- trente secondes de trop.
alter publication supabase_realtime add table jours, circulations, messages,
  medias, params, machines, motifs, ciels, modeles_messages, ecrans, grilles,
  affluence;

-- ===========================================================================
-- LE GUETTEUR — alerter quand un écran cesse de donner signe de vie
--
-- Ajout sur base existante : supabase/migrations/2026-09-alerte-ecrans.sql,
-- qui porte en plus la MESURE préalable, la recette et la planification
-- `pg_cron` (celle-ci dépend de secrets de coffre propres à chaque projet, et
-- n'a donc pas sa place dans un schéma de référence).
-- src/data/scripts-sql.test.ts compare les deux copies.
--
-- CE QUE LE SQL NE SAIT PAS, ET NE DOIT PAS APPRENDRE : ni la règle de défaut
-- (dix minutes de silence), ni la fenêtre de veille de nuit. Elles vivent en
-- TypeScript, dans src/core/surveillance-ecrans.ts, et l'Edge Function
-- `alerte-ecrans` les applique. Les réécrire ici en ferait une SECONDE
-- énonciation de la même règle, et deux énonciations finissent par diverger.
-- Le SQL ne fait que conserver l'état.
-- ===========================================================================

-- La mémoire d'un ÉPISODE de panne : une ligne par poste actuellement en
-- défaut, et rien d'autre. C'est elle qui empêche la répétition — la tâche
-- tourne toutes les cinq minutes, elle aurait envoyé trente-six courriels
-- pendant la panne du 19/09/2026. La ligne disparaît au rétablissement, si
-- bien qu'une seconde panne du même poste est bien une NOUVELLE alerte.
create table if not exists alertes_ecran (
  ecran_id text primary key references ecrans (id) on delete cascade,
  -- Dernier signal de vie connu à la détection : l'heure que le courriel
  -- annonce, et la clé qui distingue deux épisodes.
  depuis timestamptz not null,
  detectee_at timestamptz not null default now(),
  -- Envois TENTÉS pour cet épisode : UN seul depuis que l'épisode est écrit
  -- AVANT le courriel (un réessai faisait boucler l'envoi quand son issue ne
  -- s'écrivait pas). Un échec reste dans `dernier_echec`, lisible en
  -- supervision ; il n'est plus rejoué.
  envois_tentes int not null default 0,
  -- Horodatage de l'envoi RÉUSSI ; NULL = détectée mais jamais dite. C'est ce
  -- qui interdit d'annoncer un rétablissement dont personne n'a connu la panne.
  envoyee_at timestamptz,
  -- Raison COURTE du dernier échec, affichée en supervision. Jamais un corps
  -- de réponse brut : il pourrait porter un jeton.
  dernier_echec text
);

alter table alertes_ecran enable row level security;

-- Lecture pour ceux qui voient l'onglet Écrans ; AUCUNE écriture par l'API.
-- Le guetteur écrit avec la clé secrète, qui contourne RLS : il n'a besoin
-- d'aucune politique, et n'en avoir aucune ferme la table à tout le reste. Une
-- alerte qu'un compte connecté pourrait effacer ne vaudrait rien.
drop policy if exists "roles: alertes lecture" on alertes_ecran;
create policy "roles: alertes lecture" on alertes_ecran for select to authenticated
  using ((select private.a_un_des_roles(array['technique','admin','supervision','caisse'])));

revoke all on alertes_ecran from anon, authenticated;
grant select on alertes_ecran to authenticated;

-- LA PREUVE QUE LE GUETTEUR A TOURNÉ. UNE ligne, jamais plus.
--
-- Un `pg_cron` qui ne se déclenche pas ressemble trait pour trait à une flotte
-- en bonne santé : aucun courriel, aucune pastille, rien. C'est le défaut
-- nommé six fois en trois semaines, dont une le 19/09/2026 même — un
-- `corrige-horloge.timer` visait un service `Type=oneshot` avec
-- `RemainAfterExit=yes`, que systemd ne relance jamais : colonne NEXT vide,
-- timer inerte, aucun message.
-- Le guetteur écrit ici à CHAQUE passage, qu'il ait ou non quelque chose à
-- dire, et la supervision affiche l'heure.
create table if not exists surveillance_etat (
  id boolean primary key default true constraint surveillance_etat_une_ligne check (id),
  derniere_execution timestamptz,
  dernier_resultat text
);

insert into surveillance_etat (id) values (true) on conflict (id) do nothing;

alter table surveillance_etat enable row level security;

drop policy if exists "roles: surveillance lecture" on surveillance_etat;
create policy "roles: surveillance lecture" on surveillance_etat for select to authenticated
  using ((select private.a_un_des_roles(array['technique','admin','supervision','caisse'])));

revoke all on surveillance_etat from anon, authenticated;
grant select on surveillance_etat to authenticated;

-- DESTINATAIRES DE L'ALERTE — un réglage, jamais du code.
--
-- Une seule adresse pour commencer, mais surtout PAS écrite dans le dépôt :
-- « une seule personne sait faire tourner le système » est le risque de fond
-- de ce projet, et une adresse en dur dans un dépôt public le grave dans le
-- marbre. La seconde s'ajoutera par un `update`, sans refonte ni déploiement.
--
-- DROITS : aucune politique n'est ajoutée. Les clés inconnues de `params` ne
-- sont ouvertes qu'au rôle `technique` (« roles: params technique »), ce qui
-- est exactement la bonne réponse — la caisse écrit la météo, elle n'a pas à
-- rediriger les alertes de la Régie.
--
-- Une CHECK ne peut pas contenir de sous-requête : la validation passe donc
-- par une fonction IMMUTABLE, seule façon de parcourir un tableau jsonb.
create or replace function private.adresses_alerte_valides(v jsonb)
returns boolean language sql immutable set search_path = '' as $fn$
  select jsonb_typeof(v) = 'array'
     and jsonb_array_length(v) <= 5
     and not exists (
       select 1 from jsonb_array_elements(v) e
       where jsonb_typeof(e) <> 'string'
          or (e #>> '{}') !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
     );
$fn$;

alter table params drop constraint if exists params_alertes_destinataires_forme;
alter table params add constraint params_alertes_destinataires_forme check (
  cle <> 'alertes_destinataires' or private.adresses_alerte_valides(valeur)
);

-- Créée VIDE. L'adresse se pose à la main (voir la migration) : elle n'a pas
-- sa place dans un dépôt public. Tant que la liste est vide, le guetteur
-- fonctionne et la pastille aussi ; il l'écrit dans
-- `surveillance_etat.dernier_resultat`, que la supervision affiche — l'oubli
-- est donc VISIBLE, il n'est pas silencieux.
insert into params (cle, valeur) values ('alertes_destinataires', '[]'::jsonb)
on conflict (cle) do nothing;

-- PÉRIODES D'OUVERTURE déclarées par l'exploitant (16/10/2026,
-- migrations/2026-10-periodes-exploitation.sql). Lues par le SITE WEB, qui en
-- tire « fermé pour l'intersaison, réouverture le … » ; les écrans de gare
-- n'en savent rien. Écriture : admin (« roles: params exploitation »).
-- Lecture : publique. Même forme que les alertes : une CHECK ne peut pas
-- parcourir un tableau, d'où la fonction IMMUTABLE. Le front valide de son
-- côté (src/core/periodes-exploitation.ts) : une liste corrompue vaut VIDE.
create or replace function private.periodes_exploitation_valides(v jsonb)
returns boolean language sql immutable set search_path = '' as $fn$
  select jsonb_typeof(v) = 'array'
     and jsonb_array_length(v) <= 20
     and not exists (
       select 1 from jsonb_array_elements(v) e
       where case
         when jsonb_typeof(e) <> 'object' then true
         when not (e ? 'du' and e ? 'au') then true
         when (select count(*) from jsonb_object_keys(e)) <> 2 then true
         when jsonb_typeof(e -> 'du') <> 'string' or jsonb_typeof(e -> 'au') <> 'string' then true
         when (e ->> 'du') !~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' then true
         when (e ->> 'au') !~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' then true
         when (e ->> 'du') > (e ->> 'au') then true
         else false
       end
     )
     and not exists (
       select 1
         from jsonb_array_elements(v) with ordinality a(e, i),
              jsonb_array_elements(v) with ordinality b(f, j)
        where a.i < b.j
          and (a.e ->> 'du') <= (b.f ->> 'au')
          and (b.f ->> 'du') <= (a.e ->> 'au')
     );
$fn$;

alter table params drop constraint if exists params_periodes_exploitation_forme;
alter table params add constraint params_periodes_exploitation_forme check (
  cle <> 'periodes_exploitation' or (
    case when jsonb_typeof(valeur) = 'array'
         then private.periodes_exploitation_valides(valeur)
         else false end
  )
);

insert into params (cle, valeur) values (
  'periodes_exploitation',
  '[{"du":"2026-06-13","au":"2026-09-27"},{"du":"2026-12-12","au":"2027-03-29"}]'::jsonb
)
on conflict (cle) do nothing;

-- Le déclencheur de la tâche planifiée. La logique vit dans une FONCTION et
-- non dans la commande de `cron.schedule` : corriger un `create or replace`
-- est simple, réécrire une planification l'est moins.
--
-- Elle LÈVE si un secret manque, et c'est voulu : la levée fait apparaître la
-- tâche en échec dans `cron.job_run_details`, avec son message. Un `return`
-- silencieux aurait donné une tâche verte qui ne fait rien — l'exacte panne
-- muette que ce chantier répare.
--
-- L'URL et le secret vivent dans le COFFRE : l'URL diffère entre le projet de
-- test et la production, et le secret n'a rien à faire dans un dépôt public.
-- Ce fichier est donc identique sur les deux projets. Les extensions
-- (`pg_cron`, `pg_net`) et la planification elle-même sont dans la migration.
create or replace function private.declenche_surveillance_ecrans()
returns bigint language plpgsql security definer set search_path = '' as $fn$
declare
  v_url text;
  v_cle text;
  v_requete bigint;
begin
  select decrypted_secret into v_url
    from vault.decrypted_secrets where name = 'url_alerte_ecrans';
  select decrypted_secret into v_cle
    from vault.decrypted_secrets where name = 'cle_guetteur';
  if v_url is null or v_cle is null then
    raise exception 'Guetteur : secret absent du coffre (url_alerte_ecrans / cle_guetteur).'
      using errcode = 'invalid_parameter_value',
            hint = 'Voir la section 7 de supabase/migrations/2026-09-alerte-ecrans.sql';
  end if;
  -- `pg_net` est ASYNCHRONE : cet appel rend un identifiant de requête, pas
  -- une réponse. La réponse atterrit dans `net._http_response`. La tâche est
  -- donc « réussie » dès que la requête est mise en file — d'où l'importance
  -- de `surveillance_etat`, que la FONCTION écrit : c'est la seule preuve que
  -- la chaîne entière a marché, et non seulement son premier maillon.
  select net.http_post(
    url := v_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cle-guetteur', v_cle
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  ) into v_requete;
  return v_requete;
end $fn$;

revoke all on function private.declenche_surveillance_ecrans() from public;

-- ---------------------------------------------------------------- storage
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('medias', 'medias', true, 20971520,
        array['image/jpeg','image/png','video/mp4'])
on conflict (id) do nothing;

-- Le bucket reste public : les écrans passent par l'URL publique, qui ne
-- traverse pas RLS. La lecture RLS n'est donc utile qu'à l'exploitation
-- (la suppression d'un fichier a besoin de voir l'objet).
-- Les trois rôles sont les mêmes que ceux de la table `medias` : sans le
-- SELECT, l'agent voit la fiche mais pas l'objet, et la suppression échoue
-- à mi-chemin en laissant un fichier orphelin dans le bucket.
create policy "roles: medias lecture" on storage.objects for select to authenticated
  using (bucket_id = 'medias' and (select private.a_un_des_roles(array['admin','supervision','caisse'])));
create policy "roles: medias ecriture" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'medias' and (select private.a_un_des_roles(array['admin','supervision','caisse'])));
create policy "roles: medias suppression" on storage.objects
  for delete to authenticated
  using (bucket_id = 'medias' and (select private.a_un_des_roles(array['admin','supervision','caisse'])));

-- ---------------------------------------------------------------- bulletin journalier
-- Copie EXACTE du bloc de migrations/2026-12-bulletin-journalier.sql
-- (src/data/securite.test.ts compare les deux).
-- >>> BULLETIN JOURNALIER ------------------------------------------------------
-- Planning d'exploitation : une ligne par (date, agent, code), importée
-- depuis le .xlsx d'hiver par l'onglet Bulletin journalier. Un import
-- REMPLACE les dates présentes dans le fichier, et seulement celles-là.
-- Pas de fonction RPC : la règle du dépôt n'admet aucune fonction dans le
-- schéma `public` hors liste (src/data/securite.test.ts). Le remplacement se
-- fait donc en trois temps côté fournisseur — relire, supprimer, insérer —
-- et RESTAURE ce qu'il a relu si l'insertion échoue (src/data/supabase.ts).
create table if not exists public.planning_affectations (
  date date not null,
  -- Nom TEL QU'ÉCRIT dans l'Excel : aucune table de prénoms.
  nom text not null check (length(btrim(nom)) between 1 and 120),
  section text not null
    check (section in ('conducteurs','chefs_de_bord','caisses','responsables')),
  code text not null check (length(btrim(code)) between 1 and 12),
  -- Code en italique dans l'Excel : agent en double (formation).
  formation boolean not null default false,
  -- Rang de la ligne dans l'onglet du mois : ordre des noms dans le bulletin.
  rang smallint not null default 0,
  source text check (source is null or length(source) <= 200),
  -- Posées par déclencheur depuis le jeton, jamais par le client.
  importe_le timestamptz not null default now(),
  importe_par text,
  primary key (date, nom, code)
);

-- Bulletins : UNIQUEMENT ce que l'humain a saisi ou forcé. Tout ce qui se
-- déduit de l'affichage (grille, section, rames, spéciaux, complets) ne
-- s'écrit PAS ici : il est recalculé à chaque ouverture et à chaque export,
-- si bien que le bulletin suit tout seul un train supprimé ou une rame
-- changée.
create table if not exists public.bulletins (
  date date primary key,
  -- Service du jour (rubrique D) ; null = pas encore choisi.
  service text check (service is null or service in ('hiver','petit-service','grand-service')),
  consignes jsonb not null default '{}'::jsonb check (jsonb_typeof(consignes) = 'object'),
  notes_trains jsonb not null default '{}'::jsonb check (jsonb_typeof(notes_trains) = 'object'),
  lignes_d jsonb not null default '{}'::jsonb check (jsonb_typeof(lignes_d) = 'object'),
  equipage jsonb not null default '{}'::jsonb check (jsonb_typeof(equipage) = 'object'),
  texte_b text check (texte_b is null or length(texte_b) <= 4000),
  redacteur text check (redacteur is null or length(redacteur) <= 10),
  -- Dernier export. `exporte_par` est posé par déclencheur depuis le jeton.
  exporte_le timestamptz,
  exporte_par text,
  -- Photographie de la journée publiée à l'export : « la journée a changé
  -- depuis le dernier export (T7 supprimé…) ».
  export_instantane jsonb
    check (export_instantane is null or jsonb_typeof(export_instantane) = 'array'),
  maj_le timestamptz not null default now(),
  maj_par text
);

-- Roulements : table RÉGLABLE « roulement → train(s) » par service. Les
-- libellés sont FIXES (posés ci-dessous) ; l'exploitation ne règle que la
-- liste ordonnée des trains : [{"numero":1,"sens":"montee"}, …].
create table if not exists public.roulements (
  service text not null check (service in ('hiver','petit-service','grand-service')),
  libelle text not null check (length(btrim(libelle)) between 1 and 30),
  ordre smallint not null default 0,
  trains jsonb not null default '[]'::jsonb check (jsonb_typeof(trains) = 'array'),
  maj_le timestamptz not null default now(),
  maj_par text,
  primary key (service, libelle)
);

alter table public.planning_affectations enable row level security;
alter table public.bulletins enable row level security;
alter table public.roulements enable row level security;

-- AUCUN droit pour `anon` : les écrans de gare ne lisent jamais un nom du
-- personnel. TRUNCATE n'est accordé à personne (RLS ne le filtre pas).
revoke all on public.planning_affectations from anon, authenticated;
revoke all on public.bulletins from anon, authenticated;
revoke all on public.roulements from anon, authenticated;
-- Pas d'UPDATE sur le planning : un import remplace (delete + insert).
grant select, delete on public.planning_affectations to authenticated;
grant insert (date, nom, section, code, formation, rang, source)
  on public.planning_affectations to authenticated;
-- Bulletins : `date` dans l'UPDATE, parce que le front fait un UPSERT (même
-- leçon que `affluence`, 10/09/2026). Les signatures ne sont accordées à
-- personne : le déclencheur les pose.
grant select on public.bulletins to authenticated;
grant insert (date, service, consignes, notes_trains, lignes_d, equipage, texte_b,
              redacteur, exporte_le, export_instantane)
  on public.bulletins to authenticated;
grant update (date, service, consignes, notes_trains, lignes_d, equipage, texte_b,
              redacteur, exporte_le, export_instantane)
  on public.bulletins to authenticated;
-- Roulements : les libellés sont fixes, seule la liste des trains se règle.
grant select on public.roulements to authenticated;
grant update (trains) on public.roulements to authenticated;

drop policy if exists "roles: planning lecture" on public.planning_affectations;
create policy "roles: planning lecture" on public.planning_affectations
  for select to authenticated
  using ((select private.a_un_des_roles(array['admin','supervision','caisse'])));
drop policy if exists "roles: planning ecriture" on public.planning_affectations;
create policy "roles: planning ecriture" on public.planning_affectations
  for insert to authenticated
  with check ((select private.a_un_des_roles(array['admin','supervision'])));
drop policy if exists "roles: planning retrait" on public.planning_affectations;
create policy "roles: planning retrait" on public.planning_affectations
  for delete to authenticated
  using ((select private.a_un_des_roles(array['admin','supervision'])));

drop policy if exists "roles: bulletins lecture" on public.bulletins;
create policy "roles: bulletins lecture" on public.bulletins
  for select to authenticated
  using ((select private.a_un_des_roles(array['admin','supervision','caisse'])));
drop policy if exists "roles: bulletins ecriture" on public.bulletins;
create policy "roles: bulletins ecriture" on public.bulletins
  for insert to authenticated
  with check ((select private.a_un_des_roles(array['admin','supervision'])));
drop policy if exists "roles: bulletins modification" on public.bulletins;
create policy "roles: bulletins modification" on public.bulletins
  for update to authenticated
  using ((select private.a_un_des_roles(array['admin','supervision'])))
  with check ((select private.a_un_des_roles(array['admin','supervision'])));

drop policy if exists "roles: roulements lecture" on public.roulements;
create policy "roles: roulements lecture" on public.roulements
  for select to authenticated
  using ((select private.a_un_des_roles(array['admin','supervision','caisse'])));
drop policy if exists "roles: roulements reglage" on public.roulements;
create policy "roles: roulements reglage" on public.roulements
  for update to authenticated
  using ((select private.a_un_des_roles(array['admin','supervision'])))
  with check ((select private.a_un_des_roles(array['admin','supervision'])));

-- Signatures, depuis le JETON de l'appelant (email_appelant), jamais du
-- client — une signature écrite par le navigateur se forgerait.
create or replace function private.planning_signe()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  new.importe_par := private.email_appelant();
  new.importe_le := now();
  return new;
end $fn$;
revoke all on function private.planning_signe() from public;

drop trigger if exists trg_planning_signe on public.planning_affectations;
create trigger trg_planning_signe
  before insert on public.planning_affectations
  for each row execute function private.planning_signe();

-- `exporte_par` suit `exporte_le` : il n'est réécrit que quand l'export
-- change, et vidé quand l'export l'est.
create or replace function private.bulletin_signe()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  new.maj_par := private.email_appelant();
  new.maj_le := now();
  if new.exporte_le is null then
    new.exporte_par := null;
  elsif tg_op = 'INSERT' or new.exporte_le is distinct from old.exporte_le then
    new.exporte_par := private.email_appelant();
  else
    new.exporte_par := old.exporte_par;
  end if;
  return new;
end $fn$;
revoke all on function private.bulletin_signe() from public;

drop trigger if exists trg_bulletin_signe on public.bulletins;
create trigger trg_bulletin_signe
  before insert or update on public.bulletins
  for each row execute function private.bulletin_signe();

create or replace function private.roulement_signe()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  new.maj_par := private.email_appelant();
  new.maj_le := now();
  return new;
end $fn$;
revoke all on function private.roulement_signe() from public;

drop trigger if exists trg_roulement_signe on public.roulements;
create trigger trg_roulement_signe
  before update on public.roulements
  for each row execute function private.roulement_signe();

-- VALEURS INITIALES des roulements (décision de l'exploitant du 13/12/2026),
-- miroir de ROULEMENTS_INITIAUX (src/core/bulletin.ts). HIVER : R1-CB1 → T1,
-- R2-CB2 → T3, R3-CB3 → T5, OL → T20 à la DESCENTE (le TRAIN 20 du samedi
-- est assuré par l'ouverture de ligne, départ Col de Voza). PETIT et GRAND
-- SERVICE : libellés seuls, AUCUN train — à remplir par l'exploitation.
-- `do nothing` : rejouer n'écrase jamais un réglage fait depuis.
insert into public.roulements (service, libelle, ordre, trains) values
  ('hiver', 'OL', 1, '[{"numero":20,"sens":"descente"}]'),
  ('hiver', 'R1-CB1', 2, '[{"numero":1,"sens":"montee"}]'),
  ('hiver', 'R2-CB2', 3, '[{"numero":3,"sens":"montee"}]'),
  ('hiver', 'R3-CB3', 4, '[{"numero":5,"sens":"montee"}]'),
  ('hiver', 'PM1/PM2', 5, '[]'),
  ('hiver', 'RV', 6, '[]'),
  ('petit-service', 'OL', 1, '[]'),
  ('petit-service', 'R1-CB1', 2, '[]'),
  ('petit-service', 'R2-CB2', 3, '[]'),
  ('petit-service', 'R3-CB3', 4, '[]'),
  ('petit-service', 'R4-CB4', 5, '[]'),
  ('petit-service', 'AT R5-CB5', 6, '[]'),
  ('petit-service', 'AT R6-CB6', 7, '[]'),
  ('petit-service', 'Voie', 8, '[]'),
  ('grand-service', 'OL', 1, '[]'),
  ('grand-service', 'R1-CB1', 2, '[]'),
  ('grand-service', 'R2-CB2', 3, '[]'),
  ('grand-service', 'R3-CB3', 4, '[]'),
  ('grand-service', 'R4-CB4', 5, '[]'),
  ('grand-service', 'AT R5-CB5', 6, '[]'),
  ('grand-service', 'AT R6-CB6', 7, '[]'),
  ('grand-service', 'Voie', 8, '[]')
on conflict (service, libelle) do nothing;
-- <<< BULLETIN JOURNALIER ------------------------------------------------------

-- >>> BULLETIN SIGNATURE -------------------------------------------------------
-- Rôle « responsable » (responsable d'exploitation) : il lit, modifie et SIGNE
-- le bulletin journalier. Attribué par l'admin, comme supervision et caisse.
insert into public.roles (code, libelle, protege, attribuable_par, ordre) values
  ('responsable', 'Responsable d''exploitation', false, array['admin'], 35)
on conflict (code) do nothing;

-- Onglet Bulletin : visible du responsable, et du technique qui le LIT
-- désormais (« consultable par tout le monde », décision du 18/12/2026).
-- `do nothing` : rejouer ne rend pas un onglet masqué depuis.
insert into public.onglets_par_role (role, onglet) values
  ('responsable', 'bulletin'),
  ('technique', 'bulletin')
on conflict (role, onglet) do nothing;

-- LECTURE POUR TOUS LES COMPTES CONNECTÉS. Les politiques du 13/12/2026
-- (admin, supervision, caisse) restent telles quelles ; celles-ci s'y
-- AJOUTENT (les politiques RLS se cumulent). `anon` ne lit toujours rien :
-- les écrans de gare ne voient aucun nom du personnel.
drop policy if exists "roles: planning lecture tous" on public.planning_affectations;
create policy "roles: planning lecture tous" on public.planning_affectations
  for select to authenticated
  using ((select private.a_un_des_roles(array['technique','responsable'])));
drop policy if exists "roles: bulletins lecture tous" on public.bulletins;
create policy "roles: bulletins lecture tous" on public.bulletins
  for select to authenticated
  using ((select private.a_un_des_roles(array['technique','responsable'])));
drop policy if exists "roles: roulements lecture tous" on public.roulements;
create policy "roles: roulements lecture tous" on public.roulements
  for select to authenticated
  using ((select private.a_un_des_roles(array['technique','responsable'])));

-- ÉCRITURE du responsable : les mêmes gestes que la supervision.
drop policy if exists "roles: planning ecriture responsable" on public.planning_affectations;
create policy "roles: planning ecriture responsable" on public.planning_affectations
  for insert to authenticated
  with check ((select private.a_le_role('responsable')));
drop policy if exists "roles: planning retrait responsable" on public.planning_affectations;
create policy "roles: planning retrait responsable" on public.planning_affectations
  for delete to authenticated
  using ((select private.a_le_role('responsable')));
drop policy if exists "roles: bulletins ecriture responsable" on public.bulletins;
create policy "roles: bulletins ecriture responsable" on public.bulletins
  for insert to authenticated
  with check ((select private.a_le_role('responsable')));
drop policy if exists "roles: bulletins modification responsable" on public.bulletins;
create policy "roles: bulletins modification responsable" on public.bulletins
  for update to authenticated
  using ((select private.a_le_role('responsable')))
  with check ((select private.a_le_role('responsable')));
drop policy if exists "roles: roulements reglage responsable" on public.roulements;
create policy "roles: roulements reglage responsable" on public.roulements
  for update to authenticated
  using ((select private.a_le_role('responsable')))
  with check ((select private.a_le_role('responsable')));

-- SIGNATURE DU COMPTE : l'image que le responsable a dessinée ou importée,
-- une fois, et qui se pose sur chaque bulletin qu'il signe. PNG en « data: »
-- (la CSP admet `img-src data:`), bornée en taille. Chacun ne voit et n'écrit
-- QUE la sienne ; seul un responsable en enregistre une.
create table if not exists public.signatures (
  user_id uuid primary key references auth.users(id) on delete cascade,
  image text not null
    check (image like 'data:image/png;base64,%' and length(image) <= 300000),
  maj_le timestamptz not null default now()
);
alter table public.signatures enable row level security;
revoke all on public.signatures from anon, authenticated;
grant select, delete on public.signatures to authenticated;
grant insert (user_id, image) on public.signatures to authenticated;
grant update (user_id, image) on public.signatures to authenticated;
drop policy if exists "signatures: la sienne lecture" on public.signatures;
create policy "signatures: la sienne lecture" on public.signatures
  for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists "signatures: la sienne ecriture" on public.signatures;
create policy "signatures: la sienne ecriture" on public.signatures
  for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.a_le_role('responsable')));
drop policy if exists "signatures: la sienne modification" on public.signatures;
create policy "signatures: la sienne modification" on public.signatures
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and (select private.a_le_role('responsable')));
drop policy if exists "signatures: la sienne retrait" on public.signatures;
create policy "signatures: la sienne retrait" on public.signatures
  for delete to authenticated
  using (user_id = (select auth.uid()));

create or replace function private.signature_datee()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  new.maj_le := now();
  return new;
end $fn$;
revoke all on function private.signature_datee() from public;

drop trigger if exists trg_signature_datee on public.signatures;
create trigger trg_signature_datee
  before insert or update on public.signatures
  for each row execute function private.signature_datee();

-- VISA DU BULLETIN. Le client n'écrit que DEUX colonnes : `signe_le` (la
-- demande de signature) et `signe_contenu` (ce qui est signé : exactement ce
-- que la feuille imprime). Tout le reste — qui, quand, sous quel nom, avec
-- quelle image, quelle version — est posé par le déclencheur depuis le jeton.
alter table public.bulletins add column if not exists version smallint not null default 1;
alter table public.bulletins add column if not exists signe_le timestamptz;
alter table public.bulletins add column if not exists signe_par text;
alter table public.bulletins add column if not exists signe_nom text;
alter table public.bulletins add column if not exists signature_image text;
alter table public.bulletins add column if not exists signe_contenu jsonb;
alter table public.bulletins drop constraint if exists bulletins_version_forme;
alter table public.bulletins
  add constraint bulletins_version_forme check (version between 1 and 999);
alter table public.bulletins drop constraint if exists bulletins_signe_contenu_forme;
alter table public.bulletins
  add constraint bulletins_signe_contenu_forme
  check (signe_contenu is null or jsonb_typeof(signe_contenu) = 'object');

grant insert (signe_le, signe_contenu) on public.bulletins to authenticated;
grant update (signe_le, signe_contenu) on public.bulletins to authenticated;

-- Les règles du visa, tenues par la base :
--  1. SIGNER (`signe_le` posé) : réservé au rôle `responsable`, sur un
--     bulletin déjà enregistré tel quel (pas de contenu modifié dans le même
--     geste), avec le contenu signé joint.
--  2. MODIFIER le contenu d'un bulletin signé, par qui que ce soit : la
--     signature tombe et la version monte — la version suivante est à signer.
--     Re-signer une feuille qui a changé fait aussi monter la version.
--  3. RETIRER sa signature sans rien changer : responsable seulement, la
--     version ne bouge pas.
--  4. Un export Word ou un simple réenregistrement identique ne touchent ni
--     la signature ni la version.
--  5. Journée PASSÉE et bulletin signé : plus rien ne change, pour personne
--     (ni contenu, ni signature). Un bulletin passé resté NON signé peut
--     encore être complété et signé : l'heure de signature fait foi.
create or replace function private.bulletin_visa()
returns trigger language plpgsql security definer set search_path = '' as $fn$
declare
  v_contenu_change boolean;
begin
  if tg_op = 'INSERT' then
    new.version := 1;
    new.signe_le := null;
    new.signe_par := null;
    new.signe_nom := null;
    new.signature_image := null;
    new.signe_contenu := null;
    return new;
  end if;

  new.version := old.version;
  v_contenu_change :=
       new.service is distinct from old.service
    or new.consignes is distinct from old.consignes
    or new.notes_trains is distinct from old.notes_trains
    or new.lignes_d is distinct from old.lignes_d
    or new.equipage is distinct from old.equipage
    or new.texte_b is distinct from old.texte_b;

  -- VERROU DÉFINITIF : un bulletin signé dont la journée est PASSÉE ne change
  -- plus, pour personne. C'est la trace qu'on doit retrouver telle quelle en
  -- cas d'accident. Seul l'export (téléchargement du Word) reste possible.
  if old.signe_le is not null and old.date < (now() at time zone 'Europe/Paris')::date then
    if v_contenu_change or new.signe_le is distinct from old.signe_le then
      raise exception 'Bulletin signé d''une journée passée : il est définitivement verrouillé.'
        using errcode = '42501';
    end if;
    new.signe_par := old.signe_par;
    new.signe_nom := old.signe_nom;
    new.signature_image := old.signature_image;
    new.signe_contenu := old.signe_contenu;
    return new;
  end if;

  if new.signe_le is not null and new.signe_le is distinct from old.signe_le then
    if not private.a_le_role('responsable') then
      raise exception 'Seul un responsable d''exploitation peut signer le bulletin.'
        using errcode = '42501';
    end if;
    if v_contenu_change then
      raise exception 'Enregistrez le bulletin avant de le signer.' using errcode = '22023';
    end if;
    if new.signe_contenu is null then
      raise exception 'Le contenu signé est absent.' using errcode = '22023';
    end if;
    -- Re-signer un bulletin déjà signé dont la feuille a changé (machines,
    -- trains, planning) : c'est une nouvelle version.
    if old.signe_le is not null and new.signe_contenu is distinct from old.signe_contenu then
      new.version := least(old.version + 1, 999);
    end if;
    new.signe_le := now();
    new.signe_par := private.email_appelant();
    new.signe_nom := (select p.nom from public.profils p where p.user_id = (select auth.uid()));
    new.signature_image :=
      (select s.image from public.signatures s where s.user_id = (select auth.uid()));
    return new;
  end if;

  if old.signe_le is null then
    new.signe_le := null;
    new.signe_par := null;
    new.signe_nom := null;
    new.signature_image := null;
    new.signe_contenu := null;
    return new;
  end if;

  if v_contenu_change then
    new.version := least(old.version + 1, 999);
    new.signe_le := null;
    new.signe_par := null;
    new.signe_nom := null;
    new.signature_image := null;
    new.signe_contenu := null;
  elsif new.signe_le is null then
    if not private.a_le_role('responsable') then
      raise exception 'Seul un responsable d''exploitation peut retirer une signature.'
        using errcode = '42501';
    end if;
    new.signe_par := null;
    new.signe_nom := null;
    new.signature_image := null;
    new.signe_contenu := null;
  else
    new.signe_le := old.signe_le;
    new.signe_par := old.signe_par;
    new.signe_nom := old.signe_nom;
    new.signature_image := old.signature_image;
    new.signe_contenu := old.signe_contenu;
  end if;
  return new;
end $fn$;
revoke all on function private.bulletin_visa() from public;

drop trigger if exists trg_bulletin_visa on public.bulletins;
create trigger trg_bulletin_visa
  before insert or update on public.bulletins
  for each row execute function private.bulletin_visa();
-- <<< BULLETIN SIGNATURE -------------------------------------------------------

-- >>> JOURNAL DES VISAS ----------------------------------------------------------
-- JOURNAL DES VISAS (décision de l'exploitant du 21/12/2026). Chaque geste sur
-- la signature d'un bulletin y laisse une ligne, GARDÉE À VIE, même quand le
-- bulletin change ensuite : on peut toujours montrer « la version 1, signée à
-- 7h02 par X, disait exactement ceci ».
--
--   signature    : un responsable a signé ; `contenu` = la feuille signée.
--   retrait      : le responsable a retiré sa signature, sans rien changer.
--   invalidation : le bulletin signé a été modifié, la signature est tombée.
--   prevenu      : un responsable a été prévenu par courriel que le bulletin
--                  est prêt à signer (`contenu` = les destinataires).
--
-- `empreinte_contenu` = SHA-256 du contenu signé (texte JSON de la base).
-- `empreinte` = SHA-256 de la ligne ENTIÈRE et de l'empreinte de la ligne
-- précédente : les lignes forment une chaîne. Retoucher ou retirer une ligne
-- passée casse toutes les empreintes suivantes, ce qui se VÉRIFIE
-- (`private.bulletins_journal_verifier()`).
--
-- PERSONNE n'écrit dans cette table directement : ni le navigateur (aucun
-- droit), ni un déclencheur oublié. Les lignes naissent du déclencheur du
-- visa et de `public.bulletin_prevenu()`. Modifier ou supprimer une ligne est
-- refusé par déclencheur, y compris à un compte de service.
create table if not exists public.bulletins_journal (
  id bigint generated always as identity primary key,
  date date not null,
  version smallint not null,
  evenement text not null
    check (evenement in ('signature','retrait','invalidation','prevenu')),
  le timestamptz not null default now(),
  par text,
  nom text,
  contenu jsonb,
  empreinte_contenu text,
  precedente text,
  empreinte text not null
);
create index if not exists bulletins_journal_date on public.bulletins_journal (date, id);

alter table public.bulletins_journal enable row level security;
revoke all on public.bulletins_journal from anon, authenticated;
grant select on public.bulletins_journal to authenticated;
drop policy if exists "bulletins_journal: lecture" on public.bulletins_journal;
create policy "bulletins_journal: lecture" on public.bulletins_journal
  for select to authenticated
  using ((select private.a_un_des_roles(
    array['technique','admin','supervision','responsable','caisse'])));

-- Empreinte d'une ligne : tout ce qu'elle dit, et l'empreinte précédente.
create or replace function private.bulletins_journal_empreinte(
  p_precedente text, p_date date, p_version smallint, p_evenement text,
  p_le timestamptz, p_par text, p_nom text, p_contenu jsonb)
returns text language sql immutable set search_path = '' as $fn$
  select encode(sha256(convert_to(concat_ws('|',
    coalesce(p_precedente, ''), p_date::text, p_version::text, p_evenement,
    to_char(p_le at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    coalesce(p_par, ''), coalesce(p_nom, ''), coalesce(p_contenu::text, '')), 'UTF8')), 'hex')
$fn$;
revoke all on function private.bulletins_journal_empreinte(text, date, smallint, text, timestamptz, text, text, jsonb) from public;

-- Seule porte d'entrée du journal. Le verrou consultatif sérialise les
-- écritures : deux signatures simultanées ne peuvent pas citer la même
-- empreinte précédente.
create or replace function private.bulletins_journal_ecrire(
  p_date date, p_version smallint, p_evenement text, p_par text, p_nom text, p_contenu jsonb)
returns void language plpgsql security definer set search_path = '' as $fn$
declare
  v_precedente text;
  v_le timestamptz := now();
begin
  perform pg_advisory_xact_lock(hashtext('bulletins_journal'));
  select j.empreinte into v_precedente
    from public.bulletins_journal j order by j.id desc limit 1;
  insert into public.bulletins_journal
    (date, version, evenement, le, par, nom, contenu, empreinte_contenu, precedente, empreinte)
  values (
    p_date, p_version, p_evenement, v_le, p_par, p_nom, p_contenu,
    case when p_contenu is null then null
      else encode(sha256(convert_to(p_contenu::text, 'UTF8')), 'hex') end,
    v_precedente,
    private.bulletins_journal_empreinte(
      v_precedente, p_date, p_version, p_evenement, v_le, p_par, p_nom, p_contenu));
end $fn$;
revoke all on function private.bulletins_journal_ecrire(date, smallint, text, text, text, jsonb) from public;

-- Le journal ne se réécrit pas : ni modification, ni suppression, ni vidage.
create or replace function private.bulletins_journal_immuable()
returns trigger language plpgsql set search_path = '' as $fn$
begin
  raise exception 'Le journal des visas ne se modifie pas et ne se supprime pas.'
    using errcode = '42501';
end $fn$;
revoke all on function private.bulletins_journal_immuable() from public;
drop trigger if exists trg_bulletins_journal_immuable on public.bulletins_journal;
create trigger trg_bulletins_journal_immuable
  before update or delete on public.bulletins_journal
  for each row execute function private.bulletins_journal_immuable();
drop trigger if exists trg_bulletins_journal_sans_vidage on public.bulletins_journal;
create trigger trg_bulletins_journal_sans_vidage
  before truncate on public.bulletins_journal
  for each statement execute function private.bulletins_journal_immuable();

-- Ce que le visa vient de faire, relu APRÈS le déclencheur `bulletin_visa`
-- (qui a posé qui, quand, quelle version) : c'est donc la vérité de la base.
create or replace function private.bulletin_visa_journal()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  if new.signe_le is not null
     and (tg_op = 'INSERT' or old.signe_le is distinct from new.signe_le) then
    perform private.bulletins_journal_ecrire(
      new.date, new.version, 'signature', new.signe_par, new.signe_nom, new.signe_contenu);
  elsif tg_op = 'UPDATE' and old.signe_le is not null and new.signe_le is null then
    perform private.bulletins_journal_ecrire(
      new.date, old.version,
      case when new.version <> old.version then 'invalidation' else 'retrait' end,
      private.email_appelant(),
      (select p.nom from public.profils p where p.user_id = (select auth.uid())),
      null);
  end if;
  return null;
end $fn$;
revoke all on function private.bulletin_visa_journal() from public;
drop trigger if exists trg_bulletin_visa_journal on public.bulletins;
create trigger trg_bulletin_visa_journal
  after insert or update on public.bulletins
  for each row execute function private.bulletin_visa_journal();

-- « Le responsable a été prévenu » : appelé par la fonction `prevenir-
-- responsable` APRÈS l'envoi du courriel, avec le jeton de l'agent. Réservé à
-- qui peut écrire le bulletin, sur un bulletin enregistré.
create or replace function public.bulletin_prevenu(p_date date, p_destinataires text[])
returns void language plpgsql security definer set search_path = '' as $fn$
declare
  v_version smallint;
begin
  if not private.a_un_des_roles(array['admin','supervision','responsable']) then
    raise exception 'Prévenir un responsable : droit d''écriture du bulletin requis.'
      using errcode = '42501';
  end if;
  select b.version into v_version from public.bulletins b where b.date = p_date;
  if v_version is null then
    raise exception 'Aucun bulletin enregistré à cette date.' using errcode = '22023';
  end if;
  if coalesce(array_length(p_destinataires, 1), 0) = 0
     or array_length(p_destinataires, 1) > 20 then
    raise exception 'Destinataires invalides.' using errcode = '22023';
  end if;
  perform private.bulletins_journal_ecrire(
    p_date, v_version, 'prevenu', private.email_appelant(),
    (select p.nom from public.profils p where p.user_id = (select auth.uid())),
    jsonb_build_object('destinataires', to_jsonb(p_destinataires)));
end $fn$;
revoke all on function public.bulletin_prevenu(date, text[]) from public;
revoke all on function public.bulletin_prevenu(date, text[]) from anon;
grant execute on function public.bulletin_prevenu(date, text[]) to authenticated;
-- Propriétaire NOMMÉ, comme `definir_acces` (même raison : `service_role` n'a
-- pas CREATE sur `public`). C'est la seconde dérogation à « aucune fonction
-- SECURITY DEFINER dans public » : PostgREST doit l'atteindre, elle vérifie
-- elle-même le rôle, et elle n'écrit que dans le journal.
alter function public.bulletin_prevenu(date, text[]) owner to postgres;

-- Vérification de la chaîne : ZÉRO ligne = journal intact. Sinon, les lignes
-- dont l'empreinte ne correspond plus à leur contenu ou à leur précédente.
create or replace function private.bulletins_journal_verifier()
returns table (id bigint, defaut text) language sql stable security definer
set search_path = '' as $fn$
  with j as (
    select l.*, lag(l.empreinte) over (order by l.id) as attendue
      from public.bulletins_journal l
  )
  select j.id,
         case when j.precedente is distinct from j.attendue then 'chaîne rompue'
              else 'empreinte fausse' end
    from j
   where j.precedente is distinct from j.attendue
      or j.empreinte <> private.bulletins_journal_empreinte(
           j.precedente, j.date, j.version, j.evenement, j.le, j.par, j.nom, j.contenu)
      or j.empreinte_contenu is distinct from
           case when j.contenu is null then null
             else encode(sha256(convert_to(j.contenu::text, 'UTF8')), 'hex') end
   order by j.id
$fn$;
revoke all on function private.bulletins_journal_verifier() from public;

-- VERROU À MINUIT (décision de l'exploitant du 21/12/2026) : « le bulletin de
-- la journée est encore modifiable alors que la journée a commencé ». Le
-- verrou définitif d'un bulletin SIGNÉ tombe désormais dès minuit le jour
-- même (`<=`), et non plus le lendemain (`<`). Un bulletin NON signé peut
-- toujours être complété et signé : l'heure de signature fait foi. Seule la
-- condition du verrou et son message changent ; le reste est la fonction du
-- bloc BULLETIN SIGNATURE, recopiée.
create or replace function private.bulletin_visa()
returns trigger language plpgsql security definer set search_path = '' as $fn$
declare
  v_contenu_change boolean;
begin
  if tg_op = 'INSERT' then
    new.version := 1;
    new.signe_le := null;
    new.signe_par := null;
    new.signe_nom := null;
    new.signature_image := null;
    new.signe_contenu := null;
    return new;
  end if;

  new.version := old.version;
  v_contenu_change :=
       new.service is distinct from old.service
    or new.consignes is distinct from old.consignes
    or new.notes_trains is distinct from old.notes_trains
    or new.lignes_d is distinct from old.lignes_d
    or new.equipage is distinct from old.equipage
    or new.texte_b is distinct from old.texte_b;

  -- VERROU DÉFINITIF : un bulletin signé dont la journée a COMMENCÉ (minuit,
  -- heure de Paris) ne change plus, pour personne. C'est la trace qu'on doit retrouver telle quelle en
  -- cas d'accident. Seul l'export (téléchargement du Word) reste possible.
  if old.signe_le is not null and old.date <= (now() at time zone 'Europe/Paris')::date then
    if v_contenu_change or new.signe_le is distinct from old.signe_le then
      raise exception 'Bulletin signé d''une journée commencée : il est définitivement verrouillé.'
        using errcode = '42501';
    end if;
    new.signe_par := old.signe_par;
    new.signe_nom := old.signe_nom;
    new.signature_image := old.signature_image;
    new.signe_contenu := old.signe_contenu;
    return new;
  end if;

  if new.signe_le is not null and new.signe_le is distinct from old.signe_le then
    if not private.a_le_role('responsable') then
      raise exception 'Seul un responsable d''exploitation peut signer le bulletin.'
        using errcode = '42501';
    end if;
    if v_contenu_change then
      raise exception 'Enregistrez le bulletin avant de le signer.' using errcode = '22023';
    end if;
    if new.signe_contenu is null then
      raise exception 'Le contenu signé est absent.' using errcode = '22023';
    end if;
    -- Re-signer un bulletin déjà signé dont la feuille a changé (machines,
    -- trains, planning) : c'est une nouvelle version.
    if old.signe_le is not null and new.signe_contenu is distinct from old.signe_contenu then
      new.version := least(old.version + 1, 999);
    end if;
    new.signe_le := now();
    new.signe_par := private.email_appelant();
    new.signe_nom := (select p.nom from public.profils p where p.user_id = (select auth.uid()));
    new.signature_image :=
      (select s.image from public.signatures s where s.user_id = (select auth.uid()));
    return new;
  end if;

  if old.signe_le is null then
    new.signe_le := null;
    new.signe_par := null;
    new.signe_nom := null;
    new.signature_image := null;
    new.signe_contenu := null;
    return new;
  end if;

  if v_contenu_change then
    new.version := least(old.version + 1, 999);
    new.signe_le := null;
    new.signe_par := null;
    new.signe_nom := null;
    new.signature_image := null;
    new.signe_contenu := null;
  elsif new.signe_le is null then
    if not private.a_le_role('responsable') then
      raise exception 'Seul un responsable d''exploitation peut retirer une signature.'
        using errcode = '42501';
    end if;
    new.signe_par := null;
    new.signe_nom := null;
    new.signature_image := null;
    new.signe_contenu := null;
  else
    new.signe_le := old.signe_le;
    new.signe_par := old.signe_par;
    new.signe_nom := old.signe_nom;
    new.signature_image := old.signature_image;
    new.signe_contenu := old.signe_contenu;
  end if;
  return new;
end $fn$;
revoke all on function private.bulletin_visa() from public;
-- <<< JOURNAL DES VISAS ----------------------------------------------------------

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

-- >>> BULLETIN À RE-SIGNER -------------------------------------------------------
-- LA JOURNÉE CHANGE, LA SIGNATURE TOMBE (demande de l'exploitant du
-- 28/12/2026). Le bulletin imprime aussi ce qui n'est pas saisi dans l'onglet :
-- machines, trains, terminus, équipages. Constaté le 28/12 : bulletin signé à
-- 13h33, machines changées à 13h45 — la base le disait encore signé, et la
-- feuille montrait toujours les anciennes machines. Désormais, changer l'un
-- d'eux retire la signature, pour tout le monde, comme le fait déjà une saisie
-- dans l'onglet : nouvelle version, ligne « invalidation » au journal.
--
-- Rien ne bouge pour une journée COMMENCÉE : le bulletin signé y est verrouillé
-- (décision du 21/12/2026), et une rame changée le jour même ne l'atteint pas.
--
-- NE FONT PAS TOMBER la signature : un retard, son motif, un train marqué
-- complet (la vente continue la veille au soir), ni l'ouverture de la journée,
-- qui enregistre ce que la feuille montrait déjà. L'onglet signale les écarts
-- qui restent.
create or replace function private.bulletin_a_resigner(p_date date)
returns void language sql security definer set search_path = '' as $fn$
  update public.bulletins set signe_le = null
   where date = p_date and signe_le is not null
     and date > (now() at time zone 'Europe/Paris')::date;
$fn$;
revoke all on function private.bulletin_a_resigner(date) from public;

create or replace function private.bulletin_visa()
returns trigger language plpgsql security definer set search_path = '' as $fn$
declare
  v_contenu_change boolean;
begin
  if tg_op = 'INSERT' then
    new.version := 1;
    new.signe_le := null;
    new.signe_par := null;
    new.signe_nom := null;
    new.signature_image := null;
    new.signe_contenu := null;
    return new;
  end if;

  new.version := old.version;
  v_contenu_change :=
       new.service is distinct from old.service
    or new.consignes is distinct from old.consignes
    or new.notes_trains is distinct from old.notes_trains
    or new.lignes_d is distinct from old.lignes_d
    or new.equipage is distinct from old.equipage
    or new.texte_b is distinct from old.texte_b;

  -- VERROU DÉFINITIF : un bulletin signé dont la journée a COMMENCÉ (minuit,
  -- heure de Paris) ne change plus, pour personne. C'est la trace qu'on doit retrouver telle quelle en
  -- cas d'accident. Seul l'export (téléchargement du Word) reste possible.
  if old.signe_le is not null and old.date <= (now() at time zone 'Europe/Paris')::date then
    if v_contenu_change or new.signe_le is distinct from old.signe_le then
      raise exception 'Bulletin signé d''une journée commencée : il est définitivement verrouillé.'
        using errcode = '42501';
    end if;
    new.signe_par := old.signe_par;
    new.signe_nom := old.signe_nom;
    new.signature_image := old.signature_image;
    new.signe_contenu := old.signe_contenu;
    return new;
  end if;

  if new.signe_le is not null and new.signe_le is distinct from old.signe_le then
    if not private.a_le_role('responsable') then
      raise exception 'Seul un responsable d''exploitation peut signer le bulletin.'
        using errcode = '42501';
    end if;
    if v_contenu_change then
      raise exception 'Enregistrez le bulletin avant de le signer.' using errcode = '22023';
    end if;
    if new.signe_contenu is null then
      raise exception 'Le contenu signé est absent.' using errcode = '22023';
    end if;
    -- Re-signer un bulletin déjà signé dont la feuille a changé (machines,
    -- trains, planning) : c'est une nouvelle version.
    if old.signe_le is not null and new.signe_contenu is distinct from old.signe_contenu then
      new.version := least(old.version + 1, 999);
    end if;
    new.signe_le := now();
    new.signe_par := private.email_appelant();
    new.signe_nom := (select p.nom from public.profils p where p.user_id = (select auth.uid()));
    new.signature_image :=
      (select s.image from public.signatures s where s.user_id = (select auth.uid()));
    return new;
  end if;

  if old.signe_le is null then
    new.signe_le := null;
    new.signe_par := null;
    new.signe_nom := null;
    new.signature_image := null;
    new.signe_contenu := null;
    return new;
  end if;

  if v_contenu_change then
    new.version := least(old.version + 1, 999);
    new.signe_le := null;
    new.signe_par := null;
    new.signe_nom := null;
    new.signature_image := null;
    new.signe_contenu := null;
  elsif new.signe_le is null and pg_trigger_depth() > 1 then
    -- La JOURNÉE du bulletin a changé (`bulletin_a_resigner`) : le visa tombe
    -- comme si le bulletin avait été modifié, quel que soit le rôle de
    -- l'agent. Un compte ne peut pas forger ce cas : son écriture directe
    -- arrive toujours à la profondeur 1.
    new.version := least(old.version + 1, 999);
    new.signe_par := null;
    new.signe_nom := null;
    new.signature_image := null;
    new.signe_contenu := null;
  elsif new.signe_le is null then
    if not private.a_le_role('responsable') then
      raise exception 'Seul un responsable d''exploitation peut retirer une signature.'
        using errcode = '42501';
    end if;
    new.signe_par := null;
    new.signe_nom := null;
    new.signature_image := null;
    new.signe_contenu := null;
  else
    new.signe_le := old.signe_le;
    new.signe_par := old.signe_par;
    new.signe_nom := old.signe_nom;
    new.signature_image := old.signature_image;
    new.signe_contenu := old.signe_contenu;
  end if;
  return new;
end $fn$;
revoke all on function private.bulletin_visa() from public;

-- Trains : ce que le bulletin en imprime (B, C, D et F).
create or replace function private.bulletin_suit_circulations()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  if tg_op = 'UPDATE' then
    if new.rame is distinct from old.rame
       or new.terminus is distinct from old.terminus
       or (new.statut = 'supprime') is distinct from (old.statut = 'supprime')
       or new.facultatif is distinct from old.facultatif
       or new.facultatif_actif is distinct from old.facultatif_actif
       or new.sans_voyageurs is distinct from old.sans_voyageurs
       or new.express is distinct from old.express
       or new.nature is distinct from old.nature
       or new.passages is distinct from old.passages
       or new.libelle is distinct from old.libelle
       or new.commanditaire is distinct from old.commanditaire
       or new.acces is distinct from old.acces then
      perform private.bulletin_a_resigner(new.date);
    end if;
  elsif tg_op = 'INSERT' then
    -- Un train de grille naît avec la journée, telle que la feuille la montrait.
    if new.nature <> 'grille' then perform private.bulletin_a_resigner(new.date); end if;
  elsif old.nature <> 'grille' then
    perform private.bulletin_a_resigner(old.date);
  end if;
  return null;
end $fn$;
revoke all on function private.bulletin_suit_circulations() from public;
drop trigger if exists trg_circulations_bulletin on public.circulations;
create trigger trg_circulations_bulletin
  after insert or update or delete on public.circulations
  for each row execute function private.bulletin_suit_circulations();

-- Journée : machines du jour, grille, terminus et section exploitée.
create or replace function private.bulletin_suit_jours()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  perform private.bulletin_a_resigner(old.date);
  return null;
end $fn$;
revoke all on function private.bulletin_suit_jours() from public;
drop trigger if exists trg_jours_bulletin on public.jours;
create trigger trg_jours_bulletin
  after update on public.jours
  for each row when (
    new.machines is distinct from old.machines
    or new.grille_version is distinct from old.grille_version
    or new.terminus_bellevue_a_partir_du_train is distinct from old.terminus_bellevue_a_partir_du_train
    or new.terminus_bascule_gare is distinct from old.terminus_bascule_gare
    or new.gare_debut is distinct from old.gare_debut
    or new.gare_fin is distinct from old.gare_fin)
  execute function private.bulletin_suit_jours();
-- Journée remise à zéro : ses retouches (rames, terminus) disparaissent.
drop trigger if exists trg_jours_bulletin_efface on public.jours;
create trigger trg_jours_bulletin_efface
  after delete on public.jours
  for each row execute function private.bulletin_suit_jours();

-- Équipages : un import EFFACE puis réécrit chaque date, en deux requêtes. On
-- ne peut donc pas comparer ligne à ligne : la signature retient l'empreinte du
-- planning de sa date, et l'import la compare. Réimporter le même planning ne
-- retire rien. NULL = signé avant ce bloc : on ne sait pas, on ne retire pas.
alter table public.bulletins add column if not exists signe_planning text;

create or replace function private.planning_empreinte(p_date date)
returns text language sql stable security definer set search_path = '' as $fn$
  select md5(coalesce(string_agg(
           concat_ws('|', a.nom, a.section, a.code, a.formation::text), ';'
           order by a.rang, a.nom, a.code), ''))
    from public.planning_affectations a where a.date = p_date
$fn$;
revoke all on function private.planning_empreinte(date) from public;

-- S'exécute APRÈS `trg_bulletin_visa` (ordre alphabétique) : la signature est
-- déjà jugée, posée ou retirée.
create or replace function private.bulletin_visa_planning()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  if new.signe_le is null then
    new.signe_planning := null;
  elsif tg_op = 'INSERT' or new.signe_le is distinct from old.signe_le then
    new.signe_planning := private.planning_empreinte(new.date);
  else
    new.signe_planning := old.signe_planning;
  end if;
  return new;
end $fn$;
revoke all on function private.bulletin_visa_planning() from public;
drop trigger if exists trg_bulletin_visa_planning on public.bulletins;
create trigger trg_bulletin_visa_planning
  before insert or update on public.bulletins
  for each row execute function private.bulletin_visa_planning();

create or replace function private.bulletin_suit_planning()
returns trigger language plpgsql security definer set search_path = '' as $fn$
declare
  v_date date;
begin
  for v_date in
    select b.date from public.bulletins b
     where b.signe_le is not null and b.signe_planning is not null
       and b.date in (select l.date from lignes l)
       and b.signe_planning <> private.planning_empreinte(b.date)
  loop
    perform private.bulletin_a_resigner(v_date);
  end loop;
  return null;
end $fn$;
revoke all on function private.bulletin_suit_planning() from public;
drop trigger if exists trg_planning_bulletin on public.planning_affectations;
create trigger trg_planning_bulletin
  after insert on public.planning_affectations
  referencing new table as lignes
  for each statement execute function private.bulletin_suit_planning();
-- <<< BULLETIN À RE-SIGNER -------------------------------------------------------

-- >>> JOURNÉES SANS EXPLOITATION ------------------------------------------------
-- Journées SANS AUCUN TRAIN, déclarées en supervision (31/12/2026). Clé
-- `jours_sans_exploitation` de `params` :
-- [{"du":"AAAA-MM-JJ","au":"AAAA-MM-JJ","fr":"…","en":"…"}], bornes incluses,
-- textes facultatifs (vides). Lecture publique, écriture par la supervision
-- (et le technique, comme toute clé de `params`). Le front valide de son côté
-- (src/core/sans-exploitation.ts) : une liste corrompue vaut VIDE.
create or replace function private.jours_sans_exploitation_valides(v jsonb)
returns boolean language sql immutable set search_path = '' as $fn$
  select jsonb_typeof(v) = 'array'
     and jsonb_array_length(v) <= 60
     and not exists (
       select 1 from jsonb_array_elements(v) e
       where case
         when jsonb_typeof(e) <> 'object' then true
         when not (e ? 'du' and e ? 'au' and e ? 'fr' and e ? 'en') then true
         when (select count(*) from jsonb_object_keys(e)) <> 4 then true
         when jsonb_typeof(e -> 'du') <> 'string' or jsonb_typeof(e -> 'au') <> 'string' then true
         when jsonb_typeof(e -> 'fr') <> 'string' or jsonb_typeof(e -> 'en') <> 'string' then true
         when (e ->> 'du') !~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' then true
         when (e ->> 'au') !~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' then true
         when (e ->> 'du') > (e ->> 'au') then true
         when length(e ->> 'fr') > 180 or length(e ->> 'en') > 180 then true
         else false
       end
     )
     and not exists (
       select 1
         from jsonb_array_elements(v) with ordinality a(e, i),
              jsonb_array_elements(v) with ordinality b(f, j)
        where a.i < b.j
          and (a.e ->> 'du') <= (b.f ->> 'au')
          and (b.f ->> 'du') <= (a.e ->> 'au')
     );
$fn$;

alter table params drop constraint if exists params_jours_sans_exploitation_forme;
alter table params add constraint params_jours_sans_exploitation_forme check (
  cle <> 'jours_sans_exploitation' or (
    case when jsonb_typeof(valeur) = 'array'
         then private.jours_sans_exploitation_valides(valeur)
         else false end
  )
);

drop policy if exists "roles: params sans exploitation" on params;
create policy "roles: params sans exploitation" on params for all to authenticated
  using (
    cle = 'jours_sans_exploitation'
    and (select private.a_le_role('supervision'))
  )
  with check (
    cle = 'jours_sans_exploitation'
    and (select private.a_le_role('supervision'))
  );

-- Le bulletin dit « aucun train ne circule » : fermer ou rouvrir une journée
-- retire donc la signature, comme toute autre modification de la journée. Les
-- dates sont comparées en TEXTE (ISO) : une date impossible ne lève rien.
create or replace function private.bulletin_suit_sans_exploitation()
returns trigger language plpgsql security definer set search_path = '' as $fn$
declare
  v_avant jsonb := '[]'::jsonb;
  v_apres jsonb := '[]'::jsonb;
  v_date date;
begin
  if tg_op <> 'INSERT' and old.cle = 'jours_sans_exploitation' then v_avant := old.valeur; end if;
  if tg_op <> 'DELETE' and new.cle = 'jours_sans_exploitation' then v_apres := new.valeur; end if;
  if v_avant = v_apres then return null; end if;
  for v_date in
    select b.date from public.bulletins b
     where b.signe_le is not null
       and b.date > (now() at time zone 'Europe/Paris')::date
       and exists (select 1 from jsonb_array_elements(v_avant) e
                    where b.date::text between e ->> 'du' and e ->> 'au')
           is distinct from
           exists (select 1 from jsonb_array_elements(v_apres) e
                    where b.date::text between e ->> 'du' and e ->> 'au')
  loop
    perform private.bulletin_a_resigner(v_date);
  end loop;
  return null;
end $fn$;
revoke all on function private.bulletin_suit_sans_exploitation() from public;
drop trigger if exists trg_params_bulletin on public.params;
create trigger trg_params_bulletin
  after insert or update or delete on public.params
  for each row execute function private.bulletin_suit_sans_exploitation();
-- <<< JOURNÉES SANS EXPLOITATION ------------------------------------------------

-- >>> CAISSE SANS EXPLOITATION
-- La caisse déclare une journée sans aucun train, en change le message et
-- rétablit la circulation : la clé `jours_sans_exploitation`, et elle seule.
-- Forme bornée par params_jours_sans_exploitation_forme ; le journal
-- d'exploitation garde le compte qui a agi.
drop policy if exists "roles: params sans exploitation caisse" on public.params;
create policy "roles: params sans exploitation caisse" on public.params for all to authenticated
  using (
    cle = 'jours_sans_exploitation'
    and (select private.a_le_role('caisse'))
  )
  with check (
    cle = 'jours_sans_exploitation'
    and (select private.a_le_role('caisse'))
  );
-- <<< CAISSE SANS EXPLOITATION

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

-- ---------------------------------------------------------------------------
-- CAISSE : retarder, supprimer, rétablir un train du jour (27/12/2026).
-- Bloc recopié TEL QUEL de migrations/2026-12-caisse-retard-suppression.sql.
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
  p_motif text
)
returns int language plpgsql security definer set search_path = '' as $fn$
declare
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

  -- QUI : le déclencheur du journal trace chaque colonne avec l'adresse du
  -- compte, donc la caisse. Le planning dit qui y était.
  return v_touchees;
end $fn$;
revoke all on function public.declarer_perturbation(date, int[], text, int, text) from public;
revoke all on function public.declarer_perturbation(date, int[], text, int, text) from anon;
grant execute on function public.declarer_perturbation(date, int[], text, int, text) to authenticated;
-- Propriétaire NOMMÉ, comme `definir_acces` et pour les mêmes raisons.
alter function public.declarer_perturbation(date, int[], text, int, text) owner to postgres;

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
