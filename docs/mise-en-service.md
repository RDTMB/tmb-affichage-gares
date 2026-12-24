# Mise en service (phase 1 — GitHub Pages + Supabase)

Guide pas à pas pour non-développeur. Durée totale : ~45 minutes.
À la fin : les 4 pages sont en ligne, la supervision pilote les écrans.

## A. Le dépôt GitHub (déjà en place)

1. Dépôt public `tmb-affichage-gares` sous l'organisation de la Régie
   (`RDTMB`). Les tests tournent à chaque poussée, sur toutes les branches ;
   seule la branche `main` est mise en ligne (un test rouge = PAS de mise en
   ligne). Une évolution arrive sur `main` par pull request : voir §I.

## B. Créer le projet Supabase (~15 min)

1. https://supabase.com → « New project » : organisation de la Régie,
   nom `tmb-affichage`, mot de passe base de données FORT (à conserver au
   coffre), région **West EU (Paris/Frankfurt)**.
2. Menu **SQL Editor** → « New query » → coller TOUT le contenu de
   `supabase/schema.sql` → **Run**. Aucune erreur attendue.
3. Nouvelle requête → coller `supabase/seed.sql` → **Run** (machines,
   motifs, paramètres, jour de démonstration).
4. Nouvelle requête → coller `supabase/ajout-preuve-maj.sql` → **Run**
   (colonnes de preuve de fraîcheur des écrans — idempotent).
5. Nouvelle requête → coller `supabase/ajout-sans-voyageurs.sql` → **Run**
   (drapeau des courses à vide — idempotent).
6. Nouvelle requête → coller `supabase/securite-advisors.sql` → **Run**
   (correctifs des Security Advisors : schéma `private`, écrans
   pré-déclarés, bucket `medias` refermé — rejouable). Enchaîner avec le
   bloc **VÉRIFICATION** en fin de fichier.
7. Nouvelle requête → coller `supabase/ajout-bandeau-veille.sql` → **Run**
   (veille par écran + droits de l'onglet Bandeau — rejouable). À passer
   APRÈS `securite-advisors.sql`, dont il remplace la politique `params`.
8. Nouvelle requête → coller `supabase/ajout-journal-exploitation.sql` →
   **Run** (journal d'exploitation : table, déclencheurs, RLS, purge —
   rejouable). À passer APRÈS `securite-advisors.sql`, dont il réutilise le
   schéma `private`.
9. Nouvelle requête → coller `supabase/ajout-modeles.sql` → **Run**
   (bibliothèque de messages préenregistrés). Ce script est **idempotent** :
   il peut aussi être exécuté seul, plus tard, sur une base déjà en service,
   sans rejouer le reste ni écraser les modèles retouchés en supervision.
10. Nouvelle requête → coller `supabase/migrations/2026-08-medias-ordre.sql`
    → **Run** (paramètre `mode_medias` — rejouable ; la colonne `ordre` est
    déjà dans le schéma).
11. Nouvelle requête → coller `supabase/migrations/2026-08-params-forme.sql`
    → **Run** (contraintes de forme sur `params`, correctif C-01 —
    rejouable). Le script commence par des requêtes de vérification qui
    doivent renvoyer 0 ligne : sur une base neuve alimentée par `seed.sql`,
    c'est le cas.
12. Nouvelle requête → coller `supabase/ajout-ciels.sql` → **Run** (états du
    ciel du sélecteur météo — idempotent). Sans lui, la table `ciels` manque
    et TOUS les écrans restent neutres (la table avait été créée à la main en
    production le 31/08/2026, sans script dans le dépôt).
13. Nouvelle requête → coller `supabase/ajout-grilles.sql` → **Run**
    (grilles horaires en base, avec les deux grilles été 2026 — idempotent).
    À passer en DERNIER : il s'appuie sur le schéma `private` et sur le
    journal d'exploitation.

14. Nouvelle requête → coller
    `supabase/migrations/2026-09-roles-multiples.sql` → **Run** (rôles
    multiples et cumulables : catalogue `roles`, table `profils_roles`,
    garde-fous). À passer **en dernier** : il recrée les politiques de tous
    les scripts précédents. Sur une base NEUVE, `schema.sql` contient déjà
    tout : le script n'a alors rien à reprendre et le signale.

    ⚠ **Avant de l'exécuter**, deux gestes :

    1. Passer `supabase/diagnostic-roles.sql` — LECTURE SEULE, il n'écrit
       rien — et lire son VERDICT en dernière ligne. Il dit exactement où en
       est la base : tables et colonnes présentes, fonctions, déclencheurs,
       politiques restées sur l'ancien modèle, et surtout les tables qui se
       retrouveraient SANS politique d'écriture.
    2. Vérifier le §0 en tête du fichier de migration : il porte l'adresse du
       compte qui recevra le rôle « technique ». Sur le projet de test,
       remplacer par l'adresse d'un compte qui y existe RÉELLEMENT. Si
       l'adresse est introuvable, le script s'annule tout entier plutôt que de
       laisser une base sans aucun compte technique — que plus personne ne
       pourrait alors débloquer depuis l'application.

    **Si le diagnostic annonce « ÉTAT PARTIEL »**, c'est qu'une exécution
    précédente s'est interrompue. Deux voies :

    - **rejouer simplement la migration** : elle sait repartir d'un état
      partiel. Chaque table est créée PUIS alignée colonne par colonne, les
      fonctions sont supprimées avant d'être recréées, et les rôles déjà
      attribués ne sont jamais réattribués. C'est la voie normale, et la SEULE
      en production ;
    - **repartir de zéro**, réservé à la base de TEST :
      `supabase/migrations/2026-09-roles-multiples-remise-a-zero.sql` puis, SANS
      RIEN FAIRE ENTRE LES DEUX, la migration. Le premier script efface les
      politiques d'écriture sans les remplacer : entre les deux, la base
      n'accepte plus aucune écriture d'exploitation. Il refuse de s'exécuter
      tant qu'on n'a pas décommenté sa ligne de confirmation.

    Le rejeu de la migration est lui-même un contrôle : relancée en entier,
    elle doit se terminer sans erreur et annoncer « Reprise ignorée ».

    ⚠ **L'éditeur SQL de Supabase ne garantit pas la transaction.** Constaté le
    05/09/2026 : il valide les instructions une à une, de sorte qu'un `begin;`
    ne protège pas le script d'un échec en cours de route (c'est ce qui avait
    laissé la base de test à moitié migrée au premier essai, et ce qui fait
    disparaître une table temporaire d'une instruction à l'autre). Deux
    conséquences pratiques :

    - les scripts du chantier n'utilisent AUCUNE table temporaire et placent
      leurs refus AVANT la moindre modification : quand ils s'arrêtent, ils
      n'ont rien changé ;
    - en cas d'interruption malgré tout, **relancer le script entier** est la
      bonne réaction : il est idempotent, il reprend là où il en est. Le
      diagnostic dira ce qu'il en est avant et après.

    Enchaîner avec le bloc VÉRIFICATION en fin de fichier, puis, sur le projet
    de test uniquement, avec `supabase/tests/roles-rls.sql` : cette recette
    rejoue toute la matrice des droits sur six comptes fictifs, qu'elle
    supprime elle-même avant de rendre la main. Elle ne compte PAS sur un
    `rollback` final, qui ne servirait à rien dans cet éditeur.

    **Trains complets** (base ANCIENNE uniquement) : nouvelle requête →
    coller `supabase/migrations/2026-09-affluence.sql` → **Run**. Elle crée
    la table `affluence`, sa politique (admin, supervision **et caisse** —
    c'est le guichet qui constate qu'il ne vend plus), le déclencheur qui
    signe l'écriture depuis le jeton, la ligne de journal et le temps réel.
    Rejouable. Enchaîner avec son bloc VÉRIFICATION : « Success. No rows
    returned » ne prouve rien à lui seul. Sur une base NEUVE, `schema.sql`
    l'a déjà fait.

    Les deux autres scripts du dossier `supabase/migrations/`
    (`2026-08-signal-de-vie-serveur.sql`, `2026-08-train-supplementaire.sql`)
    sont déjà intégrés à `schema.sql` : inutiles sur une base neuve,
    rejouables sans risque sur une base ancienne. Ordre vérifié par relecture
    des scripts le 02/09/2026 ; le projet de test (§H) sert à le confirmer
    avant toute production.

    ⚠ **Ne jamais rejouer une copie ANTÉRIEURE à septembre 2026** de
    `securite-advisors.sql` ou d'un `ajout-*.sql` : elle réinstallerait le
    modèle à rôle unique. Les scripts du dépôt à jour, eux, sont rejouables.

15. Menu **Storage** : vérifier que le bucket `medias` existe (créé par le
    schéma), public, limite 20 Mo.
16. Menu **Database → Replication** (ou **Realtime**) : vérifier que la
    publication `supabase_realtime` contient bien les tables (fait par le
    schéma).
17. Menu **Project Settings → API keys** : noter
   - l'**URL du projet** (https://xxxx.supabase.co) ;
   - la clé **publishable** (`sb_publishable_…`) — PUBLIQUE par conception,
     la sécurité repose sur RLS ;
   - ⚠ la clé **secret** (`sb_secret_…`) ne doit JAMAIS être copiée dans le
     dépôt ni dans le front (voir `supabase/INFOS-PROJET.md`).

## C. Les premiers comptes (~10 min)

Les rôles sont MULTIPLES et CUMULABLES (docs/01 §5.5) : une même personne peut
être à la fois chef d'exploitation et responsable informatique, une autre l'un
sans l'autre.

1. Menu **Authentication → Users → Add user → Create new user**, avec les
   adresses réelles des agents et des mots de passe provisoires (cocher
   « Auto Confirm User »). Au minimum : le compte qui portera **technique +
   admin**, un compte **supervision**, un compte **caisse**.
2. **SQL Editor** — créer les profils, puis leur attribuer leurs rôles.
   Une attribution faite depuis l'éditeur SQL doit être REVENDIQUÉE
   (`tmb.attribution_systeme`) : c'est ce qui empêche une écriture sans
   utilisateur connecté d'accorder un rôle en douce. Remplacer les adresses,
   puis exécuter d'un seul bloc :

```sql
begin;
  set local tmb.attribution_systeme = 'secours';

  -- Les profils (le nom s'affiche dans l'en-tête de la supervision)
  insert into profils (user_id, nom, email)
  select id, 'Prénom Nom', email from auth.users
    where email in ('prenom.nom@exemple.fr', 'supervision@exemple.fr', 'caisse@exemple.fr')
  on conflict (user_id) do update set actif = true;

  -- Les rôles, un par ligne : le premier compte en cumule trois
  insert into profils_roles (user_id, role)
  select p.user_id, r.role
    from profils p
    join auth.users u on u.id = p.user_id
    join (values
      ('prenom.nom@exemple.fr',   'technique'),
      ('prenom.nom@exemple.fr',   'admin'),
      ('prenom.nom@exemple.fr',   'supervision'),
      ('supervision@exemple.fr',  'supervision'),
      ('caisse@exemple.fr',       'caisse')
    ) as r(email, role) on lower(r.email) = lower(u.email)
  on conflict do nothing;
commit;

-- Contrôle : qui porte quoi
select p.email, p.actif, array_agg(pr.role order by pr.role) as roles
  from profils p left join profils_roles pr using (user_id)
 group by p.email, p.actif order by p.email;
```

   ⚠ Il doit TOUJOURS rester au moins un compte actif « technique » et un
   compte actif « admin » : la base refuse de retirer, de désactiver ou de
   supprimer le dernier, y compris depuis le tableau de bord. Procédure de
   secours si cela arrivait quand même (compte banni, départ non préparé) :
   `docs/securite.md` §2, qui donne la commande exacte.

3. (Option, plus tard) Créer les suivants directement depuis
   Supervision → Paramètres → « + Ajouter un utilisateur » — nécessite le
   déploiement des Edge Functions (étape E) **et** les adresses de retour
   du point 4 ci-dessous.
4. **Authentication → URL Configuration** — indispensable pour que les
   liens reçus par e-mail (invitation, « mot de passe oublié ») ramènent
   sur la supervision et non sur une page 404 :
   - **Site URL** : `https://<organisation>.github.io/tmb-affichage-gares/supervision.html`
   - **Redirect URLs** (une ligne chacune) :
     `https://<organisation>.github.io/tmb-affichage-gares/**` et
     `http://localhost:5173/**` (poste de développement, §H).

   La personne invitée clique sur le lien, arrive sur la supervision qui lui
   fait **choisir son mot de passe** (12 caractères minimum, comme l'annonce
   `docs/securite.md` §4), puis entre
   directement. Elle se connectera ensuite avec e-mail + mot de passe. Le
   bouton « Réinitialiser le mot de passe » de l'onglet Utilisateurs suit le
   même chemin.

   L'agent peut aussi **se dépanner seul** : sous « Se connecter », le lien
   « Mot de passe oublié ? » demande le même envoi sans passer par un
   administrateur. Le bouton de l'onglet Utilisateurs reste : les deux
   chemins coexistent, aucun ne remplace l'autre.

   > La carte répond **toujours la même chose**, que l'adresse ait un compte
   > ou non (« Si un compte existe pour cette adresse… »). Ce n'est pas une
   > imprécision : un message qui distinguerait les deux cas ferait de ce
   > formulaire, ouvert à tout Internet, un annuaire des adresses valides de
   > la Régie. Un « je n'ai rien reçu » se vérifie donc dans
   > Authentication → Users, pas sur la carte. Seule exception, dite
   > franchement : « Trop de demandes ont été envoyées récemment » — la
   > limite d'envoi de Supabase (2 e-mails par heure sans SMTP
   > personnalisé), qui est globale au projet et ne dit rien du compte.
   > Un compte **désactivé** reçoit bien le lien, puis se voit refuser
   > l'entrée avec « Ce compte est désactivé. Demandez sa réactivation à un
   > administrateur. »

   > Lien « expiré ou déjà utilisé » alors que la personne vient de le
   > recevoir : sa messagerie (Outlook / Microsoft 365 « Liens fiables »,
   > antivirus) a probablement pré-ouvert le lien à sa place, ce qui
   > consomme le jeton à usage unique. Renvoyer une invitation et ouvrir le
   > lien directement depuis le message (pas depuis un aperçu) ; si le
   > problème persiste, définir un mot de passe provisoire depuis
   > Authentication → Users et le transmettre par un autre canal.
   > Rappel : sans SMTP personnalisé, Supabase n'envoie que **2 e-mails par
   > heure** (Authentication → Emails → SMTP Settings pour relever la limite).

## D. Brancher le site sur Supabase (~5 min)

1. GitHub → dépôt → **Settings → Secrets and variables → Actions →
   Variables** → « New repository variable ». Quatre variables, DEUX
   JEUX — le site publié a deux moitiés (§I, « La préversion ») :

   | Variable | Valeur | Sert à |
   | --- | --- | --- |
   | `VITE_SUPABASE_URL` | URL du projet de PRODUCTION | la racine du site, ce que lisent les six écrans en gare |
   | `VITE_SUPABASE_PUBLISHABLE_KEY` | sa clé `sb_publishable_…` | idem |
   | `PREVERSION_SUPABASE_URL` | URL du projet de TEST (§H) | la préversion, sous `/preview/` |
   | `PREVERSION_SUPABASE_PUBLISHABLE_KEY` | sa clé `sb_publishable_…` | idem |

   Les deux jeux ne se croisent nulle part, et le workflow REFUSE de
   publier si `VITE_SUPABASE_URL` ne désigne pas le projet de production
   (comparaison à `REF_PROJET_PRODUCTION`, src/data/config.ts) : une
   inversion enverrait des horaires de test sur les six écrans.
2. GitHub → **Settings → Pages** → Source : **GitHub Actions**.
3. Onglet **Actions** → relancer le workflow « Déploiement GitHub Pages »
   (bouton « Run workflow »). À la fin, l'URL est affichée :
   `https://<organisation>.github.io/tmb-affichage-gares/`.
4. Sans les variables de PRODUCTION, le déploiement est **refusé** par le
   workflow : un écran de gare sans source de données afficherait des
   horaires fictifs (le mode démonstration n'existe que sur le poste de
   développement, §H). Sans celles de la PRÉVERSION, au contraire, la
   production se publie quand même et seule la préversion manque : le
   mécanisme existe pour protéger la gare, pas pour la bloquer.

## E. Edge Functions (traduction + invitations + guetteur) (~10 min)

Six fonctions à déployer : `traduire`, `inviter-utilisateur`,
`supprimer-utilisateur`, `alerte-ecrans`, `liaison-sharepoint` (secrets plus
bas) et `prevenir-responsable` (courriel
« bulletin prêt à signer », 21/12/2026 : vérification du jeton ACTIVE, elle
lit `BREVO_API_KEY` et `BREVO_EXPEDITEUR` comme le guetteur). Le dépôt fournit un script qui
fait tout, appelé par `outils\deployer-edge-functions.cmd`. C'est la voie
normale ; le tableau de bord n'est qu'un dépannage.

`alerte-ecrans` est déployée **sans vérification de jeton**, et le script s'en
charge tout seul (un appel à part). Ce n'est pas un oubli : c'est `pg_cron`
qui l'appelle, depuis la base, et une tâche planifiée n'a aucune session
utilisateur à présenter. Son verrou est le secret partagé `CLE_GUETTEUR`,
comparé avant la première lecture de la base ; sans lui, la fonction refuse
tout appel. `liaison-sharepoint` est dans le même cas, avec `CLE_LIAISON`.
Ne jamais étendre ce drapeau aux autres : il ouvrirait
l'invitation, la suppression de compte et la traduction à tout l'internet.

### La voie normale : le script

À lancer depuis un terminal ouvert à la racine du dépôt, sur la branche que
l'on veut déployer.

⚠ **Toujours appeler le `.cmd`, jamais le `.ps1` directement.** Windows refuse
par défaut d'exécuter un fichier `.ps1` : « l'exécution de scripts est
désactivée sur ce système ». Le `.cmd` n'est pas soumis à cette règle ; il
rouvre PowerShell avec l'autorisation, le temps de cet appel seulement. Il
prend exactement les mêmes paramètres.

#### D'abord, le jeton d'accès

La connexion par navigateur (`supabase login`) **n'est pas utilisable ici** :
la CLI la refuse hors d'un vrai terminal — « Cannot use automatic login flow
inside non-TTY environments ». On passe donc par un jeton personnel.

À faire une seule fois :

1. Créer le jeton sur https://supabase.com/dashboard/account/tokens
2. Menu Démarrer, chercher « variables d'environnement », ouvrir **Modifier les
   variables d'environnement pour votre compte**.
3. Variables utilisateur → **Nouvelle**. Nom : `SUPABASE_ACCESS_TOKEN`.
   Valeur : le jeton.
4. Fermer et rouvrir le terminal.

⚠ **Ce jeton vaut un mot de passe.** Il ouvre l'accès à tous les projets
Supabase de la Régie. Ne jamais le coller dans une conversation, dans le dépôt,
ni dans une ligne de commande : les lignes de commande sont lisibles par les
autres programmes du compte, et le terminal en garde l'historique. La fenêtre
des variables d'environnement, elle, ne laisse aucune trace de ce genre.

Le script sait aussi le demander à la frappe invisible, quand le terminal le
permet ; il ne le garde alors que le temps de la commande. La variable
d'environnement reste plus simple, parce qu'elle ne se redemande pas.

Pour vérifier que le jeton est bon, sans rien déployer :

```powershell
.\outils\deployer-edge-functions.cmd -Connexion
```

#### Ensuite, le déploiement

À blanc — le script vérifie tout et n'envoie rien :

```powershell
.\outils\deployer-edge-functions.cmd -Projet test -Simulation
```

Puis le déploiement lui-même :

```powershell
.\outils\deployer-edge-functions.cmd -Projet test
```

En production, `-Projet prod` : le script affiche un avertissement et exige
que l'on tape `PRODUCTION` en toutes lettres avant d'envoyer quoi que ce soit.

Ce que le script prend en charge, et pourquoi :

- Il retrouve `node`/`npx` même absents du PATH, puis ajoute leur dossier au
  PATH du processus. Trouver `npx.cmd` ne suffit pas : ce n'est qu'un lanceur,
  qui appelle `node` à son tour et échoue si celui-ci reste invisible.
- Il passe **toujours** `--project-ref`. C'est son garde-fou le plus
  important : `supabase/.temp/linked-project.json` garde en cache le dernier
  projet lié, qui est la PRODUCTION. Un `functions deploy` sans référence
  explicite y partirait tout seul, sans rien demander.
- Il travaille sans Docker (`--use-api`) : il n'y a rien à installer.
- Il fige la version de la CLI, pour que la commande de l'an prochain fasse la
  même chose qu'aujourd'hui.
- Il ne divulgue jamais le jeton : ni affiché, ni écrit dans un fichier, ni
  posé sur une ligne de commande. Il ne l'enregistre pas non plus de lui-même,
  parce que c'est une décision qui revient à l'utilisateur.

Codes de sortie : `0` tout va bien ; `1` refus (paramètre absent ou
annulation) ; `2` poste inutilisable, node introuvable ; `3` jeton absent ou
refusé.

Pour ne déployer qu'une fonction, par exemple après avoir corrigé la seule
traduction :

```powershell
.\outils\deployer-edge-functions.cmd -Projet test -Fonctions traduire
```

### Le secret DeepL

Une seule fois par projet, sans quoi `traduire` répond en erreur. Le poser
depuis le **tableau de bord** : Edge Functions → Secrets → `DEEPL_API_KEY`.

On préfère ici le tableau de bord à la ligne de commande : une clé tapée dans
un terminal reste dans l'historique PowerShell, en clair, pour longtemps.

### Les trois secrets du guetteur

Même endroit, même raison — Edge Functions → Secrets :

| Secret             | Sans lui                                                     |
| ------------------ | ------------------------------------------------------------ |
| `CLE_GUETTEUR`     | `alerte-ecrans` REFUSE tout appel (elle n'a pas d'autre verrou) |
| `BREVO_API_KEY`    | aucun courriel ne part — la pastille de la supervision, si     |
| `BREVO_EXPEDITEUR` | idem ; c'est l'adresse d'envoi validée chez Brevo              |

`CLE_GUETTEUR` est une phrase longue, tirée au hasard, qui ne sert qu'à ça.
Elle doit être posée **à l'identique** dans le coffre de la base, sous le nom
`cle_guetteur` (section 7 de `supabase/migrations/2026-09-alerte-ecrans.sql`).
Deux valeurs différentes donnent une tâche planifiée qui tourne, une fonction
qui répond 401, et aucune alerte — sans que rien ne le dise, sauf
`surveillance_etat.derniere_execution`, qui cesse d'avancer et que la
supervision affiche en rouge au bout d'un quart d'heure.

### Les secrets de la liaison SharePoint

Même endroit. `CLE_LIAISON` : phrase longue tirée au hasard, posée à
l'identique dans le coffre sous le nom `cle_liaison` (partie 2 de
`supabase/migrations/2026-12-liaison-sharepoint.sql`). `M365_LOCATAIRE`,
`M365_APPLICATION`, `M365_SECRET` : l'application Entra ID. `M365_DRIVE`,
`M365_DOSSIER_BULLETINS`, `M365_DOSSIER_PLANNINGS` : identifiants Graph de la
bibliothèque et des deux dossiers — jamais dans ce dépôt, il est public.
`M365_SECRET` EXPIRE : noter la date, le renouveler avant.

Brevo est le fournisseur retenu le 07/09/2026 : Microsoft retire
l'authentification basique pour SMTP AUTH fin décembre 2026, et la
configuration SMTP de Supabase ne sert **que** aux courriels
d'authentification.

**Ce lot n'attend pas après Brevo.** Tant que ses deux secrets manquent, le
guetteur détecte, écrit, et la supervision montre tout — elle écrit même
« ALERTE NON ENVOYÉE (BREVO_API_KEY absent) » sur la carte du poste. C'est le
même motif que `DEEPL_API_KEY` : rien ne casse, et l'absence se voit.

### Les deux refus de Windows, et leur réponse

**« L'exécution de scripts est désactivée sur ce système. »** C'est le réglage
d'usine de Windows, pas une restriction de la Régie : aucune stratégie de
groupe n'est en cause. La réponse est le lanceur `.cmd`, qui obtient
l'autorisation pour son seul processus. On ne touche pas au réglage du poste :
le modifier affaiblirait durablement une protection utile, pour un besoin qui
dure trois secondes.

**« Le terme node n'est pas reconnu. »** Attendu, et sans conséquence : node
est installé en version **portable** dans le profil utilisateur, il n'a jamais
été dans le PATH. Le script va le chercher tout seul et ajoute son dossier au
PATH de son propre processus. Autrement dit, `node -v` peut très bien échouer
dans le terminal pendant que le script, lui, fonctionne.

Encore faut-il qu'il le trouve, et un piège s'y cache. Node a été installé par
une application **empaquetée** (MSIX). Windows détourne silencieusement les
écritures de ces applications : ce qui devait aller dans
`…\AppData\Local\nodejs-portable` a en réalité atterri dans
`…\AppData\Local\Packages\<paquet>\LocalCache\Local\nodejs-portable`.

Vu de l'intérieur du paquet, rien n'y paraît : le dossier semble à sa place
ordinaire. Vu d'un terminal ordinaire, ce chemin n'existe pas du tout, et node
est déclaré introuvable **alors qu'il est bel et bien installé**. C'est ce qui
a fait croire, pendant deux jours, à une restriction du poste.

Le script explore donc les deux faces : la racine ordinaire et les caches
locaux des paquets. Il essaie quatre façons de nommer le profil et n'exige plus
une version précise de node.

S'il échoue malgré tout, il n'écrit pas « introuvable » et s'arrête là : il
affiche ce que le terminal résout et la liste des emplacements essayés. Dernier
recours, on lui désigne le dossier à la main :

```powershell
.\outils\deployer-edge-functions.cmd -Projet test -Simulation -Node "C:\chemin\vers\node"
```

Et si vraiment rien ne marche, il reste le tableau de bord (plus bas).

⚠ **Ne jamais installer la CLI avec `npm i -g supabase`** : Supabase refuse
cette installation globale (« Installing Supabase CLI as a global module is not
supported »). Le script la lance par `npx`, sans rien installer durablement.

### Sans CLI du tout : le tableau de bord

Le tableau de bord Supabase sait aussi déployer une fonction : Edge Functions →
*Deploy a new function* → *Via editor*, en collant le contenu de
`supabase/functions/<nom>/index.ts`. C'est fastidieux pour trois fonctions, et
à refaire à chaque modification, mais cela dépanne. Attention à bien vérifier
en haut de page que le projet affiché est le bon.

### Et si on ne les déploie pas maintenant ?

La supervision fonctionne quand même : la traduction replie sur le
dictionnaire local, et la création comme la suppression de comptes se font
depuis le tableau de bord (étape C). Seules l'invitation par e-mail et la
suppression définitive depuis l'interface attendent ces fonctions. Toute la
mécanique des rôles — badges, cases à cocher, attribution, garde-fous —
s'éprouve sans elles.

### Les clés d'API : sortir des clés « legacy » (constat S9)

Le projet porte DEUX générations de clés d'API. Les anciennes, dites
« legacy » — `anon` et `service_role`, deux JWT — et les nouvelles —
`sb_publishable_…` et `sb_secret_…` —, seules réellement en service dans le
front et dans les secrets des fonctions. Les anciennes restent ACTIVES tant
qu'on ne les désactive pas : c'est une porte qui ne sert plus et qui reste
ouverte.

Ce n'est pas un interrupteur, parce que les trois Edge Functions lisent une clé
à chaque appel. Depuis septembre 2026 elles lisent d'abord le trousseau que
Supabase injecte tout seul dans leur environnement — `SUPABASE_SECRET_KEYS` et
`SUPABASE_PUBLISHABLE_KEYS`, au PLURIEL, chacun un objet JSON indexé par nom de
clé, dont on lit l'entrée `default` — puis, seulement en repli, les anciennes
variables `SUPABASE_SERVICE_ROLE_KEY` et `SUPABASE_ANON_KEY`.

⚠ **Après la désactivation, les anciennes variables ne disparaissent pas** :
elles gardent leur JWT périmé, que Supabase refuse alors (« Legacy API keys are
disabled »). Le repli ne protège donc de RIEN après la coupure. Il ne couvre
que la fenêtre entre le déploiement du code et la coupure elle-même, et il est
à retirer ensuite — le bloc de code porte la mention « À RETIRER ».

**Le contrôle qui décide de tout.** À chaque fois que le repli sert, la
fonction écrit dans ses journaux une ligne qui commence par `[cles]` et qui dit
de ne pas couper. Sans cette ligne, le repli réussirait en silence : on
essaierait les trois parcours, tout marcherait — grâce à l'ANCIENNE clé —, on
en conclurait que la coupure est sûre, on couperait, et tout casserait. L'état
cible n'écrit rien du tout, et c'est cette ABSENCE de trace qui autorise la
coupure.

Les six étapes, dans cet ordre, et jamais autrement :

1. **Déployer les trois fonctions** sur le projet de TEST (§E ci-dessus,
   `.\outils\deployer-edge-functions.cmd -Projet test`).
2. **Essayer les trois parcours en vrai**, depuis la supervision branchée sur
   le test : traduire un message, supprimer un compte, inviter un compte.
   L'invitation en DERNIER et une seule fois : sans serveur SMTP propre,
   Supabase limite l'envoi à **2 e-mails par heure**, et un essai raté coûte
   une heure d'attente.
3. **Lire les journaux** des trois fonctions : Edge Functions → la fonction →
   *Logs*. Aucune ligne `[cles]` ne doit apparaître. S'il y en a une, le
   trousseau n'est pas lu : ne pas couper, corriger d'abord (le message nomme
   la variable qui manque).
4. **Refaire 1 à 3 en production** (`-Projet prod`, qui exige de taper
   `PRODUCTION` en toutes lettres).
5. **Désactiver les clés legacy**, en production : Project Settings → API Keys
   → onglet *Legacy API keys* → *Disable*. **C'est RÉVERSIBLE** depuis le même
   écran, ce qui fait de cette étape la moins risquée de la liste — à condition
   que les quatre précédentes soient faites.
6. **Refaire les trois parcours** juste après la coupure, plus les deux
   contrôles de la §F (`[ ]` clé publishable refusée, `[ ]` aucune trace de
   `sb_secret`). Puis retirer le repli du code, dans une pull request à part.

**« Verify JWT » reste ACTIF, ne pas le désactiver.** Un fil public rapporte
qu'appeler une fonction avec une clé publishable en jeton porteur ferait échouer
la vérification de la passerelle, et conseille de déployer avec
`--no-verify-jwt`. Ce n'est PAS notre cas, et c'est vérifié deux fois :
le SDK n'envoie jamais la clé publishable en jeton porteur vers une fonction
(`omitApiKeyAsBearer`, `@supabase/supabase-js` 2.112), et nos trois fonctions
ne sont appelées que depuis une supervision où l'agent est CONNECTÉ — le jeton
porteur est donc son jeton de session. Mesuré sur le projet de test le
07/09/2026 : un appel avec la clé publishable en jeton porteur reçoit un 401
`Non connecté` écrit par NOTRE code, donc la passerelle l'a bien laissé passer ;
un jeton volontairement invalide reçoit un 401 `UNAUTHORIZED_INVALID_JWT_FORMAT`
écrit par la PASSERELLE, ce qui prouve que la vérification est en place. Le
constat S2 est donc satisfait tel quel, et `--no-verify-jwt` retirerait une
protection sans rien résoudre.

## F. Vérifications finales

- [ ] `…/index.html` : portail, 6 gares listées.
- [ ] `…/ecran.html?gare=saint-gervais` : horaires réels, horloge à l'heure.
- [ ] `…/grille.html?gare=saint-gervais` : tableaux montée/descente.
- [ ] `…/supervision.html` : connexion admin OK ; retarder un train →
      l'écran l'affiche en ≤ 2 s.
- [ ] Pastille de l'en-tête : « PRODUCTION » en rouge sur le vrai projet,
      « BASE DE TEST » en jaune sur le projet d'essai (§H).
- [ ] Compte caisse : seuls les onglets Bandeau et Horaires sont visibles, et
      les horaires en lecture (aucun bouton « Charger un fichier Excel »).
- [ ] Compte supervision : Circulations, Horaires, Bandeau, Médias, Écrans —
      mais ni « Déclarer un poste », ni la veille de nuit globale.
- [ ] Compte technique : Horaires, Écrans, Paramètres ; il voit la carte
      Utilisateurs mais ni Machines, ni Motifs, ni États du ciel.
- [ ] Paramètres → Utilisateurs : une ligne porte autant de badges que de
      rôles ; sur SA PROPRE ligne, toutes les cases sont grisées ; un
      administrateur ne peut pas cocher « Technique ».
- [ ] Matrice complète des droits, sur le projet de test :
      `supabase/tests/roles-rls.sql` (se termine par un rollback).
- [ ] Écriture anonyme rejetée : depuis un terminal,
      `curl -X POST "https://xxxx.supabase.co/rest/v1/messages" -H "apikey: sb_publishable_…" -H "Content-Type: application/json" -d "{\"texte_fr\":\"test\"}"`
      doit répondre **401/403** (RLS).
- [ ] `git grep sb_secret` ne renvoie rien — et la clé `sb_secret_…` n'est
      posée QUE dans les secrets des Edge Functions (Supabase → Edge Functions
      → *Secrets*) : ni dans une variable de dépôt GitHub, ni dans
      `public/config.js`, ni dans un `.env` du poste (constat S13).
- [ ] **Après la coupure des clés legacy** (§E) : la clé publishable ne vaut
      pas un jeton d'agent. Depuis un terminal,
      `curl -X POST "https://xxxx.supabase.co/functions/v1/traduire" -H "apikey: sb_publishable_…" -H "Authorization: Bearer sb_publishable_…" -H "Content-Type: application/json" -d "{\"texte\":\"essai\"}"`
      doit répondre **401** (constat S1). Le corps de la réponse dit QUI a
      refusé : `Non connecté` vient de la fonction, un JSON
      `UNAUTHORIZED_INVALID_JWT_FORMAT` viendrait de la passerelle. Les deux
      sont des refus ; c'est un 200 qui serait un défaut.
- [ ] **Après la coupure**, les journaux des trois fonctions ne portent plus
      aucune ligne `[cles]` sur un parcours complet (§E).
- [ ] **Écrans déclarés** : Supervision → Écrans → déclarer chaque poste
      (gare + type) AVANT de le mettre en service. Un écran non déclaré
      affiche correctement les horaires mais reste invisible en supervision.
- [ ] **Security Advisors** (Supabase → Advisors) : plus aucun avertissement
      « anonymous write », « SECURITY DEFINER » ni « function search path ».
- [ ] Débrancher le réseau d'un écran 3 min : badge « données de HH:MM » ;
      voir aussi `docs/tests-manuels.md`.

## G. Écrans en gare

Suivre `docs/kiosque.md` (Raspberry Pi, kiosque Chromium, échange standard).

### Armer le guetteur (~10 min, APRÈS le déploiement des fonctions)

Il prévient par courriel quand un écran cesse de donner signe de vie plus de
dix minutes. Sans lui, personne ne regarde : le 19/09/2026, Saint-Gervais est
resté trois heures sur « Informations momentanément indisponibles » et c'est
un agent en gare qui l'a découvert.

Dans l'ordre, sur le projet de TEST d'abord — `supabase/migrations/2026-09-alerte-ecrans.sql`
porte le détail de chaque étape :

1. **Mesurer** (section 0 du script, lecture seule) : `pg_cron`, `pg_net` et
   `supabase_vault` sont-ils disponibles ? Combien de postes n'ont jamais
   donné signe de vie ?
2. **Jouer les sections 1 à 6** : la colonne, les deux tables, la clé de
   réglage.
3. **Poser l'adresse** qui recevra les alertes :
   `update params set valeur = '["…@tramwaydumontblanc.fr"]'::jsonb where cle = 'alertes_destinataires';`
   Tant que la liste est vide, tout fonctionne sauf l'envoi, et la supervision
   l'écrit.
4. **Déployer les fonctions** (§E) et poser les trois secrets.
5. **Jouer les sections 7 et 8** : les extensions, le coffre (URL du projet +
   `cle_guetteur`), puis la tâche planifiée.
6. **Jouer la recette** (section 9) : reculer la dernière vue d'un poste de
   vingt minutes, constater qu'un courriel part **une seule fois** sur trois
   passages, puis que le rétablissement en envoie un second.
7. **Ouvrir Supervision → Écrans** : le bandeau du haut doit dire
   « Surveillance active — dernier passage il y a N min ». S'il dit « JAMAIS
   lancée » ou « À L'ARRÊT », la chaîne est coupée quelque part et c'est
   `cron.job_run_details` puis `net._http_response` qu'il faut lire. S'il dit
   « EN ÉCHEC », la chaîne marche mais la base a refusé une lecture ou une
   écriture au guetteur : le détail nomme la table, et les journaux de la
   fonction (Edge Functions → `alerte-ecrans` → Logs) portent le motif
   complet.

Un poste qu'on retire du service — le Nid d'Aigle l'hiver, un écran en
atelier — se **décoche** sur sa carte (« Surveiller ce poste »). Sans cela il
alerterait chaque jour, et une alerte quotidienne cesse d'être lue.

## H. Poste de développement et projet Supabase de test

Un second projet Supabase (par exemple `tmb-affichage-test`) sert à rejouer
les scripts et à essayer une évolution avant la production. On le monte
exactement comme en §B et §C : mêmes scripts, même ordre, des comptes de
test. Sur le poste de développement, `public/config.js` désigne ce projet :

```js
// public/config.js — poste de développement, projet Supabase de TEST.
// Fichier IGNORÉ par git (.gitignore) : ne JAMAIS le committer ni le copier
// dans le dépôt. Il ne contient que la clé « publishable » (publique par
// conception), jamais la clé « secret ».
window.TMB_CONFIG = {
  supabaseUrl: 'https://<ref-du-projet-de-test>.supabase.co',
  supabaseKey: 'sb_publishable_<clé publishable du projet de test>',
};
```

`npm run dev` sert alors les quatre pages branchées sur la base de test ;
sans ce fichier, tout tourne en mode démonstration (mock, sans réseau). Avant
chaque commit, `git status` ne doit jamais lister `public/config.js`.

## I. Mise en ligne d'une évolution

Une évolution se prépare sur une branche (`chantier-…`), se teste sur le
projet de test (§H), se REGARDE sur la préversion (ci-dessous), puis arrive
sur `main` par pull request. Le rituel, toujours dans cet ordre :

1. **Scripts SQL sur la base de production**, dans l'ordre indiqué par la
   pull request (les nouveaux scripts sont aussi ajoutés au §B). Toujours
   AVANT le code : l'ancien front ignore une table qu'il ne connaît pas,
   alors que le nouveau front échouerait sans elle. Enchaîner avec le bloc
   VÉRIFICATION de chaque script.
2. **Edge Functions**, si la pull request en modifie une, DANS LA FOULÉE du
   SQL — l'intégration continue ne les déploie pas :
   `.\outils\deployer-edge-functions.cmd -Projet prod` (§E). Entre le SQL et ce
   déploiement,
   l'ancienne version tourne sur le nouveau schéma : c'est court, mais c'est
   le moment le plus fragile du rituel.
3. **Fusion de la pull request** sur GitHub, tests verts obligatoires —
   après être passé par la préversion (ci-dessous) si le lot touche à
   l'affichage.
4. **Déploiement automatique** : onglet Actions, workflow « Tests et
   déploiement GitHub Pages ». À la fin, l'URL de production sert la
   nouvelle version.
5. **Ctrl+F5 sur la Supervision** (rechargement complet, sans cache), puis
   vérification : connexion, onglet concerné par l'évolution, une
   modification d'essai annulée aussitôt.
6. **« Recharger » les écrans** depuis Supervision → Écrans, à un moment
   calme (aucun départ dans les cinq minutes) : chaque poste recharge la
   nouvelle version à son prochain signal de vie (moins d'une minute). Sans
   cette étape, les écrans gardent l'ancienne version jusqu'au redémarrage
   de 4 h 30.

### La préversion : regarder un lot avant la gare

GitHub Pages ne sert qu'un seul site par dépôt. Le même déploiement publie
donc les deux moitiés :

| Adresse | Branche | Base de données |
| --- | --- | --- |
| `…github.io/tmb-affichage-gares/` | `main` | **production** — les six écrans en gare |
| `…github.io/tmb-affichage-gares/preview/` | `dev` | **base de test** (§H) |

Comment on s’en sert :

1. La pull request du lot vise **`dev`**, pas `main`.
2. Une fois fusionnée dans `dev`, attendre le déploiement (onglet Actions),
   puis ouvrir `…/preview/ecran.html?gare=saint-gervais`. **Un cadre rouge
   entoure la page** et porte « PRÉVERSION — BASE DE TEST — PAS
   L'AFFICHAGE EN GARE » : s'il n'y est pas, c'est la gare qu'on regarde.
3. Quand le lot convient, une pull request **`dev` → `main`** le publie.

Trois choses à savoir, et elles surprennent toutes les trois :

- **Un push sur `dev` republie AUSSI la racine.** Pages remplace
  l'artefact entier : les deux moitiés sont reconstruites à chaque fois,
  sans quoi l'une effacerait l'autre. La racine reconstruite vient
  toujours de `main`, donc rien ne change en gare.
- **La préversion est un vrai site, pas une maquette.** Elle écrit dans la
  base de test : un message publié depuis sa supervision n'atteint aucun
  écran, mais il reste dans la base de test.
- **Si la préversion manque, la production part quand même.** Le run
  devient rouge (job « La préversion a-t-elle été construite ? ») et
  `/preview/` affiche une page qui dit pourquoi ; la gare, elle, est à
  jour. C'est voulu.

La branche `dev` se crée une fois pour toutes, depuis `main` : GitHub →
dépôt → sélecteur de branche → taper `dev` → « Create branch: dev from
main ». Tant qu'elle n'existe pas, le workflow le signale par un
avertissement et publie la production seule.

### Protection de la branche `main`

GitHub → dépôt → **Settings → Rules → Rulesets → New branch ruleset** (ou
Settings → Branches → règle classique) sur `main` :

- **Require a pull request before merging** : la PR est obligatoire, même
  pour un administrateur (0 approbation tant que l'équipe est réduite,
  1 dès qu'un second développeur existe) ;
- **Require status checks to pass** : le job `build` du workflow, avec
  **Require branches to be up to date before merging** ;
- **Block force pushes** et **Restrict deletions** ;
- ne pas cocher « Allow bypass » pour les administrateurs : la règle vaut
  pour tout le monde.
