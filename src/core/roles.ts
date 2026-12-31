// Rôles MULTIPLES et CUMULABLES (docs/01 §5.5, docs/02 §5) — module PUR.
//
// Un utilisateur porte un ENSEMBLE de rôles ; un droit est accordé si AU MOINS
// UN de ses rôles le donne (UNION, jamais héritage). Aucun rôle n'en implique
// un autre : « technique » (informatique) ne donne PAS l'exploitation, et
// réciproquement. Ce module est la SEULE source de vérité du front et du mock ;
// la frontière RÉELLE reste RLS côté base (supabase/migrations/
// 2026-09-roles-multiples.sql), dont ce fichier n'est que le miroir de confort.
//
// Toute divergence entre ce miroir et la base est un BOGUE : le test
// src/data/scripts-sql.test.ts compare la matrice d'attribution ci-dessous au
// seed SQL du catalogue `roles`.

/** Les cinq rôles, dans l'ordre d'affichage (badges, cases à cocher). */
export const ROLES = ['technique', 'admin', 'supervision', 'responsable', 'caisse'] as const;

export type Role = (typeof ROLES)[number];

/** Libellés d'interface (le badge affiche, lui, le code en majuscules). */
export const LIBELLE_ROLE: Record<Role, string> = {
  technique: 'Technique',
  admin: 'Admin',
  supervision: 'Supervision',
  responsable: "Responsable d'exploitation",
  caisse: 'Caisse',
};

/** À quoi sert chaque rôle — infobulle des cases à cocher. */
export const DESCRIPTION_ROLE: Record<Role, string> = {
  technique:
    'Responsable informatique : grilles horaires, configuration des écrans, paramètres techniques, comptes techniques.',
  admin:
    'Chef d’exploitation : comptes supervision et caisse, modèles de messages, médias, paramètres d’exploitation.',
  supervision: 'Exploitation courante : circulations, bandeau voyageurs, publication.',
  responsable:
    'Responsable d’exploitation : lit, modifie et SIGNE le bulletin journalier (visa en ligne).',
  caisse:
    'Guichet : bandeau voyageurs, trains complets, retard ou suppression d’un train du jour, journée sans aucun train, médias, commande des écrans (rechargement, veille), journal.',
};

/**
 * Rôles PROTÉGÉS : il doit toujours rester au moins un compte ACTIF qui les
 * porte. Sans technique, plus personne ne peut charger une grille ni déclarer
 * un écran ; sans admin, plus personne ne gère les comptes d'exploitation.
 * La base refuse le retrait du dernier (déclencheur de contrainte), l'interface
 * ne fait que griser la case en amont.
 */
export const ROLES_PROTEGES: readonly Role[] = ['technique', 'admin'];

/**
 * QUI ATTRIBUE QUOI. Non hiérarchique : « technique » n'attribue que
 * « technique » (l'informatique recrute l'informatique), « admin » attribue les
 * rôles d'exploitation. Personne d'autre n'attribue rien, et personne ne
 * modifie JAMAIS ses propres rôles.
 */
export const ATTRIBUABLE_PAR: Record<Role, readonly Role[]> = {
  technique: ['technique'],
  admin: ['admin'],
  supervision: ['admin'],
  responsable: ['admin'],
  caisse: ['admin'],
};

// ---------------------------------------------------------------------------
// Droits
// ---------------------------------------------------------------------------

/**
 * Capacités élémentaires. Un droit = une famille d'écritures cohérente côté
 * base ; l'interface masque ou désactive ce que le droit ne couvre pas, RLS
 * le refuse de toute façon.
 */
export const DROITS = [
  /** Journées, circulations, terminus, section, trains supplémentaires, facultatifs. */
  'circulations',
  /**
   * Créer et modifier un TRAIN SPÉCIAL, et lui seul (docs/01 §2.9).
   *
   * Droit à part, et c'est le sujet : la décision de l'exploitant du
   * 10/09/2026 ouvre la création à `admin`, qui n'a pas `circulations` et ne
   * doit pas l'obtenir — la séparation « admin gère les comptes et
   * l'exploitation, l'exploitation gère les circulations » (docs/01 §5.5) est
   * délibérée. Trois politiques RLS dédiées le disent aussi en base, bornées
   * aux lignes `nature = 'special'`.
   */
  'circulations.special',
  /**
   * Poser l'ACCÈS d'une course — public, privé ou mixte (docs/01 §2.12), et
   * le commanditaire qui va avec. SUR N'IMPORTE QUELLE course, y compris une
   * circulation de GRILLE : c'est tout l'objet du droit.
   *
   * Droit à part, et pour la même raison que 'circulations.special' : la
   * décision du 12/09/2026 ouvre la privatisation à 'admin', qui n'a pas
   * 'circulations' et ne doit pas l'obtenir. Mais 'circulations.special' ne
   * pouvait pas servir — il est borné en base aux lignes
   * nature = 'special' par trois politiques RLS, et un TRAIN 11 de grille
   * n'en est pas une.
   *
   * CE DROIT N'OUVRE AUCUNE POLITIQUE RLS NOUVELLE. C'est délibéré, et c'est
   * la forme la plus étroite disponible : les droits de colonne PostgreSQL ne
   * savent pas distinguer nos rôles applicatifs (admin, supervision et caisse
   * sont tous le MÊME rôle PostgreSQL, 'authenticated' — seul 'anon' s'en
   * sépare), et une politique RLS ne sait pas borner les COLONNES écrites.
   * Une politique « admin peut modifier une circulation de grille » lui
   * ouvrirait donc aussi statut, retard_min, terminus et passages. L'écriture
   * passe par une fonction SECURITY DEFINER, 'public.definir_acces', qui
   * n'écrit que deux colonnes — par construction, pas par convention.
   */
  'circulations.acces',
  /**
   * GUICHET : retarder, supprimer ou rétablir un train DU JOUR (27/12/2026).
   *
   * Sans supervision en service, une caisse seule en gare laissait des écrans
   * faux. Droit à part : la caisse ne gagne NI `circulations`, NI l'onglet du
   * même nom. L'écriture passe par `public.declarer_perturbation`, qui ne
   * touche que le statut, le retard et le motif, le jour même. Le droit comprend l'ouverture de la journée EN COURS, sans
   * laquelle il n'y aurait aucun train à modifier.
   */
  'circulations.perturbation',
  /**
   * Déclarer une ou plusieurs journées SANS AUCUN TRAIN, en changer le message
   * et rétablir la circulation (31/12/2026). Aligné sur les politiques RLS
   * « roles: params sans exploitation » (supervision) et « … caisse » : la clé
   * `jours_sans_exploitation` de `params`, et elle seule. Droit à part : une
   * caisse seule doit pouvoir fermer la journée sans gagner `circulations`.
   */
  'journee.sansTrain',
  /** « Réinitialiser la journée depuis la grille » (suppression de la journée). */
  'journee.reinitialiser',
  /** Barre « Publier » et journal des publications. */
  'publier',
  /** Messages voyageurs, météo du sommet, vitesse du bandeau. */
  'bandeau',
  /**
   * BULLETIN JOURNALIER : importer le planning d'exploitation, préparer,
   * modifier et exporter le bulletin (docs/01 §2.13). Implique la lecture.
   * Aligné sur les politiques RLS « roles: planning ecriture » et « roles:
   * bulletins ecriture » — admin et supervision, ni plus, ni moins.
   */
  'bulletin',
  /**
   * Bulletin journalier en LECTURE : le guichet voit le bulletin et
   * télécharge le Word, il n'y écrit rien. Les deux tables portent des noms
   * du personnel : AUCUN rôle `anon` ne les lit (revoke en base).
   */
  'bulletin.lire',
  /**
   * SIGNER le bulletin journalier (visa du responsable d'exploitation,
   * 18/12/2026). Porté par le seul rôle `responsable` ; en base, c'est le
   * déclencheur `private.bulletin_visa` qui refuse la signature à tout autre.
   */
  'bulletin.signer',
  /**
   * Déclarer un train complet ou aux dernières places (table `affluence`).
   * Droit DISTINCT de `circulations` : c'est un fait commercial, constaté au
   * guichet, et la caisse doit pouvoir le poser sans toucher aux horaires.
   * Aligné sur la politique RLS « roles: affluence » — ni plus, ni moins.
   */
  'affluence',
  /** Bibliothèque de modèles de messages (administration). */
  'modeles',
  /** Médias, mode et durée du cycle d'affichage. */
  'medias',
  /** Machines, motifs, états du ciel, délai « à quai ». */
  'parametres.exploitation',
  /** Grilles horaires : import, versions, activation, métadonnées, correction (qui remplace) et suppression. */
  'grilles',
  /** Déclarer ou oublier un poste (identité des écrans). */
  'ecrans.declarer',
  /** Recharger un écran à distance, veille propre à un poste. */
  'ecrans.commander',
  /** Veille de nuit GLOBALE, durée du cache — réglages d'infrastructure. */
  'parametres.technique',
  /** Voir tous les comptes et leurs rôles. */
  'comptes.lire',
  /** Inviter, renommer, désactiver, supprimer, attribuer des rôles. */
  'comptes.gerer',
  /** Journal d'exploitation (lecture). */
  'journal',
  /** Journal : lignes qui tracent les comptes et les rôles. */
  'journal.roles',
  /** Purge du journal au-delà de 12 mois. */
  'journal.purger',
] as const;

export type Droit = (typeof DROITS)[number];

/**
 * MATRICE droit × rôle (docs/01 §5.5). Validée par l'exploitant le 05/09/2026 :
 * l'exploitation ne doit JAMAIS attendre l'informatique un matin de service —
 * grilles, rechargement d'écran et réinitialisation d'une journée sont donc
 * PARTAGÉS, et seuls les réglages d'infrastructure restent exclusifs.
 *
 * Élargissement du 06/09/2026, même principe appliqué au guichet : la caisse
 * gagne `medias` et `ecrans.commander` — deux droits EXISTANTS, réutilisés
 * tels quels. L'agent de caisse est souvent seul en gare le matin ; recharger
 * son écran ou retirer un média périmé ne doit pas dépendre d'un appel à
 * l'exploitation. Il ne gagne AUCUN droit sur les circulations, les réglages
 * d'exploitation ni les comptes.
 *
 * Ajout du 10/09/2026 : `affluence` — déclarer un train complet. Droit NEUF,
 * et c'est délibéré : le remplissage est constaté au guichet, pas décidé par
 * l'exploitation. Le passer sous `circulations` aurait obligé à ouvrir à la
 * caisse la table d'où sortent tous les horaires affichés en gare. Il est
 * accordé à `admin`, `supervision` et `caisse`, exactement comme la
 * politique RLS « roles: affluence » — le technique n'y touche pas.
 *
 * Ajout du 27/12/2026 : `circulations.perturbation`, pour la caisse seule. La
 * supervision a déjà `circulations`, qui couvre ces gestes et bien d'autres.
 *
 * Ajout du 31/12/2026 : `journee.sansTrain`, pour la supervision ET la caisse —
 * demande de l'exploitant : sans supervision, la journée doit pouvoir se fermer.
 *
 * ⚠ Ce fichier n'est qu'un MIROIR. Les barrières réelles sont les politiques
 * RLS, qui raisonnent par RÔLE et non par droit : élargir ici sans élargir
 * `supabase/schema.sql` (et les trois scripts rejouables qui recréent les
 * mêmes politiques) donnerait le pire résultat possible — l'interface affiche
 * le bouton, la base refuse l'écriture.
 */
const DROITS_PAR_ROLE: Record<Role, readonly Droit[]> = {
  technique: [
    'grilles',
    'journee.reinitialiser',
    'ecrans.declarer',
    'ecrans.commander',
    'parametres.technique',
    'comptes.lire',
    'comptes.gerer',
    'journal',
    'journal.roles',
    'journal.purger',
    'publier',
    // « Consultable par tout le monde » (décision du 18/12/2026) : le technique
    // LIT le bulletin, comme tout compte connecté. Il n'y écrit rien.
    'bulletin.lire',
  ],
  admin: [
    'bandeau',
    'affluence',
    // TRAIN SPÉCIAL seulement, JAMAIS `circulations` : la séparation entre
    // « admin gère les comptes et l'exploitation » et « l'exploitation gère
    // les circulations » (docs/01 §5.5) reste entière. Ce droit n'ouvre que
    // les lignes `nature = 'special'`, et RLS le dit aussi — trois politiques
    // dédiées, pas un élargissement de « roles: circulations ecriture ».
    'circulations.special',
    // Privatiser une course, spécial comme train de GRILLE (12/09/2026). Il
    // n'y gagne rien d'autre sur circulations : voir le commentaire du droit.
    'circulations.acces',
    'modeles',
    'medias',
    'parametres.exploitation',
    'grilles',
    'comptes.lire',
    'comptes.gerer',
    'journal',
    'journal.roles',
    'publier',
    // Bulletin journalier (13/12/2026) : `bulletin` implique la lecture, les
    // deux sont portés explicitement pour que `aLeDroit(…, 'bulletin.lire')`
    // dise vrai sans règle d'implication cachée.
    'bulletin',
    'bulletin.lire',
  ],
  supervision: [
    'circulations',
    'circulations.special',
    'circulations.acces',
    'affluence',
    'journee.reinitialiser',
    'journee.sansTrain',
    'grilles',
    'bandeau',
    'medias',
    'ecrans.commander',
    'journal',
    'publier',
    'bulletin',
    'bulletin.lire',
  ],
  // Responsable d'exploitation (18/12/2026) : le bulletin, et lui seul — il le
  // lit, le modifie comme la supervision, et le SIGNE.
  responsable: ['bulletin', 'bulletin.lire', 'bulletin.signer'],
  // Le guichet LIT le bulletin et télécharge le Word ; il n'y écrit rien.
  caisse: [
    'bandeau',
    'affluence',
    'circulations.perturbation',
    'journee.sansTrain',
    'journal',
    'publier',
    'medias',
    'ecrans.commander',
    'bulletin.lire',
  ],
};

/** Union des droits portés par un ensemble de rôles. */
export function droits(roles: readonly Role[]): Set<Droit> {
  const union = new Set<Droit>();
  for (const role of roles) for (const droit of DROITS_PAR_ROLE[role] ?? []) union.add(droit);
  return union;
}

/** Raccourci : cet ensemble de rôles donne-t-il ce droit ? */
export function aLeDroit(roles: readonly Role[], droit: Droit): boolean {
  return roles.some((r) => (DROITS_PAR_ROLE[r] ?? []).includes(droit));
}

// ---------------------------------------------------------------------------
// Onglets de la supervision
// ---------------------------------------------------------------------------

/** Onglets, dans l'ordre de la barre de navigation (supervision.html). */
export const ONGLETS = [
  'circulations',
  // « Places » — le remplissage, et lui seul. Placé juste après Circulations :
  // c'est de l'exploitation du jour, pas du bandeau. Il existe parce que le
  // droit `affluence` existait sans onglet, et que deux rôles très différents
  // — la supervision et le guichet — déclarent la même chose : le mettre dans
  // Circulations aurait obligé à conditionner chaque AUTRE commande de cet
  // onglet à un droit, une par une, pour toujours.
  'affluence',
  // « Bulletin journalier » (13/12/2026), juste après Places : c'est encore
  // de l'exploitation du jour. Il n'utilise PAS la barre « Publier » — rien
  // de ce qu'il écrit n'atteint un écran.
  'bulletin',
  'horaires',
  'bandeau',
  'medias',
  'ecrans',
  // « Simulation » : les liens d'aperçu à un jour et une heure choisis. Il SUIT
  // Écrans — même plafond, même rangement. Voir ONGLETS_ADOSSES.
  'simulation',
  'parametres',
  'utilisateurs',
  'journal',
  // « Version » : le code en ligne et ses nouveautés (src/core/version.ts,
  // nouveautes/). Il SUIT le Journal — même plafond, même réglage : c'est de
  // la consultation après coup. Voir ONGLETS_ADOSSES.
  'version',
] as const;

export type Onglet = (typeof ONGLETS)[number];

/** Un onglet est visible dès qu'un droit qui l'habite est accordé. */
const DROITS_DE_L_ONGLET: Record<Onglet, readonly Droit[]> = {
  // DEUX droits, et ce n'est pas une entorse à « un onglet = un droit » : le
  // second est un sous-ensemble STRICT du premier. `circulations.special`
  // ouvre l'onglet à l'admin pour la SEULE commande « + Train supplémentaire
  // ou spécial » ; tout le reste y est en lecture seule pour lui (voir
  // `peutModifierCirculations()` en supervision).
  circulations: ['circulations', 'circulations.special', 'circulations.acces'],
  // UN ONGLET = UN DROIT, appliqué à la lettre : `affluence` et rien d'autre.
  // Il s'ouvre donc à admin, supervision et caisse — exactement la politique
  // RLS « roles: affluence » — et reste fermé au technique.
  affluence: ['affluence'],
  // `bulletin` est un sur-ensemble de `bulletin.lire` : les deux ouvrent.
  bulletin: ['bulletin', 'bulletin.lire'],
  // La caisse voit les horaires en LECTURE SEULE (« Voir » uniquement) : la
  // grille du jour lui sert au guichet.
  horaires: ['grilles', 'circulations', 'bandeau'],
  bandeau: ['bandeau'],
  medias: ['medias'],
  ecrans: ['ecrans.declarer', 'ecrans.commander', 'parametres.technique'],
  // UN ONGLET = UN DROIT. « Paramètres » mélangeait trois natures : des listes
  // d'exploitation, l'administration des comptes et un journal en lecture
  // seule. Il exigeait donc `comptes.lire` ET `journal.purger` — si bien que
  // la caisse, qui porte pourtant `journal`, n'atteignait le journal par
  // AUCUN chemin.
  parametres: ['parametres.exploitation'],
  utilisateurs: ['comptes.lire'],
  journal: ['journal'],
  version: ['journal'],
  simulation: ['ecrans.declarer', 'ecrans.commander', 'parametres.technique'],
};

/**
 * Onglets ADOSSÉS à un autre : ils n'ont pas de réglage propre dans
 * `onglets_par_role` et suivent celui de leur hôte. « Version » est visible
 * exactement quand « Journal » l'est — même plafond, même rangement.
 *
 * Pourquoi pas une ligne à eux : la base n'en connaît pas le nom (contrainte
 * CHECK de `onglets_par_role.onglet`), et chaque rôle y a déjà ses lignes.
 * Sans cette règle, un onglet ajouté côté code serait RETRANCHÉ à tous les
 * rôles réglés — c'est-à-dire à tous.
 *
 * Ce n'est pas une porte : le plafond s'applique toujours, et masquer l'hôte
 * masque l'onglet adossé. La carte de réglage ne les propose pas.
 */
export const ONGLETS_ADOSSES: Readonly<Partial<Record<Onglet, Onglet>>> = {
  version: 'journal',
  simulation: 'ecrans',
};

/** Onglets sans réglage propre (voir ONGLETS_ADOSSES). */
export const ONGLETS_NON_REGLABLES: readonly Onglet[] = ONGLETS.filter(
  (o) => ONGLETS_ADOSSES[o] !== undefined,
);

/** Onglets que la carte « Onglets visibles par rôle » règle (et que la base connaît). */
export const ONGLETS_REGLABLES: readonly Onglet[] = ONGLETS.filter(
  (o) => !ONGLETS_NON_REGLABLES.includes(o),
);

/**
 * PLAFOND d'un rôle : les onglets que ses droits ouvrent. C'est la limite
 * haute, fixée par le code et par RLS — rien ne peut la dépasser.
 */
export function plafondOnglets(role: Role): Onglet[] {
  const acquis = DROITS_PAR_ROLE[role] ?? [];
  return ONGLETS.filter((onglet) =>
    DROITS_DE_L_ONGLET[onglet].some((droit) => acquis.includes(droit)),
  );
}

/**
 * Visibilité RÉGLÉE en supervision (table `onglets_par_role`), telle qu'elle
 * arrive de la base. `null` = réglage indisponible ou table vide.
 */
export type VisibiliteOnglets = Partial<Record<Role, readonly Onglet[]>> | null;

/**
 * Onglets visibles pour un ensemble de rôles, dans l'ordre de la barre.
 *
 * ⚠ INVARIANT, à ne jamais assouplir : le réglage ne peut que RETRANCHER.
 * L'intersection avec `plafondOnglets()` ci-dessous n'est pas une précaution,
 * c'est la garantie elle-même — une ligne forgée en base qui accorderait
 * « circulations » à la caisse ne produit rien du tout.
 *
 * Ce réglage n'est donc PAS une barrière de sécurité : c'est du rangement
 * d'interface. Aucune écriture nouvelle ne devient possible, RLS refuse
 * exactement ce qu'elle refusait. Une session future qui le prendrait pour un
 * mécanisme de permissions se tromperait de deux façons à la fois : elle lui
 * ferait porter une garantie qu'il n'offre pas, et elle serait tentée de le
 * laisser accorder des droits.
 *
 * DEUX REPLIS, tous deux vers la matrice du code — jamais vers « rien » :
 *  - `visibilite` à `null` (base injoignable, table absente ou vide) ;
 *  - aucune ligne pour CE rôle : c'est un rôle que personne n'a réglé, pas un
 *    rôle réglé à zéro onglet. Sans ce repli, tout rôle créé plus tard
 *    naîtrait aveugle, et la personne capable de le rouvrir pourrait être
 *    justement celle qui le porte.
 * L'exploitation ne doit jamais attendre l'informatique un matin de service.
 */
export function ongletsVisibles(
  roles: readonly Role[],
  visibilite: VisibiliteOnglets = null,
): Onglet[] {
  const retenus = new Set<Onglet>();
  for (const role of roles) {
    const plafond = plafondOnglets(role);
    const regles = visibilite?.[role];
    const vus =
      regles && regles.length > 0
        ? plafond.filter((o) => regles.includes(ONGLETS_ADOSSES[o] ?? o))
        : plafond;
    for (const onglet of vus) retenus.add(onglet);
  }
  return ONGLETS.filter((onglet) => retenus.has(onglet));
}

/**
 * Rôles capables de ROUVRIR la porte : ceux qui portent
 * `parametres.technique`, le droit qui ouvre la carte « Onglets visibles par
 * rôle ». Au moins l'un d'eux doit garder l'onglet Utilisateurs, sans quoi
 * plus personne n'atteint le réglage qui vient de tout masquer.
 *
 * ⚠ Cette liste est MIROIR de celle codée en dur dans le déclencheur
 * `private.verifier_quorum_onglets()` (supabase/schema.sql). Le test
 * src/data/securite.test.ts compare les deux : ajouter ici un rôle sans
 * l'ajouter là-bas fait rougir la suite.
 */
export const ROLES_QUI_ROUVRENT: readonly Role[] = ROLES.filter((r) =>
  (DROITS_PAR_ROLE[r] ?? []).includes('parametres.technique'),
);

/** Onglet dont le masquage enfermerait tout le monde dehors. */
export const ONGLET_DE_SECOURS: Onglet = 'utilisateurs';

/**
 * Le réglage proposé enferme-t-il tout le monde dehors ? Motif à afficher, ou
 * null. L'interface s'en sert pour griser la case ; la base tranche de toute
 * façon (déclencheur de contrainte différé).
 */
export function motifOngletVerrouille(
  role: Role,
  onglet: Onglet,
  visibiliteApres: VisibiliteOnglets,
): string | null {
  if (!plafondOnglets(role).includes(onglet)) {
    return `Le rôle « ${LIBELLE_ROLE[role]} » n’a aucun droit sur cet onglet.`;
  }
  if (onglet !== ONGLET_DE_SECOURS || !ROLES_QUI_ROUVRENT.includes(role)) return null;
  const restants = ROLES_QUI_ROUVRENT.filter((r) =>
    ongletsVisibles([r], visibiliteApres).includes(ONGLET_DE_SECOURS),
  );
  if (restants.length > 0) return null;
  return `Dernier accès à cet onglet : le masquer fermerait le seul chemin qui permet de le rouvrir.`;
}

// ---------------------------------------------------------------------------
// Attribution des rôles
// ---------------------------------------------------------------------------

/** L'appelant peut-il donner (ou retirer) CE rôle ? */
export function peutAttribuer(mesRoles: readonly Role[], role: Role): boolean {
  return ATTRIBUABLE_PAR[role].some((r) => mesRoles.includes(r));
}

/** Rôles que l'appelant peut attribuer, dans l'ordre d'affichage. */
export function rolesAttribuables(mesRoles: readonly Role[]): Role[] {
  return ROLES.filter((role) => peutAttribuer(mesRoles, role));
}

/**
 * Peut-on renommer, désactiver ou supprimer ce compte ? Règle STRICTE voulue
 * par l'exploitant : il faut pouvoir attribuer TOUS les rôles de la cible.
 * Un administrateur ne touche donc pas au compte du prestataire informatique,
 * et réciproquement — la séparation des fonctions vaut aussi pour la gestion
 * des comptes eux-mêmes.
 *
 * Un compte SANS rôle (invitation en cours, rôles retirés) est gérable par
 * quiconque peut attribuer au moins un rôle : sans cela, il deviendrait
 * orphelin dès sa création.
 */
export function peutGererProfil(mesRoles: readonly Role[], rolesCible: readonly Role[]): boolean {
  if (rolesAttribuables(mesRoles).length === 0) return false;
  return rolesCible.every((role) => peutAttribuer(mesRoles, role));
}

/**
 * Ce compte est-il le DERNIER détenteur actif d'un rôle protégé ? L'interface
 * s'en sert pour griser la case et le bouton « Désactiver » ; la base tranche
 * de toute façon (déclencheur de contrainte différé).
 */
export function estDernierDetenteur(
  comptes: readonly { user_id: string; roles: readonly Role[]; actif: boolean }[],
  user_id: string,
  role: Role,
): boolean {
  if (!ROLES_PROTEGES.includes(role)) return false;
  const detenteurs = comptes.filter((c) => c.actif && c.roles.includes(role));
  return detenteurs.length === 1 && detenteurs[0]?.user_id === user_id;
}

/** Rôles protégés dont ce compte est l'unique détenteur actif. */
export function rolesDontIlEstLeDernier(
  comptes: readonly { user_id: string; roles: readonly Role[]; actif: boolean }[],
  user_id: string,
): Role[] {
  return ROLES_PROTEGES.filter((role) => estDernierDetenteur(comptes, user_id, role));
}

/** Motif de blocage d'une case à cocher, ou null si elle est manipulable. */
export function motifCaseVerrouillee(
  mesRoles: readonly Role[],
  moi: string,
  cible: { user_id: string; roles: readonly Role[]; actif: boolean },
  role: Role,
  comptes: readonly { user_id: string; roles: readonly Role[]; actif: boolean }[],
): string | null {
  if (cible.user_id === moi) return 'Personne ne modifie ses propres rôles.';
  if (!peutAttribuer(mesRoles, role)) {
    const qui = ATTRIBUABLE_PAR[role].map((r) => LIBELLE_ROLE[r]).join(' ou ');
    return `Le rôle « ${LIBELLE_ROLE[role]} » ne s’attribue que depuis un compte ${qui}.`;
  }
  if (cible.roles.includes(role) && estDernierDetenteur(comptes, cible.user_id, role)) {
    return `Dernier compte actif portant « ${LIBELLE_ROLE[role]} » : donnez d’abord ce rôle à quelqu’un d’autre.`;
  }
  return null;
}

/**
 * Motif de blocage de la désactivation ou de la suppression d'un compte,
 * ou null si l'action est possible.
 */
export function motifCompteVerrouille(
  mesRoles: readonly Role[],
  moi: string,
  cible: { user_id: string; roles: readonly Role[]; actif: boolean },
  comptes: readonly { user_id: string; roles: readonly Role[]; actif: boolean }[],
): string | null {
  if (cible.user_id === moi)
    return 'Vous ne pouvez pas désactiver ni supprimer votre propre compte.';
  if (!peutGererProfil(mesRoles, cible.roles)) {
    return 'Ce compte porte un rôle que vous n’attribuez pas : sa gestion revient au rôle correspondant.';
  }
  const derniers = rolesDontIlEstLeDernier(comptes, cible.user_id);
  if (derniers.length > 0) {
    const liste = derniers.map((r) => LIBELLE_ROLE[r]).join(' et ');
    return `Dernier compte actif portant « ${liste} » : transmettez d’abord ce rôle.`;
  }
  return null;
}

/**
 * Rôles déduits d'une adresse de DÉMONSTRATION (mock). Le préfixe avant « @ »
 * est découpé sur « + » : « technique+admin@demo » ouvre une session cumulant
 * les deux rôles, ce qui permet d'essayer le cumul sans base.
 */
export function rolesDemoDepuisEmail(email: string): Role[] {
  const prefixe = (email.split('@')[0] ?? '').toLocaleLowerCase('fr');
  const demandes = prefixe.split('+').map((mot) => mot.trim());
  const reconnus = ROLES.filter((role) => demandes.includes(role));
  return reconnus.length > 0 ? reconnus : ['supervision'];
}
