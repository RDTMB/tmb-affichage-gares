# Spécification technique v2 — Affichage voyageurs TMB

Version 2.0 — 24 août 2026.

## 1. Architecture

Application web statique unique (Vite + TypeScript vanilla), servie par
GitHub Pages (phase 1) puis par la tour Windows Server 2019 (phase 2).
Toutes les données passent par l'interface `DataProvider` :

```ts
// src/data/provider.ts
export interface DataProvider {
  getGrilles(): Promise<Grille[]>;                       // grilles ACTIVES, lues en base (table grilles)
  listGrilles(): Promise<Grille[]>;                      // toutes, avec métadonnées (onglet Horaires)
  saveGrille(g: Grille, options?): Promise<void>;        // NOUVELLE version : jamais d'écrasement
  setGrilleActive(version, actif): Promise<void>;        // désactiver ; réactivable tant qu'elle n'est pas supprimée
  supprimerGrille(version): Promise<void>;               // définitif ; refus si active ou si une journée ≥ aujourd'hui la référence
  supprimerGrilleRemplacee(version, par): Promise<void>; // chemin de la correction (successeur actif, même nom, plus récent)
  listJoursUtilisantGrille(version, depuis): Promise<string[]>; // journées qui bloquent la suppression
  listJoursGeneres(du, au): Promise<string[]>;           // journées déjà préparées dans une plage
  getJour(date: string): Promise<Jour>;                  // circulations + drapeaux (terminus…)
  getMessages(gare: string): Promise<Message[]>;
  getMedias(gare: string): Promise<Media[]>;             // URLs + durées
  getParams(): Promise<Params>;                          // météo, veille, durées, motifs, machines
  onChange(cb: () => void): () => void;                  // temps réel (unsubscribe retourné)
  heartbeat(e: EcranInfo): Promise<void>;
  // — supervision (session requise) —
  signIn(email: string, mdp: string): Promise<Session>;
  getRoles(): Promise<Role[]>;                           // rôles CUMULABLES ; union des droits
  genererJour(date: string): Promise<void>;
  saveCirculation(c: Circulation): Promise<void>;
  saveCirculations(cs: Circulation[]): Promise<void>;     // action groupée : 1 écriture, lignes écrites contrôlées
  creerTrainSup(date, montee, descente): Promise<void>;   // rotation de renfort (docs/01 §2.7)
  supprimerTrainSup(date, numeroMontee): Promise<void>;   // REFUSÉ sur un train de grille
  setTerminusBellevue(date: string, v: TerminusFlag): Promise<void>;
  setMachinesJour(date: string, machines: string[] | null): Promise<void>; // jours.machines seule (docs/01 §2.2)
  saveMessage(m: Message): Promise<void>; deleteMessage(id: string): Promise<void>;
  uploadMedia(file: File, meta: MediaMeta): Promise<void>; saveMedia(m: Media): Promise<void>; deleteMedia(id: string): Promise<void>;
  saveParams(p: Partial<Params>): Promise<void>;
  saveMachine(m: Machine): Promise<void>; saveMotif(...): Promise<void>;
  listUsers(): Promise<User[]>;                          // comptes + leurs rôles
  saveUser(u: User): Promise<void>;                      // nom et activation SEULEMENT
  setRolesUser(user_id: string, roles: Role[]): Promise<void>;  // attribue d'abord, retire ensuite
  inviteUser(email, nom, roles: Role[]): Promise<void>;  // Edge Function
  deleteUser(user_id: string): Promise<void>;            // Edge Function
  logPublication(resume: string): Promise<void>;
  dernierePublication(): Promise<string | null>;        // référence commune à tous les postes
  listJournal(f: FiltreJournal): Promise<EntreeJournal[]>;  // lecture seule
  listEcrans(): Promise<EcranInfo[]>; demanderRechargement(id: string): Promise<void>;
}
```

`SupabaseProvider` (phase 1) / `ApiProvider` (phase 2), choisis par
`window.TMB_CONFIG` (`public/config.js` généré au build ; `mock` si vide).

## 2. Schéma de données (Supabase / Postgres)

```sql
create table grilles (                          -- grilles horaires : des DONNÉES, plus des fichiers
  version text primary key,                     -- ex : 2026-ete-grand-service, 2026-2027-hiver, …-v2
  libelle text not null,                        -- « Grand service — été 2026 »
  source text,                                  -- fichier Excel d'origine + date de mise à jour
  contenu jsonb not null,                       -- l'objet Grille complet (src/core/types.ts) ;
                                                -- forme contrôlée par grilles_contenu_forme, et
                                                -- revérifiée à la lecture (src/core/grilles.ts, C-01)
  periodes jsonb not null default '[]',         -- recopie de contenu.periodes, requêtable
  actif boolean not null default true,          -- false = retour arrière : la précédente reprend la main
  cree_le timestamptz not null default now(),   -- deux grilles actives sur une date : la plus récente gagne
  cree_par text,                                -- email de l'agent (ou nom du script)
  commentaire text
);
-- Chargement depuis l'Excel exploitation en supervision (docs/import-grilles.md).
-- Lecture : `select` des métadonnées à chaque synchro (quelques centaines
-- d'octets), `contenu` chargé UNE fois par version ET date de création
-- (`cree_le`) : une grille supprimée puis recréée sous la même référence
-- est relue. Une version n'est jamais réécrite, elle est remplacée.
-- Ajout sur base existante : supabase/ajout-grilles.sql (insère les grilles été 2026).

create table jours (
  date date primary key,
  grille_version text not null,                 -- ex : 2026-ete-grand-service
  terminus_bellevue_a_partir_du_train int,      -- bascule PAR ROTATION (docs/01 §2.3) :
                                                -- numéro de MONTÉE (impair, pair normalisé N−1) ;
                                                -- null = pas de bascule ; 1 = journée entière (hiver)
  machines text[],                              -- MACHINES DU JOUR, liste ORDONNÉE (13/12/2026) ;
                                                -- null = non choisies (migrations/2026-12-machines-du-jour.sql)
  genere_le timestamptz default now()
);

create table circulations (
  id uuid primary key default gen_random_uuid(),
  date date not null references jours(date) on delete cascade,
  numero int not null,
  sens text not null check (sens in ('montee','descente')),
  express boolean not null default false,
  facultatif boolean not null default false,
  facultatif_actif boolean not null default false,
  velos boolean not null default false,
  rame text not null,             -- portée par la MONTÉE ; la descente appariée (numero+1) hérite
  terminus text not null default 'nid-daigle' check (terminus in ('nid-daigle','bellevue')),
                                  -- porté par la MONTÉE : UNIQUE source de vérité pour l'affichage
                                  -- (pré-rempli par la bascule, prioritaire et ajustable) ;
                                  -- descente appariée : départ de Bellevue ; montée express :
                                  -- jamais tronquée, signalée « à traiter » (docs/01 §2.2)
  sans_voyageurs boolean not null default false,
                                  -- course à vide : le train reste piloté en
                                  -- supervision (rame, rotation, terminus) mais
                                  -- n'apparaît sur AUCUN écran (docs/01 §2.2)
  supplementaire boolean not null default false,
  passages jsonb,                 -- TRAIN SUPPLÉMENTAIRE (docs/01 §2.7) : absent de
                                  -- toute grille, il porte SES PROPRES passages, au
                                  -- format des grilles JSON. Sans cela il serait
                                  -- invisible partout, trainsDuJour() ne sachant
                                  -- joindre qu'un train de grille.
  statut text not null default 'ok' check (statut in ('ok','retard','supprime')),
  retard_min int not null default 0 check (retard_min >= 0),
  motif text,
  nature text not null default 'grille'  -- grille | supplementaire | special.
    check (nature in ('grille','supplementaire','special')),
                                  -- UN SEUL champ : deux booléens rendraient
                                  -- représentable « sup ET spécial ».
                                  -- `supplementaire` survit en colonne de
                                  -- COMPATIBILITÉ, dérivée par déclencheur et
                                  -- tenue par contrainte ; retrait saison 2027.
  libelle text,                   -- NOM D'AFFICHAGE d'une course hors grille
                                  -- (facultatif, docs/01 §2.10). Remplace
                                  -- « SPÉ n » / « SUP n » VERBATIM. Il MASQUE
                                  -- le numéro, qui reste dans sa plage.
                                  -- Contrairement à commanditaire, il
                                  -- S'AFFICHE EN GARE : il est donc dans le
                                  -- grant de anon.
  commanditaire text,             -- TRAIN SPÉCIAL : qui l'a affrété. INTERNE —
                                  -- jamais servi aux écrans (droit de SELECT
                                  -- retiré à anon, voir RLS). Colonne PROPRE
                                  -- et non `motif`, qui porte déjà la raison
                                  -- d'une suppression et celle d'un retard.
  maj timestamptz not null default now(),
  unique (date, numero),
  constraint circulations_sup_passages
    check ((supplementaire and passages is not null) or (not supplementaire and passages is null))
);
-- Ajout sur base existante : supabase/migrations/2026-08-train-supplementaire.sql
-- `libelle` : supabase/migrations/2026-09-libelle-course.sql — ADDITIVE, une
--   seule migration (elle n'enlève rien : une colonne s'ajoute, un
--   `grant select (colonne)` s'ajoute). À passer en PRODUCTION AVANT la
--   fusion : le front demande `libelle` nommément et PostgREST refuse la
--   requête ENTIÈRE si la colonne manque.
-- `commanditaire` : supabase/migrations/2026-09-train-special-A.sql (colonne +
--   journal, n'enlève rien) puis -B.sql (droits de colonne). DEUX fichiers :
--   A → déploiement du front → B, sans quoi soit les six écrans s'éteignent
--   le temps de Pages, soit la supervision tombe sur « column commanditaire
--   does not exist ». La séquence complète est écrite en tête des deux.

-- AFFLUENCE : le remplissage constaté, par train et par jour. Table à part et
-- non colonne de `circulations` — ce n'est ni la même nature de donnée (un
-- fait commercial, indépendant de la ponctualité), ni la même main : la caisse
-- écrit ici, jamais dans `circulations`. L'API de réservation, à terme,
-- remplira cette table telle quelle.
create table affluence (
  date date not null,
  numero smallint not null,
  niveau text not null check (niveau in ('limite','complet')),
  maj_par text,                                  -- posée par déclencheur, depuis le JETON
  maj_le timestamptz not null default now(),
  primary key (date, numero),
  -- Réinitialiser une journée efface AUSSI son affluence : les trains
  -- régénérés sont de nouvelles lignes, et reconduire un « complet » sur un
  -- train qu'on vient de recréer affirmerait un fait non constaté.
  foreign key (date, numero) references circulations (date, numero) on delete cascade
);
-- ABSENCE DE LIGNE = places disponibles. Pas de niveau 'ok' : remettre un
-- train à la normale est un `delete`.
-- Ajout sur base existante : supabase/migrations/2026-09-affluence.sql

create table messages (
  id uuid primary key default gen_random_uuid(),
  texte_fr text not null,
  texte_en text not null default '',
  cible_type text not null default 'toutes' check (cible_type in ('toutes','gares','train')),
  gares text[],                                  -- si cible_type='gares'
  train_numero int,                              -- si cible_type='train'
  priorite text not null default 'normale' check (priorite in ('normale','importante')),
  actif boolean not null default true,
  expire_at timestamptz,
  cree_par text, cree_le timestamptz not null default now()
);

create table medias (
  id uuid primary key default gen_random_uuid(),
  nom text not null,
  type text not null check (type in ('image','video')),
  chemin text not null,                          -- clé Supabase Storage (bucket 'medias')
  duree_s int not null default 8 check (duree_s between 3 and 120),
  gares text[],                                  -- null = toutes
  actif boolean not null default true,
  expire_at timestamptz,
  cree_par text, cree_le timestamptz default now()
);

create table machines (
  nom text primary key, couleur text not null,
  cercle text,                                   -- couleur d'anneau (Marguerite)
  en_service boolean not null default true
);

create table motifs (
  fr text primary key, en text not null default ''
);

create table params (cle text primary key, valeur jsonb not null, maj timestamptz default now());
-- clés : meteo_sommet {t,ciel_fr,ciel_en}, veille_nuit {debut,fin},
--        duree_horaires_s, duree_cache_min,
--        mode_medias ("alterne" | "serie" — enchaînement des médias sur les
--        écrans ; défaut "alterne", cf. docs/01 §2.5),
--        vitesse_ticker_px_s (défilement des messages, en px/s — la durée de
--        l'animation vaut largeur du texte / vitesse ; repli 90 si absente
--        ou aberrante ; niveaux proposés : 60 / 90 / 130 / 180)

-- Bibliothèque de messages préenregistrés bilingues (docs/01 §2.4).
-- Lecture : tout compte connecté ; écriture : admin (comme machines/motifs).
-- Script d'ajout sur base existante : supabase/ajout-modeles.sql (idempotent).
create table modeles_messages (
  id uuid primary key default gen_random_uuid(),
  titre text not null,                          -- unique (index)
  texte_fr text not null,
  texte_en text not null default '',            -- peut rester vide
  categorie text not null default 'Général',
  ordre int not null default 0,
  actif boolean not null default true
);

create table profils (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nom text not null,
  email text,                                   -- identité du journal ; non réécrivable par l'API
  actif boolean not null default true
);

-- RÔLES MULTIPLES ET CUMULABLES (docs/01 §5.5). Table de LIAISON et non
-- colonne `text[]` : RLS s'évalue ligne à ligne, donc « l'appelant peut-il
-- attribuer CE rôle ? » s'écrit directement dans la politique ; s'y ajoutent
-- la clé étrangère vers le catalogue, une ligne de journal par rôle accordé ou
-- retiré, et les métadonnées par rôle dont la réconciliation SSO aura besoin.
create table roles (
  code text primary key,                        -- technique | admin | supervision | caisse
  libelle text not null,
  protege boolean not null default false,       -- true : au moins un détenteur actif, toujours
  attribuable_par text[] not null,              -- la matrice est une DONNÉE lisible
  ordre int not null default 0,
  groupe_entra text                             -- accroche SSO (§7), NULL aujourd'hui
);

create table profils_roles (
  user_id uuid not null references profils(user_id) on delete cascade,
  role text not null references roles(code),
  source text not null default 'manuel' check (source in ('manuel','entra')),
  attribue_le timestamptz not null default now(),
  attribue_par text,                            -- forcé par déclencheur depuis le JETON
  primary key (user_id, role)
);
-- Aucun UPDATE : une attribution est immuable (retirer puis attribuer), pour
-- que chaque geste passe par sa politique, son garde-fou et son journal.

create table ecrans (
  id text primary key, gare text not null, type text,
  derniere_vue timestamptz,        -- signal de vie : la MACHINE répond
  donnees_maj timestamptz,         -- dernière synchro RÉUSSIE : les DONNÉES affichées sont fraîches
  date_affichee date,              -- journée d'exploitation montrée
  version_app text, reseau text,
  recharger_demande_at timestamptz, -- ordre de rechargement : un HORODATAGE
  veille_debut time, veille_fin time -- nulles = suit params.veille_nuit
);
-- Postes PRÉ-DÉCLARÉS par un admin (id, gare, type) : plus d'INSERT anonyme.
-- L'écran ne fait qu'UPDATE, et seulement sur les colonnes du signal de vie :
--   revoke insert, update, delete, truncate on ecrans from anon;
--   grant update (derniere_vue, donnees_maj, date_affichee, version_app, reseau)
--     on ecrans to anon;
-- Pourquoi un horodatage et non un booléen : un booléen devait être remis à
-- false PAR L'ÉCRAN — écriture désormais refusée, donc rechargement en
-- boucle. L'écran compare la demande à sa propre heure de chargement.
-- Ajouts sur base existante : supabase/ajout-preuve-maj.sql puis
-- supabase/securite-advisors.sql (tous deux rejouables).

create table publications (            -- journal des PUBLICATIONS (résumés)
  id bigint generated always as identity primary key,
  quand timestamptz not null default now(), qui text, resume text not null
);

create table journal_exploitation (    -- journal des ÉCRITURES (champ par champ)
  id bigint generated always as identity primary key,
  quand timestamptz not null default now(),
  qui text,                            -- email de l'agent, résolu depuis profils
  table_cible text not null,
  cle text not null,                   -- id de la ligne, ou « date numéro » de train
  champ text not null,
  avant text, apres text,
  date_service date                    -- journée d'exploitation concernée
);
create index idx_journal_quand on journal_exploitation (quand desc);
create index idx_journal_date_service on journal_exploitation (date_service);
-- Ajout sur base existante : supabase/ajout-journal-exploitation.sql
```

### Journal d'exploitation — alimenté par DÉCLENCHEURS

Le compteur de la barre de publication compare l'état courant à un état de
référence : une valeur posée puis retirée n'y laisse aucune trace (c'est le
bon comportement pour « reste-t-il quelque chose à publier ? »). Mais dès
qu'une écriture a atteint la base, les écrans l'ont affichée — d'où ce
second journal, distinct de `publications`.

`private.tracer_ecriture()` (SECURITY DEFINER, `search_path` vide) est
posée AFTER INSERT/UPDATE/DELETE et écrit **une ligne par champ réellement
modifié** (comparaison OLD/NEW). Rien n'y échappe, pas même une correction
faite directement en SQL depuis le tableau de bord Supabase. Les arguments du
déclencheur portent la clé métier, la colonne de date de service, puis les
colonnes à surveiller.

Tables suivies : `circulations`, `affluence`, `jours` (terminus),
`messages`, `medias`, `params`, `machines`, `motifs`, `modeles_messages`, et
`ecrans` **uniquement** pour `veille_debut`, `veille_fin`, `gare`,
`type` et `recharger_demande_at` — surtout PAS `derniere_vue`,
`donnees_maj`, `version_app` ni `reseau` : 6 écrans × un signal toutes
les 60 s feraient ~8 600 lignes par jour et noieraient le journal.

Cas particulier de `params` : la colonne `valeur` est un JSON, le
déclencheur descend donc d'un cran pour consigner « t 8 → 12 » plutôt que
l'objet météo entier.

RLS : lecture pour tout compte connecté (admin, supervision, caisse) ;
INSERT/UPDATE/DELETE révoqués pour `anon` ET `authenticated` — seul le
déclencheur écrit.

Rétention : `select private.purge_journal_exploitation();` supprime les
entrées de plus de 12 mois (paramètre optionnel : nombre de mois) et retourne
le nombre de lignes supprimées. À lancer à la main ; le volume attendu est de
quelques dizaines de lignes par jour, sans effet sur l'offre gratuite.

### RLS (résumé — livrer le SQL complet dans `supabase/schema.sql`)

- SELECT public (anon) sur : grilles, jours, circulations, affluence,
  messages, medias, machines, motifs, ciels, params, ecrans (les écrans
  lisent sans compte).
- `affluence` : écriture ouverte à `admin`, `supervision` et `caisse`
  (« roles: affluence »), pas au technique. Les colonnes `maj_par` et
  `maj_le` ne sont accordées EN ÉCRITURE à personne : un déclencheur les pose
  depuis le jeton de l'appelant, une signature écrite par le navigateur se
  forgerait. Et la lecture ANONYME est limitée aux trois colonnes dont les
  écrans ont besoin — `grant select (date, numero, niveau) … to anon` :
  `maj_par` porte l'adresse d'un agent, et `anon` c'est la clé publiable,
  donc tout Internet. Même posture que `profils` (révoquée à `anon`) et que
  `journal_exploitation`, qui porte la même donnée dans `qui` et n'est
  accordée qu'à `authenticated`. `getAffluence` ne demande donc que ces trois
  colonnes : en rajouter une ferait échouer la requête des écrans, et en
  production seulement.
- `circulations` : l'écriture est réservée à `supervision` (« roles:
  circulations ecriture »), plus `technique` pour la seule régénération. Depuis
  le 11/09/2026, `admin` peut écrire les lignes `nature = 'special'` et ELLES
  SEULES — trois politiques dédiées (insert / update / delete) plutôt qu'un
  élargissement, et pas de `for all` dont le `using` s'appliquerait aussi au
  SELECT. L'UPDATE porte les DEUX clauses : `using` tient l'admin à l'écart des
  circulations de grille, `with check` l'empêche de convertir un spécial en
  circulation de grille. ⚠ L'application écrit par UPSERT : la branche de
  conflit exige le `using` ET le `with check` de l'UPDATE, et la recette rejoue
  donc l'upsert deux fois.
- `circulations` : la lecture ANONYME est limitée aux SEIZE colonnes que les
  écrans affichent — `revoke all … from anon` puis `grant select (date,
  numero, sens, express, facultatif, facultatif_actif, velos, rame, terminus,
  statut, retard_min, motif, sans_voyageurs, nature, passages,
  depart_reel, libelle) … to anon` — `libelle` ajoutée le 12/09/2026 par un
  `grant` ADDITIF, puisqu'elle s'affiche en gare. `commanditaire` (qui a affrété un train spécial)
  en est EXCLU, comme `affluence.maj_par` : RLS ne filtre que des lignes,
  seuls les droits de colonne retirent une colonne à la clé publiable.
  Conséquence à ne pas perdre de vue : `getJour` énumère ces colonnes et
  n'utilise plus `select('*')` — l'étoile demanderait `commanditaire` et
  éteindrait les six gares d'un coup. **Toute colonne ajoutée à
  `circulations` doit l'être aussi dans ce `grant`**, sinon elle sera
  invisible des écrans ; `src/data/commanditaire.test.ts` compare les deux
  listes, et la recette RLS vérifie en plus que `select *` ÉCHOUE pour
  `anon` — c'est ce refus qui garantit qu'aucune colonne future ne lui
  parviendra par inadvertance. La supervision passe
  `getJour(date, { avecCommanditaire: true })`.
- INSERT/UPDATE/DELETE : `authenticated` avec profil `actif`, en respectant
  ses RÔLES, multiples et cumulables (matrice complète : docs/01 §5.5 et
  docs/securite.md §2). Implémentation par `private.a_le_role(text)` et
  `private.a_un_des_roles(text[])`, qui lisent `profils_roles`. Les
  politiques s'écrivent `(select private.a_un_des_roles(array[…]))` :
  l'enveloppe `(select …)` fait évaluer la fonction une fois par requête et
  non par ligne, et la liste des rôles reste lisible telle quelle dans
  `pg_policies` — sans indirection, pour qui reprendra le projet.
- **Bulletin journalier** (docs/01 §2.13, migration
  `2026-12-bulletin-journalier.sql`, bloc recopié tel quel dans `schema.sql`) :
  - `planning_affectations (date, nom, section, code, formation, rang, source,
    importe_le, importe_par)`, clé `(date, nom, code)` : une ligne par
    affectation du planning d'exploitation. Import = relire, supprimer les
    dates du fichier, insérer, et restaurer ce qui a été relu si l'insertion
    échoue (`src/data/bulletin-supabase.ts`) — pas de fonction RPC, aucune
    fonction `public` n'étant admise hors liste.
  - `bulletins (date, service, consignes, notes_trains, lignes_d, equipage,
    texte_b, redacteur, exporte_le, exporte_par, export_instantane, maj_le,
    maj_par)` : UNIQUEMENT la saisie humaine ; tout le déduit est recalculé
    (`src/core/bulletin.ts`). `exporte_par` suit `exporte_le` (déclencheur).
  - `roulements (service, libelle, ordre, trains)`, clé `(service, libelle)` :
    table réglable « roulement → train(s) » ; libellés fixes, seule la colonne
    `trains` est accordée en UPDATE.
  - Les trois : RLS, `revoke all … from anon, authenticated`, lecture
    `admin`/`supervision`/`caisse`, écriture `admin`/`supervision`, signatures
    par déclencheur `SECURITY DEFINER` dans `private`.
- `onglets_par_role` : quels onglets chaque rôle AFFICHE (docs/01 §5.5).
  Table de liaison (une ligne = un rôle × un onglet), et non une colonne
  `text[]` : RLS s'évalue ligne à ligne, et le journal doit recevoir une ligne
  par onglet accordé ou masqué. Lecture pour tout compte connecté ; écriture au
  seul rôle technique (`parametres.technique`), comme la veille de nuit globale
  ou la purge du journal. Pas d'UPDATE — accorder et masquer sont deux gestes ;
  `regle_par` vient du jeton, jamais du client (elle n'est pas dans le GRANT
  d'INSERT). Ajout sur base existante :
  `supabase/migrations/2026-09-onglets-par-role.sql`.
  La liste des onglets admis est ÉNUMÉRÉE par une contrainte `check` : ajouter
  un onglet demande donc une migration, en plus de `ONGLETS` dans
  `src/core/roles.ts` — c'est voulu, la base refuse une valeur que le code ne
  connaît pas. Neuvième entrée, `affluence` (onglet « Places »), le
  10/09/2026 : `supabase/migrations/2026-09-onglet-affluence.sql`, qui élargit
  la contrainte et accorde l'onglet à `admin`, `supervision` et `caisse`.

  **⚠ Cette table ne peut que RETRANCHER.** La matrice droit × rôle
  (`src/core/roles.ts`) et les politiques RLS restent le PLAFOND :
  `ongletsVisibles()` INTERSECTE ce qu'elle lit avec ce que les droits ouvrent,
  si bien qu'une ligne forgée n'a aucun effet. **Ce n'est pas une barrière de
  sécurité, c'est du rangement d'interface** — aucune écriture nouvelle ne
  devient possible. Ne jamais s'en servir pour accorder quoi que ce soit ; la
  démonstration en base est dans `supabase/tests/roles-rls.sql` §4 bis.

  Deux replis vers la matrice du code, jamais vers « aucun onglet » : réglage
  indisponible (table absente, requête en échec, table vide), et rôle sans
  aucune ligne — sans ce second, un rôle créé plus tard naîtrait aveugle.

  Deux déclencheurs propres : `trg_onglets_auteur` (l'auteur vient du jeton) et
  `trg_onglets_quorum`, garde-fou d'enfermement — au moins un rôle capable de
  rouvrir ce réglage doit garder l'onglet Utilisateurs. Il est DIFFÉRÉ (un
  échange « masquer ici, accorder là » passe en une transaction) et précédé
  d'un `pg_advisory_xact_lock` (deux retraits concurrents des deux derniers
  accès réussiraient sinon tous les deux). ⚠ La liste des rôles qui rouvrent la
  porte y est écrite EN DUR — la base ne connaît pas la matrice droit × rôle ;
  `src/data/securite.test.ts` la compare à `ROLES_QUI_ROUVRENT`. Porte de
  secours : `delete from onglets_par_role where role = 'technique';` fait
  retomber ce rôle sur la matrice du code.

  La table est HORS de la publication realtime : une barre de navigation qui se
  réorganise sous les doigts de quelqu'un en train de saisir serait pire que le
  délai d'un rechargement.
- **Déclencheurs en plus de RLS** : RLS ne s'applique ni à `service_role` ni
  au propriétaire des tables. La matrice d'attribution, l'interdiction de
  modifier ses propres rôles et l'invariant « au moins un technique et un
  admin actifs » sont donc REJOUÉS par des déclencheurs, seuls à couvrir tous
  les chemins — y compris la cascade déclenchée par la suppression d'un compte
  depuis le tableau de bord Supabase. Le quorum est un `constraint trigger`
  DIFFÉRÉ (l'échange « retirer à A, donner à B » reste possible en une
  transaction) précédé d'un `pg_advisory_xact_lock` (sans quoi deux retraits
  concurrents des deux derniers détenteurs passeraient tous les deux).
- **Schéma `private`** : les fonctions SECURITY DEFINER
  (`roles_courants()`, `a_le_role()`, `peut_attribuer()`,
  `peut_gerer_profil()`, `sync_rame_descente()`…) y vivent, hors des schémas
  exposés par PostgREST — elles ne sont donc PAS appelables en RPC depuis le
  front. `search_path` verrouillé à vide + noms pleinement qualifiés.
  `revoke all … from public`, mais `grant execute … to authenticated` :
  les policies évaluent la fonction AU NOM de l'utilisateur connecté, sans ce
  GRANT toutes les écritures seraient refusées. La fonction de trigger n'a
  besoin d'aucun GRANT (EXECUTE est vérifié à la création du trigger).
- **`public.definir_acces` — la seule dérogation, et sa CONTRAINTE de
  plateforme.** Elle est SECURITY DEFINER dans `public` parce que PostgREST
  n'expose que ce schéma et que cette écriture doit être appelable en RPC
  (docs/01 §2.12). Elle porte quatre garanties vérifiées par
  `src/data/securite.test.ts` sur TOUS les scripts SQL : révoquée à `public`
  et à `anon`, `search_path` verrouillé, rôle applicatif contrôlé dans le
  corps, propriétaire NOMMÉ.

  Son propriétaire est `postgres`. Un rôle DÉDIÉ, qui ne posséderait aucun
  autre objet, serait plus étroit — mais il n'aurait pas l'exemption de RLS
  dont la fonction vit (un propriétaire de table n'est pas soumis à ses
  propres politiques), et il lui faudrait l'attribut `BYPASSRLS`, que seul un
  SUPERUTILISATEUR accorde.

  `service_role` a été essayé le 13/09/2026 et ne convient pas : il contourne
  bien RLS, mais n'a pas `CREATE` sur le schéma `public`, droit que PostgreSQL
  exige du NOUVEAU propriétaire lors d'un `alter function … owner to`. Lui
  accorder ce droit a été refusé — on n'élargit pas un rôle qui contourne déjà
  RLS pour la commodité d'un script.

  **MESURÉ le 13/09/2026 sur la base de test**
  (`supabase/mesure-droits-proprietaire.sql`, lecture seule) :

  | Lecture | Valeur |
  | --- | --- |
  | rôle courant | `postgres` |
  | superutilisateur | **false** |
  | peut créer des rôles | true |
  | contourne RLS lui-même | true |
  | propriétaire de `definir_acces` | `postgres` |
  | propriétaire de `circulations` | `postgres` |
  | `service_role` : CREATE sur `public` | false |
  | `service_role` : contourne RLS | true |

  **La dette n'est pas remboursable sur Supabase.** `postgres` peut créer des
  rôles, mais il n'est pas superutilisateur : `BYPASSRLS` est hors de portée,
  et un rôle dédié ne pourrait pas écrire dans `circulations` malgré RLS. Ce
  n'est plus une dette, c'est une **contrainte de plateforme** — le sujet est
  clos, et il l'est par une mesure.

  Trois chemins restent explicitement exclus, et la mesure ne les rouvre pas :
  `create role … superuser`, désactiver RLS sur `circulations`, ajouter une
  politique « en attendant ». Chacun rendrait le système moins sûr
  qu'aujourd'hui.

  **Deux raisons, et non une, font marcher l'`UPDATE` malgré RLS** :
  `postgres` possède `circulations` (un propriétaire de table n'est pas soumis
  à ses propres politiques) **et** il porte `rolbypassrls = true`. Chacune
  suffirait ; le bloc VÉRIFICATION contrôle la première, celle qu'un changement
  de propriétaire casserait le plus discrètement.
- `params` : QUATRE politiques permissives, qui se cumulent en OU, une par
  jeu de clés.
  - `roles: params affichage` — `meteo_sommet`, `vitesse_ticker_px_s`
    (onglet Bandeau) : admin, supervision, caisse ;
  - `roles: params medias` — `mode_medias`, `duree_horaires_s` (cycle des
    médias) : admin, supervision, **caisse depuis le 06/09/2026** ;
  - `roles: params exploitation` — `a_quai_origine_s` : admin ;
  - `roles: params technique` — tout le reste, `veille_nuit` globale et
    `duree_cache_min` compris : technique. Les clés INCONNUES tombent ici,
    une clé nouvelle étant un réglage d'infrastructure jusqu'à preuve du
    contraire.

  Ajout sur base existante : `supabase/ajout-bandeau-veille.sql`, puis
  `supabase/migrations/2026-09-caisse-medias-ecrans.sql`.
- `medias` et le bucket `medias` de `storage.objects` : admin, supervision,
  **caisse depuis le 06/09/2026**. Les quatre politiques
  (`roles: medias` + les trois de `storage.objects`) vont ENSEMBLE : élargir
  la fiche sans le bucket donne une interface qui promet ce que la base
  refuse, et élargir le bucket sans son SELECT laisse la suppression échouer
  à mi-chemin, en abandonnant un fichier orphelin.

  ⚠ Ces politiques sont écrites dans QUATRE scripts rejouables du dépôt
  (`schema.sql`, `securite-advisors.sql`, `ajout-bandeau-veille.sql`,
  `migrations/2026-09-roles-multiples.sql`). Elles doivent rester d'accord :
  rejouer une copie ancienne annulerait un élargissement sans un mot.
  `src/data/securite.test.ts` les compare.
- `ecrans` : plus aucune écriture anonyme non restreinte. INSERT et DELETE
  réservés au rôle **technique** (déclarer ou oublier un poste depuis l'onglet
  Écrans) ; UPDATE ouvert à technique, supervision et **caisse depuis le
  06/09/2026** — recharger, régler la veille du poste, ajuster la vitesse de
  son bandeau. L'UPDATE anonyme reste possible mais borné aux colonnes du
  signal de vie par des GRANT de colonnes — `recharger_demande_at`, `id`,
  `gare` et `type` sont hors d'atteinte. Un écran non déclaré n'écrit nulle
  part.

  **COMMANDER n'est pas DÉCLARER, et RLS ne sait pas quelles colonnes
  changent.** La séparation est donc tenue par un déclencheur,
  `trg_roles_ecrans_identite` (`private.proteger_identite_ecran()`, BEFORE
  UPDATE OF `gare`, `type`) : changer la gare ou le type d'un poste exige le
  rôle technique. Sa condition est une **liste blanche d'un seul nom** — elle
  exige positivement `a_le_role('technique')`, elle n'énumère aucun rôle
  interdit. C'est ce qui fait qu'ajouter un rôle à la politique UPDATE ne peut
  pas l'affaiblir, et c'est pourquoi il ne faut **pas** la réécrire en liste
  de rôles refusés : le prochain rôle créé passerait à travers par défaut.

  **Décision assumée : le signal de vie reste anonyme**, sans identité propre
  à chaque écran. Un poste en gare n'a pas de secret à protéger et n'aurait de
  toute façon aucun moyen d'en garder un — la clé publishable est publique par
  conception. Trois garde-fous encadrent cette ouverture :
  1. la **portée** est bornée par les GRANT de colonnes : un anonyme ne touche
     que les colonnes du signal de vie, jamais `recharger_demande_at` (il ne
     peut donc pas ordonner le rechargement des écrans de la ligne) ;
  2. l'**INSERT lui est interdit** : les postes sont pré-déclarés par un
     administrateur, une ligne inconnue n'écrit nulle part ;
  3. **un signal de vie ne peut être ni antidaté ni postdaté** : toute
     écriture qui modifie `derniere_vue` voit sa valeur remplacée par `now()`
     côté serveur. L'horloge du Raspberry n'entre plus dans le calcul de
     fraîcheur, et une date lointaine ne peut plus rendre un poste « vivant »
     indéfiniment. Le champ reste envoyé par le client car c'est lui qui
     déclenche l'horodatage.

  Le déclencheur (`trg_signal_de_vie`, fonction
  `private.horodate_signal_de_vie()`, BEFORE UPDATE sur `ecrans`) est
  **conditionnel à dessein** : sans la condition, une action de supervision
  (ordre de rechargement, réglage de veille) réécrirait `derniere_vue` et
  ferait passer un écran MORT pour vivant — l'inverse exact du but recherché.
  La garantie tient quand même, parce que la seule écriture que la condition
  laisse passer est celle qui ne change rien : réécrire la valeur déjà en base.

  `donnees_maj` n'est pas forcée mais **bornée** : la dernière synchro réussie
  n'est jamais postérieure à l'instant présent. Elle peut en revanche être
  antérieure — c'est le cas normal d'un écran vivant dont le réseau est coupé,
  et c'est cette information qu'il faut préserver. Conséquence assumée : un
  tiers peut faire paraître des données plus VIEILLES qu'elles ne sont, jamais
  plus fraîches ; l'erreur possible va donc dans le sens de la fausse alerte,
  pas du faux « tout va bien ».

  **Limite connue** : `derniere_vue` ne peut plus être remise à NULL par un
  UPDATE (elle serait horodatée à `now()`). Un poste repart de NULL à sa
  déclaration (INSERT, non concerné par le déclencheur) ; aucun usage
  d'exploitation n'a besoin de cette remise à zéro.

  **Fermeture définitive en phase 2** : le micro-serveur interne de la Régie
  prendra en charge les écritures des écrans et le rôle `anon` disparaîtra.
- Storage : bucket `medias` public (les écrans passent par l'URL publique,
  qui ne traverse pas RLS) ; sur `storage.objects`, plus de policy SELECT
  ouverte à tous — SELECT/INSERT/DELETE réservés à l'exploitation
  authentifiée (la lecture RLS reste nécessaire à la suppression de
  fichier). Taille max 20 Mo.
- Realtime activé sur jours, circulations, affluence, messages, medias,
  params, machines, motifs, ecrans ; côté client : un canal + rafraîchissement
  complet, repli polling 30 s. `affluence` en fait partie parce que le
  guichet déclare complet le train qui part dans trois minutes : les trente
  secondes du repli de sondage seraient trente secondes de trop.

## 3. Moteur horaires (`src/core/horaires.ts`) — pur, testé

Entrées : grille active (lue en base), jour (circulations + terminus), gare, heure
injectée. Fonctions : `serviceActif(date)`, `passagesPourGare`,
`prochaineArrivee`, `compteARebours`, `finDeService` (lit la grille du
lendemain), `positionsTrains`, `appliqueTerminusBellevue` (« à partir du
TRAIN N », docs/01 §2.3), `expressATraiter`, `generationJour(grille,date)`.

Tests Vitest exigés : passages réels (T9 express absent à Voza/Bellevue,
présent à Motivon 10:57), arrivées réelles du document d'exploitation
(repli arret_intermediaire_s si une arrivée manque) et « — » à l'origine,
facultatif masqué/affiché selon `facultatif_actif`, retard décalant tous
les passages, suppression visible puis retirée, terminus Bellevue PAR
ROTATION (« à partir du T19 » : rotations ≥ 19 limitées — montées tronquées,
descentes appariées depuis Bellevue — T15/T16 et T17/T18 strictement
normaux ; « à partir du T1 » = journée entière ; express de la plage
signalé « à traiter », jamais tronqué, sa descente non express partant de
Bellevue ; numéro PAIR normalisé vers N−1 ; état « tronçon fermé » du Nid
d'Aigle), rotation rame montée n → descente n+1, fin de
service, passage de minuit, tri multi-sens.

## 4. Front écrans

- Tokens CSS de la charte dans `src/styles/tokens.css` (valeurs de
  CLAUDE.md) ; polices @fontsource (amaranth, lato) ; logos importés depuis
  `public/logos/` (inline base64 au build via Vite pour l'affichage
  hors-ligne).
- Cycle médias : machine à états horaires⇄média pilotée par `getMedias` +
  `duree_horaires_s` et `mode_medias` ; la DÉCISION vit dans
  `src/core/cycle-medias.ts` (PUR, heure injectée, testé) — la page ne fait
  que rendre ; `<video muted playsinline>` ; la condition de blocage est
  `quaiOccupe()` (src/core/horaires.ts), partagee avec la case de compte a
  rebours — jamais deux regles concurrentes ; jamais pendant un
  « À QUAI » ≤ 2 min avant départ ; préchargement du média suivant.
- Cache hors-ligne : service worker (précache app + logos + polices,
  network-first pour config.js) ; snapshot données en localStorage ; règle
  des 15 min → écran neutre (docs/01 §7).
- Heartbeat 60 s, et un échec n'interrompt JAMAIS l'affichage : trace
  discrète en console (une fois par cause) et réessai au cycle suivant.
  Rechargement à distance : l'écran compare `recharger_demande_at` à sa
  propre heure de chargement — rien à réécrire, donc aucune boucle.
- Veille nuit ; anti-burn-in 1 px/h ; curseur masqué.

## 5. Supervision

- Supabase Auth email+mdp ; à la connexion, lecture des RÔLES par jointure
  `profils → profils_roles` ; onglets et commandes filtrés par UNION des
  droits (`src/core/roles.ts`, module pur et testé), re-vérifiés côté RLS.
  Ce module est le miroir de confort de la base ; un test compare sa matrice
  au seed SQL du catalogue `roles`, une divergence est un bogue.
- Gestion des utilisateurs : création par invitation e-mail (Edge Function) +
  ligne `profils` puis lignes `profils_roles` ; désactivation =
  `actif=false`. Ajouter un rôle ne demande qu'une ligne dans le catalogue
  `roles` et une entrée dans `DROITS_PAR_ROLE` — les politiques, elles,
  ne changent que pour les tables réellement concernées.
- **« Mot de passe oublié » en libre-service** : sous « Se connecter », un
  lien ouvre une troisième carte (`form-oubli`) qui demande le même envoi
  qu'un administrateur, sans en déranger un. Le bouton de l'onglet
  Utilisateurs reste : les deux chemins coexistent.
  La réponse est **toujours la même**, succès, adresse inconnue ou panne
  confondus — ce formulaire est ouvert à tout Internet, et un message qui
  distinguerait « compte connu » de « compte inconnu » en ferait un annuaire
  des adresses de la Régie. GoTrue est déjà muet là-dessus (`POST /recover`
  rend 200 `{}` pour une adresse inconnue, mesuré le 09/09/2026 sur la base
  de test) : la fuite ne viendrait que du front. SEULE exception, parce qu'un
  échec muet est pire qu'un échec dit : la limite de débit, globale au projet
  donc sans rapport avec le compte. Décision et messages dans
  `src/pages/mot-de-passe-oublie.ts`, PUR ; verrouillé par
  `src/pages/mot-de-passe-oublie.test.ts`, dont le premier `describe` est
  écrit pour échouer si quelqu'un remonte un jour l'erreur du fournisseur.
- **Suppression définitive d'un compte : TROIS temps, et l'ordre n'est pas
  négociable** (`supabase/functions/supprimer-utilisateur`). 1. désactivation
  avec le JETON de l'agent — elle traverse RLS, prouve le droit, libère le
  quorum et rend un message lisible. 1 bis. **retrait des rôles, toujours avec
  le jeton**, puis relecture des liaisons avec la clé secrète pour vérifier
  qu'il n'en reste aucune. 2. `auth.admin.deleteUser()` avec la clé secrète,
  la cascade emportant `profils`.

  ⚠ **Ne pas « simplifier » en supprimant directement** : c'est le défaut
  réparé le 07/09/2026, en production depuis le 05/09. `deleteUser` passe par
  GoTrue SANS jeton ; la cascade `auth.users → profils → profils_roles`
  réveille `trg_roles_proteger`, qui refuse toute écriture de rôle dont
  `auth.uid()` est NULL sans contexte revendiqué. Résultat : « Database error
  deleting user », et un compte désactivé mais pas supprimé. Deux garde-fous
  corrects et incompatibles — l'un veut qu'aucune écriture de rôle ne soit sans
  visage, l'autre supprime avec une clé qui, par construction, n'en a pas.

  Retirer AVANT avec le jeton lève les deux, et RESSERRE le contrôle :
  `peut_attribuer(role)` est réellement vérifié pour chaque rôle retiré, ce
  qui n'avait jamais lieu. Ne PAS retirer avec la clé secrète (écriture sans
  visage), ni ajouter un contexte `'suppression'` à `proteger_profils_roles`
  (ce serait rendre la clé secrète capable de retirer n'importe quel rôle sans
  visage), ni tenter de poser `tmb.attribution_systeme` depuis la fonction (le
  réglage n'atteint pas la connexion propre de GoTrue).

  Un rôle de `source = 'entra'` est FILTRÉ par la politique de retrait, sans
  erreur : la fonction le détecte à la relecture et refuse en le nommant,
  plutôt que d'enchaîner et de rendre l'erreur GoTrue. La fonction est
  REJOUABLE sur un compte déjà désactivé. Verrouillé par
  `src/data/suppression-compte.test.ts`, qui exécute le gestionnaire pour de
  vrai contre un faux client imitant RLS et le déclencheur.
- Cohérence des rotations : la rame est stockée sur la montée ; à la
  lecture, la descente n+1 affiche la rame de la montée n (jointure) ; un
  trigger SQL maintient `rame` de la descente synchronisée pour les exports.
- Suppression et rotations (outillage à l'étape 6, aucun impact moteur en
  étape 1) : la suppression d'une MONTÉE propose la suppression de sa
  descente appariée — proposition par défaut Oui, dérogeable par la
  supervision (la descente peut être maintenue, ex. avec une rame de
  remplacement). Express « à traiter » (bascule Terminus Bellevue,
  docs/01 §2.2–§2.3) : requalification manuelle en omnibus limité à
  Bellevue → sa descente appariée part de Bellevue ; suppression → même
  proposition de suppression de la descente appariée.
- **Traduction automatique des messages** : à la saisie du FR (ou si EN
  vide à l'enregistrement), appel au service de traduction — phase 1 : API
  DeepL Free (500 000 caractères/mois, clé stockée en secret de dépôt,
  appelée via une Edge Function Supabase pour ne pas exposer la clé) avec
  repli sur un dictionnaire local des PHRASES TYPES (apparié sur la phrase
  entière : jamais de substitution mot à mot, qui produirait du franglais ;
  si la phrase est inconnue, `texte_en` reste VIDE et l'écran n'affiche que
  le français — aucun faux anglais n'est fabriqué) ; phase 2 : LibreTranslate
  auto-hébergé sur la tour. Le texte EN reste toujours modifiable.
- **Aperçu « voir comme » : le FOURNISSEUR refuse, pas l'interface**
  (docs/01 §5.7, `src/pages/voir-comme.ts`). Prévisualiser les droits d'un
  autre rôle impose de garantir qu'aucune écriture ne parte — et « garantir »
  ne peut pas vouloir dire « désactiver les boutons » : un attribut `disabled`
  se retire dans l'inspecteur.
  Trois mécanismes étaient possibles ; le relevé des appels a tranché.
  Verrouiller chaque commande — le motif de l'onglet Places — vaut pour UNE
  commande : ici l'écriture part de ~20 méthodes du fournisseur, appelées
  depuis une centaine de gestionnaires sur neuf onglets, et le gestionnaire
  ajouté l'an prochain ne saurait rien de l'aperçu. Changer les rôles lus par
  RLS est exclu : le jeton doit continuer de dire la vérité sur qui agit.
  Reste l'INTERPOSITION du fournisseur, retenue parce que la règle du dépôt
  — aucun appel Supabase hors de `src/data/` — en fait un passage obligé :
  un seul endroit refuse, pour les neuf onglets.
  Le refus est **fermé par défaut** : les 65 méthodes de `DataProvider` sont
  réparties en trois listes (lectures, sortie, écritures) et toute méthode
  absente des trois est refusée. Un test compare les listes à l'interface
  elle-même, lue dans `src/data/provider.ts` : on ne peut pas ajouter une
  méthode sans la classer — même motif que `commanditaire.test.ts`, qui
  compare le `select` du front aux droits de colonne SQL.
  Deux classements méritent leur raison. `signOut` est la SEULE méthode
  autorisée qui ne soit pas une lecture : la refuser enfermerait l'agent dans
  son aperçu, sans pouvoir se déconnecter, et le jeton de rafraîchissement
  survivrait dans `localStorage` (défaut E-01). Et `getJour` est la seule
  LECTURE qui sache écrire : la supervision lui passe
  `{ creerSiAbsent: true }` à ses trois appels, l'option est donc neutralisée
  au passage de l'enveloppe — sans quoi prévisualiser une date à venir
  l'ouvrirait, soit le défaut du 08/09/2026 reproduit par un autre chemin.
  Aucune migration, aucun droit nouveau, aucune ligne de journal : l'aperçu
  s'ouvre sur `comptes.lire`, un droit qui existe déjà.
- Navigation par date : `genererJour(date)` idempotent (n'écrase pas les
  lignes modifiées, upsert sur (date,numero) avec garde).
- Échappement HTML systématique ; textes ≤ 200 caractères ; confirmation
  suppression train et retrait média ; toasts de feedback.

## 6. Déploiement phase 1 (GitHub) — pas à pas pour non-développeur

`docs/mise-en-service.md` (à produire à l'étape 9) détaillera, captures à
l'appui : création de l'organisation GitHub et du dépôt public
`tmb-affichage-gares` ; création du projet Supabase (région eu-west),
exécution de `supabase/schema.sql` puis `supabase/seed.sql` dans l'éditeur
SQL ; activation Realtime et du bucket `medias` ; création des trois
comptes (Thomas admin, Supervision, Caisse) ; saisie des deux variables de
dépôt `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` (nouvelle
génération de clés Supabase « sb_publishable_… », équivalent public de
l'ancienne clé anon — voir `supabase/INFOS-PROJET.md`) ; activation de GitHub
Pages ; vérification. Workflow Actions : `npm ci && npm test && npm run
build` → Pages ; échec des tests = pas de déploiement.

### Poste écran Raspberry Pi (`docs/kiosque.md`, étape 9)

Raspberry Pi OS **complet** (bureau), Wayland sous **labwc** : lightdm ouvre
une session sans mot de passe pour `tmb`, et `~/.config/labwc/autostart` lance
Chromium `--kiosk` sur l'URL de la gare (`/boot/firmware/gare.txt`). Il n'y a
PAS de `kiosque.service` — la variante Lite + Xorg + systemd décrite ici
jusqu'au 15/09/2026 n'a jamais été celle en service. Curseur masqué par
`XCURSOR_THEME=invisible`, horloge rattrapée par `corrige-horloge.service`
(ordonné `Before=graphical.target`), reboot 04:30 par la crontab de root,
procédure « échange standard en 10 minutes » (flasher l'image, brancher,
renseigner la gare). Deux pièges d'ordre de fichiers, de règles CONTRAIRES,
sont documentés dans `docs/kiosque.md` : `zz-` pour `/etc/chromium.d/`,
`01-` pour `/etc/ssh/sshd_config.d/`.
Accès distant optionnel (phase 2 : via VPN Fortinet de la Régie).

### Surveillance des écrans — le guetteur (`alerte-ecrans`)

Le 19/09/2026, l'écran de Saint-Gervais a affiché « Informations
momentanément indisponibles » pendant plus de trois heures : la clé du Wi-Fi
de la gare avait changé. La base **savait** — plus aucun `derniere_vue` à
partir de 10 h 40 — et rien ne la regardait. C'est un agent en gare qui l'a
découvert.

`pg_cron` appelle toutes les cinq minutes, par `pg_net`, l'Edge Function
`alerte-ecrans`. Elle lit `ecrans`, applique la règle de
`src/core/surveillance-ecrans.ts` — **dix minutes** de silence, hors veille
de nuit, hors postes décochés (`ecrans.surveille`) et hors postes jamais vus
— et envoie **un** courriel par Brevo, une seule fois par épisode, suivi
d'un message de rétablissement. L'état d'un épisode vit dans `alertes_ecran`,
les destinataires dans `params.alertes_destinataires` (jamais dans le code :
le dépôt est public, et une adresse en dur grave « une seule personne sait
faire tourner le système »).

Trois choix méritent leur raison :

- **La règle n'est énoncée qu'une fois**, en TypeScript. Le SQL ne sait rien
  de la veille de nuit ; la copie que porte la fonction Deno — l'import est
  impossible, les imports relatifs de `src/core/` n'ont pas d'extension et
  Deno l'exige — est compilée, exécutée et confrontée à l'originale par
  `src/data/alerte-ecrans.test.ts`.
- **La fonction est déployée sans vérification de jeton**, parce que la base
  n'a aucune session à présenter. Un secret partagé (`CLE_GUETTEUR`, en
  coffre côté base) est comparé avant la première lecture ; son absence fait
  refuser tout appel plutôt qu'ouvrir la fonction.
- **`surveillance_etat` porte l'heure du dernier passage**, que la
  supervision affiche. Une tâche planifiée qui ne se déclenche pas ressemble
  trait pour trait à une flotte en bonne santé : aucun courriel, aucune
  pastille, rien. C'est le piège déjà rencontré six fois en trois semaines.
  Le seuil « À L'ARRÊT » (15 min) est **dérivé** de la cadence (trois
  passages), et un test lit la planification `pg_cron` pour les relier.
- **Un passage qui n'a pas pu lire ne conclut rien.** Chaque lecture et
  chaque écriture est contrôlée. `ecrans` ou `params` illisible : le passage
  est abandonné, sans courriel ni retouche des épisodes. `alertes_ecran`
  illisible : le guetteur sait qui est muet mais pas s'il l'a dit — il
  n'annonce que les postes qui ont franchi le seuil depuis le passage
  précédent (au plus un courriel par épisode, jamais douze par heure) et
  n'annonce aucun rétablissement. Dans tous ces cas, le résultat écrit
  commence par « ÉCHEC », la fonction répond 500 et la supervision affiche
  « Surveillance EN ÉCHEC » en rouge : « le parc va bien » et « je n'ai pas
  pu regarder » ne se ressemblent plus. Le 500 n'est lu par personne en
  service (`net._http_response`, journaux de la fonction) : la trace qu'un
  humain regarde, c'est le bandeau.
- **L'épisode est écrit avant le courriel, la clôture avant l'avis de
  rétablissement.** Aucun courriel ne part pour un épisode que la base n'a
  pas enregistré : écrire après l'envoi faisait repartir le courriel à chaque
  passage tant qu'une écriture était refusée. Un épisode n'a qu'UN envoi ;
  s'il échoue, le motif reste dans `dernier_echec` et la carte du poste
  affiche « ALERTE NON ENVOYÉE (motif) », bandeau vert — le guetteur a vu,
  personne n'a été prévenu. C'est distinct de « Surveillance EN ÉCHEC »,
  bandeau rouge, où le guetteur n'a pas pu faire son travail.

Mise en place : `supabase/migrations/2026-09-alerte-ecrans.sql`, qui commence
par la mesure des extensions disponibles et finit par sa recette.

### Bulletin et planning au SharePoint (`liaison-sharepoint`)

`pg_cron` appelle l'Edge Function toutes les quinze minutes (docs/01, « Liaison
avec le SharePoint »). Elle range les bulletins verrouillés et écrit les écarts
d'équipage dans `planning_ecarts` ; elle n'écrit JAMAIS `planning_affectations`.

- **Mêmes règles que la supervision** : `src/liaison/coeur.ts` assemble les
  modules de `src/core` (Word, lecture du planning) et `npm run liaison` le
  compile en `supabase/functions/liaison-sharepoint/coeur.js`.
  `src/liaison/coeur.test.ts` échoue si ce fichier est en retard.
- **Accès Microsoft** : une application Entra ID, permission
  `Files.SelectedOperations.Selected`, droits donnés sur DEUX dossiers
  (écriture : bulletins ; lecture : plannings). Jamais `Files.ReadWrite.All`
  ni `Sites.ReadWrite.All` : le site porte d'autres documents.
- **Sans vérification de jeton**, comme `alerte-ecrans` : son seul verrou est
  `CLE_LIAISON`, comparé avant toute lecture.
- `liaison_sharepoint_etat.depots_depuis` active le dépôt ; null = aucun. Sur
  la base de TEST il RESTE null : elle écrirait dans le vrai SharePoint.
- Un passage incomplet, ou vieux de plus d'une heure, s'affiche dans l'onglet.

Mise en place : `supabase/migrations/2026-12-liaison-sharepoint.sql`.

## 7. Phase 2 — micro-serveur interne (tour Windows Server 2019)

`server/` dans le même dépôt : Node.js LTS + Fastify + better-sqlite3 +
SSE `/api/events` ; routes miroir du DataProvider ; sessions cookie ;
comptes locaux argon2 **ou SSO** (voir ci-dessous) — l'utilisateur se connecte
avec son compte Windows. Sert
`dist/` et les médias (`server/medias/`). Installation en service Windows
via `nssm` (doc `docs/phase2-windows.md` : installation, port 8080,
pare-feu intranet, sauvegarde quotidienne SQLite + médias, import depuis
Supabase, bascule des écrans par `config.js`, retour arrière cloud).
Réseau : gares fibrées en direct ; Nid d'Aigle et accès distant par le VPN
Fortinet existant (paramétrage prestataire) ou WireGuard dédié.

### SSO Entra ID — point d'accroche (PRÉVU, NON IMPLÉMENTÉ)

Les rôles devront un jour se déduire des **groupes Entra ID** de la Régie :
l'agent se connecte avec son compte Microsoft, ses groupes deviennent ses
rôles, et une personne membre de deux groupes porte deux rôles — ce que le
modèle cumulable rend possible sans rien changer au schéma.

Ce qui est **déjà en place** pour l'accueillir :

- `roles.groupe_entra` — identifiant du groupe qui portera ce rôle, `NULL`
  aujourd'hui. Le rapprochement se fait par l'identifiant d'objet du groupe
  (`oid`), jamais par son nom, qu'un administrateur Microsoft peut renommer.
- `profils_roles.source` — `'manuel'` ou `'entra'`. Les deux **coexistent** :
  la synchronisation ne touche que ses propres lignes, et un rôle attribué à
  la main survit à un retrait de groupe. Les politiques RLS imposent
  `source = 'manuel'` : un client ne peut ni créer ni retirer une ligne SSO.
- Le déclencheur d'attribution accepte le contexte `entra` quand l'écriture
  vient d'un service et non d'un agent connecté
  (`set local tmb.attribution_systeme = 'entra'`).

Ce qui **reste à écrire** le jour venu :

- `private.synchroniser_roles_sso(user_id uuid, groupes text[])` : remplace
  l'ensemble des lignes `source='entra'` de la personne par celles que
  décrivent ses groupes, en `on conflict do nothing` (un rôle déjà détenu à
  la main n'est pas dupliqué — la clé primaire est `(user_id, role)`).
- Le point d'appel : un **Auth Hook Supabase** « custom access token », ou un
  déclencheur sur `auth.users` à la première connexion. Dans les deux cas, la
  fonction doit **attraper l'exception du garde-fou de quorum** et se contenter
  d'un avertissement : sinon, retirer son groupe au dernier compte technique
  ferait échouer l'émission de son jeton, donc sa connexion — et personne ne
  pourrait plus rien réparer depuis l'application.
- La correspondance groupe → rôle se renseigne dans `roles.groupe_entra`,
  depuis l'éditeur SQL, comme le reste du catalogue.

Cette accroche REMPLACE le mapping LDAP / Active Directory envisagé plus haut
en phase 2 : c'est le même besoin, servi par l'annuaire que la Régie utilise
réellement.

## 8. Qualité / performances

JS < 400 Ko gzippé hors polices/logos ; TTI < 3 s sur Pi ; `tsc --noEmit`
propre ; dépendances front limitées à `@supabase/supabase-js` ;
Chromium ≥ 100 (écrans), navigateurs récents (supervision).
