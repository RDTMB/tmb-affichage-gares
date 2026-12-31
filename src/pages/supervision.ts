// Supervision (étapes 6-7-8) — fidèle à maquettes/supervision.html.
// Connexion obligatoire ; le rôle filtre les onglets (caisse : Messages
// uniquement ; supervision : tout sauf Paramètres ; admin : tout).
// Rien n'atteint les écrans avant le clic « Publier » : les modifications
// vivent dans un brouillon jusque-là (src/pages/brouillon.ts, docs/01 §5.6).
import '@fontsource/amaranth/400.css';
import '@fontsource/amaranth/700.css';
import '@fontsource/lato/400.css';
import '@fontsource/lato/700.css';
import '@fontsource/lato/900.css';
import '../styles/tokens.css';
import '../styles/supervision.css';

import { DUREE_HORAIRES_MAX_S, DUREE_HORAIRES_MIN_S, PARAMS_DEFAUT } from '../core/params';
import { etatSurveillance, silenceLisible } from '../core/surveillance-ecrans';

import {
  A_QUAI_ORIGINE_DEFAUT_S,
  circuleLe,
  formatHeure,
  grillePourJour,
  heureVersSecondes,
  gareHorsSection,
  libelleTrain,
  libelleTrainCourt,
  messageTronconDefaut,
  sectionComplete,
  sectionDuJour,
  terminusPossiblesSup,
  terminusProposes,
  garesDeBasculeProposees,
  gareDeBascule,
  sommetDeLaGrille,
  valeurTerminus,
  trainsDuJour,
  monteesSansRetour,
  terminusReel,
  serviceActif,
} from '../core/horaires';
import { construitCourse, prepareDepartSup, prochainNumeroHorsGrille } from '../core/train-sup';
import {
  apercuSiteWeb,
  dateReelle,
  erreurPeriodes,
  periodesValides,
} from '../core/periodes-exploitation';
import {
  annonceSansTrain,
  dateReprise,
  jourEnLettres,
  poseSansExploitation,
  retireJours,
  sansExploitationLe,
} from '../core/sans-exploitation';
import type { JourSansExploitation, PeriodeExploitation } from '../core/types';
import type { FormeCourse } from '../core/train-sup';
import type { RotationSup } from '../core/train-sup';
import {
  ACCES_COURSE,
  accesValide,
  courseFermee,
  GARE_DEBUT_DEFAUT,
  GARE_FIN_DEFAUT,
  horsGrille,
  LIEU_METEO_DEFAUT,
  LIEUX_METEO,
  garesDesGrilles,
  ORDRE_GARES,
} from '../core/types';
import type { NatureCirculation } from '../core/types';
import type {
  AccesCourse,
  Affluence,
  Circulation,
  Sens,
  EcranInfo,
  GareId,
  GareLimite,
  NiveauAffluence,
  Perturbation,
  Grille,
  Jour,
  Machine,
  Media,
  Message,
  ModeleMessage,
  Ciel,
  Params,
  PassageGrille,
  Profil,
  Onglet,
  Role,
  VisibiliteOnglets,
  SectionJour,
  TrainGrille,
  TrainJour,
  User,
  EntreeJournal,
  FiltreJournal,
} from '../core/types';
import {
  DESCRIPTION_ROLE,
  LIBELLE_ROLE,
  ROLES,
  aLeDroit,
  motifCaseVerrouillee,
  motifCompteVerrouille,
  ongletsVisibles,
  rolesAttribuables,
  type Droit,
} from '../core/roles';
import {
  CLE_ACTIVITE,
  CLE_BATTEMENT,
  compteDePoste,
  creeGarde,
  messageFermeture,
  motifAuDemarrage,
  posteGarde,
  type MotifFermeture,
} from '../core/garde-session';
import { creeProvider } from '../data';
import {
  CLE_APERCU,
  RefusApercu,
  libelleApercu,
  providerApercu,
  rolesApercuStockes,
} from './voir-comme';
import { baseServie, configSupabasePresente, estModeDemo } from '../data/config';
import { initOngletHoraires, type OngletHoraires } from './onglet-horaires';
import {
  appliqueBrouillonJour,
  appliqueBrouillonMessages,
  appliqueBrouillonParams,
  estIdMessageBrouillon,
  nouvelIdMessageBrouillon,
  stageCirculation,
  videDate,
  type BrouillonCirculations,
  type BrouillonMachines,
  type BrouillonSection,
  type BrouillonSupSupprimes,
  type BrouillonMessages,
  type BrouillonTerminus,
  retireRamesEnregistrees,
} from './brouillon';
import { poseFavicon } from './favicon';
import { attribueMachines, changementsDeRames } from '../core/machines-du-jour';
import { decaleDate } from './barre-date';
import {
  brancheChoixMachines,
  htmlChoixMachines,
  listeApresGeste,
  memesMachines,
  changementsEnAttente,
  etatControleMachines,
  texteMachinesEnAttente,
  type EtatControleMachines,
  type GesteMachines,
  type VueChoixMachines,
} from './choix-machines';
import { brancheGraphique } from './graphique-journee';
import { poseMarquePreversion } from './preversion';
import nouveautes from 'virtual:nouveautes';
import { libelleVersion, lireVersionApp } from '../core/version';
import { detailVersionHtml, nouveautesHtml } from './version-onglet';
import {
  anneauSur,
  contenuTicker,
  couleurSure,
  creeTicker,
  debordeBandeau,
  echapper,
  messageEnCours,
  sansTrainHtml,
} from './affichage-commun';
import { creeSourceHeure } from './horloge-source';
import { analyseLienAuth, texteFormulaireMotDePasse, verifieMotDePasse } from './lien-auth';
import { brancheMotDePasseOublie, messageRefusConnexion } from './mot-de-passe-oublie';
import type { ModeMedias } from '../core/cycle-medias';
import type { EtatBandeauApplication } from './supervision-logique';
import type { Ecart, EntreesPubliables, Instantane, JourPubliable } from './etat-publiable';
import {
  ecartsPublies,
  horodatageJournal,
  instantanePubliable,
  journalVersCsv,
  libelleObjet,
  OBJETS_JOURNAL,
  resumeEcarts,
} from './etat-publiable';
import {
  choixVitesseTicker,
  NIVEAUX_VITESSE_TICKER,
  VITESSE_PERSONNALISEE,
  VITESSE_TICKER_MAX,
  VITESSE_TICKER_MIN,
  vitesseTickerValide,
} from '../core/ticker';
import type { ChoixVitesse } from '../core/ticker';
import { cielUtilise, optionsCiel, ordonneCiels } from './meteo-ciel';
import { monteChoixTheme } from './theme-supervision';
import {
  actionGroupeeFacultatifs,
  ajusteSection,
  bandeauSection,
  bornesSectionPossibles,
  celluleTerminus,
  datetimeLocalVersIso,
  decisionBandeauApplication,
  identifiantEcranDeclare,
  recapCycle,
  resumeJournee,
  routageCirculations,
  barrePublication,
  grilleOngletsHtml,
  groupesNavigation,
  liensSimulation,
  ongletAOuvrir,
  etatVisibiliteOnglets,
  initiales,
  libelleUtilisateur,
  etatFraicheurEcran,
  bandeauGuetteur,
  pastilleSurveillance,
  propositionAppariementFacultatif,
  isoVersDatetimeLocal,
  messageDepuisFormulaire,
  traductionLocale,
  valeursFormulaireMessage,
  avertissementTerminusCourse,
  controleLibelle,
  garesPrecochees,
  POLICE_BADGE,
  POLICE_BADGE_CHARGEMENT,
  departOrigine,
  ordreRotations,
  rotationsDeGrille,
  type RotationGrille,
  champsFormulaireCourse,
  commanditairePourAcces,
  dureeHoraireSaisie,
  enTeteAffluence,
  messageAucunDepart,
  BANDEAU_JOURNEE_A_OUVRIR_CAISSE,
  encoreModifiable,
  RETARD_MAX,
  RETARD_MIN,
  refusRetard,
  retardAjuste,
  refusPerturbation,
  saisieAffluence,
  type ControleLibelle,
  type FormulaireMessage,
  type SaisieAffluence,
  dateBulletinDuLien,
  lienAppliAndroid,
} from './supervision-logique';

/**
 * Lien reçu par e-mail (invitation, mot de passe oublié) ? À lire AVANT de
 * créer le fournisseur : le SDK Supabase ouvre la session depuis le fragment
 * d'URL puis l'efface.
 */
// Marque de préversion (cadre rouge) : posée UNIQUEMENT dans le build de
// `/preview/`, jamais dans celui de la production. Avant tout le reste :
// si la page échoue plus bas, elle doit déjà dire qu'elle n'est pas la gare.
// Au niveau du module, pas dans `demarre()` : l'écran de CONNEXION est vu
// avant tout démarrage, et c’est déjà un écran où l’on peut se croire
// ailleurs.
poseMarquePreversion();

const lienAuth = analyseLienAuth(window.location.hash, window.location.search);

/**
 * ÉCHEC DE PUBLICATION SIMULÉ, pour montrer l'état 3 de la barre — le seul
 * des trois qui ne se provoque pas, et qui serait donc découvert un matin en
 * production par un agent seul en gare.
 *
 * DEUX VERROUS, dont un seul suffirait :
 *  - `estModeDemo()` exige STRICTEMENT `?demo=1` (la fonction du projet :
 *    `?demo`, `?demo=true`, `?demo=0` ne passent pas), et `echec` suit la
 *    même discipline ;
 *  - surtout, le drapeau n'est lu que par `MockProvider`. Dès qu'une
 *    configuration Supabase existe, `creeProvider()` rend un
 *    `SupabaseProvider`, qui ignore entièrement `OptionsMock` : sur la
 *    production, il n'y a personne pour lire ce paramètre. Rien à
 *    contourner — l'objet qui l'écoute n'est jamais construit.
 */
const parametresUrl = new URLSearchParams(window.location.search);
const echecSimule = estModeDemo(parametresUrl) && parametresUrl.get('echec') === '1';

/**
 * LE FOURNISSEUR EST INTERPOSÉ (§3 du lot « voir comme »). Tant que l'aperçu
 * d'un autre rôle est actif, toute méthode d'écriture lève `RefusApercu` —
 * ici, une fois, pour les neuf onglets. Hors aperçu, l'enveloppe est
 * transparente : `actif()` répond `false` et l'appel passe tel quel.
 *
 * `creeProvider({ echecSimule })` reste l'appel réel : c'est lui que vérifie
 * `session-et-purge.test.ts`, et il n'a pas changé de sens.
 */
const provider = providerApercu(creeProvider({ echecSimule }), () => rolesSimules !== null);

/**
 * Suffixe d'URL des aperçus. Les pages d'affichage n'acceptent plus le repli
 * silencieux vers la démonstration (C-02) : sans configuration Supabase, un
 * aperçu ouvrirait l'écran neutre. On demande donc explicitement la
 * démonstration — et seulement dans ce cas, la vraie source primant toujours.
 */
function suffixeDemo(): string {
  return configSupabasePresente() ? '' : '&demo=1';
}

function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Élément #${id} introuvable`);
  return el;
}

// ---------------------------------------------------------------------------
// État
// ---------------------------------------------------------------------------

/**
 * Rôles CUMULABLES de l'agent connecté. Les onglets et les commandes s'en
 * déduisent par UNION des droits (src/core/roles.ts) ; ce n'est qu'un confort,
 * la base refuse de toute façon ce qu'elle doit refuser.
 */
let roles: Role[] = [];

/**
 * APERÇU « VOIR COMME » : rôles SIMULÉS, ou `null` hors aperçu.
 *
 * Un ensemble VIDE est une valeur légitime et distincte de `null` — « un
 * compte sans aucun rôle » est un cas que l'annuaire produit et que
 * l'exploitant a besoin de voir. D'où le test `!== null` partout, jamais une
 * vérité simple.
 *
 * ⚠ Cette variable ne change RIEN aux droits réels : le jeton porte toujours
 * les vrais rôles, RLS refuse exactement ce qu'elle refusait, et l'écriture
 * est coupée en amont par `providerApercu`. Elle ne sert qu'à choisir ce qu'on
 * AFFICHE.
 */
let rolesSimules: Role[] | null = null;

/** Rôles réels de l'agent, mis de côté pendant l'aperçu pour être rendus à la sortie. */
let rolesReels: Role[] = [];

/** L'aperçu est-il actif ? Une seule lecture, pour que la règle ne se duplique pas. */
function enApercu(): boolean {
  return rolesSimules !== null;
}

/**
 * Onglets que l'exploitant a choisi d'afficher, par rôle (table
 * `onglets_par_role`). `null` = réglage indisponible : chaque rôle voit alors
 * tout ce que ses droits ouvrent, c'est-à-dire le comportement d'avant ce
 * réglage. Jamais « aucun onglet » : l'exploitation ne doit pas se retrouver
 * devant une supervision aveugle parce qu'une table manque.
 *
 * ⚠ Ce réglage ne peut que RETRANCHER (`ongletsVisibles()` intersecte avec le
 * plafond des droits). Ce n'est pas une barrière de sécurité : RLS refuse
 * exactement ce qu'elle refusait.
 */
let visibiliteOnglets: VisibiliteOnglets = null;

/** Raccourci de lecture : l'agent connecté a-t-il ce droit ? */
function peut(droit: Droit): boolean {
  return aLeDroit(roles, droit);
}
/** Profil de l'agent connecté, lu en base : survit à la réouverture d'un onglet. */
let profilConnecte: Profil | null = null;

/**
 * SESSION FERMÉE SOUS LA PAGE (24/12/2026) : poste resté sans
 * activité, durée maximale atteinte côté serveur, ou déconnexion depuis un
 * autre onglet. La page n'a plus aucun droit d'écriture ; l'écran de connexion
 * la recouvre, mais elle reste en mémoire avec ses modifications non publiées.
 * Le même agent qui se reconnecte les retrouve.
 */
let sessionVerrouillee = false;
/** Sortie décidée ICI (bouton Quitter, changement de compte) : rien à signaler. */
let sortieVoulue = false;
/** Grilles ACTIVES (celles que voient les écrans) ; l'onglet Horaires lit, lui, toutes les grilles. */
let grilles: Grille[] = [];
let ongletHoraires: OngletHoraires | null = null;
let jour: Jour | null = null;
let dateSel = dateISO(0);
let params: Params | null = null;
let messages: Message[] = [];
let medias: Media[] = [];
let utilisateurs: User[] = [];
/**
 * AFFLUENCE de la journée affichée. Hors brouillon, volontairement : elle
 * s'écrit immédiatement (voir `changeAffluence`), donc ce tableau reflète
 * toujours la BASE et jamais un état en attente. `brouillon.ts` ne la connaît
 * pas et n'a pas à la connaître.
 */
let affluenceJour: Affluence[] = [];
let modeles: ModeleMessage[] = [];
let editionModeleId: string | null = null;
let traductionModeleManuelle = false;
/**
 * Écarts RÉELS avec l'état de référence. On ne compte plus les clics :
 * ramener une température de 12 à 8 n'est pas « 2 modifications », c'est
 * aucun écart. La trace permanente des allers-retours vit, elle, au journal
 * d'exploitation (alimenté par déclencheurs côté base).
 */
let reference: Instantane = {};
let referenceFixee = false;
let ecartsCourants: Ecart[] = [];
let modifs = 0;
/** Dernière publication connue, tous postes confondus. */
let dernierePublicationVue: string | null = null;

/**
 * ÉCHEC PARTIEL de publication. Ces deux valeurs survivent à la tentative :
 * la cause reste affichée jusqu'à la publication suivante, parce qu'un
 * diagnostic qui s'efface avant d'être lu ne sert à personne. Elles ne sont
 * remises à zéro que par une nouvelle tentative ou une réussite.
 */
let echecsEnAttente = 0;
let echecPublicationISO: string | null = null;
/** Dernière liste d'écrans lue : la veille par poste entre dans l'état publiable. */
let ecransConnus: EcranInfo[] = [];
/**
 * Journées telles qu'elles sont EN BASE (avant application du brouillon),
 * par date. C'est le point zéro des clés datées de l'instantané : le garder
 * évite de figer dans la référence une journée qui n'est plus affichée.
 */
const joursPublies = new Map<string, Jour>();

/**
 * Copie INDÉPENDANTE d'une journée. Indispensable : plusieurs gestionnaires
 * modifient la circulation sur place (`c.facultatif_actif = …`) avant de la
 * mettre au brouillon. Sans copie, le point de référence serait modifié en
 * même temps que l'état courant et l'écart serait toujours nul.
 */
function copieJour(j: Jour): Jour {
  return { ...j, circulations: j.circulations.map((c) => ({ ...c })) };
}
/**
 * Instant de la dernière écriture (ou publication) : référence pour juger si
 * un écran affiche bien l'état courant. null tant que rien n'a été modifié
 * depuis l'ouverture de la supervision.
 */
let referenceMajMs: number | null = null;
const journal: string[] = [];
let editionMessageId: string | null = null;
let traductionManuelle = false;

// Brouillon de publication (docs/01 §5.6 révisé le 29/08/2026) : rien de ce
// qui suit n'atteint la base tant que « Publier » n'a pas été cliqué.
// `messagesBase`/`paramsBase` gardent le DERNIER ÉTAT RÉEL (celui de la base) ;
// `messages`/`params` restent la vue EFFECTIVE (base + brouillon), déjà lue
// partout ailleurs dans ce fichier pour l'affichage.
let messagesBase: Message[] = [];
let paramsBase: Params | null = null;
/**
 * Périodes d'ouverture EN COURS DE SAISIE, ou `null` quand le bloc suit la
 * base. Une ligne ajoutée reste vide (donc invalide, donc non enregistrée)
 * le temps que l'agent la remplisse : sans ce brouillon, le rafraîchissement
 * suivant l'effacerait.
 */
let periodesSaisie: { du: string; au: string }[] | null = null;
const brouillonCirc: BrouillonCirculations = new Map();
/** Trains sup dont la suppression attend la publication (numéro de montée). */
const brouillonSupSupprimes: BrouillonSupSupprimes = new Map();
/**
 * Trains sup NEUFS en attente (numéro de MONTÉE, par date). Seule la création
 * y inscrit un numéro : la nouveauté se MARQUE, elle ne se devine pas. La
 * deviner à partir de `supplementaire && sens === 'montee'` faisait échouer
 * toute modification d'un renfort déjà enregistré (bug du 04/09/2026).
 */
const brouillonSupNeufs: BrouillonSupSupprimes = new Map();
const brouillonTerminus: BrouillonTerminus = new Map();
/** Section exploitée (travaux) en attente de publication, par date. */
const brouillonSection: BrouillonSection = new Map();
/**
 * MACHINES DU JOUR en attente, par date. Les rames qu'elles recalculent sont
 * dans `brouillonCirc` : les deux partent ensemble au clic sur « Publier ».
 */
const brouillonMachines: BrouillonMachines = new Map();
const brouillonMessages: BrouillonMessages = new Map();
let brouillonParams: Partial<Params> = {};

/**
 * §5 — CE QUE DEVIENT LE BROUILLON PENDANT L'APERÇU : il est CONSERVÉ et
 * SUSPENDU, jamais publié, jamais jeté.
 *
 * Trois fonctions, et trois seulement, posent le brouillon par-dessus ce qui
 * vient de la base. Les neutraliser pendant l'aperçu suspend l'ensemble en un
 * point ; les `Map` du brouillon, elles, ne sont pas touchées et sont
 * ré-appliquées en sortie par un simple re-rendu.
 *
 * POURQUOI SUSPENDRE PLUTÔT QUE MONTRER. L'aperçu doit répondre à « que voit
 * la caisse ? ». Une caisse ne voit pas les modifications non publiées de la
 * supervision — c'est la définition même du brouillon (docs/01 §5.6). Les
 * laisser en surimpression rendrait un aperçu FAUX, et faux dans le sens qui
 * rassure : on verrait son propre travail et on conclurait que tout va bien.
 *
 * POURQUOI NE PAS PUBLIER D'ABORD. Ce serait faire dépendre un geste de
 * lecture d'une écriture en production.
 *
 * POURQUOI NE PAS JETER. Le brouillon peut représenter une demi-heure de
 * saisie, et il ne survit pas à un rechargement (les `Map` vivent en mémoire).
 *
 * CE QUE ÇA COÛTE, et il faut le dire : pendant l'aperçu, l'agent ne voit plus
 * ses propres modifications en attente — et la barre « Publier » va jusqu'à
 * annoncer « Tout est publié », puisqu'elle compare ce qui est AFFICHÉ et que
 * l'affichage est revenu à la base. C'est le BANDEAU qui porte le compte, lu
 * dans le brouillon lui-même (`nbEnAttente`), sans quoi l'agent croirait son
 * travail parti.
 *
 * CONTRAINTE DURE QUI EN DÉCOULE : entrer dans l'aperçu et en sortir ne doit
 * JAMAIS recharger la page. Un rechargement détruirait ces `Map`, donc le
 * brouillon, donc la promesse ci-dessus.
 */
function rafraichitMessagesEffectifs(): void {
  messages = enApercu() ? messagesBase : appliqueBrouillonMessages(messagesBase, brouillonMessages);
}

function rafraichitParamsEffectifs(): void {
  if (enApercu()) {
    params = paramsBase;
    return;
  }
  params = paramsBase ? appliqueBrouillonParams(paramsBase, brouillonParams) : paramsBase;
}

function rafraichitJourEffectif(): void {
  if (enApercu()) return;
  if (jour)
    jour = appliqueBrouillonJour(
      jour,
      brouillonCirc,
      brouillonTerminus,
      brouillonSupSupprimes,
      brouillonSection,
      brouillonMachines,
    );
}

/**
 * COMBIEN de modifications sont mises de côté, lues dans le brouillon lui-même.
 *
 * `modifs`, le compteur de la barre « Publier », ne convient PAS ici : il
 * compte les ÉCARTS entre l'état AFFICHÉ et la référence. Or l'aperçu suspend
 * précisément la surimpression du brouillon (§5) — l'état affiché redevient
 * celui de la base, et la barre annonce donc « Tout est publié » pendant tout
 * l'aperçu. MESURÉ au navigateur le 13/09/2026 : quatre modifications en
 * attente, barre à « Tout est publié ✓ ».
 *
 * Ce n'est pas un défaut de la barre — elle dit la vérité sur ce qui est à
 * l'écran — mais laisser l'agent devant ce seul message serait lui dire que
 * son travail est parti. Le bandeau porte donc ce compte-ci, pris à la
 * SOURCE, qui ne dépend pas de ce qui est affiché.
 */
function nbEnAttente(): number {
  return (
    brouillonCirc.size +
    brouillonTerminus.size +
    brouillonSection.size +
    brouillonMachines.size +
    brouillonMessages.size +
    Object.keys(brouillonParams).length
  );
}

/** Reste-t-il des modifications non publiées (toutes catégories confondues) ? */
function rienEnAttente(): boolean {
  return (
    brouillonCirc.size === 0 &&
    brouillonTerminus.size === 0 &&
    brouillonSection.size === 0 &&
    brouillonMachines.size === 0 &&
    brouillonMessages.size === 0 &&
    Object.keys(brouillonParams).length === 0
  );
}

function dateISO(decalageJours: number): string {
  const d = new Date();
  d.setDate(d.getDate() + decalageJours);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(d);
}

/**
 * HEURE DU POSTE, simulable par `?simule=HH:MM[:SS]` comme sur les écrans.
 *
 * Plusieurs commandes ne s'ouvrent qu'à partir d'une certaine heure — le
 * départ réel d'un renfort n'apparaît qu'une fois sa montée arrivée. Sans
 * heure simulée, il fallait attendre l'heure réelle pour les essayer, ou
 * créer un train à une heure passée : la recette devenait impraticable.
 *
 * `?simule=` ne décale QUE l'heure du jour, jamais la date. Et les
 * horodatages absolus (fraîcheur des écrans, signal de vie) continuent de
 * venir de `Date.now()` : ce sont des instants réels, pas des heures de
 * service.
 */
const heurePoste = creeSourceHeure(new URLSearchParams(window.location.search).get('simule'));

/**
 * Grille de la journée affichée : celle qui l'a générée, sinon celle en
 * vigueur à sa date (plus jamais « la première de la liste », qui pouvait
 * être n'importe quelle grille depuis qu'elles vivent en base). Sans journée
 * chargée, la première grille active sert de repli aux listes de trains.
 */
function grilleDuJour(): Grille | null {
  return jour ? grillePourJour(grilles, jour) : (grilles[0] ?? null);
}

function circulationDe(numero: number): Circulation | null {
  return jour?.circulations.find((c) => c.numero === numero) ?? null;
}

function machineDe(nom: string): Machine {
  return (
    params?.machines.find((m) => m.nom === nom) ?? { nom, couleur: '#708DA4', en_service: true }
  );
}

let toastId = 0;
function toast(texte: string): void {
  const t = $('toast');
  t.textContent = texte;
  t.classList.add('on');
  window.clearTimeout(toastId);
  toastId = window.setTimeout(() => t.classList.remove('on'), 3600);
}

/** Écriture IMMÉDIATE (Paramètres, Médias, Écrans...) : déjà en base. */
/**
 * Dates à comparer : celle qui est affichée, plus toutes celles qui portent
 * des modifications en attente. « Publier » les publie TOUTES — les ignorer
 * griserait le bouton alors qu'il reste quelque chose à publier ailleurs.
 */
function datesPubliables(): string[] {
  return [
    ...new Set([
      dateSel,
      ...brouillonCirc.keys(),
      ...brouillonTerminus.keys(),
      ...brouillonSection.keys(),
      ...brouillonMachines.keys(),
    ]),
  ];
}

/** Journées telles qu'elles seront publiées (base + brouillon). */
function joursEffectifs(): JourPubliable[] {
  return datesPubliables().map((date) => {
    if (date === dateSel) return { date, jour };
    const base = joursPublies.get(date);
    return {
      date,
      jour: base
        ? appliqueBrouillonJour(
            base,
            brouillonCirc,
            brouillonTerminus,
            brouillonSupSupprimes,
            brouillonSection,
            brouillonMachines,
          )
        : null,
    };
  });
}

/** Les mêmes journées, telles qu'elles sont EN BASE : le point de référence. */
function joursDeReference(): JourPubliable[] {
  return datesPubliables().map((date) => ({ date, jour: joursPublies.get(date) ?? null }));
}

/** Instantané de l'état publiable tel que la supervision le connaît. */
function entreesCourantes(): EntreesPubliables {
  return {
    jours: joursEffectifs(),
    messages,
    medias,
    params,
    ecrans: ecransConnus,
    machines: params?.machines ?? [],
    motifs: params?.motifs ?? [],
    ciels: params?.ciels ?? [],
    modeles,
  };
}

function instantaneCourant(): Instantane {
  return instantanePubliable(entreesCourantes());
}

/**
 * Prend l'état courant comme nouvelle référence (chargement, publication).
 * Seule la partie NON DATÉE est figée ici : la partie datée se recalcule à
 * chaque comparaison depuis `joursPublies`, sans quoi un changement de date
 * ferait compter toute l'ancienne journée comme supprimée et toute la
 * nouvelle comme ajoutée.
 */
function fixeReference(): void {
  reference = instantaneCourant();
  referenceFixee = true;
  ecartsCourants = [];
  modifs = 0;
  majBarrePublication();
}

/** Recalcule les écarts et rafraîchit la barre de publication. */
function recalculeEcarts(): void {
  ecartsCourants = ecartsPublies(reference, joursDeReference(), entreesCourantes());
  modifs = ecartsCourants.length;
  majBarrePublication();
}

function majBarrePublication(): void {
  const vue = barrePublication({
    modifs,
    echecs: echecsEnAttente,
    derniereISO: dernierePublicationVue,
    echecISO: echecPublicationISO,
    resume: modifs > 0 ? resumeEcarts(ecartsCourants) : '',
  });

  // L'ÉTAT porte la signature visuelle : filet, hauteur, pastille. Une seule
  // classe le dit, plutôt que trois réglages à tenir d'accord.
  const barre = $('barre-publier');
  barre.classList.remove('pub-publie', 'pub-en-cours', 'pub-echec');
  barre.classList.add(`pub-${vue.etat}`);

  $('etat-pub').textContent = vue.titre;
  // La ligne de détail répond toujours à « ce que je vois est-il en gare ? ».
  // Elle a remplacé la phrase fixe qui prétendait que les modifications
  // s'appliquaient immédiatement — faux depuis le brouillon.
  $('detail-pub').textContent = vue.detail;

  // La pastille est TOUJOURS présente : « ✓ », le compte, ou « ! ». C'est
  // l'un des trois signaux redondants qui distinguent les états à deux
  // mètres, avec le liseré et la hauteur de barre.
  $('pastille-pub').textContent = vue.pastille;

  const resume = $('resume-ecarts');
  resume.style.display = vue.resume === '' ? 'none' : '';
  resume.textContent = vue.resume;

  // Rien à publier : bouton neutre et inerte, plutôt qu'un rouge qui appelle
  // un clic sans effet.
  const bouton = $('btn-publier') as HTMLButtonElement;
  bouton.textContent = vue.libelleBouton;
  bouton.disabled = !vue.boutonActif;
  bouton.setAttribute('aria-disabled', String(!vue.boutonActif));
  bouton.title = vue.boutonActif
    ? vue.libelleBouton
    : 'Aucune modification depuis la dernière publication';
}

function bump(detail: string): void {
  // referenceMajMs est mis à jour même si la valeur revient ensuite à son
  // point de départ : les écrans ont bel et bien eu à rattraper l'état
  // intermédiaire, leur fraîcheur ne se juge pas sur l'écart net.
  referenceMajMs = Date.now();
  journal.push(detail);
  void rendreEcrans(); // met à jour les pastilles « à jour » / « en retard »
  recalculeEcarts();
}

/**
 * Modification mise EN ATTENTE (Bandeau, Circulations — docs/01 §5.6) :
 * rien n'est encore en base, donc contrairement à `bump()`, la fraîcheur des
 * écrans (`referenceMajMs`) ne doit PAS avancer avant la vraie publication.
 */
/** Modification en attente (brouillon) : n'a encore touché aucun écran. */
function bumpEnAttente(detail: string): void {
  journal.push(detail);
  recalculeEcarts();
}

function erreurVersToast(erreur: unknown): void {
  // Un refus d'aperçu n'est pas une panne : le dire autrement évite d'envoyer
  // l'agent chercher un problème de réseau ou de droits qui n'existe pas.
  if (erreur instanceof RefusApercu) {
    toast('⚠ Aperçu « voir comme » : lecture seule. Quittez l’aperçu pour modifier.');
    return;
  }
  toast(`⚠ ${String(erreur instanceof Error ? erreur.message : erreur)}`);
}

// ---------------------------------------------------------------------------
// Chargement
// ---------------------------------------------------------------------------

async function chargeTout(): Promise<void> {
  const demande = dateSel;
  const [g, p, msg, med, mod, j] = await Promise.all([
    provider.getGrilles(),
    provider.getParams(),
    provider.getMessages('le-fayet'),
    provider.listMedias(), // TOUS les médias : un média désactivé doit rester gérable
    provider.getModelesMessages().catch(() => [] as ModeleMessage[]),
    provider.getJour(demande, { creerSiAbsent: true, avecCommanditaire: true }),
  ]);
  grilles = g;
  paramsBase = p;
  rafraichitParamsEffectifs();
  messagesBase = msg;
  rafraichitMessagesEffectifs();
  medias = med;
  modeles = mod;
  // Garde de course : ne pas écraser l'affichage si l'agent a changé de date
  // pendant le chargement (l'en-tête et le tableau seraient désynchronisées).
  if (demande === dateSel) {
    joursPublies.set(demande, copieJour(j)); // état EN BASE, avant brouillon
    jour = j;
    rafraichitJourEffectif(); // réapplique les circulations/terminus en attente pour cette date
    await chargeAffluence(demande);
  }

  // Une publication faite depuis un AUTRE poste remet la référence à zéro :
  // ce qu'il a publié n'est plus « en attente » pour nous non plus.
  const derniere = await provider.dernierePublication().catch(() => null);
  if (derniere !== null && derniere !== dernierePublicationVue) {
    dernierePublicationVue = derniere;
    referenceFixee = false; // une publication distante redéfinit le point zéro
  }
}

async function rechargeJour(): Promise<void> {
  const demande = dateSel;
  const j = await provider.getJour(demande, { creerSiAbsent: true, avecCommanditaire: true });
  if (demande !== dateSel) return; // une navigation plus récente a pris le relais
  jour = j;
  rafraichitJourEffectif();
  await chargeAffluence(demande);
  rendreCirculations();
}

/**
 * AFFLUENCE de la date affichée. Un échec ne bloque RIEN : les circulations
 * restent pilotables, seuls les sélecteurs retombent sur « Places ». Cette
 * lecture est un CONFORT — elle dit ce que le guichet a déjà déclaré — et la
 * perdre ne doit pas emporter l'onglet un matin de service.
 */
async function chargeAffluence(date: string): Promise<void> {
  // `avecSignature` : la supervision est authentifiée et affiche « qui et
  // quand ». Un écran de gare, anonyme, ne peut pas lire ces colonnes.
  const liste = await provider
    .getAffluence(date, { avecSignature: true })
    .catch(() => [] as Affluence[]);
  if (date === dateSel) affluenceJour = liste;
}

/** Niveau déclaré pour ce train, `null` = places disponibles. */
function affluenceDe(numero: number): NiveauAffluence | null {
  return affluenceJour.find((a) => a.numero === numero)?.niveau ?? null;
}

/**
 * L'état de saisie de la date AFFICHÉE. Une seule fonction pour le rendu
 * (qui éteint les boutons) et pour l'écriture (qui refuse) : deux calculs
 * séparés auraient fini par diverger, et c'est l'écriture qui décide.
 */
/**
 * L'agent peut-il modifier les circulations de l'onglet ? `circulations` et
 * lui seul — `circulations.special` n'ouvre QUE la création d'un train
 * spécial, et la séparation entre les deux est la décision de docs/01 §5.5.
 */
function peutModifierCirculations(): boolean {
  return aLeDroit(roles, 'circulations');
}

/**
 * Mesure d'un texte dans la police du BADGE de l'écran de gare, en em.
 *
 * Le canevas est un oracle fidèle : comparé au texte réellement rendu dans le
 * badge, l'écart est ≤ 0,05 % sur neuf chaînes, `font-variant-numeric:
 * tabular-nums` compris (12/09/2026). Et la mesure en em est INVARIANTE —
 * « WWWWII » vaut 4,924 em à 1280×720 comme à 1920×1080 — donc valider à une
 * taille vaut pour toutes.
 *
 * `null` quand la police n'est pas chargée : un repli n'est pas une
 * approximation, il est FAUX dans le sens qui laisse passer (Arial rend
 * « WWWWII » plus étroit que Lato). L'appelant refuse alors le LIBELLÉ, jamais
 * la création du train.
 */
let canevasBadge: CanvasRenderingContext2D | null = null;
function largeurEnEm(texte: string): number | null {
  if (!document.fonts.check(POLICE_BADGE_CHARGEMENT)) return null;
  if (!canevasBadge) {
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) return null;
    canevasBadge = ctx;
  }
  canevasBadge.font = POLICE_BADGE;
  // La police de référence est déclarée à 100 px : diviser rend des em.
  return canevasBadge.measureText(texte).width / 100;
}

/**
 * Les libellés COURTS déjà portés ce jour-là — grille comprise, et y compris
 * ce qui ne circule pas encore (facultatifs non activés, courses à vide).
 *
 * `jour.circulations` et NON `trainsDuJour()` : ce dernier écarte justement
 * ces trains-là, et un libellé jugé unique contre lui entrerait en collision
 * le jour où l'exploitant active le facultatif.
 */
function libellesDuJour(saufNumero?: number): string[] {
  const tous = trainsPourLibelle();
  return tous.filter((c) => c.numero !== saufNumero).map((c) => libelleTrainCourt(c, tous));
}

/**
 * Les trains du jour dans la forme qu'attendent `libelleTrain()` et
 * `libelleTrainCourt()`. UN SEUL endroit qui sait de quoi ils ont besoin :
 * ces champs se sont ajoutés deux fois en deux jours (`nature` le 11/09,
 * `libelle` le 12), et chaque site d'appel oublié donnait un libellé faux à
 * un seul endroit de l'écran — le genre de défaut qu'on ne voit pas.
 *
 * `jour.circulations` et non `trainsDuJour()` : la journée ENTIÈRE, y
 * compris les facultatifs non activés et les courses à vide. Un rang calculé
 * sur une liste partielle changerait le jour où l'exploitant active un
 * facultatif.
 */
function trainsPourLibelle(): {
  numero: number;
  nature: NatureCirculation;
  libelle: string | null;
}[] {
  return (jour?.circulations ?? []).map((c) => ({
    numero: c.numero,
    nature: c.nature,
    libelle: c.libelle,
  }));
}

function saisieAffluenceCourante(): SaisieAffluence {
  return saisieAffluence({
    date: dateSel,
    aujourdhui: dateISO(0),
    enregistre: jour?.enregistre !== false,
    peutOuvrirLaJournee:
      aLeDroit(roles, 'circulations') || aLeDroit(roles, 'journee.reinitialiser'),
    guichetPeutOuvrir: aLeDroit(roles, 'circulations.perturbation'),
  });
}

const LIBELLE_AFFLUENCE: Record<NiveauAffluence, string> = {
  limite: 'dernières places',
  complet: 'complet',
};

/**
 * Déclare le remplissage d'un train. ÉCRITURE IMMÉDIATE, hors brouillon et
 * hors « Publier ».
 *
 * EXCEPTION ASSUMÉE, à ne pas « corriger » : tout le reste de l'onglet
 * Circulations passe par le brouillon. Ici non, pour la même raison que
 * `confirmerDepartSup` — on constate au guichet qu'on ne vend plus, avec des
 * voyageurs déjà sur le quai, et un clic de publication supplémentaire
 * laisserait l'écran annoncer des places libres pendant ce temps. La caisse,
 * de surcroît, n'a aucune raison de publier les circulations de quelqu'un
 * d'autre pour signaler que son train est plein.
 *
 * En contrepartie l'échec est dit FRANCHEMENT : message persistant, et rien
 * ne bouge à l'écran de saisie. Aucun rendu optimiste — on n'affiche que ce
 * qui est réellement en base.
 */
async function changeAffluence(numero: number, niveau: NiveauAffluence | null): Promise<void> {
  const date = dateSel;
  // Journée passée, ou pas encore ouverte : refus AVANT l'appel. `disabled`
  // se retire dans l'inspecteur, et la caisse recevrait sinon un « permission
  // denied » brut de PostgREST là où la phrase du bandeau dit quoi faire.
  const etatSaisie = saisieAffluenceCourante();
  if (!etatSaisie.saisie) {
    toast(etatSaisie.bandeau ?? 'Remplissage non modifiable pour cette date');
    return;
  }
  if (affluenceDe(numero) === niveau) return; // rien à écrire
  const libelle = libelleTrain(
    {
      numero,
      nature: circulationDe(numero)?.nature ?? 'grille',
      libelle: circulationDe(numero)?.libelle ?? null,
    },
    trainsPourLibelle(),
  );
  try {
    await provider.setAffluence(date, numero, niveau);
    if (date !== dateSel) return; // l'agent a changé de date entre-temps
    await chargeAffluence(date);
    afficheEchecPublication([]); // un succès efface l'échec précédent
    // Le journal d'exploitation trace l'écriture côté base ; ici on ne
    // touche PAS au compteur de « Publier » : rien n'est en attente.
    rendreCirculations();
    rendreAffluence();
    toast(
      niveau === null
        ? `${libelle} rouvert à la vente — les écrans sont à jour`
        : `${libelle} signalé ${LIBELLE_AFFLUENCE[niveau]} — visible sur les écrans`,
    );
  } catch (erreur) {
    // Message PERSISTANT : un toast fugace a déjà coûté trois fois à ce
    // projet une écriture qu'on croyait passée. L'affichage de saisie garde
    // sa valeur précédente, puisqu'on ne l'a jamais avancée.
    afficheEchecPublication(
      [
        `${libelle} : ${
          erreur instanceof Error ? erreur.message : String(erreur)
        } — le remplissage précédent reste affiché en gare.`,
      ],
      'Remplissage non enregistré',
    );
    rendreCirculations();
    rendreAffluence();
  }
}

/** Libellés de la colonne Accès — courts : la cellule fait 124 px. */
const LIBELLE_ACCES: Record<AccesCourse, string> = {
  public: 'Public',
  prive: 'Privé',
  mixte: 'Mixte',
};

/** Accès effectif d'une circulation, brouillon compris. */
function accesDe(c: Circulation): AccesCourse {
  return accesValide(c.acces);
}

/** L'agent connecté peut-il privatiser une course ? */
function peutChangerAcces(): boolean {
  return aLeDroit(roles, 'circulations.acces');
}

/**
 * ACCÈS d'une course — écriture IMMÉDIATE, hors brouillon et hors « Publier ».
 *
 * TROISIÈME EXCEPTION ASSUMÉE à la règle du brouillon, après `depart_reel` et
 * l'affluence, et la raison n'est PAS l'urgence — c'est la seule des trois qui
 * ne l'invoque pas. Elle est structurelle : `admin` possède le droit de
 * privatiser mais AUCUNE politique RLS ne lui ouvre une circulation de
 * grille, donc la publication du brouillon — un upsert de la ligne entière —
 * échouerait pour lui et pour lui seul. Mettre l'accès au brouillon donnerait
 * une commande qui marche pour la supervision et refuse pour l'admin, sans
 * que rien ne le dise avant le clic sur « Publier ».
 *
 * Les deux rôles passent donc par la MÊME porte, `definir_acces`, qui n'écrit
 * que `acces` et `commanditaire`. En contrepartie, comme pour les deux autres
 * exceptions, l'échec est dit FRANCHEMENT — message persistant — et le
 * sélecteur reprend sa valeur précédente puisqu'on ne l'a jamais avancée.
 */
async function changeAcces(numero: number, valeur: string): Promise<void> {
  const date = dateSel;
  const c = circulationDe(numero);
  if (!c) return;
  const acces = ACCES_COURSE.find((a) => a === valeur);
  if (!acces || acces === accesDe(c)) return;
  if (!peutChangerAcces()) {
    toast('Vos rôles ne permettent pas de changer l’accès d’une course');
    rendreCirculations();
    return;
  }
  // `definir_acces` écrit DEUX colonnes : on ne l'appelle donc qu'en sachant
  // ce qu'on écrit dans la seconde. Voir `commanditairePourAcces()` — un
  // `?? null` ici effaçait le commanditaire quand la colonne n'avait pas été
  // lue, sans que rien ni personne ne le signale.
  const commanditaire = commanditairePourAcces(c);
  if (!commanditaire.ok) {
    toast(commanditaire.refus);
    rendreCirculations();
    return;
  }
  const libelle = libelleTrain(
    { numero, nature: c.nature, libelle: c.libelle },
    trainsPourLibelle(),
  );
  try {
    await provider.setAccesCourse(date, numero, acces, commanditaire.valeur);
    if (date !== dateSel) return; // l'agent a changé de date entre-temps
    await rechargeJour();
    afficheEchecPublication([]);
    rendreCirculations();
    rendreAffluence(); // une course privatisée quitte l'onglet Places
    toast(
      acces === 'prive'
        ? `${libelle} privatisé — la mention « Privé » est en gare, et il quitte l’onglet Places`
        : `${libelle} → ${LIBELLE_ACCES[acces].toLocaleLowerCase('fr')} — les écrans sont à jour`,
    );
  } catch (erreur) {
    afficheEchecPublication(
      [
        `${libelle} : ${
          erreur instanceof Error ? erreur.message : String(erreur)
        } — l’accès précédent reste celui qui s’affiche en gare.`,
      ],
      'Accès non enregistré',
    );
    rendreCirculations();
  }
}

function rendreTout(): void {
  rendreEnTete();
  void ongletHoraires?.rendre().catch(() => {}); // liste des grilles (toutes, actives ou non)
  rendreCirculations();
  rendreCasesGares(); // noms de gares : les grilles sont chargées à ce stade
  rendreGaresDeclaration();
  rendreSelecteurModeles();
  rendreBibliotheque();
  rendreMessages();
  rendreAffluence();
  rendreMedias();
  rendreParametres();
  void rechargeJournal();
  // La liste des écrans (veille par poste) fait partie de l'état publiable :
  // on ne juge l'écart qu'une fois qu'elle est lue.
  void rendreEcrans().then(() => {
    if (referenceFixee) recalculeEcarts();
    else fixeReference();
  });
  // APRÈS tous les rendus : le verrou se pose sur le DOM qui vient d'être
  // réécrit, sinon il s'appliquerait à celui d'avant.
  verrouilleApercu();
}

// ---------------------------------------------------------------------------
// En-tête, onglets, connexion
// ---------------------------------------------------------------------------

function rendreEnTete(): void {
  const grille = serviceActif(grilles, dateISO(0));
  $('pill-service').textContent = grille ? grille.libelle : 'Hors saison';
}

/**
 * Pastille « PRODUCTION / BASE DE TEST / DÉMONSTRATION ». Posée une fois au
 * chargement : la source de données ne change pas en cours de session.
 */
function rendreBaseServie(): void {
  const base = baseServie(window.TMB_CONFIG?.supabaseUrl);
  const pastille = $('pill-base');
  pastille.textContent = base.libelle;
  pastille.title = base.detail;
  pastille.className = `pill base ${base.classe}`;
  pastille.style.display = '';

  // HEURE SIMULÉE : elle change ce que le poste croit être « maintenant », et
  // donc ce qu'il écrit (une heure de départ constatée, par exemple). Ça doit
  // se voir en permanence, pas seulement dans l'URL.
  const simule = $('pill-simule');
  if (!heurePoste.simulee) {
    simule.style.display = 'none';
    return;
  }
  simule.style.display = '';
  simule.title =
    'Heure simulée par ?simule= : les commandes qui dépendent de l’heure se comportent comme à cette heure-là. Les écritures, elles, partent dans la VRAIE base.';
  const tic = (): void => {
    const s = heurePoste.maintenantS();
    simule.textContent = `⏱ ${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(
      Math.floor((s % 3600) / 60),
    ).padStart(2, '0')} simulée`;
  };
  tic();
  window.setInterval(tic, 1000);
}

/** Version du code en ligne, figée au build (vite.config.ts, deploy.yml). */
const VERSION = lireVersionApp(__VERSION_APP__);

/**
 * Version : le libellé court dans le sous-titre de l'en-tête (pour TOUS les
 * rôles, et avant même la connexion), et l'onglet Version en entier. Posée une
 * fois : le code qui tourne ne change pas en cours de session.
 *
 * Dans le `<small>` et non en pastille : l'en-tête se replie déjà à trois
 * badges de rôle (canevas 1g), une pastille de plus le ferait descendre d'un
 * rang de plus. Le libellé devient un lien vers l'onglet dans
 * `appliqueRoles()`, pour les seuls rôles qui voient cet onglet.
 */
function rendreVersion(): void {
  const entete = $('version-entete');
  entete.textContent = libelleVersion(VERSION);
  const ouvrir = (): void => {
    if (!entete.classList.contains('cliquable')) return;
    document.querySelector<HTMLButtonElement>('nav.tabs button[data-t="version"]')?.click();
  };
  entete.addEventListener('click', ouvrir);
  entete.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    ouvrir();
  });
  $('version-detail').innerHTML = detailVersionHtml(
    VERSION,
    baseServie(window.TMB_CONFIG?.supabaseUrl),
  );
  $('version-nouveautes').innerHTML = nouveautesHtml(nouveautes);
}

/**
 * Onglet Simulation : de VRAIS liens, dont le href est recalculé à chaque
 * changement de champ (clic-molette et « copier l'adresse » fonctionnent).
 * Tout le calcul est dans `liensSimulation()` (pur, testé).
 */
const TITRE_GROUPE_SIMULATION = {
  ecran: 'Écrans de gare',
  grille: 'Grilles de gare',
  'embed-gare': 'Embed, par gare',
  'embed-general': 'Embeds généraux',
} as const;

function heureHMS(secondes: number): string {
  const h = Math.floor(secondes / 3600);
  const m = Math.floor((secondes % 3600) / 60);
  return [h, m, secondes % 60].map((n) => String(n).padStart(2, '0')).join(':');
}

function rendreSimulation(): void {
  const jourEl = $('sim-jour') as HTMLInputElement;
  const heureEl = $('sim-heure') as HTMLInputElement;
  const sansJourEl = $('sim-sans-jour') as HTMLInputElement;
  const sansHeureEl = $('sim-sans-heure') as HTMLInputElement;
  const conteneur = $('sim-liens');
  const maintenant = (): void => {
    // Jour d'exploitation en Europe/Paris (pas toISOString, en UTC) ; heure du
    // poste, qui suit ?simule= quand la Supervision elle-même est simulée.
    jourEl.value = dateISO(0);
    heureEl.value = heureHMS(Math.floor(heurePoste.maintenantS()));
  };
  const redessine = (): void => {
    jourEl.disabled = sansJourEl.checked;
    heureEl.disabled = sansHeureEl.checked;
    const liens = liensSimulation(
      {
        jour: jourEl.value,
        heure: heureEl.value,
        sansJour: sansJourEl.checked,
        sansHeure: sansHeureEl.checked,
      },
      !configSupabasePresente(),
    );
    if (liens === null) {
      conteneur.innerHTML =
        '<p class="note" style="padding: 0">Jour ou heure invalide : aucun lien n’est proposé.</p>';
      return;
    }
    const groupes = Object.keys(
      TITRE_GROUPE_SIMULATION,
    ) as (keyof typeof TITRE_GROUPE_SIMULATION)[];
    conteneur.innerHTML = groupes
      .map((groupe) => {
        const items = liens
          .filter((l) => l.groupe === groupe)
          .map((l) => {
            const nom = l.gare
              ? nomDeGare(l.gare)
              : l.vue === 'jour'
                ? 'Grille complète'
                : 'Prochains départs';
            return `<a href="${echapper(l.href)}" target="_blank" rel="noopener">${echapper(nom)}</a>`;
          })
          .join('');
        return `<h3>${TITRE_GROUPE_SIMULATION[groupe]}</h3><div class="sim-liens-groupe">${items}</div>`;
      })
      .join('');
  };
  maintenant();
  $('sim-maintenant').addEventListener('click', () => {
    sansJourEl.checked = false;
    sansHeureEl.checked = false;
    maintenant();
    redessine();
  });
  // Les noms de gares viennent des grilles, chargées APRÈS ce premier dessin :
  // sans ce redessin à l'ouverture, les liens porteraient l'identifiant brut
  // (« col-de-voza ») au premier affichage.
  document
    .querySelector('nav.tabs button[data-t="simulation"]')
    ?.addEventListener('click', redessine);
  [jourEl, heureEl, sansJourEl, sansHeureEl].forEach((el) => {
    el.addEventListener('input', redessine);
    el.addEventListener('change', redessine);
  });
  redessine();
}

/** Le libellé de version n'est un lien que si l'onglet Version est visible. */
function brancheLienVersion(visibles: readonly Onglet[]): void {
  const entete = $('version-entete');
  const cliquable = visibles.includes('version');
  entete.classList.toggle('cliquable', cliquable);
  if (cliquable) {
    entete.setAttribute('role', 'button');
    entete.tabIndex = 0;
    entete.title = 'Voir le détail de la version et les nouveautés';
  } else {
    entete.removeAttribute('role');
    entete.removeAttribute('tabindex');
    entete.removeAttribute('title');
  }
}

/**
 * Applique les rôles CUMULÉS de l'agent : onglets visibles par union des
 * droits, puis cartes et commandes que ses rôles n'ouvrent pas. Masquer vaut
 * mieux que laisser échouer — mais ce n'est qu'un confort : RLS tranche.
 */
function appliqueRoles(): void {
  const visibles = ongletsVisibles(roles, visibiliteOnglets);
  // L'ONGLET COURANT SE LIT DANS LE DOM, et nulle part ailleurs : c'est
  // `initOnglets()` qui pose la classe `on` au clic. Une variable de module en
  // plus serait une SECONDE mémoire du même fait, et deux mémoires finissent
  // par diverger.
  const ouvert = document.querySelector<HTMLElement>('nav.tabs button.on')?.dataset.t as
    Onglet | undefined;
  const cible = ongletAOuvrir(ouvert, visibles);
  document.querySelectorAll<HTMLButtonElement>('nav.tabs button[data-t]').forEach((b) => {
    const nom = b.dataset.t ?? '';
    b.style.display = visibles.includes(nom as Onglet) ? '' : 'none';
    b.classList.toggle('on', nom === cible);
  });
  // UN GROUPE VIDE N'EST PAS RENDU — ni son intitulé, ni son filet. La liste
  // d'onglets étant réglable en exploitation, « Administration » suivi de rien
  // flotterait sinon à droite d'une barre de quatre onglets.
  const groupes = groupesNavigation(visibles);
  brancheLienVersion(visibles);
  montreSi('groupe-exploitation', groupes.exploitation.length > 0);
  montreSi('groupe-administration', groupes.administration.length > 0);
  // …et s'il ne reste QUE l'administration, elle s'ancre à gauche : un filet
  // et un intitulé ne séparent que s'il y a deux choses à séparer.
  document
    .getElementById('tabs')
    ?.classList.toggle('sans-exploitation', groupes.exploitation.length === 0);
  // LA MÊME cible que le bouton, sans quoi la barre annoncerait un onglet et
  // la page en montrerait un autre.
  document.querySelectorAll('.onglet').forEach((o) => {
    o.classList.toggle('on', o.id === `t-${cible}`);
  });

  // Bandeau : la bibliothèque de modèles est proposée à la saisie pour tous,
  // mais son ADMINISTRATION revient au chef d'exploitation.
  montreSi('details-modeles', peut('modeles'));

  // Écrans : déclarer ou oublier un poste relève de l'informatique, tout comme
  // la veille de nuit GLOBALE — la veille propre à un poste, elle, reste à
  // l'exploitation, sur la carte de l'écran.
  montreSi('declaration-ecran', peut('ecrans.declarer'));
  montreSi('veille-globale', peut('parametres.technique'));

  // Paramètres : chaque carte a son droit.
  montreSi('carte-machines', peut('parametres.exploitation'));
  montreSi('carte-a-quai', peut('parametres.exploitation'));

  // Motifs et états du ciel ont DÉMÉNAGÉ au contact de ce qui les consomme —
  // Circulations et Bandeau — mais restent des réglages : la supervision voit
  // désormais ces onglets sans forcément pouvoir éditer les listes.
  montreSi('details-motifs', peut('parametres.exploitation'));
  montreSi('details-ciels', peut('parametres.exploitation'));

  // `carte-users` et `carte-journal` occupent seuls leur onglet : la
  // visibilité de l'onglet porte déjà exactement leur droit (`comptes.lire`,
  // `journal`), un `montreSi` de plus ne ferait que dupliquer la règle.
  // La purge, elle, garde le sien : elle est plus restrictive que l'onglet.
  montreSi('carte-purge', peut('journal.purger'));

  // Ranger la barre de navigation est un réglage d'INFRASTRUCTURE, au même
  // titre que la veille de nuit globale ou la purge du journal.
  montreSi('carte-onglets-roles', peut('parametres.technique'));

  // APERÇU « voir comme » : `comptes.lire`, donc technique ET admin — et non
  // `parametres.technique` comme la carte voisine. L'écart est VOULU : celui
  // qui gère l'annuaire doit pouvoir vérifier ce qu'il vient d'accorder, même
  // s'il ne règle pas la barre de navigation. Pendant un aperçu, la carte
  // suit les rôles SIMULÉS — c'est justement ce qu'on est venu voir ; la
  // sortie, elle, vit dans le bandeau et ne dépend d'aucun droit.
  montreSi('carte-apercu', peut('comptes.lire'));
  if (peut('parametres.technique')) rendOngletsParRole();
}

/**
 * Carte « Onglets visibles par rôle ». Le rendu est PUR
 * (`grilleOngletsHtml`) ; il ne reste ici que la pose dans le DOM.
 */
function rendOngletsParRole(): void {
  const hote = document.getElementById('onglets-roles');
  if (!hote) return;
  hote.innerHTML = grilleOngletsHtml(visibiliteOnglets);
  const etat = document.getElementById('onglets-roles-etat');
  if (etat) etat.textContent = etatVisibiliteOnglets(visibiliteOnglets);
}

/**
 * Un clic = un geste = une ligne de journal. On n'envoie donc PAS un ensemble
 * recalculé : la case cochée dit exactement l'onglet accordé ou masqué.
 *
 * En cas de refus (la base garde le dernier mot — anti-enfermement), la case
 * est remise dans son état précédent et la cause est DITE. Un échec silencieux
 * laisserait croire que le réglage a pris.
 */
let ongletsParRoleBranches = false;
function brancheOngletsParRole(): void {
  const hote = document.getElementById('onglets-roles');
  // Une session peut être rouverte sans recharger la page : sans ce garde,
  // chaque clic partirait deux fois — donc deux lignes de journal.
  if (!hote || ongletsParRoleBranches) return;
  ongletsParRoleBranches = true;
  hote.addEventListener('change', (e) => {
    const boite = e.target as HTMLInputElement;
    if (boite?.type !== 'checkbox') return;
    const role = boite.dataset.role as Role | undefined;
    const onglet = boite.dataset.onglet as Onglet | undefined;
    if (!role || !onglet) return;
    const visible = boite.checked;
    boite.disabled = true;
    void provider
      .setOngletRole(role, onglet, visible)
      .then(async () => {
        visibiliteOnglets = await provider.getOngletsParRole().catch(() => visibiliteOnglets);
        rendOngletsParRole();
        // La barre de l'agent connecté peut changer sous ses yeux : c'est
        // voulu, il vient de la régler et doit en voir l'effet.
        appliqueRoles();
      })
      .catch((erreur: unknown) => {
        boite.checked = !visible;
        boite.disabled = false;
        const etat = document.getElementById('onglets-roles-etat');
        if (etat) {
          etat.textContent = `Réglage refusé — ${
            erreur instanceof Error ? erreur.message : 'cause inconnue'
          }`;
        }
      });
  });
}

/** Affiche ou masque un bloc, sans lever si la page ne le contient pas. */
function montreSi(id: string, visible: boolean): void {
  const el = document.getElementById(id);
  if (el) el.style.display = visible ? '' : 'none';
}

// ---------------------------------------------------------------------------
// Aperçu « voir comme » (docs/01 §5.7)
// ---------------------------------------------------------------------------

/**
 * Entre dans l'aperçu d'un JEU DE RÔLES — jamais d'une personne (§2). Les
 * rôles se cumulent exactement comme en vrai : ce sont les mêmes fonctions
 * (`ongletsVisibles`, `aLeDroit`) qui décident, et c'est le seul moyen que
 * l'aperçu ne soit pas une seconde règle à tenir d'accord avec la première.
 *
 * AUCUN RECHARGEMENT, ni ici ni à la sortie : le brouillon vit dans des `Map`
 * en mémoire (§5). On recharge les DONNÉES, pas la page.
 */
function entreApercu(simules: readonly Role[]): void {
  if (!peut('comptes.lire')) return; // le droit d'entrée, § 1
  if (rolesSimules === null) rolesReels = roles;
  rolesSimules = [...simules];
  roles = [...simules];
  try {
    sessionStorage.setItem(CLE_APERCU, JSON.stringify(rolesSimules));
  } catch {
    // Stockage refusé (navigation privée saturée) : l'aperçu fonctionne quand
    // même, il ne survivra simplement pas à un changement d'onglet du
    // navigateur. Un aperçu qui refuserait de s'ouvrir pour cette raison
    // serait pire.
  }
  rechargePourApercu();
}

/** Quitte l'aperçu et rend à l'agent ses vrais rôles — et son brouillon. */
function sortApercu(): void {
  if (rolesSimules === null) return;
  rolesSimules = null;
  roles = rolesReels;
  try {
    sessionStorage.removeItem(CLE_APERCU);
  } catch {
    // idem : ne jamais retenir l'agent dans l'aperçu à cause du stockage.
  }
  rechargePourApercu();
}

/**
 * Relit les données et redessine. Entrée comme sortie passent par ici : le
 * brouillon étant suspendu dans un sens et rétabli dans l'autre, l'état
 * affiché doit repartir de la base dans les deux cas — sinon la surimpression
 * déjà posée resterait collée à l'entrée.
 */
function rechargePourApercu(): void {
  appliqueRoles();
  rendreBandeauApercu();
  void chargeTout()
    .then(rendreTout)
    .catch((erreur: unknown) => {
      erreurVersToast(erreur);
      rendreTout();
    });
}

/**
 * BANDEAU PERMANENT (§4), et non une pastille discrète : on ne doit jamais
 * pouvoir conclure « la caisse ne voit pas ça » en ayant oublié qu'on est en
 * aperçu. Il porte sa propre sortie, visible depuis n'importe quel onglet
 * puisqu'il vit au-dessus d'eux.
 */
function rendreBandeauApercu(): void {
  const bandeau = document.getElementById('bandeau-apercu');
  if (!bandeau) return;
  bandeau.style.display = enApercu() ? '' : 'none';
  document.body.classList.toggle('en-apercu', enApercu());
  if (!enApercu()) return;
  const quoi = $('apercu-roles');
  quoi.textContent = libelleApercu(rolesSimules ?? [], LIBELLE_ROLE);
  // LE COMPTE DU BROUILLON, ici et pas ailleurs : pendant l'aperçu la barre
  // « Publier » annonce « Tout est publié », puisqu'elle compare ce qui est
  // AFFICHÉ (voir `nbEnAttente`). Sans cette phrase, l'agent lirait que son
  // travail est parti — et la seule façon de s'en assurer serait de quitter
  // l'aperçu.
  // PAS DE NOMBRE ICI, et c'est une décision. La barre « Publier » compte des
  // ÉCARTS (un message ajouté en produit plusieurs : ajout, activation…), le
  // brouillon compte des SAISIES. Afficher « 1 » sous une barre qui montrait
  // « 4 » à l'instant d'avant créerait une seconde façon d'induire en erreur
  // pour en corriger une première. La phrase dit le FAIT, qui suffit.
  $('apercu-attente').textContent =
    nbEnAttente() === 0
      ? 'Aucune modification en attente.'
      : 'Vos modifications en attente sont CONSERVÉES et réapparaîtront à la sortie ; elles sont masquées pendant l’aperçu, et la barre « Publier » annonce donc « Tout est publié » — elle décrit ce qui est à l’écran, pas votre brouillon.';
}

/**
 * VERROU D'INTERFACE. Il vient APRÈS le refus du fournisseur, et cet ordre est
 * la moitié de la règle : `disabled` se retire dans l'inspecteur, l'écriture
 * n'en partira pas pour autant (`providerApercu`). Ce verrou-ci ne sert qu'à
 * rendre l'aperçu honnête à l'œil — une commande qui a l'air active et qui
 * refuse ferait chercher une panne.
 *
 * Le balayage est volontairement LARGE : tout ce qui se saisit dans le contenu
 * s'éteint, sauf ce qui porte `data-apercu="lecture"` (barres de date, filtres
 * du journal, et la sortie elle-même). Le sens du défaut compte : un contrôle
 * de lecture oublié gêne la navigation, un contrôle d'écriture oublié ferait
 * croire qu'on peut écrire.
 */
function verrouilleApercu(): void {
  const actif = enApercu();
  const zones = ['contenu', 'barre-publier'];
  for (const id of zones) {
    const zone = document.getElementById(id);
    if (!zone) continue;
    zone
      .querySelectorAll<HTMLInputElement>('input, select, textarea, button')
      .forEach((commande) => {
        if (commande.dataset.apercu === 'lecture') return;
        if (!actif) {
          // Ne rendre la main qu'à ce que l'aperçu a éteint : les commandes
          // qu'un DROIT ou une date passée verrouillent déjà doivent le
          // rester. C'est le rendu qui les repose, pas nous.
          if (commande.dataset.apercuEteint === '1') {
            commande.disabled = false;
            delete commande.dataset.apercuEteint;
          }
          return;
        }
        if (commande.disabled) return; // déjà verrouillé pour une autre raison
        commande.disabled = true;
        commande.dataset.apercuEteint = '1';
        commande.title = 'Aperçu « voir comme » : lecture seule.';
      });
  }
}

/**
 * Une FICHE de l'annuaire, refaite le 21/12/2026 : l'ancienne ligne alignait
 * badges, cinq cases, interrupteur et trois boutons sur une seule rangée — les
 * adresses tronquées chevauchaient les badges, « Responsable d'exploitation »
 * débordait sur deux lignes, et au téléphone rien ne tenait.
 *
 * Deux temps, comme on lit un annuaire : la ligne repliée dit QUI et QUOI
 * (nom, adresse, rôles, compte désactivé) ; on l'ouvre pour AGIR (rôles à
 * cocher, activation, aperçu, mot de passe, suppression). Les badges et les
 * cases ne se répètent plus : repliée on lit, ouverte on modifie. Et une
 * pression maladroite au doigt ne retire plus un rôle en faisant défiler.
 *
 * Tout ce que l'agent connecté n'a pas le droit de faire est désactivé ET
 * expliqué — un bouton qui échoue sans dire pourquoi envoie l'agent chercher
 * une panne qui n'existe pas.
 */
function ligneUtilisateur(u: User, ouverte = false): string {
  const moi = profilConnecte?.user_id ?? '';
  const cases = ROLES.map((r) => {
    const motif = motifCaseVerrouillee(roles, moi, u, r, utilisateurs);
    const coche = u.roles.includes(r) ? 'checked' : '';
    const bloque = motif ? 'disabled' : '';
    const titre = motif ?? DESCRIPTION_ROLE[r];
    return `<label class="case-role r-${r}${motif ? ' verrouillee' : ''}" title="${echapper(titre)}">
        <input type="checkbox" data-role="${r}" ${coche} ${bloque} /><span>${echapper(LIBELLE_ROLE[r])}</span>
      </label>`;
  }).join('');

  const motifCompte = motifCompteVerrouille(roles, moi, u, utilisateurs);
  const verrou = motifCompte ? 'disabled' : '';
  const titreCompte = motifCompte ? ` title="${echapper(motifCompte)}"` : '';
  const estMoi = u.user_id === moi;
  const motifMoi = estMoi
    ? '<p class="fiche-motif">C’est votre compte : vos propres rôles se modifient depuis un autre compte habilité.</p>'
    : '';
  const classes = ['user-row', u.actif ? '' : 'inactif', estMoi ? 'moi' : ''].filter(Boolean);
  return `
    <details class="${classes.join(' ')}" data-user="${echapper(u.user_id)}" data-cherche="${echapper(
      `${u.nom} ${u.email} ${u.roles.map((r) => LIBELLE_ROLE[r]).join(' ')}${u.actif ? '' : ' désactivé'}`.toLowerCase(),
    )}"${ouverte ? ' open' : ''}>
      <summary>
        <span class="user-monogramme" aria-hidden="true">${echapper(
          // « (démo) », « (intérim) » : une parenthèse n'est pas un prénom.
          initiales({ nom: u.nom.replace(/\([^)]*\)/g, ' '), email: u.email }),
        )}</span>
        <span class="user-identite">
          <b>${echapper(u.nom)}${estMoi ? ' <small>(vous)</small>' : ''}</b>
          <span class="user-email" title="${echapper(u.email)}">${echapper(u.email)}</span>
        </span>
        <span class="user-badges">${badgesRoles(u.roles, false)}${
          u.actif ? '' : '<span class="user-etat">désactivé</span>'
        }</span>
        <span class="user-chevron" aria-hidden="true"></span>
      </summary>
      <div class="fiche-corps">
        <fieldset class="fiche-roles">
          <legend>Rôles</legend>
          <div class="user-roles">${cases}</div>
          ${motifMoi}
        </fieldset>
        <div class="fiche-actions">
          <label class="switch"${titreCompte}><input type="checkbox" ${u.actif ? 'checked' : ''} data-champ="actif" ${verrou} />Compte actif</label>
          <span class="fiche-boutons">
            <button class="leger" data-champ="voir-comme" data-apercu="lecture" title="Prévisualiser l’interface avec les rôles de ce compte, en lecture seule">Voir comme</button>
            <button class="leger" data-champ="reset" title="Envoyer à ${echapper(u.email)} un lien pour choisir un nouveau mot de passe">Réinitialiser le mot de passe</button>
            <button class="leger danger" data-champ="supprimer" ${verrou}${titreCompte}>Supprimer</button>
          </span>
        </div>
      </div>
    </details>`;
}

/**
 * Filtre de l'annuaire : nom, adresse, rôle ou « désactivé ». Il ne fait que
 * MASQUER des fiches déjà rendues — il se réapplique donc après chaque rendu,
 * sans quoi une attribution de rôle ferait réapparaître toute la liste.
 */
function filtreUtilisateurs(): void {
  const champ = document.getElementById('user-filtre') as HTMLInputElement | null;
  const conteneur = document.getElementById('users');
  if (!conteneur) return;
  const mots = (champ?.value ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  let visibles = 0;
  conteneur.querySelectorAll<HTMLElement>('.user-row').forEach((fiche) => {
    const texte = fiche.dataset.cherche ?? '';
    const garde = mots.every((m) => texte.includes(m));
    fiche.hidden = !garde;
    if (garde) visibles++;
  });
  const total = utilisateurs.length;
  const inactifs = utilisateurs.filter((u) => !u.actif).length;
  const compte = document.getElementById('users-compte');
  if (compte) {
    compte.textContent =
      mots.length > 0
        ? `${visibles} sur ${total}`
        : `${total} compte${total > 1 ? 's' : ''}${inactifs ? ` · ${inactifs} désactivé${inactifs > 1 ? 's' : ''}` : ''}`;
  }
  const vide = document.getElementById('users-vide');
  if (vide) vide.hidden = !(mots.length > 0 && visibles === 0);
}

/**
 * Cases à cocher du formulaire d'invitation : uniquement les rôles que l'agent
 * connecté peut attribuer. Un administrateur ne peut donc pas inviter un
 * compte technique, et réciproquement.
 */
function rendreCasesInvitation(): void {
  const bloc = document.getElementById('user-nouveau-roles');
  if (!bloc) return;
  const attribuables = rolesAttribuables(roles);
  bloc.innerHTML =
    attribuables.length === 0
      ? '<span class="sous">Vos rôles ne vous permettent d’attribuer aucun rôle.</span>'
      : attribuables
          .map(
            (r) =>
              `<label class="case-role r-${r}" title="${echapper(DESCRIPTION_ROLE[r])}">
                 <input type="checkbox" data-role="${r}" /><span>${echapper(LIBELLE_ROLE[r])}</span>
               </label>`,
          )
          .join('');
  ($('btn-user-inviter') as HTMLButtonElement).disabled = attribuables.length === 0;
}

/**
 * Badges de rôle d'un compte. Un compte sans aucun rôle le dit, plutôt que de
 * n'afficher rien du tout.
 *
 * `capitales` : l'en-tête garde ses badges en capitales ; l'annuaire les écrit
 * en bas de casse, comme le veut la charte (refonte du 10/11/2026).
 */
function badgesRoles(liste: readonly Role[], capitales = true): string {
  if (liste.length === 0)
    return `<span class="role-tag role-aucun">${capitales ? 'SANS RÔLE' : 'sans rôle'}</span>`;
  return liste
    .map((r) => {
      const libelle = capitales ? LIBELLE_ROLE[r].toUpperCase() : LIBELLE_ROLE[r];
      return `<span class="role-tag role-${r}" title="${echapper(DESCRIPTION_ROLE[r])}">${echapper(libelle)}</span>`;
    })
    .join('');
}

/**
 * Onglet « Bulletin journalier » : son module (et, derrière lui, l'écriture
 * Word et le lecteur Excel) n'est chargé qu'au premier clic. Le reste de la
 * supervision n'en porte pas un octet.
 */
let ongletBulletin: Promise<import('./onglet-bulletin').OngletBulletin> | null = null;

/** `?bulletin=AAAA-MM-JJ` : le lien du courriel « bulletin prêt à signer ». */
const dateBulletinLien = dateBulletinDuLien(parametresUrl);

/**
 * Bandeau « Ouvrir dans l'appli » : lien du courriel ouvert dans le navigateur
 * d'un téléphone Android (voir `lienAppliAndroid`). Visible dès l'écran de
 * connexion : c'est là qu'on arrive quand le navigateur n'a pas de session.
 */
(function bandeauAppliAndroid(): void {
  const lien = lienAppliAndroid(new URL(window.location.href), navigator.userAgent);
  const bandeau = document.getElementById('bandeau-appli');
  if (!lien || !bandeau) return;
  bandeau.querySelector<HTMLAnchorElement>('a')!.href = lien;
  bandeau.querySelector('button')!.addEventListener('click', () => (bandeau.hidden = true));
  bandeau.hidden = false;
})();

/** Ouvre l'onglet Bulletin sur la date du lien, si l'agent le voit. */
function ouvreBulletinDuLien(): void {
  if (!dateBulletinLien) return;
  const bouton = document.querySelector<HTMLButtonElement>('nav.tabs button[data-t="bulletin"]');
  if (bouton && bouton.style.display !== 'none') bouton.click();
}

/**
 * Onglet Bulletin affiché : il suit ce que les autres postes écrivent. Resté
 * sur l'ancienne feuille, un responsable signait des machines changées
 * entre-temps (constaté le 28/12/2026).
 */
function actualiseBulletin(): void {
  if (sessionVerrouillee || !ongletBulletin) return;
  if (!$('t-bulletin').classList.contains('on')) return;
  void ongletBulletin.then((o) => o.actualise()).catch(() => {});
}

async function ouvreBulletin(): Promise<void> {
  ongletBulletin ??= import('./onglet-bulletin').then(({ initOngletBulletin }) =>
    initOngletBulletin({
      provider,
      racine: $('bulletin-racine'),
      toast,
      erreurVersToast,
      roles: () => roles,
      profil: () => profilConnecte,
      dateDecalee: dateISO,
      dateInitiale: dateBulletinLien,
      logo: __LOGO_ROND__,
      // MACHINES DU JOUR : le contrôle de la rubrique C est servi par la
      // supervision — même brouillon, même barre « Publier ».
      machines: {
        vue: (base) => {
          // La date du bulletin n'est pas forcément celle de Circulations :
          // sa journée EN BASE sert de référence aux écarts de la barre.
          if (base.date !== dateSel) joursPublies.set(base.date, copieJour(base));
          return vueMachines(base);
        },
        geste: (base, g) => gesteMachines(base, g),
        // C et D du bulletin suivent le choix dès qu'il est fait : la même
        // journée effective (base + brouillon) que le contrôle.
        jour: (base) => jourEffectifDe(base),
      },
    }),
  );
  try {
    await (await ongletBulletin).ouvrir();
  } catch (erreur) {
    ongletBulletin = null;
    erreurVersToast(erreur);
  }
}

/**
 * Amène l'onglet choisi au milieu de la barre quand elle défile (tablette,
 * téléphone) : sans cela, on lisait « Journal » dans la page avec
 * « Circulations » seul visible dans la barre. `scrollLeft` et non
 * `scrollIntoView`, qui ferait aussi bouger la page.
 */
function centreOngletActif(): void {
  const barre = $('tabs');
  const actif = barre.querySelector<HTMLElement>('button[data-t].on');
  if (!actif || barre.scrollWidth <= barre.clientWidth) return;
  const b = barre.getBoundingClientRect();
  const o = actif.getBoundingClientRect();
  barre.scrollLeft += o.left + o.width / 2 - (b.left + b.width / 2);
}

function initOnglets(): void {
  // `[data-t]` : le bouton rond du thème vit AUSSI dans la barre, et n'est
  // pas un onglet — ni ce clic ni la visibilité par rôle ne le concernent.
  document.querySelectorAll<HTMLButtonElement>('nav.tabs button[data-t]').forEach((b) => {
    b.addEventListener('click', () => {
      document.querySelectorAll('nav.tabs button[data-t]').forEach((x) => x.classList.remove('on'));
      document.querySelectorAll('.onglet').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      $(`t-${b.dataset.t}`).classList.add('on');
      centreOngletActif();
      // Un élément d'onglet masqué a une largeur nulle : l'aperçu du bandeau
      // doit être remesuré une fois l'onglet réellement affiché.
      // L'aperçu ET la sonde vivent dans l'onglet BANDEAU (`t-bandeau`), pas
      // dans Paramètres — ce remesurage ne s'est jamais déclenché jusqu'au
      // 12/09/2026, et une largeur nulle fait répondre « ça tient » à
      // n'importe quelle longueur de texte.
      if (b.dataset.t === 'bandeau' && params) {
        majApercuTicker(vitesseTickerValide(params.vitesse_ticker_px_s));
      }
      if (b.dataset.t === 'bulletin') void ouvreBulletin();
    });
  });
}

async function apresConnexion(): Promise<void> {
  $('connexion').style.display = 'none';
  $('tabs').style.display = '';
  $('contenu').style.display = '';
  $('barre-publier').style.display = '';
  $('bloc-user').style.display = '';
  $('user-nom').textContent = libelleUtilisateur(profilConnecte);
  $('user-nom').title = profilConnecte?.email ?? '';
  $('avatar').textContent = initiales(profilConnecte);
  // LES BADGES DE L'EN-TÊTE DISENT QUI ON EST VRAIMENT, pas ce qu'on
  // prévisualise : `rolesReels` et non `roles`. L'en-tête répond à « qui
  // agit », le bandeau d'aperçu à « qu'est-ce que je regarde » — deux
  // questions, deux endroits. Avec `roles`, un rechargement en cours d'aperçu
  // (le mode est restauré depuis `sessionStorage` AVANT ce rendu) aurait
  // affiché les rôles simulés comme s'ils étaient les siens.
  $('user-role').innerHTML = badgesRoles(rolesReels);
  const btnRoles = $('btn-roles');
  btnRoles.hidden = rolesReels.length < 3;
  btnRoles.textContent = `${rolesReels.length} rôles`;
  btnRoles.setAttribute('aria-expanded', 'false');
  btnRoles.onclick = () =>
    btnRoles.setAttribute(
      'aria-expanded',
      String(btnRoles.getAttribute('aria-expanded') !== 'true'),
    );
  // Écouteur DÉLÉGUÉ sur le conteneur, posé une seule fois : la grille est
  // réécrite à chaque réglage, des écouteurs par case ne survivraient pas.
  brancheOngletsParRole();
  // Même raison : la liste des départs du guichet est réécrite à chaque
  // déclaration, l'écouteur vit donc sur son conteneur.
  brancheAffluence();
  appliqueRoles();
  rendreBandeauApercu();
  try {
    await chargeTout();
  } catch (erreur) {
    // Jamais d'écran vide et muet : l'agent doit savoir pourquoi
    erreurVersToast(erreur);
    $('sous-titre-jour').textContent = '— données indisponibles';
    // Ne PAS écraser le message précis déjà affiché par erreurVersToast (par
    // exemple « Could not find the 'sans_voyageurs' column » quand une
    // migration SQL n'a pas été passée) : on l'enrichit au lieu de le perdre.
    const $t = $('toast');
    $t.textContent = `${$t.textContent} — chargement impossible, vérifiez la connexion ou les migrations SQL, puis rechargez la page`;
    return;
  }
  rendreTout();
  ouvreBulletinDuLien();

  provider.onChange(() => {
    // Session fermée : la page relirait la base SANS ses droits, et
    // redessinerait une supervision à moitié vide sous l'écran de connexion.
    if (sessionVerrouillee) return;
    actualiseBulletin(); // il a ses propres gardes de saisie
    // Pas de re-rendu pendant une saisie (le rafraîchissement suivra)
    const actif = document.activeElement;
    if (actif && $('contenu').contains(actif) && actif.matches('input, select, textarea')) return;
    void chargeTout()
      .then(rendreTout)
      .catch(() => {}); // l'affichage garde le dernier état connu
  });
  // Téléphone rallumé, fenêtre retrouvée : tout de suite, sans attendre 30 s.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) actualiseBulletin();
  });
  window.setInterval(() => {
    if (!sessionVerrouillee) void rendreEcrans();
  }, 10_000);
}

// ---------------------------------------------------------------------------
// Onglet Circulations
// ---------------------------------------------------------------------------

function heurePassee(depart: string): boolean {
  if (dateSel !== dateISO(0)) return false;
  return maintenantS() > heureVersSecondes(depart) + 75 * 60;
}

/** Secondes depuis minuit, heure du poste (simulable par `?simule=`). */
function maintenantS(): number {
  return heurePoste.maintenantS();
}

/**
 * La montée d'une rotation supplémentaire est-elle DÉJÀ arrivée à son
 * terminus ? Tant qu'elle ne l'est pas, il n'y a aucun départ à constater.
 * Une date passée compte comme arrivée, une date à venir jamais.
 */
function monteeSupArrivee(montee: Circulation | null): boolean {
  if (!montee || !horsGrille(montee)) return false;
  if (dateSel > dateISO(0)) return false;
  if (dateSel < dateISO(0)) return true;
  const passages = montee.passages ?? [];
  const dernier = passages[passages.length - 1];
  const arrivee = dernier?.a ?? dernier?.d;
  return arrivee !== undefined && maintenantS() >= heureVersSecondes(arrivee);
}

function optionsMotifs(selection: string | null): string {
  const motifs = params?.motifs.map((m) => m.fr) ?? [];
  return ['—', ...motifs]
    .map((m) => `<option ${m === (selection ?? '—') ? 'selected' : ''}>${echapper(m)}</option>`)
    .join('');
}

/**
 * Trains effectifs de la journée affichée, indexés par numéro. Recalculés à
 * chaque rendu du tableau : ils portent les passages APRÈS section et bascule
 * Bellevue, seule vérité sur ce que les écrans montreront.
 */
let trainsEffectifs = new Map<number, TrainJour>();
/** Terminus proposés aux montées de grille du jour affiché, sommet du jour d'abord. */
let choixTerminus: GareId[] = [];
/** Sommet de la GRILLE du jour affiché : une colonne qui ne descend pas plus bas ne limite rien. */
let sommetGrilleJour: GareId = 'nid-daigle';

/** Vue « train de grille » d'un train sup, pour réutiliser le même rendu. */
function commeTrainGrille(c: Circulation): TrainGrille {
  return {
    numero: c.numero,
    express: false,
    facultatif: false,
    velos: false,
    passages: c.passages ?? [],
  };
}

function ligneCirculation(
  train: TrainGrille,
  sens: 'montee' | 'descente',
  lectureSeule = false,
): string {
  const c = circulationDe(train.numero);
  if (!c) return '';
  const verrou = lectureSeule ? ' disabled' : '';
  const montee = sens === 'montee';
  const circMontee = montee ? c : circulationDe(train.numero - 1);
  const rameEffective = circMontee?.rame ?? c.rame;
  const machine = machineDe(rameEffective);
  const inactif = c.facultatif && !c.facultatif_actif;
  const depart = train.passages[0]?.d ?? train.passages[0]?.a ?? '00:00:00';
  const heure = formatHeure(heureVersSecondes(depart));
  const n = c.numero;

  // La rame se choisit sur la montée ; une descente SANS montée ce jour-là
  // (TRAIN 20 du samedi, qui part de Col de Voza) n'a rien dont hériter et se
  // choisit donc comme une montée. Elle naît sans rame : « à attribuer ».
  const choisie = montee || !circMontee;
  const rame = choisie
    ? `<select data-action="rame" data-numero="${n}"${verrou}>${
        // Rame absente des machines (renommée ou retirée) : on la garde en
        // tête pour ne pas afficher silencieusement une autre rame.
        rameEffective === ''
          ? '<option value="" selected>— à attribuer —</option>'
          : (params?.machines ?? []).some((m) => m.nom === rameEffective)
            ? ''
            : `<option selected>${echapper(rameEffective)}</option>`
      }${(params?.machines ?? [])
        .filter((m) => m.en_service || m.nom === rameEffective)
        .map(
          (m) => `<option ${m.nom === rameEffective ? 'selected' : ''}>${echapper(m.nom)}</option>`,
        )
        .join('')}</select>`
    : `<span class="rame-fixe"><span class="p" style="background:${couleurSure(machine.couleur)};${
        anneauSur(machine.cercle) ? `box-shadow:0 0 0 2px ${anneauSur(machine.cercle)};` : ''
      }"></span>${echapper(rameEffective)}<small>(rotation)</small></span>`;

  // Cellule Terminus : décidée par `celluleTerminus()`, PURE et testée. Un
  // train supplémentaire y est traité en premier — son terminus vient de ses
  // passages, pas de la colonne `terminus`, qui ne le concerne pas.
  const terminus = celluleTerminus({
    circulation: c,
    circulationMontee: circMontee,
    sens,
    express: train.express,
    inactif,
    lectureSeule,
    nomGare: nomDeGare,
    passagesEffectifs: trainsEffectifs.get(c.numero)?.passages ?? null,
    monteeArrivee: monteeSupArrivee(circMontee),
    choix: choixTerminus,
    sommetGrille: sommetGrilleJour,
  });

  const facultatif = c.facultatif
    ? `<label class="switch"><input type="checkbox" data-action="actif" data-numero="${n}" ${
        c.facultatif_actif ? 'checked' : ''
      }${verrou} />${c.facultatif_actif ? 'Activé' : 'Non activé'}</label>`
    : '<span style="color:#B4C4D4">—</span>';

  // Course à vide : elle reste pilotable en exploitation (rame, rotation,
  // terminus) mais n'est proposée ni au statut ni au motif voyageurs.
  const aVide = c.sans_voyageurs === true;
  // TROIS NÉGATIONS EMPILÉES, sur une commande qu'on actionne sous pression :
  // colonne « Sans voyageurs », interrupteur étiqueté « Voyageurs », en
  // position éteinte. Il fallait lire les trois pour comprendre que le train
  // transportait bien du monde.
  // Seul l'état ACTIF porte désormais un mot — « Sans voyageurs », en ambre.
  // Au repos, l'interrupteur ne dit rien : le train est normal, il n'y a rien
  // à signaler.
  const sansVoyageurs = `<label class="switch${aVide ? ' a-vide' : ''}"><input type="checkbox" data-action="sans-voyageurs" data-numero="${n}" ${
    aVide ? 'checked' : ''
  }${verrou} />${aVide ? 'Sans voyageurs' : ''}</label>`;

  // ACCÈS de la course (docs/01 §2.12). Sur CHAQUE ligne, montée et descente
  // indépendamment : « affrété à la montée seulement » est un cas réel, et
  // appliquer automatiquement à la course appariée priverait l'exploitation du
  // seul cas qui justifie deux lignes.
  //
  // Le droit est `circulations.acces` : il s'ouvre à admin, qui n'a pourtant
  // PAS `circulations`. Admin ne peut donc rien changer d'autre sur un train
  // de grille — ni statut, ni retard, ni terminus, ni passages — et ce n'est
  // pas l'interface qui le tient, c'est la base (aucune politique RLS ne lui
  // ouvre ces lignes ; l'écriture passe par `definir_acces`).
  const acces = accesDe(c);
  const verrouAcces = lectureSeule || !peutChangerAcces() ? ' disabled' : '';
  const celluleAcces = `<select class="sel-acces acces-${acces}" data-action="acces" data-numero="${n}"${verrouAcces}>${ACCES_COURSE.map(
    (a) => `<option value="${a}"${a === acces ? ' selected' : ''}>${LIBELLE_ACCES[a]}</option>`,
  ).join('')}</select>`;

  const statut = inactif
    ? // #B4C4D4 sur blanc : illisible. L'atténuation est juste dans son
      // principe — la ligne ne circule pas — mais un texte qu'on ne peut pas
      // lire n'atténue plus, il efface.
      '<span class="hors-service">Ne circule pas — absent des écrans</span>'
    : `<span class="seg">
        <button class="${c.statut === 'ok' ? 'on-ok' : ''}" data-action="statut-ok" data-numero="${n}"${verrou}>À l'heure</button>
        <button class="${c.statut === 'retard' ? 'on-retard' : ''}" data-action="statut-retard" data-numero="${n}"${verrou}>Retard</button>
        <button class="${c.statut === 'supprime' ? 'on-supp' : ''}" data-action="statut-supprime" data-numero="${n}"${verrou}>Supprimé</button>
      </span>${
        c.statut === 'retard'
          ? `<span class="retard-ctrl"><button data-action="retard-moins" data-numero="${n}"${verrou}>−</button><label class="val">+<input type="number" min="${RETARD_MIN}" max="${RETARD_MAX}" inputmode="numeric" data-action="retard-saisi" data-numero="${n}" value="${c.retard_min}" aria-label="Retard en minutes"${verrou} /> min</label><button data-action="retard-plus" data-numero="${n}"${verrou}>+</button></span>`
          : ''
      }`;

  // Marqueur de RANGÉE. La COMMANDE a quitté ce tableau pour l'onglet
  // « Places » (10/09/2026), mais l'INFORMATION reste : la supervision voit
  // d'un balayage qu'un train est plein sans changer d'onglet. Un filet à
  // gauche, pas un fond — le fond est déjà pris par « sans voyageurs », et
  // les deux états peuvent coexister.
  const niveauAffluence = affluenceDe(n);
  const marqueurAffluence = niveauAffluence === null ? '' : ` aff-${niveauAffluence}`;

  return `<tr class="${heurePassee(depart) ? 'passe' : ''} ${inactif ? 'inactif' : ''} ${
    aVide ? 'a-vide' : ''
  }${marqueurAffluence} ${montee ? '' : 'paire-fin'}">
    <td class="h-dep">${heure}<small>${echapper(
      libelleTrain({ numero: n, nature: c.nature, libelle: c.libelle }, trainsPourLibelle()),
    )}</small>${
      horsGrille(c)
        ? `<span class="badge-sup">${c.nature === 'special' ? 'SPÉCIAL' : 'SUP'}</span>${
            montee && !lectureSeule
              ? `<button class="leger" data-action="renommer" data-numero="${n}">${
                  (c.libelle ?? '').trim() === '' ? 'Nommer' : 'Renommer'
                }</button><button class="leger btn-sup-suppr" data-action="sup-supprimer" data-numero="${n}">Supprimer ce train</button>`
              : ''
          }`
        : ''
    }</td>
    <td class="cell-sens"><div class="sens-groupe"><span class="sens-tag ${montee ? 'up' : 'down'}">${montee ? '↗ Montée' : '↙ Descente'}</span>${
      train.express
        ? `<span class="exp-tag"><img src="${__MOTRICE_MARINE__}" alt="" /> EXPRESS</span>`
        : ''
    }${train.velos ? '<span class="velo-tag" title="Train vélos">🚲</span>' : ''}</div></td>
    <td>${rame}</td>
    <td>${terminus}</td>
    <td>${facultatif}</td>
    <td>${sansVoyageurs}${
      aVide
        ? '<small class="a-vide-note">ne circule pas pour les voyageurs — absent des écrans</small>'
        : ''
    }</td>
    <td>${celluleAcces}</td>
    <td>${statut}</td>
    <td><select data-action="motif" data-numero="${n}" ${inactif || lectureSeule ? 'disabled' : ''}>${optionsMotifs(c.motif ?? null)}</select></td>
  </tr>`;
}

// -------------------------------------------------------------------------
// SECTION EXPLOITÉE (travaux) — « une partie seulement de la ligne est
// exploitée ». Même concept que « Terminus Bellevue », qui n'en est qu'un
// cas particulier : la section est la borne extérieure, la colonne Terminus
// ne peut que réduire davantage (voir tronqueTrain()).
// -------------------------------------------------------------------------

/** Section actuellement affichée (base + brouillon). */
const sectionAffichee = (): SectionJour => {
  const { debut, fin } = sectionDuJour(
    jour ?? { gare_debut: GARE_DEBUT_DEFAUT, gare_fin: GARE_FIN_DEFAUT },
  );
  return {
    gare_debut: debut,
    gare_fin: fin,
    message_troncon_fr: jour?.message_troncon_fr ?? null,
    message_troncon_en: jour?.message_troncon_en ?? null,
  };
};

const optionsGares = (liste: GareId[], choisie: GareId): string =>
  liste
    .map(
      (g) =>
        `<option value="${echapper(g)}"${g === choisie ? ' selected' : ''}>${echapper(
          nomDeGare(g),
        )}</option>`,
    )
    .join('');

const rendBlocSection = (): void => {
  const section = sectionAffichee();
  const complete = sectionComplete(section);
  // RÈGLE : un réglage ACTIF n'est JAMAIS replié derrière un lien. Le lien
  // « Restreindre la ligne » ne masque les bornes que si la ligne est
  // ENTIÈRE. Dès qu'elle est restreinte, elles s'affichent en clair et mises
  // en évidence : une ligne partiellement exploitée est l'information la plus
  // importante de la journée, pas une option avancée.
  const deplie = !complete || $('bloc-section').dataset.ouvert === '1';
  $('bornes-section').style.display = deplie ? '' : 'none';
  $('btn-section').style.display = deplie ? 'none' : '';
  $('reglage-section').className = `reglage${complete ? '' : ' actif'}`;
  // La carte (message des gares fermées, rétablissement) ne sert que quand la
  // ligne est effectivement restreinte ou qu'on vient de déplier.
  $('bloc-section').style.display = deplie ? '' : 'none';

  const selDebut = $('sel-section-debut') as HTMLSelectElement;
  const selFin = $('sel-section-fin') as HTMLSelectElement;
  selDebut.innerHTML = optionsGares(
    bornesSectionPossibles('debut', section.gare_fin),
    section.gare_debut,
  );
  selFin.innerHTML = optionsGares(
    bornesSectionPossibles('fin', section.gare_debut),
    section.gare_fin,
  );

  ($('msg-troncon-fr') as HTMLInputElement).value = section.message_troncon_fr ?? '';
  ($('msg-troncon-en') as HTMLInputElement).value = section.message_troncon_en ?? '';

  // Aperçu du DÉFAUT : l'exploitant voit ce que les écrans diront s'il
  // n'écrit rien — un écran de gare fermée n'est jamais muet.
  const defaut = messageTronconDefaut(section.gare_debut, section.gare_fin, nomDeGare);
  const gares = garesDesGrilles(grilleDuJour());
  const fermees = gares.filter((g) => gareHorsSection(section, g)).map(nomDeGare);
  $('apercu-troncon').innerHTML = complete
    ? 'Ligne entière : aucune gare fermée.'
    : `Gares fermées : <b>${echapper(fermees.join(', '))}</b>. À défaut de message saisi, leur écran affichera « ${echapper(defaut.fr)} » / « ${echapper(defaut.en)} ».`;

  const bandeau = bandeauSection(section, nomDeGare, gares);
  $('bandeau-report').style.display = bandeau === null ? 'none' : '';
  $('bandeau-report').textContent = bandeau ?? '';
};

// -------------------------------------------------------------------------
// AUCUN TRAIN CE JOUR (31/12/2026) — déclaration posée dans les PARAMÈTRES,
// par le brouillon et « Publier ». Les circulations de la journée ne sont pas
// touchées : retirer la déclaration les rend telles quelles.
// -------------------------------------------------------------------------

/** Déclaration (base + brouillon) qui couvre la date affichée. */
const sansTrainAffiche = (): JourSansExploitation | null =>
  sansExploitationLe(params?.jours_sans_exploitation, dateSel);

/** Pose une valeur sans jamais écraser le champ que l'agent est en train de remplir. */
const poseValeur = (id: string, valeur: string): void => {
  const champ = $(id) as HTMLInputElement;
  if (champ !== document.activeElement) champ.value = valeur;
};

/**
 * UN SEUL réglage dans la page, posé là où le compte travaille : Circulations
 * pour qui a cet onglet, Places pour le guichet. Refait à chaque rendu, car
 * « voir comme » change les rôles en cours de session.
 */
function rangeSansTrain(): void {
  const auGuichet = !aLeDroit(roles, 'circulations') && aLeDroit(roles, 'journee.sansTrain');
  const places = $('places-sans-train');
  if (places.contains($('bloc-sans-train')) === auGuichet) return;
  if (auGuichet) places.append($('reglage-sans-train'), $('bloc-sans-train'));
  else {
    $('bloc-terminus').before($('reglage-sans-train'));
    $('bandeau-report').before($('bloc-sans-train'));
  }
}

function rendBlocSansTrain(): void {
  rangeSansTrain();
  // Journée pas encore ouverte : la déclaration ne touche aucun train, elle
  // n'attend donc pas l'ouverture.
  const inerte = !aLeDroit(roles, 'journee.sansTrain') || jour?.hors_saison === true;
  const e = sansTrainAffiche();
  for (const id of ['t-circulations', 't-affluence'])
    $(id).classList.toggle('sans-train', e !== null);
  $('bloc-sans-train').style.display = e ? 'flex' : 'none';
  $('reglage-sans-train').className = `reglage${e ? ' actif' : ''}`;
  const bouton = $('btn-sans-train') as HTMLButtonElement;
  // Une date passée ne se ferme plus : aucun écran ne la montre.
  bouton.disabled = inerte || e !== null || dateSel < dateISO(0);
  bouton.textContent = e ? '● Aucun train ce jour' : 'Aucun train ce jour';
  if (!e) return;

  poseValeur('st-du', e.du);
  poseValeur('st-au', e.au);
  ($('st-du') as HTMLInputElement).max = dateSel;
  ($('st-au') as HTMLInputElement).min = dateSel;
  poseValeur('st-fr', e.fr);
  poseValeur('st-en', e.en);
  const motifs = params?.motifs ?? [];
  $('st-motif').innerHTML =
    '<option value="">Ne pas préciser</option>' +
    motifs
      .map(
        (m) =>
          `<option value="${echapper(m.fr)}"${m.fr === e.fr ? ' selected' : ''}>${echapper(m.fr)}</option>`,
      )
      .join('') +
    (e.fr && !motifs.some((m) => m.fr === e.fr)
      ? '<option value="autre" selected disabled>Texte libre</option>'
      : '');
  for (const id of ['st-du', 'st-au', 'st-motif', 'st-fr', 'st-en', 'btn-retablir-trains'])
    ($(id) as HTMLInputElement).disabled = inerte;

  const jours = Math.round((Date.parse(e.au) - Date.parse(e.du)) / 86_400_000) + 1;
  $('st-duree').textContent = jours === 1 ? '1 journée' : `${jours} journées`;
  const liste = params?.jours_sans_exploitation ?? [];
  const reprise = dateReprise(liste, grilles, dateSel);
  $('st-note').innerHTML =
    (reprise
      ? `<b>Reprise :</b> ${echapper(jourEnLettres(reprise).fr)}, d’après la grille.`
      : '<b>Reprise inconnue :</b> aucune grille ne couvre le lendemain. Aucune date ne sera affichée.') +
    ' La veille, après le dernier train, les gares et le site annoncent « Aucun train demain ».' +
    ' Les trains de la journée sont conservés.' +
    ' <b>Rien ne s’affiche avant « Publier ».</b>';
  const annonce = annonceSansTrain('jour', liste, grilles, dateSel, 'saint-gervais');
  $('st-apercu').innerHTML = annonce ? sansTrainHtml(annonce) : '';
}

/** Met la liste en attente ; revenue à celle de la base, elle quitte le brouillon. */
function poseListeSansTrain(liste: JourSansExploitation[], detail: string): void {
  if (JSON.stringify(liste) === JSON.stringify(paramsBase?.jours_sans_exploitation ?? []))
    delete brouillonParams.jours_sans_exploitation;
  else brouillonParams.jours_sans_exploitation = liste;
  rafraichitParamsEffectifs();
  bumpEnAttente(`${detail} (en attente)`);
  rendreCirculations();
  rendreAffluence();
}

function initSansTrain(): void {
  const remplace = (champs: Partial<JourSansExploitation>, detail: string): void => {
    const e = sansTrainAffiche();
    if (!e || !params) return;
    poseListeSansTrain(
      poseSansExploitation(params.jours_sans_exploitation, e, { ...e, ...champs }),
      detail,
    );
  };

  $('btn-sans-train').addEventListener('click', () => {
    if (!params || sansTrainAffiche() || !aLeDroit(roles, 'journee.sansTrain')) return;
    poseListeSansTrain(
      poseSansExploitation(params.jours_sans_exploitation, null, {
        du: dateSel,
        au: dateSel,
        fr: '',
        en: '',
      }),
      `aucun train le ${jourEnLettres(dateSel).fr}`,
    );
    toast('Aucun train ce jour — en attente de publication');
  });

  $('btn-retablir-trains').addEventListener('click', () => {
    const e = sansTrainAffiche();
    if (!e || !params) return;
    poseListeSansTrain(
      retireJours(params.jours_sans_exploitation, e.du, e.au),
      'circulation rétablie',
    );
    toast('Circulation rétablie — en attente de publication');
  });

  // La période garde toujours la journée affichée : sinon la fiche que l'agent
  // remplit disparaîtrait sous ses doigts.
  const changeDates = (): void => {
    const du = ($('st-du') as HTMLInputElement).value;
    const au = ($('st-au') as HTMLInputElement).value;
    if (!dateReelle(du) || !dateReelle(au)) return; // saisie en cours
    if (du > dateSel || au < dateSel) {
      toast('La période doit contenir la journée affichée');
      (document.activeElement as HTMLElement | null)?.blur();
      rendreCirculations();
      return;
    }
    remplace({ du, au }, `aucun train du ${du} au ${au}`);
  };
  $('st-du').addEventListener('change', changeDates);
  $('st-au').addEventListener('change', changeDates);

  $('st-motif').addEventListener('change', () => {
    const fr = ($('st-motif') as HTMLSelectElement).value;
    const en = params?.motifs.find((m) => m.fr === fr)?.en ?? '';
    remplace({ fr, en }, 'motif de la journée sans train');
  });

  // Même règle que le message des gares fermées : enregistré à la frappe
  // retombée, anglais proposé s'il est vide, et toujours modifiable. Un
  // changement de date entre-temps abandonne la saisie : elle ne doit pas se
  // poser sur une AUTRE journée.
  let dateSaisie = '';
  const poseTexte = antiRebond(() => {
    if (dateSaisie !== dateSel) return;
    const date = dateSel;
    const fr = ($('st-fr') as HTMLInputElement).value.trim();
    const en = ($('st-en') as HTMLInputElement).value.trim();
    if (en || !fr) return remplace({ fr, en: fr ? en : '' }, 'texte de la journée sans train');
    void provider.traduire(fr).then((t) => {
      if (date === dateSel)
        remplace({ fr, en: t ?? traductionLocale(fr) }, 'texte de la journée sans train');
    });
  });
  for (const id of ['st-fr', 'st-en'])
    $(id).addEventListener('input', () => {
      dateSaisie = dateSel;
      poseTexte();
    });
}

// -------------------------------------------------------------------------
// MACHINES DU JOUR (13/12/2026) — choix ORDONNÉ des machines qui roulent ;
// les rames de TOUTE la journée se recalculent par la règle « première
// revenue au Fayet » (src/core/machines-du-jour.ts). Le même contrôle vit
// dans la rubrique C du bulletin : les deux passent par ICI, donc par le
// même brouillon et la même barre « Publier ».
// -------------------------------------------------------------------------

/** Journée effective (base + brouillon) d'une journée lue en base. */
function jourEffectifDe(base: Jour): Jour {
  if (base.date === dateSel && jour && jour.date === dateSel && !enApercu()) return jour;
  return appliqueBrouillonJour(
    base,
    brouillonCirc,
    brouillonTerminus,
    brouillonSupSupprimes,
    brouillonSection,
    brouillonMachines,
  );
}

/** Le brouillon change-t-il une rame de cette journée ? */
function ramesModifiees(base: Jour, effectif: Jour): boolean {
  const publiees = new Map(base.circulations.map((c) => [c.numero, c.rame]));
  return effectif.circulations.some(
    (c) => publiees.has(c.numero) && publiees.get(c.numero) !== c.rame,
  );
}

/**
 * Inerte (`raison`), ou à ouvrir au premier geste (`aOuvrir`) : journée pas
 * encore ouverte, aujourd'hui ou à venir, hors aperçu, droit « circulations »
 * (bulletin, décision de l'exploitant du 13/12/2026). Règle PURE dans
 * `etatControleMachines`.
 */
function etatMachines(effectif: Jour): EtatControleMachines {
  return etatControleMachines({
    roles,
    jour: effectif,
    apercu: enApercu(),
    aujourdhui: dateISO(0),
  });
}

/** Ce que le contrôle affiche pour une journée lue en base. */
function vueMachines(base: Jour): VueChoixMachines {
  const effectif = jourEffectifDe(base);
  const grille = grillePourJour(grilles, effectif);
  const choisies = effectif.machines ?? null;
  const { raison, aOuvrir } = etatMachines(effectif);
  const enregistrement = machinesDemandees.has(base.date);
  const nonPubliees =
    !enregistrement && (brouillonMachines.has(base.date) || ramesModifiees(base, effectif));
  return {
    choisies,
    machines: params?.machines ?? [],
    lectureSeule: raison !== undefined,
    raisonLectureSeule: raison,
    aOuvrir,
    nonPubliees,
    enregistrement,
    info: nonPubliees
      ? texteMachinesEnAttente({
          apres: choisies,
          changements: changementsEnAttente(base, effectif),
        })
      : enregistrement
        ? 'Enregistrement…'
        : undefined,
    alertes:
      grille && choisies && choisies.length > 0 && effectif.hors_saison !== true
        ? attribueMachines(grille, effectif, choisies).alertes
        : [],
  };
}

/**
 * Applique une liste de machines (ou un recalcul avec la même) à la journée
 * `base` (état EN BASE) : la liste et les rames recalculées partent
 * DIRECTEMENT dans le brouillon — rien n'est écrit ici, tout part au clic sur
 * « Publier » (règle du 29/08), ou aussitôt pour un jour à venir
 * (`enregistreMachines`). AUCUNE fenêtre (demande de l'exploitant du
 * 13/12/2026 : « ça rend l'expérience vraiment moins fluide ») : ce que
 * disait la confirmation — chaque rame qui change — s'affiche sous le
 * contrôle (`VueChoixMachines.info`) et dans le décompte de la barre.
 * Renvoie true si quelque chose a été mis en attente.
 */
function proposeMachines(base: Jour, apres: string[] | null, recalcul: boolean): boolean {
  const effectif = jourEffectifDe(base);
  // Journée pas encore ouverte : rien au brouillon tant qu'elle n'existe pas
  // en base — c'est `premierGesteMachines` (bulletin) qui l'ouvre d'abord.
  const etat = etatMachines(effectif);
  if (etat.raison !== undefined || etat.aOuvrir) return false;
  const grille = grillePourJour(grilles, effectif);
  if (!grille) {
    toast('⚠ Aucune grille pour cette date : rien à recalculer');
    return false;
  }
  const date = base.date;
  const poseListe = (liste: string[] | null): void => {
    if (memesMachines(base.machines ?? null, liste)) brouillonMachines.delete(date);
    else brouillonMachines.set(date, liste);
  };
  if (apres === null || apres.length === 0) {
    // Retirer la liste ne touche aucune rame : elles restent telles quelles.
    poseListe(null);
    rafraichitJourEffectif();
    bumpEnAttente(`machines du jour ${date} retirées (en attente)`);
    return true;
  }
  const attribution = attribueMachines(grille, effectif, apres);
  const changements = changementsDeRames(effectif, attribution);
  poseListe(apres);
  for (const ch of changements) {
    const c = effectif.circulations.find((x) => x.numero === ch.numero);
    if (c) stageCirculation(brouillonCirc, { ...c, rame: ch.apres });
  }
  rafraichitJourEffectif();
  bumpEnAttente(
    `machines du jour ${date} : ${apres.join(', ')} — ${changements.length} rame(s) ${
      recalcul ? 'recalculée(s)' : 'changée(s)'
    } (en attente)`,
  );
  return true;
}

/**
 * MACHINES D'UN JOUR À VENIR : enregistrées tout de suite, sans « Publier »
 * (demande de l'exploitant du 28/12/2026 : le bulletin se fait la veille, il
 * n'y a pas lieu d'attendre). Aucun écran de gare ne montre les rames du
 * lendemain. Le JOUR MÊME, le choix attend toujours « Publier ».
 *
 * N'écrit QUE la liste et les rames : la journée est relue en base, les rames
 * recalculées sur elle, et toute autre modification en attente (retard,
 * suppression, terminus) reste au brouillon. Le brouillon porte le choix
 * jusqu'à la fin de l'écriture : en cas d'échec il y reste, et « Publier » le
 * reprend. Les demandes passent une par une, dans l'ordre des gestes.
 *
 * Renvoie la journée telle qu'elle est en base, ou null si rien n'a été écrit
 * ou si un geste plus récent attend son tour.
 */
const machinesDemandees = new Map<string, number>();
let demandeMachines = 0;
let fileMachines: Promise<unknown> = Promise.resolve();

function enregistreMachines(date: string, liste: string[] | null): Promise<Jour | null> {
  const demande = ++demandeMachines;
  machinesDemandees.set(date, demande);
  const passage = fileMachines.then(() => ecritMachines(date, liste, demande));
  fileMachines = passage;
  return passage;
}

async function ecritMachines(
  date: string,
  liste: string[] | null,
  demande: number,
): Promise<Jour | null> {
  const derniere = (): boolean => machinesDemandees.get(date) === demande;
  try {
    const frais = await provider.getJour(date, { avecCommanditaire: true });
    const grille = grillePourJour(grilles, frais);
    if (frais.enregistre === false || !grille) throw new Error('journée absente en base');
    const rames = new Map(
      liste === null
        ? []
        : changementsDeRames(frais, attribueMachines(grille, frais, liste)).map((c) => [
            c.numero,
            c.apres,
          ]),
    );
    const change = frais.circulations
      .filter((c) => rames.has(c.numero))
      .map((c) => ({ ...c, rame: rames.get(c.numero) ?? '' }));
    if (!memesMachines(frais.machines ?? null, liste)) await provider.setMachinesJour(date, liste);
    if (change.length > 0) await provider.saveCirculations(change);
    if (!derniere()) return null;

    const avant = joursPublies.get(date) ?? frais;
    const ecrit: Jour = {
      ...frais,
      machines: liste,
      circulations: frais.circulations.map((c) => change.find((x) => x.numero === c.numero) ?? c),
    };
    machinesDemandees.delete(date);
    brouillonMachines.delete(date);
    retireRamesEnregistrees(brouillonCirc, avant);
    joursPublies.set(date, copieJour(ecrit));
    if (date === dateSel) {
      jour = copieJour(ecrit);
      rafraichitJourEffectif();
    }
    bump(`machines du jour ${date} : ${liste?.join(', ') ?? 'retirées'}`);
    toast(
      `Machines du ${date.slice(8, 10)}/${date.slice(5, 7)} enregistrées, bulletin et Circulations`,
    );
    return ecrit;
  } catch (erreur) {
    if (derniere()) machinesDemandees.delete(date);
    recalculeEcarts();
    toast(
      `⚠ Machines non enregistrées : ${erreur instanceof Error ? erreur.message : String(erreur)}. Elles restent en attente, réessayez avec « Publier ».`,
    );
    return null;
  } finally {
    if (date === dateSel) rendreCirculations();
  }
}

/**
 * Geste sur le contrôle, d'où qu'il vienne (Circulations ou bulletin) :
 * `base` est la journée EN BASE de la date concernée. Renvoie la nouvelle
 * journée en base quand le choix a été enregistré (jour à venir).
 */
function gesteMachines(base: Jour, g: GesteMachines | 'recalcule'): Promise<Jour | null> {
  const effectif = jourEffectifDe(base);
  const actuelles = effectif.machines ?? null;
  const apres =
    g === 'recalcule' ? actuelles : listeApresGeste(actuelles, params?.machines ?? [], g);
  const retenu =
    (g === 'recalcule' || !memesMachines(apres, actuelles)) &&
    proposeMachines(base, apres, g === 'recalcule');
  const suite =
    retenu && base.date > dateISO(0) ? enregistreMachines(base.date, apres) : Promise.resolve(null);
  // Re-rendu dans TOUS les cas : un geste refusé (lecture seule, pas de
  // grille) remet le sélecteur à sa valeur.
  if (base.date === dateSel) rendreCirculations();
  return suite;
}

/** Geste sur le contrôle de l'onglet Circulations. */
function gesteMachinesCirculations(g: GesteMachines | 'recalcule'): void {
  if (!jour || jour.date !== dateSel) return;
  void gesteMachines(joursPublies.get(dateSel) ?? jour, g);
}

/** Met la section en attente de publication et rafraîchit tout ce qui en dépend. */

function rendreCirculations(): void {
  const grille = grilleDuJour();
  if (!grille || !jour) return;
  rendreGraphique();
  majBarresDate();
  const dateAffichee = new Date(`${dateSel}T12:00:00`).toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  $('sous-titre-jour').textContent = `du ${dateAffichee}`;
  // Hors saison : aucun train, contrôles désactivés. Date passée jamais
  // exploitée : aperçu théorique en LECTURE SEULE (pas d'historique inventé).
  // Les dates à venir sont créées automatiquement à l'ouverture (provider).
  const horsSaison = jour.hors_saison === true;
  // LECTURE SEULE de l'onglet, pour trois raisons distinctes :
  //  - journée non enregistrée : rien à modifier tant qu'elle n'existe pas ;
  //  - hors saison : rien ne circule ;
  //  - DROITS : depuis le 11/09/2026, l'admin voit cet onglet sans avoir
  //    `circulations`. Il n'y entre que pour créer un train SPÉCIAL — tout le
  //    reste doit lui être inerte. Sans cette ligne, l'interface lui
  //    proposerait des commandes que RLS refuse, ce qui est exactement le
  //    défaut qu'on corrige ailleurs (« l'interface affiche le bouton, la
  //    base refuse l'écriture »).
  const lectureSeule = (!horsSaison && jour.enregistre === false) || !peutModifierCirculations();
  ($('chk-terminus') as HTMLInputElement).disabled = horsSaison || lectureSeule;
  ($('sel-terminus-train') as HTMLSelectElement).disabled = horsSaison || lectureSeule;
  ($('sel-terminus-gare') as HTMLSelectElement).disabled = horsSaison || lectureSeule;
  ($('btn-reinitialiser') as HTMLButtonElement).disabled = horsSaison || lectureSeule;
  // « + Train supplémentaire » restait ACTIF sur une journée en lecture seule
  // ou hors saison, alors que son gestionnaire refuse d'ouvrir le formulaire :
  // une commande qui ne peut rien faire ne doit pas rester cliquable.
  // …SAUF cette commande : c'est la seule que l'admin peut actionner ici.
  // Elle suit donc `circulations.special` et non `lectureSeule`.
  ($('btn-train-sup') as HTMLButtonElement).disabled =
    horsSaison ||
    (!horsSaison && jour.enregistre === false) ||
    !aLeDroit(roles, 'circulations.special');

  // RANG 1 — quelle journée : date en toutes lettres, service complet, état.
  // Tous les libellés viennent de `resumeJournee()`, PURE et testée.
  const resume = resumeJournee(jour, serviceActif(grilles, dateSel));
  $('jour-lettres').textContent = resume.jourEnLettres;
  $('service-tag').textContent = resume.service;
  // Les périodes de validité à part, en gris : c'est la DATE qui doit dominer
  // ce rang, pas l'étiquette de service.
  $('service-periodes').textContent = resume.servicePeriodes;
  // Plus de troncature : l'étiquette a sa propre ligne. Le title reste utile
  // aux lecteurs d'écran et aux postes très étroits.
  $('service-tag').title = [resume.service, resume.servicePeriodes].filter(Boolean).join(' — ');
  const etatJour = $('etat-jour');
  etatJour.textContent = resume.etatLibelle;
  etatJour.className = `etat-jour ${resume.etat}`;

  // RANG 2 — compteurs des réglages.
  $('compte-facultatifs').textContent = resume.facultatifsLibelle;
  $('compte-sups').textContent = resume.supsLibelle;

  // Bascule « Terminus [gare] à partir du TRAIN N ». Même règle que la
  // section : quand elle est ACTIVE, elle est mise en évidence, jamais
  // discrète. Gares : celles de la colonne Terminus, sans le sommet du jour
  // (une bascule au sommet ne limite rien) — Bellevue et Col de Voza l'été,
  // Col de Voza seul l'hiver.
  const flag = jour.terminus_bellevue;
  const garesBascule: GareId[] = garesDeBasculeProposees(grille, jour);
  const gareActive = gareDeBascule(flag);
  // La bascule ENREGISTRÉE reste lisible même hors des gares proposées (une
  // bascule Bellevue d'avant, un jour d'hiver) : l'écran dit ce qui est en base.
  if (gareActive !== null && !garesBascule.includes(gareActive)) garesBascule.push(gareActive);
  const selGare = $('sel-terminus-gare') as HTMLSelectElement;
  selGare.innerHTML = garesBascule
    .map(
      (g) =>
        `<option value="${g}" ${g === (gareActive ?? garesBascule[0]) ? 'selected' : ''}>${echapper(
          nomDeGare(g),
        )}</option>`,
    )
    .join('');
  // Rien à proposer (section qui s'arrête sous le Col de Voza) : la case
  // reste décochable si une bascule est enregistrée, jamais cochable.
  if (garesBascule.length === 0) {
    ($('chk-terminus') as HTMLInputElement).disabled = true;
    selGare.disabled = true;
  }
  ($('chk-terminus') as HTMLInputElement).checked = flag !== false;
  $('bloc-terminus').className = `terminus${resume.terminusActif ? ' actif' : ''}`;
  const sel = $('sel-terminus-train') as HTMLSelectElement;
  sel.innerHTML = grille.montees
    .map(
      (m) =>
        `<option value="${m.numero}" ${
          flag !== false && flag.a_partir_du_train === m.numero ? 'selected' : ''
        }>TRAIN ${m.numero}${m.numero === 1 ? ' (journée entière)' : ''}</option>`,
    )
    .join('');

  // Section exploitée : bornes, message des gares fermées, bandeau.
  rendBlocSection();
  ($('sel-section-debut') as HTMLSelectElement).disabled = horsSaison || lectureSeule;
  ($('sel-section-fin') as HTMLSelectElement).disabled = horsSaison || lectureSeule;
  ($('btn-section') as HTMLButtonElement).disabled = horsSaison || lectureSeule;
  ($('msg-troncon-fr') as HTMLInputElement).disabled = horsSaison || lectureSeule;
  ($('msg-troncon-en') as HTMLInputElement).disabled = horsSaison || lectureSeule;

  rendBlocSansTrain();

  // Machines du jour : en tête de l'onglet, rendues sur la journée EN BASE
  // (pour dire « non publiées ») et sa vue effective (brouillon compris).
  $('bloc-machines').innerHTML = horsSaison
    ? ''
    : htmlChoixMachines(vueMachines(joursPublies.get(dateSel) ?? jour), 'cm');

  // Action groupée sur les facultatifs + avertissement de rotation
  const btnFac = $('btn-facultatifs') as HTMLButtonElement;
  const groupe = actionGroupeeFacultatifs(jour.circulations, dateSel);
  btnFac.textContent = groupe.libelle;
  btnFac.disabled = horsSaison || lectureSeule || !groupe.disponible;
  btnFac.title = groupe.disponible
    ? 'Bascule en une fois tous les trains facultatifs de la journée affichée'
    : 'Aucun train facultatif ce jour';

  const avert = $('avert-rotation');
  const sansRetour = horsSaison ? [] : monteesSansRetour(grille, jour);
  avert.style.display = sansRetour.length === 0 ? 'none' : '';
  avert.innerHTML = sansRetour
    .map(
      (numero) => `⚠ <b>TRAIN ${numero}</b> monte des voyageurs sans descente voyageurs ensuite.`,
    )
    .join('<br />');

  // Trains tels que le MOTEUR les rendra : la cellule Terminus d'un train
  // supplémentaire doit annoncer ce que les écrans afficheront, section et
  // bascule Bellevue appliquées. Les facultatifs non activés et les courses à
  // vide n'y figurent pas — leur ligne retombe sur les passages enregistrés.
  trainsEffectifs = new Map(trainsDuJour(grille, jour).map((t) => [t.numero, t]));
  // Colonne Terminus : le sommet du jour, puis chaque gare au-dessous jusqu'au
  // Col de Voza — jamais le Nid d'Aigle un jour où la grille n'y monte pas.
  choixTerminus = terminusProposes(grille, jour);
  sommetGrilleJour = sommetDeLaGrille(grille, jour.date);

  // Ordre APPARIÉ : chaque montée suivie de sa descente (même rotation)
  const tbody = document.querySelector('#tab-circ tbody');
  if (!tbody) return;
  if (horsSaison) {
    tbody.innerHTML =
      '<tr><td colspan="8" style="padding:22px;color:var(--sec);font-weight:700">Aucun service ne circule à cette date.</td></tr>';
    return;
  }
  // UNE SEULE liste de rotations, grille et hors grille confondues, triée par
  // l'heure de départ de la montée. Deux blocs concaténés rangeaient tout
  // train hors grille APRÈS la journée entière, quelle que soit son heure —
  // un renfort de 17 h derrière le dernier train du soir (relevé à la recette
  // le 11/09/2026, et vrai depuis toujours pour les renforts).
  //
  // Les trains hors grille sont convertis d'abord : `commeTrainGrille()` leur
  // donne la même forme, ce qui permet UN rendu de ligne et UNE clé de tri
  // plutôt que deux de chaque.
  //
  // Une descente de grille SANS montée (TRAIN 20 du samedi d'hiver) est une
  // rotation à elle seule (`rotationsDeGrille()`) ; un autre jour, sa
  // circulation n'existe pas et `ligneCirculation()` ne rend rien.
  const rotations = new Map<number, RotationGrille>(
    rotationsDeGrille(grille).map((r) => [r.numero, r]),
  );
  for (const c of jour.circulations) {
    if (!horsGrille(c) || c.sens !== 'montee') continue;
    const descente = jour.circulations.find((x) => horsGrille(x) && x.numero === c.numero + 1);
    rotations.set(c.numero, {
      numero: c.numero,
      montee: commeTrainGrille(c),
      descente: descente ? commeTrainGrille(descente) : undefined,
    });
  }

  tbody.innerHTML = ordreRotations(
    [...rotations.values()].map(({ numero, montee, descente }) => ({
      numero,
      depart_s: departOrigine((montee ?? descente)?.passages),
    })),
  )
    .map((numero) => {
      const rotation = rotations.get(numero);
      if (!rotation) return '';
      return (
        (rotation.montee ? ligneCirculation(rotation.montee, 'montee', lectureSeule) : '') +
        (rotation.descente ? ligneCirculation(rotation.descente, 'descente', lectureSeule) : '')
      );
    })
    .join('');
  // Aperçu « voir comme » : ce rendu est atteignable sans passer par
  // rendreTout() (barre de date, filtres du journal, qui restent actifs en
  // lecture). Le verrou d’interface se repose donc ici aussi.
  verrouilleApercu();
}

/**
 * Met une circulation en attente de publication (docs/01 §5.6) : plus
 * aucune écriture réseau ici — juste le brouillon et le rendu local. Ne
 * peut pas échouer, donc plus besoin de valeur de retour à vérifier par
 * les appelants (l'ancien risque de « faux succès » du 25/08 ne s'applique
 * qu'à une écriture réelle, qui n'a lieu qu'à la publication).
 */
function stageCirculationEtRafraichit(c: Circulation, detail: string): void {
  stageCirculation(brouillonCirc, c);
  rafraichitJourEffectif();
  bumpEnAttente(detail);
  rendreCirculations();
}

/** Retard posé au premier clic sur « Retard », à ajuster ensuite (minutes). */
const RETARD_PROPOSE = 5;

/** Le graphique de la journée ; branché par `initCirculations()`. */
let rendreGraphique: () => void = () => {};

function initCirculations(): void {
  rendreGraphique = brancheGraphique($('graphique-jour') as HTMLDetailsElement, () => {
    const grille = grilleDuJour();
    if (!grille || !jour || jour.date !== dateSel || jour.hors_saison === true) return null;
    return {
      grille,
      jour,
      machines: params?.machines ?? [],
      maintenant_s: dateSel === dateISO(0) ? maintenantS() : null,
    };
  });
  brancheBarreDate('');
  brancheChoixMachines($('bloc-machines'), {
    geste: (g) => gesteMachinesCirculations(g),
    recalcule: () => gesteMachinesCirculations('recalcule'),
  });
  // Action groupée sur les trains facultatifs de la journée affichée.
  // Même chemin d'écriture que les modifications unitaires : la journée est
  // créée si besoin et le nombre de lignes réellement écrites est contrôlé.
  $('btn-facultatifs').addEventListener('click', () => {
    if (!jour || jour.hors_saison || jour.enregistre === false) return;
    // `dateSel` change dès le clic sur une autre date, `jour` seulement au
    // retour du réseau : sans ce contrôle, une action groupée lancée pendant
    // ce laps écrirait sur la journée PRÉCÉDENTE en annonçant la nouvelle.
    if (jour.date !== dateSel) {
      toast('Chargement de la journée en cours — réessayez dans un instant');
      return;
    }
    const groupe = actionGroupeeFacultatifs(jour.circulations, dateSel);
    if (!groupe.disponible) return;
    if (!window.confirm(groupe.confirmation)) return;

    // Copies : le drapeau « sans voyageurs » et tout le reste sont conservés
    // tels quels — cette action ne touche QUE facultatif_actif. Mise EN
    // ATTENTE comme les modifications unitaires (docs/01 §5.6) : aucune
    // écriture ici, juste le brouillon — donc plus de risque d'écriture
    // partielle à ce stade (elle ne peut plus survenir qu'à la publication).
    const cibles = groupe.numeros
      .map((numero) => jour?.circulations.find((c) => c.numero === numero))
      .filter((c): c is Circulation => c !== undefined)
      .map((c) => ({ ...c, facultatif_actif: groupe.activer }));

    for (const cible of cibles) stageCirculation(brouillonCirc, cible);
    rafraichitJourEffectif();
    bumpEnAttente(
      `${cibles.length} train(s) facultatif(s) ${groupe.activer ? 'activé(s)' : 'désactivé(s)'} (en attente)`,
    );
    rendreCirculations();
    const invisibles = groupe.aVide.length;
    toast(
      groupe.activer
        ? `${cibles.length} train(s) facultatif(s) activé(s), en attente de publication${
            invisibles > 0
              ? ` — dont ${invisibles} sans voyageurs, qui ${
                  invisibles === 1 ? 'restera invisible' : 'resteront invisibles'
                }`
              : ''
          }`
        : `${cibles.length} train(s) facultatif(s) désactivé(s), en attente de publication`,
    );
  });
  // -------------------------------------------------------------------------
  // Train supplémentaire
  // -------------------------------------------------------------------------
  /** Gares desservies cochées, dans l'ordre de la ligne. */
  const garesCochees = (id: string): GareId[] =>
    [...document.querySelectorAll<HTMLInputElement>(`#${id} input[type=checkbox]`)]
      .filter((c) => c.checked)
      .map((c) => c.value as GareId);

  /** Cases d'un sens : origine et terminus toujours cochés ET verrouillés. */
  const rendCasesGaresSup = (
    id: string,
    ordre: GareId[],
    obligatoires: GareId[],
    cochees: readonly GareId[],
  ): void => {
    $(id).innerHTML = ordre
      .map((g) => {
        const impose = obligatoires.includes(g);
        // Cochée ou non selon « express » (garesPrecochees), mais JAMAIS
        // verrouillée hors des gares obligatoires : le réglage automatique est
        // une aide à la saisie, pas une barrière (décision du 12/09/2026).
        const cochee = impose || cochees.includes(g);
        return `<label><input type="checkbox" value="${echapper(g)}" ${cochee ? 'checked' : ''}${
          impose ? ' disabled' : ''
        } /> ${echapper(nomDeGare(g))}</label>`;
      })
      .join('');
  };

  /**
   * Terminus proposés pour un train supplémentaire : TOUTES les gares situées
   * après la gare de départ dans la section du jour — le renfort peut être
   * limité à Saint-Gervais ou Motivon, pas seulement aux trois du haut. La
   * bascule « Terminus [gare] » retire en plus ce qui est au-dessus de sa
   * gare, puisque le train n'y circulerait pas.
   */
  /** Nature choisie dans le formulaire. */
  // Le type EXCLUT 'grille' : ce formulaire ne crée que des courses hors
  // grille, et l'inclure ferait passer `prochainNumeroHorsGrille` pour une
  // fonction qui sait numéroter un train de grille — elle ne le sait pas.
  const natureChoisie = (): 'supplementaire' | 'special' =>
    // Sans `circulations`, la seule nature accessible est le SPÉCIAL : un
    // renfort est une circulation d'exploitation ordinaire, et RLS la refuse.
    !peutModifierCirculations() || ($('sup-nature') as HTMLSelectElement).value === 'special'
      ? 'special'
      : 'supplementaire';

  /**
   * ACCÈS choisi, ou `null` tant que personne n'a tranché.
   *
   * Le `null` est la valeur utile : c'est lui qui permet de REFUSER la
   * création. Retomber sur `'public'` ici rendrait le choix obligatoire
   * impossible à tenir — le formulaire validerait en silence.
   */
  const accesChoisi = (): AccesCourse | null => {
    const v = ($('sup-acces') as HTMLSelectElement).value;
    return ACCES_COURSE.find((a) => a === v) ?? null;
  };

  /** Forme choisie ; un renfort n'en a qu'une. */
  const formeChoisie = (): FormeCourse => {
    if (natureChoisie() !== 'special') return 'rotation';
    const v = ($('sup-forme') as HTMLSelectElement).value;
    return v === 'aller-simple' || v === 'stationnement' ? v : 'rotation';
  };

  const terminusPossibles = (): GareId[] => {
    const section = sectionAffichee();
    // SPÉCIAL : aucune limite, l'agent choisit (décision du 10/09/2026). On ne
    // se tait pas pour autant — `avertissementTerminusCourse()` dit ce que
    // l'écran annoncera, sans jamais bloquer.
    if (natureChoisie() === 'special') {
      const gares = garesDesGrilles(grilleDuJour());
      return gares.slice(gares.indexOf(section.gare_debut) + 1);
    }
    // Borne haute = sommet du jour (pas de Nid d'Aigle en hiver), puis la
    // gare de la bascule quand elle est active.
    const possibles = terminusPossiblesSup({ ...section, date: dateSel }, grilleDuJour());
    const bascule = gareDeBascule(jour?.terminus_bellevue);
    if (bascule === null) return possibles;
    const plafond = ORDRE_GARES.indexOf(bascule);
    return possibles.filter((g) => ORDRE_GARES.indexOf(g) <= plafond);
  };

  /** Aperçu des horaires CALCULÉS, chaque heure restant modifiable. */
  const majApercuSup = (): void => {
    const grille = grilleDuJour();
    const depart = ($('sup-depart') as HTMLInputElement).value;
    const conteneur = $('sup-apercu');
    if (!grille || !depart) {
      conteneur.innerHTML = '<i>Indiquez une heure de départ.</i>';
      delete conteneur.dataset.rotation;
      return;
    }
    try {
      const forme = formeChoisie();
      const departDescente = ($('sup-depart-descente') as HTMLInputElement).value;
      const rotation = construitCourse(grille, {
        heureDepart_s: heureVersSecondes(depart),
        garesMontee: garesCochees('sup-gares-montee'),
        // ALLER SIMPLE : pas de desserte de descente du tout. Passer un
        // tableau vide ferait lever « au moins deux gares » et ressemblerait
        // à une erreur de saisie ; l'absence dit ce qu'elle veut dire.
        ...(forme === 'aller-simple' ? {} : { garesDescente: garesCochees('sup-gares-descente') }),
        ...(forme === 'stationnement' && departDescente
          ? { departDescente_s: heureVersSecondes(departDescente) }
          : { battement_s: (Number(($('sup-battement') as HTMLInputElement).value) || 5) * 60 }),
      });
      const lignes = (titre: string, passages: PassageGrille[], sens: string): string =>
        `<div class="sens"><b>${titre}</b>${passages
          .map(
            (p, i) =>
              `<span class="etape"><i>${echapper(nomDeGare(p.gare))}</i>${
                p.a === undefined
                  ? ''
                  : `<input type="time" step="1" data-sup="${sens}" data-i="${i}" data-champ="a" value="${echapper(p.a)}" title="Arrivée" />`
              }${
                p.d === undefined
                  ? ''
                  : `<input type="time" step="1" data-sup="${sens}" data-i="${i}" data-champ="d" value="${echapper(p.d)}" title="Départ" />`
              }</span>`,
          )
          .join('')}</div>`;
      conteneur.innerHTML =
        lignes('Montée', rotation.montee, 'montee') +
        (rotation.descente === null
          ? '<div class="sens"><b>Descente</b><i>aucune — aller simple</i></div>'
          : lignes('Descente', rotation.descente, 'descente'));
      conteneur.dataset.rotation = JSON.stringify(rotation);
    } catch (erreur) {
      // Aucune heure inventée : on dit pourquoi le calcul échoue.
      conteneur.innerHTML = `<span class="erreur-sup">${echapper(
        erreur instanceof Error ? erreur.message : String(erreur),
      )}</span>`;
      delete conteneur.dataset.rotation;
    }
  };

  /**
   * Contrôle du libellé À LA FRAPPE : l'agent doit savoir ce qui est refusé au
   * moment où il l'écrit, pas après avoir cliqué « Créer le train ».
   *
   * `saufNumero` exclut la course en cours de modification de sa propre
   * comparaison d'unicité — sinon renommer un train buterait sur lui-même.
   */
  const controleLibelleSaisi = (
    champId = 'sup-libelle',
    refusId = 'sup-refus-libelle',
    saufNumero?: number,
  ): ControleLibelle => {
    const champ = $(champId) as HTMLInputElement;
    const saisi = champ.value;
    const controle = controleLibelle({
      saisi,
      largeurEm: saisi.trim() === '' ? 0 : largeurEnEm(saisi.trim()),
      dejaPris: libellesDuJour(saufNumero),
      // Le MÊME oracle que la mesure ci-dessus : une forme proposée a donc été
      // mesurée exactement comme le sera le libellé qu'elle remplace.
      mesure: largeurEnEm,
    });
    const refus = $(refusId);
    refus.textContent = controle.refus ?? '';
    refus.hidden = controle.refus === null;
    // PROPOSITIONS : elles vivent DANS le bloc de refus, donc elles
    // apparaissent et disparaissent avec lui — il n'y a pas d'état à tenir, et
    // pas de bouton orphelin après une frappe qui rend le libellé acceptable.
    // Liste vide : rien de plus que le refus. Pas de « aucune proposition
    // disponible » — une phrase qui dit qu'il n'y a rien à dire encombre
    // l'écran d'un agent pressé.
    if (controle.propositions.length > 0) {
      const rangee = document.createElement('div');
      rangee.className = 'propositions-libelle';
      rangee.append('Ce qui tiendrait :');
      for (const proposition of controle.propositions) {
        const bouton = document.createElement('button');
        bouton.type = 'button';
        bouton.className = 'leger';
        // `textContent` et non `innerHTML` : le libellé vient de la frappe de
        // l'agent, et l'échappement reste la première défense (CSP en second).
        bouton.textContent = proposition;
        bouton.addEventListener('click', () => {
          // SUGGESTION, jamais application d'office : c'est ce clic-ci qui
          // écrit dans le champ, et l'agent voit ce qu'il accepte.
          champ.value = proposition;
          champ.focus();
          // Le contrôle repasse au vert de lui-même : le candidat a été mesuré
          // par cet oracle-là. Le relancer plutôt que de le supposer, c'est
          // aussi ce qui remet à jour l'unicité.
          controleLibelleSaisi(champId, refusId, saufNumero);
        });
        rangee.append(bouton);
      }
      refus.append(rangee);
    }
    // Police absente : le champ se DÉSACTIVE, et le reste du formulaire
    // continue de marcher. Le libellé est facultatif ; bloquer une course
    // d'exploitation pour une police qui n'a pas chargé ferait payer un souci
    // d'affichage à un matin de perturbation.
    champ.disabled = !document.fonts.check(POLICE_BADGE_CHARGEMENT);
    return controle;
  };

  const rendFormulaireSup = (): void => {
    const grille = grilleDuJour();
    if (!grille) return;
    const sel = $('sup-terminus') as HTMLSelectElement;
    const choisi = sel.value;
    const possibles = terminusPossibles();
    sel.innerHTML = possibles
      .map((g) => `<option value="${echapper(g)}">${echapper(nomDeGare(g))}</option>`)
      .join('');
    // Défaut : le Col de Voza s'il est dans la section (cas courant du
    // renfort), sinon le dernier terminus possible.
    const defaut = possibles.includes('col-de-voza')
      ? 'col-de-voza'
      : (possibles[possibles.length - 1] ?? 'nid-daigle');
    sel.value = possibles.includes(choisi as GareId) ? choisi : defaut;

    // La gare de DÉPART est imposée : c'est la gare de début de ligne du
    // jour (`gare_debut`), pas Le Fayet en dur — dans une section
    // [Col de Voza, Nid d'Aigle], le renfort part du Col de Voza.
    const depart = sectionAffichee().gare_debut;
    const terminus = sel.value as GareId;
    // « Départ : <gare> » et non « Départ de <gare> » : « de Le Fayet » est
    // fautif, et la gare de départ varie désormais avec la section.
    $('sup-libelle-depart').textContent = `Départ : ${nomDeGare(depart)}`;
    const garesDuJour = garesDesGrilles(grille);
    const ordreMontee = garesDuJour.slice(
      garesDuJour.indexOf(depart),
      garesDuJour.indexOf(terminus) + 1,
    );
    const ordreDescente = [...ordreMontee].reverse();
    // Les dessertes suivent « express », montée ET descente. La case n'existe
    // que pour le spécial : pour un renfort, `express` est faux et rien ne
    // bouge — ce qui est aussi ce qu'on veut, un renfort double une rotation
    // de la grille et la dessert comme elle.
    const expressCoche =
      natureChoisie() === 'special' && ($('sup-express') as HTMLInputElement).checked;
    rendCasesGaresSup(
      'sup-gares-montee',
      ordreMontee,
      [depart, terminus],
      garesPrecochees({
        ordre: ordreMontee,
        obligatoires: [depart, terminus],
        express: expressCoche,
      }),
    );
    rendCasesGaresSup(
      'sup-gares-descente',
      ordreDescente,
      [terminus, depart],
      garesPrecochees({
        ordre: ordreDescente,
        obligatoires: [terminus, depart],
        express: expressCoche,
      }),
    );

    // Les champs suivent la nature et la forme : un champ visible et ignoré
    // est rempli de bonne foi, puis perdu sans que rien ne le dise.
    const nature = natureChoisie();
    const champs = champsFormulaireCourse(nature, formeChoisie());
    const montre = (id: string, visible: boolean): void => {
      $(id).hidden = !visible;
    };
    const selNature = $('sup-nature') as HTMLSelectElement;
    selNature.value = nature;
    selNature.disabled = !peutModifierCirculations();
    montre('sup-champ-forme', champs.forme);
    montre('sup-champ-battement', champs.battement);
    montre('sup-champ-descente', champs.departDescente);
    montre('sup-champ-gares-descente', champs.garesDescente);
    // Le libellé vaut pour les DEUX natures (décision du 12/09/2026) : un
    // renfort se nomme aussi bien qu'un spécial.
    montre('sup-champ-libelle', true);
    montre('sup-champ-commanditaire', champs.commanditaire);
    montre('sup-champ-acces', champs.acces);
    montre('sup-champ-express', champs.express);
    montre('sup-champ-velos', champs.velos);
    $('sup-titre').textContent = nature === 'special' ? 'Train spécial' : 'Train supplémentaire';

    // Terminus hors section ou au-delà de Bellevue : on le DIT, on ne bloque
    // jamais (décision du 10/09/2026).
    const section = sectionAffichee();
    const avert = $('sup-avert-terminus');
    const message = avertissementTerminusCourse({
      terminus,
      gareDebut: section.gare_debut,
      gareFin: section.gare_fin,
      gareBascule: gareDeBascule(jour?.terminus_bellevue),
      nomGare: nomDeGare,
      gares: garesDuJour,
    });
    avert.textContent = message ?? '';
    avert.hidden = message === null;

    const rame = $('sup-rame') as HTMLSelectElement;
    rame.innerHTML = (params?.machines ?? [])
      .filter((m) => m.en_service)
      .map((m) => `<option>${echapper(m.nom)}</option>`)
      .join('');
    majApercuSup();
  };

  // -------------------------------------------------------------------------
  // DÉPART RÉEL d'une descente supplémentaire
  //
  // EXCEPTION ASSUMÉE : cette écriture est IMMÉDIATE, alors que tout l'onglet
  // Circulations passe par le brouillon et « Publier ». La correction a lieu
  // au moment où le train s'en va, avec des voyageurs qui attendent en bas :
  // un clic de publication supplémentaire laisserait une heure fausse à
  // l'écran pendant ce temps. Ne PAS « corriger » cette incohérence apparente
  // — elle est documentée dans CLAUDE.md, section des règles métier.
  // En contrepartie, l'échec est dit franchement : message PERSISTANT sous la
  // barre de publication, anciennes heures conservées à l'écran.
  // -------------------------------------------------------------------------

  /** Descente dont on constate le départ, null quand la fenêtre est fermée. */
  let departEnCours: number | null = null;

  const descenteDuDepart = (): Circulation | null =>
    departEnCours === null ? null : circulationDe(departEnCours);

  /** Recalcule l'aperçu à chaque frappe : l'agent voit ce qu'il va écrire. */
  const majApercuDepart = (): void => {
    const grille = grilleDuJour();
    const descente = descenteDuDepart();
    const montee = departEnCours === null ? null : circulationDe(departEnCours - 1);
    const champ = $('depart-heure') as HTMLInputElement;
    const valider = $('btn-depart-valider') as HTMLButtonElement;
    const apercu = $('depart-apercu');
    delete apercu.dataset.passages;
    if (!grille || !descente || !montee || !champ.value) {
      apercu.innerHTML = '<i>Indiquez l’heure de départ réelle.</i>';
      valider.disabled = true;
      return;
    }

    const prepare = prepareDepartSup(grille, {
      montee,
      descente,
      departReel_s: heureVersSecondes(champ.value),
      maintenant_s: maintenantS(),
    });
    const { controle, passages } = prepare;

    const refus = $('depart-refus');
    refus.style.display = controle.refus === null ? 'none' : '';
    refus.textContent = controle.refus ?? '';
    const avert = $('depart-avert');
    avert.style.display = controle.avertissement === null ? 'none' : '';
    avert.textContent = controle.avertissement ?? '';

    valider.disabled = passages === null;
    if (passages === null) {
      apercu.innerHTML = '';
      return;
    }
    // Récapitulatif GARE PAR GARE : c'est ce que les écrans afficheront.
    apercu.innerHTML =
      '<div class="sens"><b>Nouvelles heures</b>' +
      passages
        .map(
          (p) =>
            `<span class="etape"><i>${echapper(nomDeGare(p.gare))}</i>${echapper(
              (p.a ?? p.d ?? '').slice(0, 5),
            )}</span>`,
        )
        .join('') +
      '</div>';
    apercu.dataset.passages = JSON.stringify(passages);
  };

  /** Ouvre la fenêtre, champ PRÉ-REMPLI à l'heure courante. */
  const ouvreDepartSup = (numeroDescente: number): void => {
    departEnCours = numeroDescente;
    const descente = circulationDe(numeroDescente);
    const constate = (descente?.depart_reel ?? '').trim();
    $('depart-titre').textContent =
      constate === '' ? 'Le train est reparti' : 'Corriger l’heure de départ';
    // Au SECOND passage, `passages[0].d` porte le départ déjà constaté, plus
    // l'estimation de la création : le libellé doit dire lequel des deux.
    const reference = (descente?.passages ?? [])[0]?.d ?? '';
    $('depart-estime').textContent =
      reference === ''
        ? ''
        : constate === ''
          ? `Horaire estimé à la création : ${reference.slice(0, 5)}`
          : `Départ constaté précédemment : ${constate.slice(0, 5)}`;
    const champ = $('depart-heure') as HTMLInputElement;
    // Un seul contrôle pour les deux usages : sur place on valide tel quel,
    // plus tard on corrige.
    const s = maintenantS();
    champ.value = `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(
      Math.floor((s % 3600) / 60),
    ).padStart(2, '0')}`;
    // SUPERPOSITION : plus aucun retour en haut de page. La fenêtre s'ouvre
    // par-dessus, quelle que soit la position de la ligne dans le tableau.
    $('modale-depart').style.display = '';
    $('form-train-sup').style.display = 'none';
    majApercuDepart();
    champ.focus();
  };

  const fermeDepartSup = (): void => {
    departEnCours = null;
    $('modale-depart').style.display = 'none';
  };

  // Clic HORS de la fenêtre : on ferme, comme partout ailleurs. Le clic à
  // l'intérieur ne doit évidemment rien fermer.
  $('modale-depart').addEventListener('click', (e) => {
    if (e.target === $('modale-depart')) fermeDepartSup();
  });
  // Échap : sortie sans rien écrire — la confirmation reste un choix explicite.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && departEnCours !== null) fermeDepartSup();
  });

  $('depart-heure').addEventListener('input', majApercuDepart);
  $('btn-depart-annuler').addEventListener('click', fermeDepartSup);

  $('btn-depart-valider').addEventListener('click', () => {
    const numero = departEnCours;
    const brut = $('depart-apercu').dataset.passages;
    const champ = $('depart-heure') as HTMLInputElement;
    if (numero === null || !brut || !champ.value) return;
    const passages = JSON.parse(brut) as PassageGrille[];
    const heure = champ.value.length === 5 ? `${champ.value}:00` : champ.value;
    const valider = $('btn-depart-valider') as HTMLButtonElement;
    valider.disabled = true;

    void provider
      .confirmerDepartSup(dateSel, numero, heure, passages)
      .then(() => rechargeJour())
      .then(() => {
        afficheEchecPublication([]); // un succès efface l'échec précédent
        bump(`départ réel du TRAIN ${numero} : ${heure.slice(0, 5)}`);
        fermeDepartSup();
        toast(`Départ confirmé à ${heure.slice(0, 5)} — les écrans sont à jour`);
      })
      .catch((erreur: unknown) => {
        // Écriture refusée : les ANCIENNES heures restent affichées, et on le
        // dit dans un message PERSISTANT. Un toast fugace a déjà coûté trois
        // fois à ce projet une écriture qu'on croyait passée.
        afficheEchecPublication(
          [
            `TRAIN ${numero} : ${
              erreur instanceof Error ? erreur.message : String(erreur)
            } — les horaires précédents restent affichés en gare.`,
          ],
          // Rien n'est « publié » ici : l'écriture est immédiate. Le titre
          // doit dire ce qui s'est réellement passé.
          'Départ réel non enregistré',
        );
        valider.disabled = false;
      });
  });

  $('btn-train-sup').addEventListener('click', () => {
    if (!jour || jour.hors_saison || jour.enregistre === false) return;
    if (!aLeDroit(roles, 'circulations.special')) return;
    const bloc = $('form-train-sup');
    const ouvert = bloc.style.display !== 'none';
    bloc.style.display = ouvert ? 'none' : '';
    if (ouvert) return;
    const battement = $('sup-battement') as HTMLInputElement;
    if (!battement.value) battement.value = '5';
    rendFormulaireSup();
  });
  $('btn-sup-annuler').addEventListener('click', () => {
    $('form-train-sup').style.display = 'none';
  });
  $('sup-terminus').addEventListener('change', rendFormulaireSup);
  // La nature change les terminus proposés : on repasse par le rendu complet.
  $('sup-nature').addEventListener('change', rendFormulaireSup);
  $('sup-forme').addEventListener('change', rendFormulaireSup);
  // Cocher « express » décoche Voza et Bellevue, le décocher les recoche — et
  // l'aperçu des horaires se recalcule, puisque la desserte a changé.
  $('sup-express').addEventListener('change', rendFormulaireSup);
  $('sup-depart-descente').addEventListener('change', majApercuSup);
  // « input » et non « change » : le refus doit suivre la frappe.
  $('sup-libelle').addEventListener('input', () => {
    controleLibelleSaisi();
  });
  $('sup-depart').addEventListener('change', majApercuSup);
  $('sup-battement').addEventListener('change', majApercuSup);
  $('sup-gares-montee').addEventListener('change', majApercuSup);
  $('sup-gares-descente').addEventListener('change', majApercuSup);

  // Une heure corrigée à la main l'emporte sur le calcul : un train qui ne
  // s'arrête pas gagne quelques secondes que la grille ignore.
  $('sup-apercu').addEventListener('change', (e) => {
    const champ = e.target as HTMLInputElement;
    if (!champ.dataset.sup) return;
    const conteneur = $('sup-apercu');
    const brut = conteneur.dataset.rotation;
    if (!brut) return;
    const rotation = JSON.parse(brut) as RotationSup;
    const liste = champ.dataset.sup === 'montee' ? rotation.montee : rotation.descente;
    if (liste === null) return; // aller simple : il n'y a pas de descente à corriger
    const passage = liste[Number(champ.dataset.i)];
    if (passage) {
      const valeur = champ.value.length === 5 ? `${champ.value}:00` : champ.value;
      if (champ.dataset.champ === 'a') passage.a = valeur;
      else passage.d = valeur;
    }
    conteneur.dataset.rotation = JSON.stringify(rotation);
  });

  $('btn-sup-valider').addEventListener('click', () => {
    // Même garde que l'ouverture du formulaire : sans elle, une journée en
    // lecture seule pouvait encore recevoir un renfort.
    if (!jour || jour.hors_saison || jour.enregistre === false) return;
    if (!aLeDroit(roles, 'circulations.special')) return;
    const brut = $('sup-apercu').dataset.rotation;
    if (!brut) {
      toast('Horaires incalculables — vérifiez l’heure de départ et les gares desservies');
      return;
    }
    const rotation = JSON.parse(brut) as RotationSup;
    const nature = natureChoisie();
    const libelle = controleLibelleSaisi();
    if (libelle.refus !== null) {
      toast(libelle.refus);
      return;
    }
    const commanditaire = ($('sup-commanditaire') as HTMLInputElement).value.trim();
    if (nature === 'special' && commanditaire === '') {
      toast('Indiquez le commanditaire : un train affrété roule pour quelqu’un');
      return;
    }
    // ACCÈS : CHOIX OBLIGATOIRE sur un spécial, sans valeur par défaut
    // (décision de l'exploitant du 12/09/2026). Le sélecteur s'ouvre sur une
    // option vide, et la création est refusée tant que personne n'a tranché.
    // Un défaut à « public » ferait partir au guichet un train affrété ; un
    // défaut à « privé » retirerait de la vente des places qui se vendent.
    // Aucune des deux erreurs ne se voit avant le jour même.
    const acces = accesChoisi();
    if (nature === 'special' && acces === null) {
      toast('Choisissez l’accès : public, privé ou mixte — aucun train ne part sans');
      return;
    }
    const numero = prochainNumeroHorsGrille(
      jour.circulations.map((c) => c.numero),
      nature,
    );
    const base: Circulation = {
      date: dateSel,
      numero,
      sens: 'montee',
      // RÉGLAGES GARDÉS pour le spécial (décision du 10/09/2026) ; un
      // renfort n'a jamais eu ni l'un ni l'autre. « Facultatif » est RETIRÉ
      // pour les deux : un train affrété qu'on n'activerait pas n'a pas de
      // sens, et le formulaire ne l'a jamais proposé.
      express: nature === 'special' && ($('sup-express') as HTMLInputElement).checked,
      facultatif: false,
      facultatif_actif: false,
      velos: nature === 'special' && ($('sup-velos') as HTMLInputElement).checked,
      rame: ($('sup-rame') as HTMLSelectElement).value,
      // ATTENTION : cette colonne ne dit RIEN du terminus du renfort, qui est
      // le dernier de ses `passages`. Elle ne porte que trois valeurs (contrainte
      // CHECK) et ne sert qu'à la bascule de terminus, qui s'applique
      // aussi à un train sup. Ne JAMAIS l'afficher comme terminus : c'est ce
      // qui annonçait « Nid d'Aigle » pour un renfort créé jusqu'au Col de
      // Voza (voir `celluleTerminus()`).
      terminus: gareDeBascule(jour.terminus_bellevue) ?? 'nid-daigle',
      statut: 'ok',
      retard_min: 0,
      motif: null,
      // Une course qu'on CRÉE n'a pas encore de départ constaté : la valeur
      // est `null`, pas absente. La distinction a coûté un défaut de recette.
      depart_reel: null,
      sans_voyageurs: ($('sup-sans-voyageurs') as HTMLInputElement).checked,
      nature,
      // Champ INTERNE : jamais servi aux écrans (droit de colonne retiré à
      // `anon`). Vide pour un renfort — il ne roule pour personne en
      // particulier.
      commanditaire: nature === 'special' ? commanditaire : null,
      // Un RENFORT est toujours public : il est créé pour absorber une
      // affluence, c'est-à-dire pour vendre. Le formulaire ne lui propose donc
      // pas le choix, et `acces` ne vaut `null` ici que pour un renfort — le
      // refus ci-dessus a déjà arrêté un spécial sans choix.
      acces: nature === 'special' ? (acces ?? 'public') : 'public',
      // Le libellé est porté par les DEUX lignes de la rotation : montée et
      // descente sont le même train, et le voyageur doit lire le même nom des
      // deux côtés.
      libelle: libelle.valeur,
      passages: rotation.montee,
    };
    stageCirculation(brouillonCirc, base);
    // ALLER SIMPLE : aucune ligne de descente. Le numéro pair reste RÉSERVÉ
    // (prochainNumeroHorsGrille) parce que `private.sync_rame_descente()`
    // recopie la rame de toute montée dans `numero + 1`.
    if (rotation.descente !== null) {
      stageCirculation(brouillonCirc, {
        ...base,
        numero: numero + 1,
        sens: 'descente',
        // Seule la MONTÉE peut être à vide : la descente ramène les voyageurs,
        // c'est la raison d'être du train de renfort.
        sans_voyageurs: false,
        passages: rotation.descente,
      });
    }
    brouillonSupSupprimes.get(dateSel)?.delete(numero);
    // MARQUE de nouveauté : c'est le seul endroit qui l'inscrit. La
    // publication s'en sert pour router la rotation vers `creerTrainSup()`
    // plutôt que vers l'écriture groupée.
    const neufs = brouillonSupNeufs.get(dateSel) ?? new Set<number>();
    neufs.add(numero);
    brouillonSupNeufs.set(dateSel, neufs);
    rafraichitJourEffectif();
    rendreCirculations();
    $('form-train-sup').style.display = 'none';
    const quoi = nature === 'special' ? 'train spécial' : 'train supplémentaire';
    const numeros = rotation.descente === null ? `${numero}` : `${numero}/${numero + 1}`;
    bumpEnAttente(`${quoi} ${numeros} créé (en attente)`);
    toast(`${quoi.charAt(0).toUpperCase()}${quoi.slice(1)} créé — en attente de publication`);
  });

  // -------------------------------------------------------------------------
  // RENOMMER une course hors grille (docs/01 §2.10, décision du 12/09/2026)
  //
  // Même contrôle que la création — `controleLibelle` — parce qu'une seconde
  // règle finirait par diverger de la première, et que c'est le même badge qui
  // doit contenir le résultat.
  // -------------------------------------------------------------------------
  /** Montée en cours de renommage, `null` quand le panneau est fermé. */
  let numeroRenomme: number | null = null;

  const fermeRenommage = (): void => {
    numeroRenomme = null;
    $('form-renommer').style.display = 'none';
  };

  const ouvreRenommage = (numero: number): void => {
    const c = circulationDe(numero);
    if (!c || !horsGrille(c)) return;
    numeroRenomme = numero;
    const champ = $('renom-libelle') as HTMLInputElement;
    champ.value = (c.libelle ?? '').trim();
    $('renom-titre').textContent =
      champ.value === ''
        ? `Nommer la course ${numero}`
        : `Renommer « ${champ.value} » (course ${numero})`;
    $('form-renommer').style.display = '';
    // Le refus s'affiche d'emblée sur une valeur déjà en base qui ne tiendrait
    // plus (police changée, libellé écrit directement en SQL).
    controleLibelleSaisi('renom-libelle', 'renom-refus', numero);
    champ.focus();
  };

  $('renom-libelle').addEventListener('input', () => {
    controleLibelleSaisi('renom-libelle', 'renom-refus', numeroRenomme ?? undefined);
  });
  $('btn-renom-annuler').addEventListener('click', fermeRenommage);

  $('btn-renom-valider').addEventListener('click', () => {
    if (numeroRenomme === null || !jour || jour.hors_saison || jour.enregistre === false) return;
    if (!aLeDroit(roles, 'circulations.special')) return;
    const numero = numeroRenomme;
    const controle = controleLibelleSaisi('renom-libelle', 'renom-refus', numero);
    if (controle.refus !== null) {
      toast(controle.refus);
      return;
    }
    // Les DEUX lignes de la rotation : montée et descente sont le même train,
    // et le voyageur doit lire le même nom des deux côtés.
    for (const n of [numero, numero + 1]) {
      const c = circulationDe(n);
      if (!c || !horsGrille(c)) continue;
      stageCirculation(brouillonCirc, { ...c, libelle: controle.valeur });
    }
    rafraichitJourEffectif();
    rendreCirculations();
    fermeRenommage();
    const quoi = controle.valeur === null ? `course ${numero} sans nom` : `« ${controle.valeur} »`;
    bumpEnAttente(`${quoi} (en attente)`);
    toast('Nom enregistré — en attente de publication');
  });

  $('btn-reinitialiser').addEventListener('click', () => {
    // Seule action de l'onglet Circulations à rester IMMÉDIATE (docs/01 §5.6) :
    // c'est un retour à zéro déjà protégé par sa propre confirmation explicite,
    // pas une modification à composer avant publication.
    if (
      !window.confirm(
        `Réinitialiser IMMÉDIATEMENT la journée du ${dateSel} depuis la grille en vigueur ?\n` +
          'TOUTES les modifications du jour (publiées ou en attente) seront perdues (retour à l’horaire théorique).',
      )
    )
      return;
    void provider
      .reinitialiseJour(dateSel)
      .then(() => {
        // Le retour à zéro serveur a réussi : les modifications en attente de cette
        // date n'ont plus de sens. On les purge seulement maintenant (pas avant l'appel
        // réseau) pour ne pas perdre le brouillon local si reinitialiseJour échoue.
        videDate(
          brouillonCirc,
          brouillonTerminus,
          dateSel,
          brouillonSection,
          brouillonSupSupprimes,
          brouillonSupNeufs,
        );
        brouillonMachines.delete(dateSel);
        return rechargeJour();
      })
      .then(() => {
        bump(`journée ${dateSel} réinitialisée`);
        toast('Journée réinitialisée depuis la grille en vigueur');
      })
      .catch(erreurVersToast);
  });
  $('btn-csv').addEventListener('click', exporteCsv);

  initSansTrain();

  const poseSection = (section: SectionJour, detail: string): void => {
    brouillonSection.set(dateSel, section);
    rafraichitJourEffectif();
    bumpEnAttente(detail);
    rendBlocSection();
    rendreCirculations();
    rendFormulaireSup();
  };

  const changeBorne = (bougee: 'debut' | 'fin') => (): void => {
    const section = sectionAffichee();
    const choisie = (
      bougee === 'debut'
        ? ($('sel-section-debut') as HTMLSelectElement)
        : ($('sel-section-fin') as HTMLSelectElement)
    ).value as GareId;
    const ajustee = ajusteSection(
      bougee === 'debut' ? choisie : section.gare_debut,
      bougee === 'fin' ? choisie : section.gare_fin,
      bougee,
    );
    poseSection(
      { ...section, gare_debut: ajustee.debut, gare_fin: ajustee.fin },
      `ligne exploitée de ${nomDeGare(ajustee.debut)} à ${nomDeGare(ajustee.fin)} (en attente)`,
    );
    toast(
      `Ligne exploitée de ${nomDeGare(ajustee.debut)} à ${nomDeGare(ajustee.fin)} — en attente de publication`,
    );
  };

  $('btn-section').addEventListener('click', () => {
    $('bloc-section').dataset.ouvert = '1';
    rendBlocSection();
  });
  $('btn-section-complete').addEventListener('click', () => {
    delete $('bloc-section').dataset.ouvert;
    poseSection(
      {
        gare_debut: GARE_DEBUT_DEFAUT,
        gare_fin: GARE_FIN_DEFAUT,
        message_troncon_fr: null,
        message_troncon_en: null,
      },
      'ligne entière rétablie (en attente)',
    );
    toast('Ligne entière rétablie — en attente de publication');
  });
  $('sel-section-debut').addEventListener('change', changeBorne('debut'));
  $('sel-section-fin').addEventListener('change', changeBorne('fin'));

  // Message des gares fermées : enregistré à la frappe retombée, traduction
  // anglaise automatique comme pour les messages voyageurs (et éditable).
  const poseMessageTroncon = antiRebond(() => {
    const section = sectionAffichee();
    const fr = ($('msg-troncon-fr') as HTMLInputElement).value.trim();
    const en = ($('msg-troncon-en') as HTMLInputElement).value.trim();
    const enregistre = (texteEn: string): void => {
      ($('msg-troncon-en') as HTMLInputElement).value = texteEn;
      poseSection(
        { ...section, message_troncon_fr: fr || null, message_troncon_en: texteEn || null },
        'message des gares fermées (en attente)',
      );
    };
    if (en || !fr) enregistre(en);
    else void provider.traduire(fr).then((t) => enregistre(t ?? traductionLocale(fr)));
  });
  $('msg-troncon-fr').addEventListener('input', poseMessageTroncon);
  $('msg-troncon-en').addEventListener('input', poseMessageTroncon);

  const terminusChange = (): void => {
    const coche = ($('chk-terminus') as HTMLInputElement).checked;
    const n = Number(($('sel-terminus-train') as HTMLSelectElement).value) || 1;
    const gare: GareLimite =
      ($('sel-terminus-gare') as HTMLSelectElement).value === 'col-de-voza'
        ? 'col-de-voza'
        : 'bellevue';
    // Bellevue garde la forme d'avant du drapeau (sans `gare`).
    brouillonTerminus.set(
      dateSel,
      !coche
        ? false
        : gare === 'bellevue'
          ? { a_partir_du_train: n }
          : { a_partir_du_train: n, gare },
    );
    const nom = nomDeGare(gare);
    rafraichitJourEffectif();
    bumpEnAttente(
      coche
        ? `terminus ${nom} à partir du TRAIN ${n} (en attente)`
        : 'bascule de terminus désactivée (en attente)',
    );
    rendreCirculations();
    toast(
      coche
        ? `Terminus ${nom} à partir du TRAIN ${n} en attente de publication : colonne Terminus pré-remplie, express signalés « à traiter »`
        : 'Retour au service normal jusqu’au sommet, en attente de publication',
    );
  };
  $('chk-terminus').addEventListener('change', terminusChange);
  $('sel-terminus-train').addEventListener('change', () => {
    if (($('chk-terminus') as HTMLInputElement).checked) terminusChange();
  });
  $('sel-terminus-gare').addEventListener('change', () => {
    if (($('chk-terminus') as HTMLInputElement).checked) terminusChange();
  });

  /**
   * Suppression d'une MONTÉE : propose la suppression de sa descente
   * appariée (par défaut Oui, dérogeable — rame de remplacement), docs/01 §5.1.
   */
  const proposeSuppressionDescente = (montee: Circulation): void => {
    const descente = circulationDe(montee.numero + 1);
    if (!descente || descente.statut === 'supprime') return;
    if (
      !window.confirm(
        `Supprimer aussi la descente appariée (TRAIN ${descente.numero}) ?\n` +
          'La rame ne redescendra pas : cliquez Annuler seulement si une rame de remplacement assure la descente.',
      )
    )
      return;
    descente.statut = 'supprime';
    descente.retard_min = 0;
    descente.motif = montee.motif;
    stageCirculationEtRafraichit(
      descente,
      `statut TRAIN ${descente.numero} → supprime (rotation, en attente)`,
    );
  };

  /**
   * Activer/désactiver un facultatif propose la même opération sur son train
   * apparié — sauf si celui-ci roule à vide (rotation déjà assurée).
   */
  const proposeAppariementFacultatif = (numero: number, actif: boolean): void => {
    if (!jour) return;
    const proposition = propositionAppariementFacultatif(jour.circulations, numero, actif);
    if (!proposition) return;
    if (!window.confirm(proposition.question)) return;
    const apparie = circulationDe(proposition.numero);
    if (!apparie) return;
    apparie.facultatif_actif = proposition.actif;
    stageCirculationEtRafraichit(
      apparie,
      `facultatif TRAIN ${apparie.numero} ${proposition.actif ? 'activé' : 'désactivé'} (rotation, en attente)`,
    );
  };

  // Délégation d'événements sur le tableau
  const tbody = document.querySelector('#tab-circ tbody');
  if (!tbody) return;
  const surAction = (cible: HTMLElement): void => {
    // Garde-fou : hors saison ou journée passée non exploitée = lecture seule
    if (jour?.hors_saison || jour?.enregistre === false) return;
    const action = cible.dataset.action;
    const numero = Number(cible.dataset.numero);
    if (!action || !numero) return;
    const c = circulationDe(numero);
    if (!c) return;

    // Toutes les modifications ci-dessous sont mises EN ATTENTE (docs/01 §5.6) :
    // elles n'atteignent la base — et donc les écrans — qu'au clic sur « Publier ».
    if (action === 'rame') {
      c.rame = (cible as HTMLSelectElement).value;
      stageCirculationEtRafraichit(c, `rame TRAIN ${numero} → ${c.rame}`);
      // Une descente sans montée (TRAIN 20 du samedi) n'a pas de rotation
      // derrière elle : ne pas annoncer une descente qui n'existe pas.
      toast(
        c.sens === 'montee'
          ? 'Rame en attente de publication (la descente de la même rotation suivra)'
          : 'Rame en attente de publication',
      );
    } else if (action === 'depart-sup') {
      ouvreDepartSup(numero);
    } else if (action === 'terminus') {
      // Les options portent déjà la valeur à écrire (`valeurTerminus`) ; on
      // la repasse par la même règle pour ne jamais écrire une gare inconnue.
      const choisie = (cible as HTMLSelectElement).value as GareId;
      const sommet = choixTerminus[0] ?? 'nid-daigle';
      c.terminus = valeurTerminus(choisie, sommet);
      stageCirculationEtRafraichit(c, `terminus TRAIN ${numero} → ${c.terminus}`);
      toast(
        c.terminus !== 'nid-daigle'
          ? `TRAIN ${numero} limité à ${nomDeGare(c.terminus)} en attente de publication (sa descente partira de ${nomDeGare(c.terminus)})`
          : `TRAIN ${numero} en attente de publication (rétabli jusqu'à ${nomDeGare(sommet)})`,
      );
    } else if (action === 'actif') {
      const actif = (cible as HTMLInputElement).checked;
      c.facultatif_actif = actif;
      stageCirculationEtRafraichit(
        c,
        `facultatif TRAIN ${numero} ${actif ? 'activé' : 'désactivé'}`,
      );
      toast(
        actif
          ? 'Train facultatif activé, en attente de publication'
          : 'Train facultatif désactivé, en attente de publication',
      );
      proposeAppariementFacultatif(numero, actif);
    } else if (action === 'renommer') {
      ouvreRenommage(numero);
    } else if (action === 'sup-supprimer') {
      const libelle = libelleTrain(
        {
          numero,
          nature: circulationDe(numero)?.nature ?? 'supplementaire',
          libelle: circulationDe(numero)?.libelle ?? null,
        },
        trainsPourLibelle(),
      );
      if (
        !window.confirm(
          `Supprimer ${libelle} (montée ${numero} et descente ${numero + 1}) ?
Il disparaîtra des écrans à la publication. Les trains de la grille, eux, ne se suppriment pas : ils se mettent au statut « Supprimé ».`,
        )
      )
        return;
      const retires = brouillonSupSupprimes.get(dateSel) ?? new Set<number>();
      retires.add(numero);
      brouillonSupSupprimes.set(dateSel, retires);
      // Une création jamais publiée s'annule purement et simplement : les
      // deux lignes ET la marque de nouveauté disparaissent du brouillon.
      brouillonCirc.get(dateSel)?.delete(numero);
      brouillonCirc.get(dateSel)?.delete(numero + 1);
      brouillonSupNeufs.get(dateSel)?.delete(numero);
      rafraichitJourEffectif();
      rendreCirculations();
      bumpEnAttente(`${libelle} supprimé (en attente)`);
      toast(`${libelle} supprimé — en attente de publication`);
    } else if (action === 'acces') {
      void changeAcces(numero, (cible as HTMLSelectElement).value);
    } else if (action === 'sans-voyageurs') {
      // COPIE volontaire (conservée) : le brouillon garde son propre objet,
      // distinct de `c`, pour ne jamais dépendre d'une mutation partagée.
      const aVide = (cible as HTMLInputElement).checked;
      stageCirculationEtRafraichit(
        { ...c, sans_voyageurs: aVide },
        `TRAIN ${numero} ${aVide ? 'passé sans voyageurs' : 'rouvert aux voyageurs'}`,
      );
      toast(
        aVide
          ? `TRAIN ${numero} sans voyageurs en attente de publication`
          : `TRAIN ${numero} rouvert aux voyageurs, en attente de publication`,
      );
    } else if (action.startsWith('statut-')) {
      const statut = action.replace('statut-', '') as Circulation['statut'];
      if (statut === 'supprime') {
        const heure = formatHeure(
          heureVersSecondes(
            grilleDuJour()
              ?.montees.concat(grilleDuJour()?.descentes ?? [])
              .find((t) => t.numero === numero)?.passages[0]?.d ?? '00:00',
          ),
        );
        if (
          !window.confirm(
            `Confirmer la suppression du TRAIN ${numero} (${heure}) ? Il restera affiché barré jusqu'à son heure théorique.`,
          )
        ) {
          rendreCirculations();
          return;
        }
      }
      c.statut = statut;
      if (statut === 'retard' && c.retard_min < RETARD_MIN) c.retard_min = RETARD_PROPOSE;
      if (statut !== 'retard') c.retard_min = 0;
      stageCirculationEtRafraichit(c, `statut TRAIN ${numero} → ${statut}`);
      if (statut === 'supprime' && c.sens === 'montee') proposeSuppressionDescente(c);
    } else if (action === 'express-supprimer') {
      if (
        !window.confirm(
          `Supprimer l'express TRAIN ${numero} ?\n` +
            'Il restera affiché barré jusqu’à son heure théorique.',
        )
      )
        return;
      c.statut = 'supprime';
      c.retard_min = 0;
      c.motif ??= params?.motifs[0]?.fr ?? null;
      stageCirculationEtRafraichit(c, `express TRAIN ${numero} supprimé (plage limitée)`);
      toast(`Express TRAIN ${numero} en attente de publication (signalement levé)`);
      // Même règle que pour une montée normale (docs/01 §5.1)
      if (c.sens === 'montee') proposeSuppressionDescente(c);
    } else if (action === 'express-maintenir-descente') {
      // Descente express maintenue : on lève la limitation de SA rotation
      // (la montée repasse au Nid d'Aigle), sinon le signalement reviendrait.
      const montee = circulationDe(numero - 1);
      if (!montee) return;
      montee.terminus = 'nid-daigle';
      stageCirculationEtRafraichit(
        montee,
        `rotation TRAIN ${montee.numero}/${numero} maintenue jusqu'au Nid d'Aigle`,
      );
      toast(`Rotation express maintenue jusqu'au Nid d'Aigle, en attente de publication`);
    } else if (action === 'express-maintenir') {
      // Lève le signalement : l'express circule jusqu'au Nid d'Aigle malgré
      // la plage limitée (aucun horaire n'est inventé). Sa descente appariée,
      // express elle aussi, redescend donc bien du Nid d'Aigle.
      c.terminus = 'nid-daigle';
      stageCirculationEtRafraichit(c, `express TRAIN ${numero} maintenu jusqu'au Nid d'Aigle`);
      toast(`Express TRAIN ${numero} maintenu jusqu'au Nid d'Aigle, en attente de publication`);
    } else if (action === 'retard-plus' || action === 'retard-moins') {
      c.retard_min = retardAjuste(c.retard_min, action === 'retard-plus' ? 1 : -1);
      stageCirculationEtRafraichit(c, `retard TRAIN ${numero} → +${c.retard_min} min`);
    } else if (action === 'retard-saisi') {
      const minutes = Number((cible as HTMLInputElement).value);
      const refus = refusRetard(minutes);
      if (refus !== null) {
        toast(refus);
        rendreCirculations(); // remet la valeur en cours
        return;
      }
      if (minutes === c.retard_min) return;
      c.retard_min = minutes;
      stageCirculationEtRafraichit(c, `retard TRAIN ${numero} → +${c.retard_min} min`);
    } else if (action === 'motif') {
      const v = (cible as HTMLSelectElement).value;
      c.motif = v === '—' ? null : v;
      stageCirculationEtRafraichit(c, `motif TRAIN ${numero} → ${v}`);
    }
  };
  // Un retard tapé puis un clic direct sur un bouton du tableau : quitter le
  // champ redessinerait la ligne sous le doigt, et le clic serait perdu. Le
  // champ garde donc le focus, et sa valeur est prise juste avant le bouton.
  const retardEnSaisie = (): HTMLInputElement | null => {
    const actif = document.activeElement;
    return actif instanceof HTMLInputElement && actif.dataset.action === 'retard-saisi'
      ? actif
      : null;
  };
  tbody.addEventListener('mousedown', (e) => {
    if (retardEnSaisie() && (e.target as HTMLElement).closest('button[data-action]')) {
      e.preventDefault();
    }
  });
  tbody.addEventListener('click', (e) => {
    const bouton = (e.target as HTMLElement).closest('button[data-action]');
    if (!bouton) return;
    const saisie = retardEnSaisie();
    if (saisie) surAction(saisie);
    surAction(bouton as HTMLElement);
  });
  tbody.addEventListener('change', (e) => {
    const champ = (e.target as HTMLElement).closest('select[data-action], input[data-action]');
    if (champ) surAction(champ as HTMLElement);
  });
}

/**
 * Les DEUX barres de date : celle de Circulations (sans suffixe) et celle de
 * Places (« -pl »). Une seule date affichée (`dateSel`), un seul chemin de
 * navigation (`allerDate`) — les barres ne sont que deux fenêtres dessus.
 *
 * Places a la sienne parce que la CAISSE n'a pas l'onglet Circulations : sans
 * elle, le guichet ne pourrait déclarer que le jour même, et pas préparer le
 * lendemain.
 */
const SUFFIXES_BARRE_DATE = ['', '-pl'] as const;

function brancheBarreDate(suffixe: string): void {
  $(`btn-jour-prec${suffixe}`).addEventListener('click', () => void changeDate(-1));
  $(`btn-jour-suiv${suffixe}`).addEventListener('click', () => void changeDate(1));
  $(`chip-auj${suffixe}`).addEventListener('click', () => void allerDate(dateISO(0)));
  $(`chip-dem${suffixe}`).addEventListener('click', () => void allerDate(dateISO(1)));
  $(`date-picker${suffixe}`).addEventListener('change', (e) => {
    void allerDate((e.target as HTMLInputElement).value);
  });
}

/**
 * Remet les deux barres sur `dateSel`. Appelée à chaque navigation ET dans
 * les deux rendus : un rendu qui sort tôt (pas de grille, pas de droit) ne
 * doit pas laisser une barre afficher une date qui n'est plus la bonne.
 */
function majBarresDate(): void {
  for (const suffixe of SUFFIXES_BARRE_DATE) {
    ($(`date-picker${suffixe}`) as HTMLInputElement).value = dateSel;
    $(`chip-auj${suffixe}`).classList.toggle('on', dateSel === dateISO(0));
    $(`chip-dem${suffixe}`).classList.toggle('on', dateSel === dateISO(1));
  }
}

async function changeDate(decalage: number): Promise<void> {
  // Arithmétique en UTC pur : la même que la barre du bulletin (barre-date.ts).
  await allerDate(decaleDate(dateSel, decalage));
}

/**
 * Change de date SANS échec muet : la date affichée ne bouge que si le
 * chargement a réussi — sinon les actions (suppression, terminus…)
 * s'appliqueraient à une date différente de celle qui est à l'écran.
 */
async function allerDate(date: string): Promise<void> {
  if (!date) {
    // Champ vidé : on ne bouge pas, mais on le dit et on remet la date réelle
    majBarresDate();
    toast('Date invalide — la journée affichée est inchangée');
    return;
  }
  const precedente = dateSel;
  try {
    dateSel = date; // les chargements concurrents comparent à cette valeur
    const nouveau = await provider.getJour(date, { creerSiAbsent: true, avecCommanditaire: true });
    if (dateSel !== date) return; // une navigation plus récente a pris le relais
    joursPublies.set(date, copieJour(nouveau)); // état EN BASE de la nouvelle date
    jour = nouveau;
    rafraichitJourEffectif(); // les modifications en attente pour CETTE date réapparaissent
    // Vidée AVANT la lecture : sans cela, le tableau de la nouvelle date
    // afficherait un instant le remplissage de la précédente.
    affluenceJour = [];
    await chargeAffluence(date);
    majBarresDate();
    rendreCirculations();
    // La caisse n'a QUE cet onglet : sans ce rendu, sa liste resterait sur la
    // date précédente pendant que sa barre affiche la nouvelle.
    rendreAffluence();
    // Sans ce recalcul, la barre gardait le compte de la date précédente et
    // ne se réveillait qu'à la première écriture — d'où le saut brutal.
    if (referenceFixee) recalculeEcarts();
  } catch (erreur) {
    if (dateSel === date) {
      dateSel = precedente;
      majBarresDate();
      rendreCirculations(); // remet en-tête, service et bascule sur la date réelle
      rendreAffluence(); // idem pour la liste des places
      if (referenceFixee) recalculeEcarts();
    }
    erreurVersToast(erreur);
  }
}

function exporteCsv(): void {
  const grille = grilleDuJour();
  if (!grille || !jour) return;
  const lignes = [
    [
      'date',
      'train',
      'sens',
      'heure',
      'express',
      'facultatif',
      'actif',
      'sans_voyageurs',
      'rame',
      'terminus',
      'statut',
      'retard_min',
      'motif',
    ].join(';'),
  ];
  for (const rotation of rotationsDeGrille(grille)) {
    for (const t of [rotation.montee, rotation.descente]) {
      if (!t) continue;
      const c = circulationDe(t.numero);
      if (!c) continue;
      const circMontee = c.sens === 'montee' ? c : circulationDe(t.numero - 1);
      lignes.push(
        [
          dateSel,
          `TRAIN ${c.numero}`,
          c.sens,
          formatHeure(heureVersSecondes(t.passages[0]?.d ?? t.passages[0]?.a ?? '00:00')),
          t.express ? 'oui' : '',
          c.facultatif ? 'oui' : '',
          c.facultatif ? (c.facultatif_actif ? 'oui' : 'non') : '',
          c.sans_voyageurs ? 'oui' : '',
          circMontee?.rame ?? c.rame,
          c.terminus,
          c.statut,
          String(c.retard_min),
          c.motif ?? '',
        ].join(';'),
      );
    }
  }
  const blob = new Blob([`﻿${lignes.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `circulations-${dateSel}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

// ---------------------------------------------------------------------------
// Onglet Messages (traduction EN automatique : Edge Function + repli local)
// ---------------------------------------------------------------------------

/** Avertit l'agent que l'anglais n'a pas pu être produit automatiquement. */
function afficheAvertissementTraduction(visible: boolean): void {
  $('msg-trad-avert').style.display = visible ? '' : 'none';
}

let traductionId = 0;
function lanceTraduction(): void {
  const fr = ($('msg-fr') as HTMLInputElement).value.trim();
  if (traductionManuelle) return; // le texte EN a été retouché à la main
  if (!fr) {
    ($('msg-en') as HTMLInputElement).value = '';
    afficheAvertissementTraduction(false);
    return;
  }
  window.clearTimeout(traductionId);
  traductionId = window.setTimeout(() => {
    void provider.traduire(fr).then((en) => {
      if (traductionManuelle) return;
      // Service indisponible (null) : repli dictionnaire ; s'il ne connaît
      // pas la phrase, on laisse VIDE — jamais de faux anglais.
      const traduit = en ?? traductionLocale(fr);
      ($('msg-en') as HTMLInputElement).value = traduit;
      afficheAvertissementTraduction(traduit === '');
      majVerdictLargeur(); // l'anglais compte dans la largeur du bandeau
    });
  }, 500);
}

function libelleCible(m: Message): string {
  if (m.cible_type === 'gares') {
    return (m.gares ?? []).map((g) => nomDeGare(g)).join(', ') || 'Gares…';
  }
  if (m.cible_type === 'train') return `TRAIN ${m.train_numero}`;
  return 'Toutes les gares';
}

function nomDeGare(id: string): string {
  // Toutes les grilles, pas la première : Mont Lachat n'est que dans celles
  // qui le desservent.
  for (const grille of grilles) {
    const gare = grille.gares.find((g) => g.id === id);
    if (gare) return gare.nom;
  }
  return id;
}

// ---------------------------------------------------------------------------
// §6 — TRAINS COMPLETS, la carte du guichet (onglet Bandeau)
// ---------------------------------------------------------------------------
// Elle ne vit pas dans l'onglet Circulations : la caisse ne le voit pas
// (`onglets_par_role`, décision du 06/09/2026) et il n'est pas question de le
// lui ouvrir. Ce dont le guichet a besoin, ce n'est pas la ligne entière —
// c'est la liste de SES prochains départs.

/**
 * Gare du poste de caisse, retenue LOCALEMENT. `profils` n'a aucune notion de
 * gare et on n'en invente pas une dans ce lot : le poste de caisse est fixe,
 * son navigateur est donc le bon endroit pour s'en souvenir.
 */
const CLE_GARE_CAISSE = 'tmb-gare-caisse';
/** Valeur du `<option>` « Toutes les gares » — jamais un identifiant de gare. */
const TOUTES_LES_GARES = '*';

/**
 * Gare du poste, `null` pour « toutes ». Retenue LOCALEMENT : `profils` n'a
 * aucune notion de gare et ce lot n'en invente pas une. Le poste de caisse
 * est fixe, son navigateur est donc le bon endroit pour s'en souvenir ; la
 * supervision, elle, garde la vue d'ensemble par défaut.
 */
function gareCaisse(): GareId | null {
  try {
    const memorisee = localStorage.getItem(CLE_GARE_CAISSE);
    if (memorisee && ORDRE_GARES.includes(memorisee as GareId)) return memorisee as GareId;
  } catch {
    // stockage indisponible (navigation privée, quota) : la vue d'ensemble
    // suffit, l'onglet reste utilisable.
  }
  return null;
}

function retientGareCaisse(gare: GareId | null): void {
  try {
    if (gare === null) localStorage.removeItem(CLE_GARE_CAISSE);
    else localStorage.setItem(CLE_GARE_CAISSE, gare);
  } catch {
    // idem : ne rien retenir vaut mieux que refuser le changement de gare.
  }
}

/**
 * Liste des prochains départs de la gare choisie, avec le même sélecteur à
 * trois positions que l'onglet Circulations. Rendue à chaque changement
 * d'affluence pour que les deux surfaces restent d'accord.
 */
/** Une ligne de l'onglet « Places », prête à rendre. */
interface LigneAffluence {
  numero: number;
  nature: NatureCirculation;
  /** Libellé libre, pour que le guichet lise le même nom que la gare. */
  libelle: string | null;
  sens: Sens;
  express: boolean;
  rame: string;
  destination: GareId;
  /** Heure retenue : départ de la gare filtrée, sinon départ de l'origine. */
  depart_s: number;
  statut: Circulation['statut'];
  retard_min: number;
}

/**
 * Le guichet peut-il retarder ou supprimer sur la date AFFICHÉE ? Le jour même
 * seulement : la base refuse les autres dates.
 */
function peutPerturber(): boolean {
  return aLeDroit(roles, 'circulations.perturbation') && dateSel === dateISO(0);
}

/**
 * Les trains du jour qui prennent encore des voyageurs, dans l'ordre de leur
 * heure de départ.
 *
 * `trainsDuJour()` écarte déjà les courses à vide et les facultatifs non
 * activés. Restent à écarter ici : les SUPPRIMÉS — un train supprimé n'a plus
 * de places à déclarer, il a déjà disparu pour le voyageur — et les départs
 * PASSÉS, pour la même raison.
 *
 * Sans filtre de gare, l'heure est celle du départ de l'ORIGINE ; avec un
 * filtre, celle du départ de cette gare, et les trains qui ne la desservent
 * pas disparaissent (un express ne s'arrête ni à Voza ni à Bellevue).
 */
function lignesAffluence(gare: GareId | null, maintenant_s: number): LigneAffluence[] {
  const grille = grilleDuJour();
  if (!grille || !jour) return [];
  const lignes: LigneAffluence[] = [];
  // Au guichet, un train supprimé reste dans la liste (il faut pouvoir le
  // rétablir), et un train dont l'heure vient de passer aussi (c'est là qu'on
  // constate son retard).
  const perturbable = peutPerturber();
  for (const train of trainsDuJour(grille, jour)) {
    if (train.statut === 'supprime' && !perturbable) continue;
    // COURSE FERMÉE : exclue du guichet (décision de l'exploitant du
    // 10/09/2026, élargie le 12/09). Elle est affrétée, ses places ne se
    // vendent pas au comptoir — déclarer « complet » sur un train privé
    // n'aurait aucun sens pour le voyageur qui lit l'écran.
    //
    // Le critère est l'ACCÈS, plus la NATURE : un spécial `mixte` garde une
    // partie de sa rame en vente et doit donc rester au guichet, tandis qu'un
    // TRAIN 11 de GRILLE affrété doit en sortir. `nature === 'special'` se
    // trompait dans les deux sens.
    //
    // La déclaration d'affluence existante, elle, N'EST PAS EFFACÉE quand on
    // privatise : elle est seulement masquée, et reparaît telle quelle si le
    // train redevient public. ÉCART ASSUMÉ avec la réinitialisation d'une
    // journée, qui refuse au contraire de reconduire un « complet » (« cela
    // affirmerait un fait que personne n'a constaté depuis »). La différence
    // est le temps écoulé : ici le guichet a compté ses places il y a une
    // heure et l'affrètement peut être annulé dans la foulée ; là, on parle
    // d'une journée entière régénérée. Ce n'est pas un oubli — décision de
    // l'exploitant du 12/09/2026.
    if (courseFermee(train)) continue;
    const destination = terminusReel(train);
    if (destination === null) continue;
    const passage = gare === null ? train.passages[0] : train.passages.find((x) => x.gare === gare);
    const depart_s = passage?.depart_s ?? null;
    if (depart_s === null) continue; // gare non desservie, ou terminus d'arrivée
    if (depart_s < maintenant_s) {
      if (!perturbable || !encoreModifiable(depart_s, train.retard_min, maintenant_s)) continue;
    }
    lignes.push({
      numero: train.numero,
      nature: train.nature,
      libelle: train.libelle,
      sens: train.sens,
      express: train.express,
      rame: train.rame,
      destination,
      depart_s,
      statut: train.statut,
      retard_min: train.retard_min,
    });
  }
  return lignes.sort((a, b) => a.depart_s - b.depart_s);
}

/** « 14:07 » à partir d'un horodatage ISO, ou '' s'il est absent. */
function heureSignature(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleTimeString('fr-FR', {
        timeZone: 'Europe/Paris',
        hour: '2-digit',
        minute: '2-digit',
      });
}

/**
 * L'onglet « Places ». Le SEUL endroit où le remplissage se déclare, pour la
 * supervision comme pour le guichet.
 */
function rendreAffluence(): void {
  const panneau = document.getElementById('t-affluence');
  if (!panneau) return;
  // Le droit vient de la matrice, alignée sur RLS. Sans lui l'onglet n'est
  // même pas dans la barre (`ongletsVisibles`) : ce garde-fou-ci évite de
  // calculer un contenu que personne ne verra.
  if (!aLeDroit(roles, 'affluence')) return;

  const grille = grilleDuJour();
  const gare = gareCaisse();

  // La barre de date d'abord : elle doit rester juste même quand tout ce qui
  // suit sort par un état vide.
  majBarresDate();
  const enTete = enTeteAffluence(dateSel, dateISO(0));
  $('affluence-jour').textContent = enTete.titre;

  // Qui peut encore déclarer, et sinon pourquoi. Le vrai verrou est RLS : ce
  // calcul ne fait que l'annoncer AVANT le clic, plutôt qu'après l'erreur.
  const etatSaisie = saisieAffluenceCourante();
  const bandeau = $('affluence-bandeau');
  bandeau.textContent = etatSaisie.bandeau ?? '';
  bandeau.hidden = etatSaisie.bandeau === null;
  if (etatSaisie.bandeau === BANDEAU_JOURNEE_A_OUVRIR_CAISSE) {
    bandeau.insertAdjacentHTML(
      'beforeend',
      ' <button class="leger" id="btn-ouvrir-journee">Ouvrir la journée</button>',
    );
  }

  // « Toutes les gares » en tête : c'est le défaut, et c'est la vue de
  // l'exploitation. Un poste de caisse se règle une fois sur sa gare.
  const selecteur = $('affluence-gare') as HTMLSelectElement;
  const gares = grille?.gares ?? [];
  const attendu = gares.map((g) => `${g.id}|${g.nom}`).join(',');
  if (selecteur.dataset.gares !== attendu) {
    selecteur.dataset.gares = attendu;
    selecteur.innerHTML =
      `<option value="${TOUTES_LES_GARES}">Toutes les gares</option>` +
      gares.map((g) => `<option value="${echapper(g.id)}">${echapper(g.nom)}</option>`).join('');
  }
  selecteur.value = gare ?? TOUTES_LES_GARES;

  rendBlocSansTrain();
  // Le guichet lit la journée PUBLIÉE : un brouillon ne ferme pas la vente.
  if (sansExploitationLe(paramsBase?.jours_sans_exploitation, dateSel)) {
    bandeau.textContent =
      'Aucun train ne circule ce jour : les gares et le site l’annoncent à la place des horaires.';
    bandeau.hidden = false;
  }

  const liste = $('liste-affluence');
  const pose = (html: string): void => {
    // Redessiné à chaque minute et à chaque signal temps réel : on ne touche
    // au DOM que si quelque chose a VRAIMENT changé, sinon la liste
    // clignoterait sous les doigts de l'agent.
    if (liste.innerHTML !== html) liste.innerHTML = html;
  };

  if (jour?.hors_saison) {
    // État vide HONNÊTE : la ligne ne circule pas ce jour-là, il n'y a rien à
    // déclarer et personne n'a rien oublié d'ouvrir.
    bandeau.hidden = true;
    pose('<div class="vide">Hors saison : aucun train ne circule ce jour.</div>');
    return;
  }
  if (!grille || !jour) {
    bandeau.hidden = true;
    pose('<div class="vide">Aucun service ce jour.</div>');
    return;
  }

  // Journée non ouverte : la liste reste AFFICHÉE, en lecture seule. La
  // caisse doit voir les trains de la date qu'elle prépare — refuser
  // d'écrire n'est pas refuser de montrer — et le bandeau dit qui l'ouvre.
  const maintenant = enTete.aujourdhui ? maintenantS() : 0;
  const lignes = lignesAffluence(gare, maintenant);
  if (lignes.length === 0) {
    pose(
      `<div class="vide">${echapper(
        messageAucunDepart(dateSel, dateISO(0), gare === null ? null : nomDeGare(gare)),
      )}</div>`,
    );
    return;
  }

  const tousLesTrains = trainsPourLibelle();
  // `disabled` sur chaque bouton : un sélecteur qui a l'air cliquable et ne
  // fait rien est pire qu'un sélecteur éteint. Le gestionnaire refuse aussi
  // (un attribut se retire dans l'inspecteur, pas le contrôle).
  const verrou = etatSaisie.saisie ? '' : ' disabled';
  const perturbable = peutPerturber();

  pose(
    lignes
      .map((l) => {
        const declaration = affluenceJour.find((a) => a.numero === l.numero);
        const niveau = declaration?.niveau ?? null;
        // « TRAIN 9 » : le libellé CANONIQUE. « T9 » n'existe que sur
        // l'écran de gare, où la place manque — jamais en supervision.
        const nom = libelleTrain(
          { numero: l.numero, nature: l.nature, libelle: l.libelle },
          tousLesTrains,
        );
        const machine = machineDe(l.rame);
        const quand = heureSignature(declaration?.maj_le);
        const qui = declaration?.maj_par ?? '';
        // Deux rôles écrivent au même endroit : chacun doit voir la main de
        // l'autre, sinon on se contredit sans le savoir.
        const signature =
          niveau === null || (qui === '' && quand === '')
            ? ''
            : `<span class="signature">${echapper(qui)}${qui && quand ? ' · ' : ''}${quand}</span>`;
        // Plus de places à vendre : train supprimé, ou déjà parti.
        const enVente = l.statut !== 'supprime' && l.depart_s + l.retard_min * 60 >= maintenant;
        return `<div class="ligne-affluence${niveau && enVente ? ` aff-${niveau}` : ''}${
          l.statut === 'supprime' ? ' supprime' : ''
        }">
        <span class="h">${formatHeure(l.depart_s)}</span>
        <span class="sens-tag ${l.sens === 'montee' ? 'up' : 'down'}">${l.sens === 'montee' ? '↗' : '↙'}</span>
        <b>${echapper(nom)}</b>
        <span class="p" style="background:${couleurSure(machine.couleur)};${
          anneauSur(machine.cercle) ? `box-shadow:0 0 0 2px ${anneauSur(machine.cercle)};` : ''
        }"></span>
        <span class="dest">${echapper(nomDeGare(l.destination))}</span>
        ${l.express ? '<span class="exp-tag-affluence">EXPRESS</span>' : ''}
        <span class="spacer"></span>
        ${perturbable ? commandesPerturbation(l, etatSaisie.saisie) : ''}
        ${enVente ? signature : ''}
        ${
          enVente
            ? `<span class="seg seg-affluence">
          <button class="${niveau === null ? 'on-places' : ''}" data-affluence="aucune" data-numero="${l.numero}"${verrou}>Places</button>
          <button class="${niveau === 'limite' ? 'on-limite' : ''}" data-affluence="limite" data-numero="${l.numero}"${verrou}>Dernières places</button>
          <button class="${niveau === 'complet' ? 'on-complet' : ''}" data-affluence="complet" data-numero="${l.numero}"${verrou}>Complet</button>
        </span>`
            : ''
        }
      </div>`;
      })
      .join(''),
  );
  // Aperçu « voir comme » : ce rendu est atteignable sans passer par
  // rendreTout() (barre de date, filtres du journal, qui restent actifs en
  // lecture). Le verrou d’interface se repose donc ici aussi.
  verrouilleApercu();
}

/** Badge d'état et boutons du guichet, sur une ligne de l'onglet Places. */
function commandesPerturbation(l: LigneAffluence, ouverte: boolean): string {
  const bouton = (geste: GestePerturbation, texte: string): string =>
    `<button class="leger" data-perturbation="${geste}" data-numero="${l.numero}"${
      ouverte ? '' : ' disabled'
    }>${texte}</button>`;
  if (l.statut === 'supprime') {
    return `<span class="perturb"><b class="etat-supprime">Supprimé</b>${bouton('ok', 'Rétablir')}</span>`;
  }
  if (l.statut === 'retard') {
    return `<span class="perturb"><b class="etat-retard">+${l.retard_min} min</b>${bouton(
      'retard',
      'Modifier',
    )}${bouton('ok', 'Rétablir')}${bouton('supprime', 'Supprimer')}</span>`;
  }
  return `<span class="perturb">${bouton('retard', 'Retard')}${bouton('supprime', 'Supprimer')}</span>`;
}

/**
 * GUICHET : retarder, supprimer, rétablir (docs/01 §2.14). Écriture IMMÉDIATE,
 * hors brouillon, comme le remplissage : la caisse est seule, des voyageurs
 * attendent sur le quai. La fenêtre de confirmation tient lieu de « Publier ».
 */
type GestePerturbation = Perturbation['statut'];

function branchePerturbation(): void {
  let enCours: { date: string; numero: number; geste: GestePerturbation } | null = null;
  const minutes = $('perturb-minutes') as HTMLInputElement;
  const motif = $('perturb-motif') as HTMLSelectElement;
  const paire = $('perturb-paire') as HTMLInputElement;
  const montre = (id: string, oui: boolean): void => {
    $(id).style.display = oui ? '' : 'none';
  };
  const refuse = (texte: string): void => {
    $('perturb-refus').textContent = texte;
    montre('perturb-refus', texte !== '');
  };
  const nomDe = (c: Circulation): string =>
    libelleTrain({ numero: c.numero, nature: c.nature, libelle: c.libelle }, trainsPourLibelle());
  const ferme = (): void => {
    enCours = null;
    montre('modale-perturbation', false);
  };

  const ouvre = (numero: number, geste: GestePerturbation): void => {
    const c = circulationDe(numero);
    if (!c || !peutPerturber() || !saisieAffluenceCourante().saisie) return;
    enCours = { date: dateSel, numero, geste };
    const verbe = { ok: 'Rétablir', retard: 'Retarder', supprime: 'Supprimer' }[geste];
    $('perturb-titre').textContent =
      geste === 'ok' ? `Remettre le ${nomDe(c)} à l’heure` : `${verbe} le ${nomDe(c)}`;
    montre('perturb-champ-minutes', geste === 'retard');
    montre('perturb-champ-motif', geste !== 'ok');
    minutes.value = String(c.retard_min > 0 ? c.retard_min : 10);
    motif.innerHTML = optionsMotifs(c.motif);
    // La descente appariée : proposée avec la montée. Cochée pour une
    // suppression (la rame ne redescendra pas), pas pour un retard, qui peut
    // se rattraper en haut.
    const descente = c.sens === 'montee' ? circulationDe(numero + 1) : null;
    const utile =
      descente?.sens === 'descente' &&
      (geste === 'ok' ? descente.statut !== 'ok' : descente.statut !== 'supprime');
    montre('perturb-champ-paire', utile);
    paire.checked = utile && geste !== 'retard';
    $('perturb-paire-texte').textContent =
      utile && descente ? `${verbe} aussi la descente (${nomDe(descente)})` : '';
    refuse('');
    montre('modale-perturbation', true);
    (geste === 'retard'
      ? minutes
      : geste === 'supprime'
        ? motif
        : $('btn-perturb-valider')
    ).focus();
  };

  $('liste-affluence').addEventListener('click', (e) => {
    const bouton = (e.target as HTMLElement).closest<HTMLElement>('button[data-perturbation]');
    if (!bouton) return;
    ouvre(Number(bouton.dataset.numero), bouton.dataset.perturbation as GestePerturbation);
  });
  $('btn-perturb-annuler').addEventListener('click', ferme);
  $('modale-perturbation').addEventListener('click', (e) => {
    if (e.target === $('modale-perturbation')) ferme();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && enCours !== null) ferme();
  });

  $('form-perturbation').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!enCours) return;
    const { date, numero, geste } = enCours;
    const demande: Perturbation = {
      numeros: paire.checked ? [numero, numero + 1] : [numero],
      statut: geste,
      retard_min: geste === 'retard' ? Number(minutes.value) : 0,
      motif: geste === 'ok' || motif.value === '—' ? null : motif.value,
    };
    const refus = refusPerturbation(demande);
    if (refus !== null) {
      refuse(refus);
      return;
    }
    const valider = $('btn-perturb-valider') as HTMLButtonElement;
    valider.disabled = true;
    void provider
      .declarerPerturbation(date, demande)
      .then(async () => {
        ferme();
        afficheEchecPublication([]);
        toast('C’est enregistré — les écrans et le site se mettent à jour');
        if (dateSel === date) await allerDate(date); // relit la base
      })
      // La fenêtre reste OUVERTE avec la cause : rien n'a changé en gare.
      .catch((erreur: unknown) => {
        refuse(
          `Non enregistré : ${erreur instanceof Error ? erreur.message : String(erreur)}. Les écrans n’ont pas changé.`,
        );
      })
      .finally(() => {
        valider.disabled = false;
      });
  });

  // Ouvrir la journée : un geste explicite, jamais un effet de la lecture.
  $('affluence-bandeau').addEventListener('click', (e) => {
    const bouton = (e.target as HTMLElement).closest<HTMLButtonElement>('#btn-ouvrir-journee');
    if (!bouton || !peutPerturber()) return;
    bouton.disabled = true;
    const date = dateSel;
    void provider
      .genererJour(date)
      .then(() => (dateSel === date ? allerDate(date) : undefined))
      .catch((erreur: unknown) => {
        bouton.disabled = false;
        erreurVersToast(erreur);
      });
  });
}

function brancheAffluence(): void {
  // Même câblage que Circulations, même `allerDate` : la caisse navigue dans
  // les jours sans avoir l'onglet Circulations.
  brancheBarreDate('-pl');
  $('affluence-gare').addEventListener('change', (e) => {
    const choix = (e.target as HTMLSelectElement).value;
    retientGareCaisse(choix === TOUTES_LES_GARES ? null : (choix as GareId));
    rendreAffluence();
  });
  // La liste dépend de l'HEURE : un train dont le départ vient de passer n'a
  // plus de places à déclarer et doit disparaître de lui-même. Une minute
  // suffit — `rendreAffluence` ne touche au DOM que si le rendu a changé,
  // donc ce battement ne fait rien la plupart du temps.
  window.setInterval(rendreAffluence, 60_000);
  branchePerturbation();
  $('liste-affluence').addEventListener('click', (e) => {
    const bouton = (e.target as HTMLElement).closest('button[data-affluence]');
    if (!bouton) return;
    const numero = Number((bouton as HTMLElement).dataset.numero);
    const demande = (bouton as HTMLElement).dataset.affluence;
    if (!numero || !demande) return;
    void changeAffluence(numero, demande === 'aucune' ? null : (demande as NiveauAffluence));
  });
}

function rendreMessages(): void {
  $('badge-msgs').textContent = String(messages.filter((m) => m.actif).length);
  $('liste-msgs').innerHTML = messages
    .map(
      (m) => `
    <div class="msg${editionMessageId === m.id ? ' en-edition' : ''}">
      <div class="prio ${m.priorite === 'importante' ? 'imp' : 'norm'}"></div>
      <div class="corps">
        <div class="fr">${echapper(m.texte_fr)}</div>
        <div class="en">${echapper(m.texte_en)}</div>
        <div class="cibles">
          <span class="chip-gare ${m.cible_type === 'toutes' ? 'toutes' : m.cible_type === 'train' ? 'train' : ''}">${echapper(libelleCible(m))}</span>
          ${m.priorite === 'importante' ? '<span class="chip-gare fixe">Seul à l’écran</span>' : ''}
          ${m.expire_at ? `<span class="chip-gare">expire ${new Date(m.expire_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</span>` : ''}
        </div>
      </div>
      <button class="leger" data-modifier="${m.id}">Modifier</button>
      <button class="leger" data-retirer="${m.id}">Retirer</button>
    </div>`,
    )
    .join('');
  // L'aperçu montre le CYCLE : ajouter, retirer ou changer la priorité d'un
  // message le recompose. Sans ce rappel, l'aperçu resterait sur l'ancien jeu
  // jusqu'au prochain réglage de vitesse.
  if (params) majApercuTicker(vitesseTickerValide(params.vitesse_ticker_px_s));
}

/** Les raccourcis d'expiration remplissent le champ date : ce qui est affiché est ce qui sera enregistré. */
function appliqueRaccourciExpiration(): void {
  const choix = ($('msg-expire') as HTMLSelectElement).value;
  const champ = $('msg-expire-date') as HTMLInputElement;
  champ.style.display = choix === '' ? 'none' : '';
  if (choix === '' || choix === 'date') {
    if (choix === '') champ.value = '';
    return;
  }
  const quand = new Date();
  if (choix === 'soir') {
    quand.setHours(21, 0, 0, 0);
    // Après 21:00, « ce soir » viserait une heure passée : le message
    // n'apparaîtrait sur aucun écran. On bascule au soir suivant.
    if (quand.getTime() <= Date.now()) quand.setDate(quand.getDate() + 1);
  }
  if (choix === '1h') quand.setTime(quand.getTime() + 3_600_000);
  if (choix === '3h') quand.setTime(quand.getTime() + 3 * 3_600_000);
  champ.value = isoVersDatetimeLocal(quand.toISOString());
  ($('msg-expire') as HTMLSelectElement).value = 'date'; // la date fait foi
}

/** Lit l'état complet du formulaire (source de vérité unique à l'enregistrement). */
function formulaireMessage(): FormulaireMessage {
  return {
    texte_fr: ($('msg-fr') as HTMLInputElement).value,
    texte_en: ($('msg-en') as HTMLInputElement).value,
    cible_type: ($('msg-cible') as HTMLSelectElement).value as Message['cible_type'],
    gares: Array.from(document.querySelectorAll<HTMLInputElement>('#msg-gares input:checked')).map(
      (i) => i.value as GareId,
    ),
    train_numero: Number(($('msg-train') as HTMLSelectElement).value) || null,
    priorite: ($('msg-prio') as HTMLSelectElement).value as Message['priorite'],
    expire_local: ($('msg-expire-date') as HTMLInputElement).value,
  };
}

/** Remplit le formulaire depuis un message (édition) ou le vide (nouveau). */
function remplitFormulaireMessage(f: FormulaireMessage | null): void {
  const vide: FormulaireMessage = {
    texte_fr: '',
    texte_en: '',
    cible_type: 'toutes',
    gares: [],
    train_numero: null,
    priorite: 'normale',
    expire_local: '',
  };
  const v = f ?? vide;
  ($('msg-fr') as HTMLInputElement).value = v.texte_fr;
  ($('msg-en') as HTMLInputElement).value = v.texte_en;
  ($('msg-cible') as HTMLSelectElement).value = v.cible_type;
  ($('msg-prio') as HTMLSelectElement).value = v.priorite;
  ($('msg-expire-date') as HTMLInputElement).value = v.expire_local;
  ($('msg-expire') as HTMLSelectElement).value = v.expire_local ? 'date' : '';
  $('msg-expire-date').style.display = v.expire_local ? '' : 'none';
  majChampsCible(v.cible_type, v.train_numero);
  for (const case_ of document.querySelectorAll<HTMLInputElement>('#msg-gares input')) {
    case_.checked = v.gares.includes(case_.value as GareId);
  }
  // Le formulaire vient d'être rempli SANS frappe : le verdict de largeur doit
  // suivre, sinon il resterait celui du message précédent.
  majVerdictLargeur();
}

/** Affiche les champs de la cible choisie et (re)construit la liste des trains. */
function majChampsCible(cible: Message['cible_type'], trainSelectionne: number | null): void {
  $('msg-gares').style.display = cible === 'gares' ? '' : 'none';
  $('msg-train').style.display = cible === 'train' ? '' : 'none';
  if (cible !== 'train') return;
  // Trains de la grille du JOUR AFFICHÉ (et non toujours la première grille)
  const g = grilleDuJour() ?? grilles[0] ?? null;
  // … et seulement ceux qui CIRCULENT ce jour-là : le TRAIN 20 du samedi
  // n'est pas une cible un lundi (il retombe alors sur « hors grille de cette
  // date » s'il était déjà la cible du message).
  const trains = [...(g?.montees ?? []), ...(g?.descentes ?? [])]
    .filter((t) => circuleLe(t, dateSel))
    .sort((a, b) => a.numero - b.numero);
  const options = trains.map((t) => {
    const heure = formatHeure(heureVersSecondes(t.passages[0]?.d ?? t.passages[0]?.a ?? '00:00'));
    return `<option value="${t.numero}" ${t.numero === trainSelectionne ? 'selected' : ''}>TRAIN ${t.numero} — ${heure} ${t.numero % 2 === 1 ? '↗' : '↙'}${t.express ? ' (Express)' : ''}</option>`;
  });
  // Train du message absent de cette grille (autre service à cette date) :
  // on le garde en tête, sinon le select retomberait sur le premier train et
  // l'enregistrement recyclerait silencieusement la cible vers celui-ci.
  if (trainSelectionne !== null && !trains.some((t) => t.numero === trainSelectionne)) {
    options.unshift(
      `<option value="${trainSelectionne}" selected>TRAIN ${trainSelectionne} — hors grille de cette date</option>`,
    );
  }
  ($('msg-train') as HTMLSelectElement).innerHTML = options.join('');
}

function annuleEditionMessage(): void {
  editionMessageId = null;
  traductionManuelle = false;
  afficheAvertissementTraduction(false);
  remplitFormulaireMessage(null);
  $('btn-msg').textContent = 'Ajouter';
  $('btn-msg-annuler').style.display = 'none';
  rendreMessages();
}

/** Cases à cocher des gares cibles, avec les noms de la charte (grilles chargées). */
function rendreCasesGares(): void {
  const cochees = new Set(
    Array.from(document.querySelectorAll<HTMLInputElement>('#msg-gares input:checked')).map(
      (i) => i.value,
    ),
  );
  $('msg-gares').innerHTML = garesDesGrilles(...grilles)
    .map(
      (g) =>
        `<label><input type="checkbox" value="${g}" ${cochees.has(g) ? 'checked' : ''} /> ${echapper(nomDeGare(g))}</label>`,
    )
    .join('');
}

/** Gares où déclarer un poste (onglet Écrans) ; le choix en cours est conservé. */
function rendreGaresDeclaration(): void {
  const selGare = $('decl-gare') as HTMLSelectElement;
  const choisie = selGare.value;
  selGare.innerHTML = garesDesGrilles(...grilles)
    .map((g) => `<option value="${g}">${echapper(nomDeGare(g))}</option>`)
    .join('');
  if (choisie) selGare.value = choisie;
}

/** Sélecteur « Modèle… » du formulaire (modèles actifs, groupés par catégorie). */
function rendreSelecteurModeles(): void {
  const actifs = modeles.filter((m) => m.actif);
  const categories = [...new Set(actifs.map((m) => m.categorie))];
  const groupes = categories
    .map(
      (cat) =>
        `<optgroup label="${echapper(cat)}">${actifs
          .filter((m) => m.categorie === cat)
          .map((m) => `<option value="${echapper(m.id)}">${echapper(m.titre)}</option>`)
          .join('')}</optgroup>`,
    )
    .join('');
  ($('msg-modele') as HTMLSelectElement).innerHTML = `<option value="">Modèle…</option>${groupes}`;
}

function initMessages(): void {
  rendreCasesGares(); // reconstruites après chargement des grilles (rendreTout)

  // Choisir un modèle remplit FR et EN ; les textes restent modifiables et
  // la cible / priorité / expiration se choisissent normalement ensuite.
  $('msg-modele').addEventListener('change', () => {
    const select = $('msg-modele') as HTMLSelectElement;
    const modele = modeles.find((m) => m.id === select.value);
    select.value = '';
    if (!modele) return;
    ($('msg-fr') as HTMLInputElement).value = modele.texte_fr;
    ($('msg-en') as HTMLInputElement).value = modele.texte_en;
    traductionManuelle = true; // ne pas écraser l'anglais du modèle
    afficheAvertissementTraduction(modele.texte_en.trim() === '');
    majVerdictLargeur();
    toast(`Modèle « ${modele.titre} » chargé — ajustez le texte si nécessaire`);
  });

  $('msg-cible').addEventListener('change', () => {
    majChampsCible(($('msg-cible') as HTMLSelectElement).value as Message['cible_type'], null);
  });
  $('msg-expire').addEventListener('change', appliqueRaccourciExpiration);
  // Le verdict de largeur suit la frappe, dans les DEUX langues : le bandeau
  // porte « FR • EN » d'un seul tenant, c'est la somme qui doit tenir.
  $('msg-fr').addEventListener('input', lanceTraduction);
  $('msg-fr').addEventListener('input', majVerdictLargeur);
  $('msg-en').addEventListener('input', () => {
    const saisi = ($('msg-en') as HTMLInputElement).value.trim() !== '';
    traductionManuelle = saisi;
    if (saisi) afficheAvertissementTraduction(false); // l'agent a fourni l'anglais
    majVerdictLargeur();
  });
  $('btn-msg-annuler').addEventListener('click', annuleEditionMessage);

  $('btn-msg').addEventListener('click', () => {
    const f = formulaireMessage();
    if (!f.texte_fr.trim()) {
      toast('Saisissez d’abord le message en français');
      return;
    }
    if (f.cible_type === 'gares' && f.gares.length === 0) {
      toast('Cochez au moins une gare, sinon le message ne s’affichera nulle part');
      return;
    }
    // Anglais absent : repli dictionnaire, sinon VIDE (l'écran n'affichera
    // que le français — jamais de faux anglais). L'agent a été averti.
    if (!f.texte_en.trim()) f.texte_en = traductionLocale(f.texte_fr);
    // Le formulaire est la source de vérité : cible et expiration affichées
    // sont exactement celles enregistrées (elles ont été restituées à
    // l'ouverture de l'édition). Mis EN ATTENTE (docs/01 §5.6) : id réel si
    // on modifie un message déjà publié, sinon un id de brouillon temporaire
    // (remplacé par un id définitif à la publication, lors de l'insertion).
    const idCourant = editionMessageId ?? nouvelIdMessageBrouillon();
    const message = messageDepuisFormulaire(f, idCourant);
    brouillonMessages.set(idCourant, message);
    rafraichitMessagesEffectifs();
    bumpEnAttente(
      editionMessageId ? 'message modifié (en attente)' : 'message ajouté (en attente)',
    );
    toast(
      editionMessageId
        ? 'Message modifié, en attente de publication'
        : 'Message en attente de publication',
    );
    annuleEditionMessage();
    rendreMessages();
  });

  $('liste-msgs').addEventListener('click', (e) => {
    const cible = e.target as HTMLElement;
    const idModif = cible.dataset.modifier;
    const idRetrait = cible.dataset.retirer;
    if (idModif) {
      const m = messages.find((x) => x.id === idModif);
      if (!m) return;
      editionMessageId = m.id;
      traductionManuelle = true; // ne pas écraser l'anglais existant
      // Restitution COMPLÈTE : textes, cible (gares/train) et expiration
      remplitFormulaireMessage(valeursFormulaireMessage(m));
      $('btn-msg').textContent = 'Enregistrer';
      $('btn-msg-annuler').style.display = '';
      rendreMessages();
      ($('msg-fr') as HTMLInputElement).focus();
    } else if (idRetrait) {
      if (estIdMessageBrouillon(idRetrait)) {
        // Jamais publié : simple retrait du brouillon, aucune écriture prévue.
        brouillonMessages.delete(idRetrait);
      } else {
        brouillonMessages.set(idRetrait, null); // suppression en attente de publication
      }
      rafraichitMessagesEffectifs();
      if (editionMessageId === idRetrait) annuleEditionMessage();
      bumpEnAttente('message retiré (en attente)');
      rendreMessages();
    }
  });
}

// ---------------------------------------------------------------------------
// Onglet Médias
// ---------------------------------------------------------------------------

function rendreMedias(): void {
  // LE CHAMP PORTE SES BORNES, comme celui de la vitesse du bandeau
  // (`majChampVitessePerso()`) : elles se lisent avant la saisie plutôt que de
  // corriger après. Elles sont POSÉES ICI et non écrites dans le HTML — deux
  // copies divergent, et c'est ce qui s'était produit : `min="5" max="600"`
  // dormait dans `supervision.html` pendant que l'écriture, elle, ne passait
  // par aucun contrôle.
  const dureeHoraires = $('duree-horaires') as HTMLInputElement;
  dureeHoraires.min = String(DUREE_HORAIRES_MIN_S);
  dureeHoraires.max = String(DUREE_HORAIRES_MAX_S);
  dureeHoraires.step = '1';
  dureeHoraires.title = `Entre ${DUREE_HORAIRES_MIN_S} et ${DUREE_HORAIRES_MAX_S} secondes`;
  dureeHoraires.value = String(params?.duree_horaires_s ?? PARAMS_DEFAUT.duree_horaires_s);
  const mode = params?.mode_medias ?? 'alterne';
  ($('mode-alterne') as HTMLInputElement).checked = mode === 'alterne';
  ($('mode-serie') as HTMLInputElement).checked = mode === 'serie';
  // Le récapitulatif décrit ce que verront les écrans : seuls les médias
  // ACTIFS y figurent, dans leur ordre de passage.
  $('recap-cycle').textContent = recapCycle(
    medias.filter((m) => m.actif),
    mode,
    params?.duree_horaires_s ?? 20,
  );

  $('medias').innerHTML = medias
    .map(
      (m, index) => `
    <div class="media">
      <div class="apercu">${
        m.type === 'video'
          ? `<video src="${echapper(m.url)}" muted playsinline></video>`
          : `<img src="${echapper(m.url)}" alt="" />`
      }</div>
      <div class="infos">
        <div class="nom"><span class="rang">${index + 1}</span>${echapper(m.nom)}</div>
        <div class="det">${m.type === 'video' ? 'Vidéo (muette)' : 'Image'}
          <span class="ordre-boutons">
            <button class="leger" data-monter="${m.id}" ${index === 0 ? 'disabled' : ''} title="Passer plus tôt dans le cycle">▲</button>
            <button class="leger" data-descendre="${m.id}" ${index === medias.length - 1 ? 'disabled' : ''} title="Passer plus tard dans le cycle">▼</button>
          </span>
        </div>
        <div class="ligne">
          Durée : <input type="number" min="3" max="120" value="${m.duree_s}" data-duree="${m.id}" /> s
          <label class="switch" style="margin-left:auto"><input type="checkbox" ${m.actif ? 'checked' : ''} data-actif="${m.id}" />Actif</label>
          <button class="leger" data-suppr="${m.id}">Retirer</button>
        </div>
        <div class="ligne" style="margin-top:6px">
          Expire :
          <input type="datetime-local" value="${isoVersDatetimeLocal(m.expire_at)}" data-expire="${m.id}" />
          <button class="leger" data-expire-jamais="${m.id}">Jamais</button>
        </div>
        <div class="ligne media-gares" style="margin-top:6px">
          Gares :
          <label><input type="checkbox" data-gare-toutes="${m.id}" ${m.gares?.length ? '' : 'checked'} /> toutes</label>
          ${garesDesGrilles(...grilles)
            .map(
              (g) =>
                `<label><input type="checkbox" data-gare="${m.id}" value="${g}" ${
                  m.gares?.includes(g) ? 'checked' : ''
                } /> ${echapper(nomDeGare(g))}</label>`,
            )
            .join('')}
        </div>
      </div>
    </div>`,
    )
    .join('');
}

async function rechargeMedias(): Promise<void> {
  medias = await provider.listMedias();
  rendreMedias();
}

function initMedias(): void {
  /**
   * Enregistre une modification SANS muter l'état local avant l'écriture
   * (une écriture refusée ne doit rien laisser en mémoire, sinon elle
   * pourrait être publiée plus tard silencieusement) et ne re-dessine que
   * lorsque c'est nécessaire.
   */
  const majMedia = (id: string, patch: Partial<Media>, reRendre: boolean): void => {
    const media = medias.find((m) => m.id === id);
    if (!media) return;
    void provider
      .saveMedia({ ...media, ...patch })
      .then(() => {
        Object.assign(media, patch); // aligné SEULEMENT après succès
        bump(`média ${media.nom} mis à jour`);
        if (reRendre) rendreMedias();
      })
      .catch((erreur: unknown) => {
        erreurVersToast(erreur);
        rendreMedias(); // rétablit les valeurs réellement enregistrées
      });
  };

  $('btn-media-ajout').addEventListener('click', () => $('media-fichier').click());
  $('media-fichier').addEventListener('change', () => {
    const fichier = ($('media-fichier') as HTMLInputElement).files?.[0];
    if (!fichier) return;
    if (fichier.size > 20_971_520) {
      toast('Fichier trop lourd : 20 Mo maximum');
      return;
    }
    const type = fichier.type.startsWith('video/') ? 'video' : 'image';
    void provider
      .uploadMedia(fichier, { nom: fichier.name, type, duree_s: 8, gares: null })
      .then(() => rechargeMedias())
      .then(() => {
        bump(`média ajouté : ${fichier.name}`);
        toast('Média ajouté : il entre dans le cycle des écrans');
      })
      .catch(erreurVersToast);
    ($('media-fichier') as HTMLInputElement).value = '';
  });
  // Mode du cycle : même chemin d'enregistrement que la durée horaires.
  for (const id of ['mode-alterne', 'mode-serie']) {
    $(id).addEventListener('change', () => {
      const mode: ModeMedias = ($('mode-serie') as HTMLInputElement).checked ? 'serie' : 'alterne';
      void provider
        .saveParams({ mode_medias: mode })
        .then(() => {
          if (params) params.mode_medias = mode;
          rendreMedias(); // le récapitulatif suit immédiatement
          bumpEnAttente(`mode des médias → ${mode}`);
          toast(
            mode === 'serie'
              ? 'Mode série : les médias s’enchaîneront, puis retour aux horaires'
              : 'Mode alterné : retour aux horaires entre chaque média',
          );
        })
        .catch(erreurVersToast);
    });
  }

  $('duree-horaires').addEventListener('change', () => {
    // DÉFAUT CORRIGÉ (13/09/2026) : `Number(value) || 20` n'était pas une
    // borne. Une valeur aberrante partait en base, et seule la LECTURE la
    // rattrapait — `paramsValides()` la ramenait dans la plage sans rien dire
    // à personne. L'agent voyait donc son 9 000 accepté, et l'écran afficher
    // 600 : deux vérités, et aucune des deux n'était annoncée.
    //
    // Il n'y a pas de contrainte SQL, délibérément — elle exposerait une
    // erreur PostgreSQL brute. C'est donc ICI que le refus doit avoir lieu, et
    // il doit DIRE les bornes plutôt que de corriger en silence (même règle
    // que la vitesse du bandeau, `majChampVitessePerso()`).
    const champ = $('duree-horaires') as HTMLInputElement;
    const v = dureeHoraireSaisie(champ.value);
    if (v === null) {
      toast(
        `Durée d'affichage : indiquez un nombre entier de secondes entre ${DUREE_HORAIRES_MIN_S} et ${DUREE_HORAIRES_MAX_S}`,
      );
      // On rend au champ la valeur EN VIGUEUR : le laisser sur la saisie
      // refusée ferait croire qu'elle a été retenue.
      if (params) majChampSansGener(champ, String(params.duree_horaires_s));
      return;
    }
    void provider
      .saveParams({ duree_horaires_s: v })
      .then(() => {
        bump(`durée horaires → ${v} s`);
        if (params) params.duree_horaires_s = v;
      })
      .catch(erreurVersToast);
  });
  $('medias').addEventListener('change', (e) => {
    const cible = e.target as HTMLInputElement;
    if (cible.dataset.duree) {
      majMedia(
        cible.dataset.duree,
        { duree_s: Math.min(120, Math.max(3, Number(cible.value) || 8)) },
        false,
      );
    } else if (cible.dataset.actif) {
      majMedia(cible.dataset.actif, { actif: cible.checked }, true);
    } else if (cible.dataset.expire) {
      // Pas de re-render : re-dessiner la carte pendant la saisie d'une date
      // détruirait le champ à la première frappe.
      majMedia(cible.dataset.expire, { expire_at: datetimeLocalVersIso(cible.value) }, false);
    } else if (cible.dataset.gare || cible.dataset.gareToutes) {
      const id = cible.dataset.gare ?? cible.dataset.gareToutes ?? '';
      // « toutes » cochée = aucune gare précise ; sinon les gares cochées
      // (aucune cochée revenant à « toutes », comme à la création).
      const toutes = cible.dataset.gareToutes ? cible.checked : false;
      const cochees = Array.from(
        document.querySelectorAll<HTMLInputElement>(`#medias input[data-gare="${id}"]:checked`),
      ).map((i) => i.value as GareId);
      majMedia(id, { gares: toutes || cochees.length === 0 ? null : cochees }, true);
    }
  });
  /**
   * Monte ou descend un média : on ÉCHANGE son ordre avec celui du voisin.
   * Échanger plutôt que renuméroter évite de réécrire toute la liste, donc
   * de polluer le journal d'exploitation à chaque clic.
   */
  const deplaceMedia = (id: string, sens: -1 | 1): void => {
    const index = medias.findIndex((m) => m.id === id);
    const courant = medias[index];
    const voisin = medias[index + sens];
    if (!courant || !voisin) return; // haut ou bas de liste
    void Promise.all([
      provider.saveMedia({ ...courant, ordre: voisin.ordre }),
      provider.saveMedia({ ...voisin, ordre: courant.ordre }),
    ])
      .then(() => rechargeMedias())
      .then(() => {
        bump(`ordre des médias : « ${courant.nom} » ${sens < 0 ? 'monté' : 'descendu'}`);
        toast(`« ${courant.nom} » passe en position ${index + 1 + sens}`);
      })
      .catch(erreurVersToast);
  };

  $('medias').addEventListener('click', (e) => {
    const cible = e.target as HTMLElement;
    const idJamais = cible.dataset.expireJamais;
    if (idJamais) {
      majMedia(idJamais, { expire_at: null }, true);
      return;
    }
    if (cible.dataset.monter) {
      deplaceMedia(cible.dataset.monter, -1);
      return;
    }
    if (cible.dataset.descendre) {
      deplaceMedia(cible.dataset.descendre, 1);
      return;
    }
    const id = cible.dataset.suppr;
    if (!id) return;
    const media = medias.find((m) => m.id === id);
    if (!media || !window.confirm(`Retirer le média « ${media.nom} » ?`)) return;
    void provider
      .deleteMedia(id)
      .then(() => rechargeMedias())
      .then(() => bump(`média retiré : ${media.nom}`))
      .catch(erreurVersToast);
  });
}

// ---------------------------------------------------------------------------
// Onglet Écrans
// ---------------------------------------------------------------------------

async function rendreEcrans(): Promise<void> {
  let liste;
  let guetteur;
  try {
    [liste, guetteur] = await Promise.all([provider.listEcrans(), provider.getSurveillance()]);
  } catch {
    return;
  }
  ecransConnus = liste;
  const maintenant = Date.now();
  const etats = new Map(
    liste.map((e) => [e.id, etatFraicheurEcran(e, referenceMajMs, maintenant)]),
  );
  // L'heure LOCALE, et non `Date.now()` : la veille de nuit s'exprime en
  // heures de Paris et franchit minuit. `heurePoste` la donne déjà, et suit
  // `?simule=` — ce qui rend la fenêtre de veille essayable sans attendre
  // 21 heures.
  const maintenantS = heurePoste.maintenantS();
  const alertes = new Map(guetteur.alertes.map((a) => [a.ecran_id, a]));

  // LE GUETTEUR, avant la flotte. Une surveillance à l'arrêt prime sur l'état
  // des postes : tant qu'elle ne tourne pas, l'absence d'alerte ne prouve rien.
  const bandeau = bandeauGuetteur(guetteur, maintenant);
  $('guetteur').className = `note guetteur ${bandeau.classe}`;
  $('guetteur').innerHTML =
    `<b>${echapper(bandeau.libelle)}</b>` +
    (bandeau.detail ? ` <span class="sous">${echapper(bandeau.detail)}</span>` : '');
  const enLigne = (id: string): boolean => etats.get(id)?.statut !== 'hors-ligne';
  const actifs = liste.filter((e) => enLigne(e.id)).length;
  // « 0/— écrans en ligne » ne veut rien dire. Quand AUCUN poste n'est
  // déclaré, la pastille le dit en toutes lettres — c'est un état
  // d'installation, pas une panne, et le point vert d'une flotte saine
  // n'aurait aucun sens non plus.
  $('pill-ecrans').innerHTML = liste.length
    ? `<span class="dot ${actifs === liste.length ? '' : 'rouge'}"></span> ${actifs}/${liste.length} écrans en ligne`
    : '<span class="dot neutre"></span> aucun écran déclaré';

  // Bandeau de publication : synthèse « Appliqué sur N/N écrans »
  majResumeApplication(liste, maintenant);

  $('ecrans').innerHTML = liste.length
    ? liste
        .map((e) => {
          const etat = etats.get(e.id) ?? {
            statut: 'hors-ligne' as const,
            retard_min: 0,
            libelle: 'hors ligne',
          };
          const ok = etat.statut !== 'hors-ligne';
          // La règle du guetteur, appliquée ICI AUSSI : la pastille et le
          // courriel répondent à la même question, et deux réponses
          // différentes à la même question sont un mensonge sur l'une des
          // deux surfaces.
          const surveillance = etatSurveillance(
            { ...e, surveille: e.surveille },
            params?.veille_nuit ?? { debut: '21:00', fin: '06:00' },
            maintenant,
            maintenantS,
          );
          const surveille = e.surveille !== false;
          const pastille = pastilleSurveillance(surveillance, surveille, alertes.get(e.id));
          // Une seule des deux bornes ne décrit pas une fenêtre : on ne parle
          // de réglage propre que si les DEUX sont posées (même règle que le moteur).
          const propre = Boolean(e.veille_debut && e.veille_fin);
          // Vitesse propre au poste : posée = surcharge, absente = global.
          const vitessePropre =
            e.vitesse_ticker_px_s !== null && e.vitesse_ticker_px_s !== undefined;
          // « vu il y a 11 704 s » était vrai et illisible : personne ne
          // convertit des secondes en heures d'un coup d'œil, et c'est
          // précisément ce coup d'œil qu'on attend d'un agent qui passe.
          const vu = e.derniere_vue
            ? silenceLisible(maintenant - new Date(e.derniere_vue).getTime())
            : '—';
          const donnees = e.donnees_maj
            ? new Date(e.donnees_maj).toLocaleTimeString('fr-FR', {
                hour: '2-digit',
                minute: '2-digit',
              })
            : '—';
          return `
      <div class="ecran">
        <div class="haut"><span class="dot ${ok ? '' : 'rouge'}"></span>${echapper(nomDeGare(e.gare))} · ${echapper(e.id)}
          <span class="net">${echapper(e.reseau ?? (e.gare === 'nid-daigle' ? '5G · solaire' : 'Fibre'))}</span></div>
        <div class="fraicheur ${etat.statut}">${echapper(etat.libelle)}</div>
        <div class="surveillance ${pastille.classe}">${echapper(pastille.libelle)}</div>
        <div class="sub">${echapper(e.type ?? 'écran')} · vu il y a ${vu} · données de ${donnees}${
          e.date_affichee ? ` · journée ${echapper(e.date_affichee)}` : ''
        } · ${echapper(e.version_app ?? '—')}</div>
        <div class="veille-ecran">
          ${
            propre
              ? `<span class="veille-propre">Réglage propre ${echapper(e.veille_debut?.slice(0, 5) ?? '')} → ${echapper(e.veille_fin?.slice(0, 5) ?? '')}</span>`
              : '<span class="veille-suit">Suit le réglage global</span>'
          }
          <input type="time" data-veille-debut="${echapper(e.id)}" value="${echapper(e.veille_debut?.slice(0, 5) ?? '')}" />
          <input type="time" data-veille-fin="${echapper(e.id)}" value="${echapper(e.veille_fin?.slice(0, 5) ?? '')}" />
          ${propre ? `<button class="leger" data-veille-global="${echapper(e.id)}">Revenir au global</button>` : ''}
        </div>
        <div class="veille-ecran">
          ${
            vitessePropre
              ? `<span class="veille-propre">Bandeau ${e.vitesse_ticker_px_s} px/s</span>`
              : '<span class="veille-suit">Bandeau : réglage global</span>'
          }
          <input type="number" min="${VITESSE_TICKER_MIN}" max="${VITESSE_TICKER_MAX}" step="5"
            style="width: 84px" title="Entre ${VITESSE_TICKER_MIN} et ${VITESSE_TICKER_MAX} px/s ; vide = réglage global"
            data-vitesse-ecran="${echapper(e.id)}" value="${vitessePropre ? String(e.vitesse_ticker_px_s) : ''}" />
          ${vitessePropre ? `<button class="leger" data-vitesse-global="${echapper(e.id)}">Revenir au global</button>` : ''}
        </div>
        <div class="veille-ecran">
          <label class="surveille">
            <input type="checkbox" data-surveille="${echapper(e.id)}" ${surveille ? 'checked' : ''} />
            Surveiller ce poste
          </label>
          <span class="veille-suit">décoché : hors-saison, déposé, en atelier — aucune alerte</span>
        </div>
        <div class="actions">
          <button class="leger" data-recharger="${echapper(e.id)}">⟳ Recharger</button>
          <button class="leger" data-voir="${echapper(e.gare)}" data-type="${echapper(e.type ?? 'ecran')}">Voir</button>
          ${ok ? '' : `<button class="leger" data-oublier="${echapper(e.id)}">Oublier</button>`}
        </div>
      </div>`;
        })
        .join('')
    : // ÉTAT, pas panne. Une phrase cassée sur deux lignes au milieu d'une
      // carte vide se lit comme un bug ; celle-ci s'annonce et dit quoi faire.
      `<div class="etat-vide">
        <b>Aucun écran déclaré</b>
        <span>Un poste ne s’inscrit plus de lui-même : déclarez-le ci-dessous pour qu’il
        apparaisse ici et reçoive les ordres de rechargement.</span>
      </div>`;
}

let resumeId = 0;
/**
 * Mémoire du bandeau d'application : quelle référence a déjà été affichée, et
 * a-t-il déjà été masqué pour celle-ci. Sans cette mémoire, chaque
 * rafraîchissement le réaffichait et le minuteur le remasquait : il clignotait.
 */
let etatBandeau: EtatBandeauApplication = {
  derniereReferenceAffichee: null,
  resumeResorbe: false,
};
/**
 * Bandeau de publication : « Appliqué sur N/N écrans » (ou la liste des gares
 * en attente), calculé à partir des horodatages `donnees_maj` remontés par
 * les écrans. Affiché quelques secondes quand tout est appliqué, maintenu
 * tant que des écrans restent en retard.
 */
function majResumeApplication(liste: EcranInfo[], maintenantMs: number): void {
  const decision = decisionBandeauApplication(
    liste,
    referenceMajMs,
    maintenantMs,
    etatBandeau,
    nomDeGare,
  );
  etatBandeau = decision.etat;
  const bloc = $('resume-application');

  // Rien à montrer. Surtout : on ne réaffiche PAS un bandeau déjà résorbé —
  // c'est ce `display = ''` à chaque rafraîchissement qui le faisait
  // clignoter, le minuteur de 6 s le remasquant aussitôt après.
  if (!decision.afficher) {
    window.clearTimeout(resumeId);
    bloc.style.display = 'none';
    return;
  }

  bloc.textContent = decision.libelle;
  bloc.className = `resume-application ${decision.classe}`;
  bloc.style.display = '';
  window.clearTimeout(resumeId);
  // Un écran en retard : affichage CONTINU, aucun minuteur — l'information
  // doit rester sous les yeux tant que la situation dure.
  if (decision.minuteurMs === null) return;
  resumeId = window.setTimeout(() => {
    bloc.style.display = 'none';
    // Résorbé : plus rien ne le réaffichera avant la modification suivante.
    etatBandeau = { ...etatBandeau, resumeResorbe: true };
  }, decision.minuteurMs);
}

function initEcrans(): void {
  // --- Déclaration préalable d'un poste (administrateur) ---
  const selGare = $('decl-gare') as HTMLSelectElement;
  const selType = $('decl-type') as HTMLSelectElement;
  const numero = $('decl-numero') as HTMLInputElement;
  rendreGaresDeclaration();

  const idPropose = (): string =>
    identifiantEcranDeclare(
      selType.value === 'grille' ? 'grille' : 'ecran',
      selGare.value,
      Math.max(1, Number(numero.value) || 1),
    );
  const majApercu = (): void => {
    $('decl-apercu').textContent = idPropose();
  };
  for (const champ of [selGare, selType, numero]) champ.addEventListener('change', majApercu);
  numero.addEventListener('input', majApercu);
  majApercu();

  $('btn-declarer').addEventListener('click', () => {
    const id = idPropose();
    void provider
      .declareEcran({ id, gare: selGare.value as GareId, type: selType.value })
      .then(() => rendreEcrans())
      .then(() => {
        bump(`écran déclaré : ${id}`);
        toast(`Écran ${id} déclaré — lancer le poste avec « &ecran=${id} » dans son URL`);
      })
      .catch(erreurVersToast);
  });

  // --- Veille de nuit : réglage global de la ligne ---
  const sauveVeilleGlobale = (): void => {
    void provider
      .saveParams({
        veille_nuit: {
          debut: ($('veille-debut') as HTMLInputElement).value || '21:00',
          fin: ($('veille-fin') as HTMLInputElement).value || '06:00',
        },
      })
      .then(() => rechargeParams())
      .then(() => {
        bump('veille de nuit modifiée');
        toast('Veille de nuit appliquée aux écrans qui suivent le réglage global');
      })
      .catch(erreurVersToast);
  };
  $('veille-debut').addEventListener('change', sauveVeilleGlobale);
  $('veille-fin').addEventListener('change', sauveVeilleGlobale);

  // --- Veille propre à un poste ---
  $('ecrans').addEventListener('change', (e) => {
    const champ = e.target as HTMLInputElement;
    const id = champ.dataset.veilleDebut ?? champ.dataset.veilleFin;
    if (!id) return;
    const lire = (attribut: string): string =>
      (document.querySelector(`[data-${attribut}="${CSS.escape(id)}"]`) as HTMLInputElement | null)
        ?.value ?? '';
    const debut = lire('veille-debut');
    const fin = lire('veille-fin');
    // Tant que les deux bornes ne sont pas posées, le poste suit le global :
    // enregistrer une demi-fenêtre laisserait un écran dans un état indécis.
    if ((debut && !fin) || (!debut && fin)) {
      toast('Indiquez les DEUX heures pour donner à cet écran son propre horaire');
      return;
    }
    void provider
      .saveVeilleEcran(id, debut || null, fin || null)
      .then(() => rendreEcrans())
      .then(() => {
        bump(debut ? `veille ${id} : ${debut} → ${fin}` : `veille ${id} : retour au global`);
        toast(
          debut
            ? `${id} : veille propre ${debut} → ${fin}`
            : `${id} suit de nouveau le réglage global`,
        );
      })
      .catch(erreurVersToast);
  });

  // --- Vitesse du bandeau propre à un poste ---
  const poseVitesseEcran = (id: string, brut: string): void => {
    // Champ VIDE = retour au réglage global : c'est le geste le plus simple
    // pour annuler une surcharge, et il évite un bouton de plus.
    const px_s = brut.trim() === '' ? null : vitesseTickerValide(brut);
    void provider
      .saveVitesseEcran(id, px_s)
      .then(() => rendreEcrans())
      .then(() => {
        bump(px_s === null ? `vitesse ${id} : retour au global` : `vitesse ${id} : ${px_s} px/s`);
        toast(
          px_s === null
            ? `${id} suit de nouveau la vitesse globale`
            : `${id} : bandeau à ${px_s} px/s`,
        );
      })
      .catch(erreurVersToast);
  };

  $('ecrans').addEventListener('change', (e) => {
    const champ = e.target as HTMLInputElement;
    const id = champ.dataset.vitesseEcran;
    if (id) poseVitesseEcran(id, champ.value);
    const poste = champ.dataset.surveille;
    if (poste) {
      const veut = champ.checked;
      void provider
        .saveSurveillanceEcran(poste, veut)
        .then(() => rendreEcrans())
        .then(() => {
          bump(`surveillance ${poste} : ${veut ? 'activée' : 'suspendue'}`);
          toast(
            veut
              ? `${poste} est de nouveau surveillé`
              : `${poste} n'est plus surveillé : aucune alerte ne partira`,
          );
        })
        // La case est REPEINTE par `rendreEcrans()`, jamais laissée dans
        // l'état que le clic lui a donné : sur échec, elle doit revenir à ce
        // que la base dit, et non à ce que l'agent croyait avoir réglé.
        .catch((err) => {
          erreurVersToast(err);
          void rendreEcrans();
        });
    }
  });

  $('ecrans').addEventListener('click', (e) => {
    const cible = e.target as HTMLElement;
    if (cible.dataset.vitesseGlobal) {
      poseVitesseEcran(cible.dataset.vitesseGlobal, '');
    } else if (cible.dataset.veilleGlobal) {
      const id = cible.dataset.veilleGlobal;
      void provider
        .saveVeilleEcran(id, null, null)
        .then(() => rendreEcrans())
        .then(() => {
          bump(`veille ${id} : retour au global`);
          toast(`${id} suit de nouveau le réglage global`);
        })
        .catch(erreurVersToast);
    } else if (cible.dataset.recharger) {
      void provider
        .demanderRechargement(cible.dataset.recharger)
        .then(() =>
          toast(`L'écran ${cible.dataset.recharger} rechargera sa page au prochain signal de vie`),
        )
        .catch(erreurVersToast);
    } else if (cible.dataset.voir) {
      // La bonne page selon le type, et ?apercu=1 pour ne PAS battre sous
      // l'identifiant du poste réel (sinon sa dernière vue serait faussée et
      // son ordre de rechargement consommé par cet onglet d'aperçu).
      const page = cible.dataset.type === 'grille' ? 'grille.html' : 'ecran.html';
      window.open(`${page}?gare=${cible.dataset.voir}&apercu=1${suffixeDemo()}`, '_blank');
    } else if (cible.dataset.oublier) {
      const id = cible.dataset.oublier;
      if (
        !window.confirm(
          `Oublier l'écran « ${id} » ?
Il ne réapparaîtra PAS tout seul : un écran doit être déclaré ici pour que son signal de vie soit enregistré.`,
        )
      )
        return;
      void provider
        .oublierEcran(id)
        .then(() => rendreEcrans())
        .then(() => {
          bump(`écran oublié : ${id}`);
          toast(`Écran ${id} retiré de la liste`);
        })
        .catch(erreurVersToast);
    }
  });
}

// ---------------------------------------------------------------------------
// Bibliothèque de messages préenregistrés (admin)
// ---------------------------------------------------------------------------

function rendreBibliotheque(): void {
  const liste = $('modeles');
  if (modeles.length === 0) {
    liste.innerHTML =
      '<div class="note">Aucun modèle : exécutez <code>supabase/ajout-modeles.sql</code> ou ajoutez-en un.</div>';
    return;
  }
  liste.innerHTML = modeles
    .map(
      (m, i) => `
    <div class="modele-row${m.actif ? '' : ' inactif'}">
      <span class="cat">${echapper(m.categorie)}</span>
      <span class="titre">${echapper(m.titre)}</span>
      <span class="textes">
        ${echapper(m.texte_fr)}<br />
        <span class="en">${
          m.texte_en.trim() ? echapper(m.texte_en) : '<span class="manque">anglais manquant</span>'
        }</span>
      </span>
      <button class="leger" data-monter="${echapper(m.id)}" ${i === 0 ? 'disabled' : ''}>↑</button>
      <button class="leger" data-descendre="${echapper(m.id)}" ${
        i === modeles.length - 1 ? 'disabled' : ''
      }>↓</button>
      <label class="switch"><input type="checkbox" ${m.actif ? 'checked' : ''} data-modele-actif="${echapper(m.id)}" />Actif</label>
      <button class="leger" data-modele-modifier="${echapper(m.id)}">Modifier</button>
      <button class="leger" data-modele-suppr="${echapper(m.id)}">Retirer</button>
    </div>`,
    )
    .join('');
}

function remplitFormulaireModele(m: ModeleMessage | null): void {
  editionModeleId = m?.id ?? null;
  traductionModeleManuelle = (m?.texte_en ?? '').trim() !== '';
  ($('modele-titre') as HTMLInputElement).value = m?.titre ?? '';
  ($('modele-categorie') as HTMLInputElement).value = m?.categorie ?? 'Général';
  const dernierOrdre = modeles.length > 0 ? (modeles[modeles.length - 1]?.ordre ?? 0) : 0;
  ($('modele-ordre') as HTMLInputElement).value = String(m?.ordre ?? dernierOrdre + 10);
  ($('modele-fr') as HTMLInputElement).value = m?.texte_fr ?? '';
  ($('modele-en') as HTMLInputElement).value = m?.texte_en ?? '';
  $('modele-trad-avert').style.display = 'none';
  $('form-modele').style.display = '';
}

async function rechargeModeles(): Promise<void> {
  modeles = await provider.getModelesMessages();
  rendreBibliotheque();
  rendreSelecteurModeles();
}

let traductionModeleId = 0;
function initBibliotheque(): void {
  $('btn-modele-ajout').addEventListener('click', () => remplitFormulaireModele(null));
  $('btn-modele-annuler').addEventListener('click', () => {
    $('form-modele').style.display = 'none';
    editionModeleId = null;
  });

  // Traduction anglaise proposée à la saisie du français, modifiable
  $('modele-fr').addEventListener('input', () => {
    if (traductionModeleManuelle) return;
    const fr = ($('modele-fr') as HTMLInputElement).value.trim();
    window.clearTimeout(traductionModeleId);
    traductionModeleId = window.setTimeout(() => {
      void provider.traduire(fr).then((en) => {
        if (traductionModeleManuelle) return;
        const traduit = fr ? (en ?? traductionLocale(fr)) : '';
        ($('modele-en') as HTMLInputElement).value = traduit;
        $('modele-trad-avert').style.display = fr && !traduit ? '' : 'none';
      });
    }, 500);
  });
  $('modele-en').addEventListener('input', () => {
    traductionModeleManuelle = ($('modele-en') as HTMLInputElement).value.trim() !== '';
    if (traductionModeleManuelle) $('modele-trad-avert').style.display = 'none';
  });

  $('btn-modele-valider').addEventListener('click', () => {
    const titre = ($('modele-titre') as HTMLInputElement).value.trim();
    const fr = ($('modele-fr') as HTMLInputElement).value.trim();
    if (!titre || !fr) {
      toast('Titre et texte français requis');
      return;
    }
    const modele: ModeleMessage = {
      id: editionModeleId ?? '',
      titre,
      categorie: ($('modele-categorie') as HTMLInputElement).value.trim() || 'Général',
      ordre: Number(($('modele-ordre') as HTMLInputElement).value) || 0,
      texte_fr: fr,
      texte_en: ($('modele-en') as HTMLInputElement).value.trim(),
      actif: modeles.find((m) => m.id === editionModeleId)?.actif ?? true,
    };
    const enEdition = editionModeleId !== null;
    void provider
      .saveModeleMessage(modele)
      .then(() => rechargeModeles())
      .then(() => {
        bump(`modèle ${enEdition ? 'modifié' : 'ajouté'} : ${titre}`);
        toast(`Modèle « ${titre} » enregistré`);
        $('form-modele').style.display = 'none';
        editionModeleId = null;
      })
      .catch(erreurVersToast);
  });

  /** Réordonnancement : échange l'ordre avec le voisin. */
  const deplace = (id: string, sens: -1 | 1): void => {
    const index = modeles.findIndex((m) => m.id === id);
    const courant = modeles[index];
    const voisin = modeles[index + sens];
    if (!courant || !voisin) return;
    const ordreCourant = courant.ordre;
    void provider
      .saveModeleMessage({ ...courant, ordre: voisin.ordre })
      .then(() => provider.saveModeleMessage({ ...voisin, ordre: ordreCourant }))
      .then(() => rechargeModeles())
      .then(() => bump(`ordre du modèle ${courant.titre} modifié`))
      .catch(erreurVersToast);
  };

  $('modeles').addEventListener('click', (e) => {
    const cible = e.target as HTMLElement;
    if (cible.dataset.monter) deplace(cible.dataset.monter, -1);
    else if (cible.dataset.descendre) deplace(cible.dataset.descendre, 1);
    else if (cible.dataset.modeleModifier) {
      const m = modeles.find((x) => x.id === cible.dataset.modeleModifier);
      if (m) remplitFormulaireModele(m);
    } else if (cible.dataset.modeleSuppr) {
      const m = modeles.find((x) => x.id === cible.dataset.modeleSuppr);
      if (!m || !window.confirm(`Retirer le modèle « ${m.titre} » ?`)) return;
      void provider
        .deleteModeleMessage(m.id)
        .then(() => rechargeModeles())
        .then(() => bump(`modèle retiré : ${m.titre}`))
        .catch(erreurVersToast);
    }
  });
  $('modeles').addEventListener('change', (e) => {
    const cible = e.target as HTMLInputElement;
    const id = cible.dataset.modeleActif;
    if (!id) return;
    const m = modeles.find((x) => x.id === id);
    if (!m) return;
    void provider
      .saveModeleMessage({ ...m, actif: cible.checked })
      .then(() => rechargeModeles())
      .then(() => bump(`modèle ${m.titre} ${cible.checked ? 'activé' : 'désactivé'}`))
      .catch(erreurVersToast);
  });
}

// ---------------------------------------------------------------------------
// Onglet Paramètres (admin)
// ---------------------------------------------------------------------------

function rendreFiltreJournalQui(): void {
  const sel = $('journal-qui') as HTMLSelectElement;
  const choisi = sel.value;
  sel.innerHTML =
    '<option value="">Tous les utilisateurs</option>' +
    utilisateurs
      .map((u) => `<option value="${echapper(u.email)}">${echapper(u.nom || u.email)}</option>`)
      .join('');
  sel.value = choisi;
}

/**
 * AVERTISSEMENT « paramètre corrigé à la lecture » (docs/01 §5.7).
 *
 * La liste vient du fournisseur, qui la tient du dernier `getParams()`. Elle
 * est VIDE dans le cas normal, et le bloc reste alors caché : un avertissement
 * permanent finit par ne plus être lu.
 */
function rendreParamsCorriges(): void {
  const bloc = $('params-corriges');
  const corriges = provider.correctionsParams();
  bloc.hidden = corriges.length === 0;
  if (corriges.length === 0) {
    bloc.textContent = '';
    return;
  }
  // Le TEXTE dit les trois choses qui permettent d'agir : quel paramètre, ce
  // qu'il y a en base, et ce que les écrans utilisent à la place. « Valeur
  // corrigée » seul obligerait à aller chercher les trois.
  bloc.textContent =
    `⚠ ${corriges.length === 1 ? 'Un paramètre a' : `${corriges.length} paramètres ont`} dû être corrigé${
      corriges.length === 1 ? '' : 's'
    } à la lecture — la base contient une valeur que les écrans ne peuvent pas utiliser : ` +
    corriges.map((c) => `${c.cle} (${c.recu} → ${c.retenu})`).join(' ; ') +
    `. Réenregistrez-${corriges.length === 1 ? 'le' : 'les'} ci-dessous : tant que la base garde ${
      corriges.length === 1 ? 'cette valeur' : 'ces valeurs'
    }, la correction recommencera à chaque lecture.`;
}

function rendreParametres(): void {
  rendreFiltreJournalQui();
  if (!params) return;
  // Machines
  $('machines').innerHTML = params.machines
    .map(
      (m) => `
    <div class="machine-row" data-nom="${echapper(m.nom)}">
      <input type="color" value="${couleurSure(m.couleur)}" data-champ="couleur" title="Couleur de pastille" />
      <input type="color" value="${anneauSur(m.cercle) ?? '#ffffff'}" data-champ="cercle" title="Couleur d'anneau (blanc = aucun)" />
      <input type="text" value="${echapper(m.nom)}" data-champ="nom" />
      <label class="switch" style="margin-left:auto"><input type="checkbox" ${m.en_service ? 'checked' : ''} data-champ="en_service" />En service</label>
      <button class="leger" data-champ="retirer">Retirer</button>
    </div>`,
    )
    .join('');
  // Motifs
  $('motifs').innerHTML = params.motifs
    .map(
      (m) =>
        `<span class="motif-chip">${echapper(m.fr)} <small>/ ${echapper(m.en)}</small><button data-motif="${echapper(m.fr)}">×</button></span>`,
    )
    .join('');
  // États du ciel : édition FR + EN + ordre, suppression avec confirmation.
  $('ciels').innerHTML = ordonneCiels(params.ciels)
    .map(
      (c) => `
    <div class="machine-row" data-fr="${echapper(c.fr)}">
      <input type="text" value="${echapper(c.fr)}" data-champ="fr" style="width:130px" title="État (FR)" />
      <input type="text" value="${echapper(c.en)}" data-champ="en" style="width:130px" title="État (EN)" />
      <input type="number" value="${c.ordre}" data-champ="ordre" style="width:70px" title="Ordre" />
      <button class="leger" style="margin-left:auto" data-champ="retirer">Retirer</button>
    </div>`,
    )
    .join('');
  // Utilisateurs : une fiche peut porter PLUSIEURS badges, et l'édition des
  // rôles se fait par cases à cocher, dans la fiche ouverte — seules celles que l'agent connecté a le
  // droit d'attribuer sont actives, chaque case verrouillée disant pourquoi.
  // Une fiche ouverte le RESTE : chaque attribution de rôle repasse par ici, et
  // la refermer sous le doigt obligerait à la rouvrir pour la case suivante.
  const ouvertes = new Set(
    [...$('users').querySelectorAll<HTMLElement>('.user-row[open]')].map((d) => d.dataset.user),
  );
  $('users').innerHTML = utilisateurs
    .map((u) => ligneUtilisateur(u, ouvertes.has(u.user_id)))
    .join('');
  filtreUtilisateurs();
  rendreCasesInvitation();
  // Grilles horaires : elles se gèrent dans l'onglet Horaires (chargement
  // depuis l'Excel exploitation, activation, retour arrière). Ici, un simple
  // renvoi, avec la grille en service aujourd'hui.
  const enService = serviceActif(grilles, dateISO(0));
  $('saisons').innerHTML = `<div class="saison"><b>${
    enService ? echapper(enService.libelle) : 'Hors saison'
  }</b><span class="per">${
    enService ? 'grille en service aujourd’hui' : 'aucune grille ne couvre la date du jour'
  } · les grilles (été, hiver, dates de validité, chargement depuis l’Excel exploitation) se gèrent dans l’onglet Horaires</span><button class="leger" id="btn-vers-horaires">Ouvrir l’onglet Horaires</button></div>`;
  $('btn-vers-horaires').addEventListener('click', () => {
    document.querySelector<HTMLButtonElement>('nav.tabs button[data-t="horaires"]')?.click();
  });
  rendrePeriodesOuverture();
  // Vitesse du bandeau + aperçu en direct. `choixVitesseTicker()` (PURE) dit
  // si l'on est sur un niveau ou sur une vitesse LIBRE : une valeur hors
  // niveaux — saisie à la main, ou posée directement en base — ouvre le champ
  // exact au lieu d'être ramenée au niveau le plus proche.
  const choix = choixVitesseTicker(params.vitesse_ticker_px_s);
  const selVitesse = $('vitesse-ticker') as HTMLSelectElement;
  selVitesse.innerHTML =
    NIVEAUX_VITESSE_TICKER.map(
      (n) =>
        `<option value="${n.px_s}" ${n.px_s === choix.px_s ? 'selected' : ''}>${n.libelle} (${n.px_s} px/s)</option>`,
    ).join('') +
    `<option value="${VITESSE_PERSONNALISEE}" ${choix.personnalisee ? 'selected' : ''}>Personnaliser…</option>`;
  majChampVitessePerso(choix);
  majApercuTicker(choix.px_s);

  rendreParamsCorriges();

  // Veille (onglet Écrans) + météo et délai « à quai »
  majChampSansGener($('veille-debut') as HTMLInputElement, params.veille_nuit.debut);
  majChampSansGener($('veille-fin') as HTMLInputElement, params.veille_nuit.fin);
  // Température neutralisée par paramsValides() (valeur corrompue en base) :
  // champ VIDE, jamais le texte « NaN ».
  majChampSansGener(
    $('meteo-t') as HTMLInputElement,
    Number.isFinite(params.meteo_sommet.t) ? String(params.meteo_sommet.t) : '',
  );
  rendreSelectCiel(params);
  rendreSelectLieuMeteo(params);
  majChampSansGener($('meteo-heure') as HTMLInputElement, params.meteo_sommet.heure_releve ?? '');
  majChampSansGener(
    $('a-quai-origine') as HTMLInputElement,
    String(Math.round((params.a_quai_origine_s ?? A_QUAI_ORIGINE_DEFAUT_S) / 60)),
  );
}

/**
 * Ne réécrit un champ que s'il n'est pas en cours de saisie : avec
 * l'enregistrement automatique, un rafraîchissement pourrait sinon effacer
 * les caractères que l'agent est en train de taper.
 */
function majChampSansGener(champ: HTMLInputElement, valeur: string): void {
  if (document.activeElement === champ) return;
  champ.value = valeur;
}

/**
 * Sélecteur du lieu de relevé de la température (onglet Bandeau). Liste
 * fixe : Nid d'Aigle (par défaut), Bellevue, Col de Voza. Pas reconstruit
 * pendant que l'agent l'a ouvert.
 */
function rendreSelectLieuMeteo(p: Params): void {
  const select = $('meteo-lieu') as HTMLSelectElement;
  if (document.activeElement === select) return;
  const actuel = p.meteo_sommet.lieu ?? LIEU_METEO_DEFAUT;
  select.innerHTML = LIEUX_METEO.map(
    (l) =>
      `<option value="${echapper(l.id)}"${l.id === actuel ? ' selected' : ''}>` +
      `${echapper(l.nom)} (${l.altitude_m.toLocaleString('fr-FR')} m)</option>`,
  ).join('');
}

/**
 * Sélecteur d'état du ciel (onglet Bandeau). Reconstruit à chaque
 * rafraîchissement SAUF s'il est ouvert par l'agent. Une valeur historique hors
 * liste est ajoutée en tête, marquée « (ancienne valeur) » et présélectionnée :
 * ouvrir l'onglet ne change JAMAIS la météo affichée en gare.
 */
function rendreSelectCiel(p: Params): void {
  const select = $('meteo-ciel') as HTMLSelectElement;
  if (document.activeElement === select) return;
  select.innerHTML = optionsCiel(p.ciels, p.meteo_sommet.ciel_fr, p.meteo_sommet.ciel_en)
    .map(
      (o) =>
        `<option value="${echapper(o.fr)}" data-en="${echapper(o.en)}"${o.selected ? ' selected' : ''}>` +
        `${echapper(o.fr)}${o.ancienne ? ' (ancienne valeur)' : ''}</option>`,
    )
    .join('');
}

/**
 * Anti-rebond : l'enregistrement part une fois la frappe retombée, pas à
 * chaque caractère (sinon 20 écritures pour « Ensoleillé »).
 */
function antiRebond(action: () => void, delai = 800): () => void {
  let minuteur: number | undefined;
  return () => {
    window.clearTimeout(minuteur);
    minuteur = window.setTimeout(action, delai);
  };
}

/**
 * Champ de vitesse LIBRE : visible seulement sur « Personnaliser ». Il porte
 * ses bornes (`min`/`max`) plutôt que de corriger une saisie refusée sans
 * rien dire.
 */
function majChampVitessePerso(choix: ChoixVitesse): void {
  $('vitesse-perso-bloc').style.display = choix.personnalisee ? '' : 'none';
  const champ = $('vitesse-ticker-perso') as HTMLInputElement;
  champ.min = String(VITESSE_TICKER_MIN);
  champ.max = String(VITESSE_TICKER_MAX);
  champ.step = '5';
  champ.title = `Entre ${VITESSE_TICKER_MIN} et ${VITESSE_TICKER_MAX} px/s`;
  if (choix.personnalisee) majChampSansGener(champ, String(choix.px_s));
}

/**
 * Aperçu du bandeau — il appelle `creeTicker()`, LE MÊME que les écrans.
 *
 * DÉFAUT CORRIGÉ (09/09/2026) : l'aperçu concaténait tous les messages actifs
 * avec « ◆ », en français seul, sans regarder ni la priorité ni l'expiration.
 * Il montrait donc un bandeau que AUCUN écran n'affichait — et l'agent réglait
 * la vitesse sur une image fausse. Le rejouer avec la fonction des écrans est
 * la seule façon de ne pas avoir deux règles d'affichage à tenir d'accord.
 *
 * CE QUE L'APERÇU NE PEUT PAS SAVOIR, et qu'il ne prétend donc pas savoir : la
 * cible d'un message (« certaines gares », « un train précis ») dépend de la
 * gare, que la supervision n'a pas. L'aperçu montre la vue d'une gare où TOUS
 * les messages en cours s'appliquent — la plus chargée. Ordre et nature des
 * créneaux, eux, sortent de `cycleBandeau()` et sont donc exactement ceux de
 * l'écran.
 */
let tickerApercu: ((visibles: Message[], vitessePxS?: unknown) => void) | null = null;

function majApercuTicker(vitessePxS: number): void {
  tickerApercu ??= creeTicker($('apercu-ticker'));
  const visibles = messages.filter((m) => messageEnCours(m, Date.now()));
  tickerApercu(visibles, vitessePxS);
  majVerdictLargeur();
}

/**
 * § 5 — le champ dit si le message TIENDRA sur la largeur de l'écran, ou s'il
 * défilera. C'est une INFORMATION, jamais un refus : un message long n'est pas
 * une faute, et rien n'est tronqué (le mode immobile n'est accordé qu'à ce qui
 * tient). L'agent apprend seulement qu'un message important très long ne sera
 * pas figé sous les yeux du voyageur.
 *
 * Mesuré par `debordeBandeau()` — le même oracle que les écrans — sur une
 * sonde à l'échelle de l'écran de gare le plus étroit. Si la sonde n'est pas
 * mesurable (largeur nulle : onglet jamais affiché, feuille de style absente),
 * on se TAIT plutôt que d'annoncer un verdict inventé.
 */
function majVerdictLargeur(): void {
  const ligne = $('msg-largeur');
  const sonde = $('sonde-ticker');
  const fr = ($('msg-fr') as HTMLInputElement).value.trim();
  const en = ($('msg-en') as HTMLInputElement).value.trim();
  if (!fr) {
    ligne.textContent = '';
    ligne.classList.remove('tient');
    return;
  }
  sonde.classList.add('fixe'); // la mesure se fait SANS le rembourrage de défilement
  sonde.innerHTML = contenuTicker([{ texte_fr: fr, texte_en: en }]);
  if (sonde.parentElement && sonde.parentElement.clientWidth === 0) {
    ligne.textContent = '';
    ligne.classList.remove('tient');
    return;
  }
  const deborde = debordeBandeau(sonde);
  ligne.classList.toggle('tient', !deborde);
  // Le verdict nomme l'écran sur lequel il porte. La sonde est à l'échelle du
  // PLUS ÉTROIT : « tient » vaut alors pour les six gares, tandis que
  // « défilera » peut se démentir sur un écran 16/9, qui offre 45 em. Dire
  // « sur l'écran » tout court ferait de cette nuance un mensonge.
  ligne.textContent = deborde
    ? '↔ Plus long que l’écran le plus étroit (4/3) : ce message défilera, même en priorité importante.'
    : '✓ Tient sur tous les écrans : en priorité importante, il restera immobile.';
}

/**
 * Bloc « Périodes d'ouverture (site web) » : une ligne par période, l'erreur
 * de saisie en clair, et la phrase d'APERÇU — ce que le site affiche
 * aujourd'hui avec ces périodes, par la fonction même que l'embed appelle
 * (`apercuSiteWeb` → `messageSansHoraires`). L'exploitant voit l'effet de sa
 * saisie sans ouvrir le site.
 */
function rendrePeriodesOuverture(): void {
  if (!params) return;
  const lignes: { du: string; au: string }[] = periodesSaisie ?? params.periodes_exploitation;
  const liste = $('periodes-liste');
  // Lignes reconstruites SAUF pendant une saisie : un rafraîchissement ne
  // doit pas effacer la date que l'agent est en train de choisir.
  if (!liste.contains(document.activeElement)) {
    liste.innerHTML =
      lignes.length === 0
        ? '<div class="machine-row note">Aucune période déclarée.</div>'
        : lignes
            .map(
              (p, i) => `
    <div class="machine-row" data-i="${i}">
      <label>Du <input type="date" data-champ="du" value="${echapper(p.du)}" /></label>
      <label>au <input type="date" data-champ="au" value="${echapper(p.au)}" /></label>
      <button class="leger" data-champ="retirer">Retirer</button>
    </div>`,
            )
            .join('');
  }
  const erreur = erreurPeriodes(lignes);
  const blocErreur = $('periodes-erreur');
  blocErreur.hidden = erreur === null;
  blocErreur.textContent = erreur
    ? `${erreur} Rien n'est enregistré tant que ce n'est pas corrigé.`
    : '';
  // L'aperçu porte sur ce qui est ENREGISTRÉ si la saisie est fautive : c'est
  // ce que le site montre réellement.
  const effectives: PeriodeExploitation[] =
    erreur === null ? periodesValides(lignes) : params.periodes_exploitation;
  $('periodes-apercu').textContent = apercuSiteWeb(grilles, effectives, dateISO(0));
}

/** Relit les lignes du bloc, et enregistre si la saisie est acceptable. */
function enregistrePeriodes(lignes: { du: string; au: string }[]): void {
  periodesSaisie = lignes;
  rendrePeriodesOuverture();
  if (erreurPeriodes(lignes) !== null) return;
  const periodes = periodesValides(lignes);
  // Même circuit que le délai « à quai » : écriture, relecture, trace, toast.
  void provider
    .saveParams({ periodes_exploitation: periodes })
    .then(() => {
      periodesSaisie = null;
      return rechargeParams();
    })
    .then(() => {
      const resume = periodes.map((p) => `${p.du} → ${p.au}`).join(', ') || 'aucune';
      bump(`périodes d'ouverture (site web) → ${resume}`);
      toast("Le site web suit les nouvelles périodes d'ouverture");
    })
    .catch(erreurVersToast);
}

async function rechargeParams(): Promise<void> {
  paramsBase = await provider.getParams();
  rafraichitParamsEffectifs();
  rendreParametres();
}

/**
 * Onglet Bandeau : messages voyageurs, bibliothèque de modèles, vitesse de
 * défilement et météo du sommet. Tout s'enregistre à la saisie — c'est la
 * règle du reste de la supervision, et l'unique bouton « Enregistrer » de
 * l'application (celui de la météo) a disparu avec elle.
 */
function initBandeau(): void {
  /** Met la vitesse en attente et rafraîchit l'aperçu. */
  const poseVitesse = (v: number): void => {
    majApercuTicker(v); // aperçu immédiat, avant même la publication
    brouillonParams.vitesse_ticker_px_s = v;
    rafraichitParamsEffectifs();
    bumpEnAttente(`vitesse du bandeau → ${v} px/s (en attente)`);
  };

  $('vitesse-ticker').addEventListener('change', () => {
    const brut = ($('vitesse-ticker') as HTMLSelectElement).value;
    if (brut === VITESSE_PERSONNALISEE) {
      // On ouvre le champ SANS rien changer : l'exploitant vient seulement de
      // demander à saisir une vitesse, il ne l'a pas encore choisie.
      majChampVitessePerso({
        selection: VITESSE_PERSONNALISEE,
        px_s: vitesseTickerValide(params?.vitesse_ticker_px_s),
        personnalisee: true,
      });
      ($('vitesse-ticker-perso') as HTMLInputElement).focus();
      return;
    }
    majChampVitessePerso(choixVitesseTicker(brut));
    poseVitesse(vitesseTickerValide(brut));
    toast('Vitesse du bandeau en attente de publication');
  });

  // Saisie libre : à la frappe retombée, comme partout ailleurs. La valeur est
  // BORNÉE par `vitesseTickerValide()` — le champ annonce ses limites, et une
  // saisie hors bornes est ramenée visiblement plutôt qu'en silence.
  const poseVitessePerso = antiRebond(() => {
    const champ = $('vitesse-ticker-perso') as HTMLInputElement;
    if (champ.value.trim() === '') return;
    const v = vitesseTickerValide(champ.value);
    if (String(v) !== champ.value.trim()) champ.value = String(v);
    poseVitesse(v);
    toast(`Vitesse du bandeau : ${v} px/s — en attente de publication`);
  });
  $('vitesse-ticker-perso').addEventListener('input', poseVitessePerso);

  const champMeteo = (id: string): HTMLInputElement => $(id) as HTMLInputElement;
  const selectCiel = (): HTMLSelectElement => $('meteo-ciel') as HTMLSelectElement;
  const selectLieu = (): HTMLSelectElement => $('meteo-lieu') as HTMLSelectElement;
  // L'option choisie porte le `fr` en valeur et l'`en` en attribut : un seul
  // choix renseigne ciel_fr ET ciel_en.
  const cielEnChoisi = (): string => selectCiel().selectedOptions[0]?.dataset.en ?? '';
  const sauveMeteo = (): void => {
    // Champ vide ou illisible : on CONSERVE la température publiée plutôt que
    // de publier 0 °C. Le `|| 0` d'origine transformait une saisie vide en
    // « 0 °C » affiché en gare — une information fausse. 0 reste évidemment
    // une valeur légitime quand l'agent la saisit vraiment.
    const saisi = champMeteo('meteo-t').value.trim();
    const nSaisi = saisi === '' ? Number.NaN : Number(saisi);
    brouillonParams.meteo_sommet = {
      t: Number.isFinite(nSaisi) ? nSaisi : (paramsBase?.meteo_sommet.t ?? Number.NaN),
      ciel_fr: selectCiel().value || '—',
      ciel_en: cielEnChoisi() || '—',
      heure_releve: champMeteo('meteo-heure').value || undefined,
      lieu: LIEUX_METEO.find((l) => l.id === selectLieu().value)?.id ?? LIEU_METEO_DEFAUT,
    };
    rafraichitParamsEffectifs();
    bumpEnAttente('météo du sommet modifiée (en attente)');
    toast('Météo en attente de publication');
  };
  const sauveMeteoDifferee = antiRebond(sauveMeteo);

  // Toute correction de la température ou du ciel horodate le relevé : une
  // température sans heure ne dit pas si elle date de dix minutes ou de la
  // veille. L'agent peut ensuite corriger cette heure à la main.
  const horodateEtSauve = (): void => {
    const base = paramsBase?.meteo_sommet;
    const inchangee =
      base !== undefined &&
      Number(champMeteo('meteo-t').value) === base.t &&
      selectCiel().value === base.ciel_fr &&
      cielEnChoisi() === base.ciel_en;
    // Retour à la valeur publiée : on restitue SON heure de relevé. Horodater
    // « maintenant » ferait afficher aux écrans un relevé plus récent que la
    // mesure qu'il accompagne.
    champMeteo('meteo-heure').value = inchangee ? (base?.heure_releve ?? '') : heureCourante();
    sauveMeteoDifferee();
  };
  champMeteo('meteo-t').addEventListener('input', horodateEtSauve);
  selectCiel().addEventListener('change', horodateEtSauve);
  // Le champ d'heure lui-même : enregistrement direct, sans réhorodater.
  $('meteo-heure').addEventListener('change', sauveMeteo);
  // Changer de lieu n'est pas un nouveau relevé : pas de réhorodatage.
  selectLieu().addEventListener('change', sauveMeteo);
}

/** « HH:MM » à l'instant présent, fuseau Europe/Paris. */
function heureCourante(): string {
  return new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Paris',
  }).format(new Date());
}

// ---------------------------------------------------------------------------
// Journal d'exploitation (lecture seule)
// ---------------------------------------------------------------------------

const PAGE_JOURNAL = 100;
let pageJournal = 0;
let entreesJournal: EntreeJournal[] = [];

function filtreJournal(): FiltreJournal {
  const val = (id: string): string => ($(id) as HTMLInputElement | HTMLSelectElement).value;
  return {
    du: val('journal-du') || null,
    au: val('journal-au') || null,
    qui: val('journal-qui') || null,
    table_cible: val('journal-table') || null,
    limite: PAGE_JOURNAL,
    depuis: pageJournal * PAGE_JOURNAL,
  };
}

async function rechargeJournal(): Promise<void> {
  const corps = document.querySelector('#tab-journal tbody');
  if (!corps) return;
  try {
    entreesJournal = await provider.listJournal(filtreJournal());
  } catch (erreur) {
    // Journal absent = migration non passée : le dire, plutôt qu'un tableau
    // vide qu'on prendrait pour « aucune écriture ».
    corps.innerHTML = `<tr><td colspan="5" style="padding:18px;color:var(--sec);font-weight:700">Journal indisponible — ${echapper(
      erreur instanceof Error ? erreur.message : String(erreur),
    )}</td></tr>`;
    return;
  }

  corps.innerHTML = entreesJournal.length
    ? entreesJournal
        .map(
          (e) => `<tr>
        <td class="quand">${echapper(horodatageJournal(e.quand))}</td>
        <td>${echapper(e.qui ?? '—')}</td>
        <td>${echapper(libelleObjet(e.table_cible))} <b>${echapper(e.cle)}</b></td>
        <td>${echapper(e.champ)}</td>
        <td class="ecart"><span class="avant">${echapper(e.avant ?? '—')}</span> → <b>${echapper(e.apres ?? '—')}</b></td>
      </tr>`,
        )
        .join('')
    : '<tr><td colspan="5" style="padding:18px;color:var(--sec)">Aucune écriture sur cette période.</td></tr>';

  $('journal-page').textContent =
    entreesJournal.length === 0 && pageJournal === 0
      ? '—'
      : `page ${pageJournal + 1} · ${entreesJournal.length} ligne(s)`;
  ($('btn-journal-prec') as HTMLButtonElement).disabled = pageJournal === 0;
  ($('btn-journal-suiv') as HTMLButtonElement).disabled = entreesJournal.length < PAGE_JOURNAL;
  // Aperçu « voir comme » : ce rendu est atteignable sans passer par
  // rendreTout() (barre de date, filtres du journal, qui restent actifs en
  // lecture). Le verrou d’interface se repose donc ici aussi.
  verrouilleApercu();
}

function initJournal(): void {
  // Les listes de filtres se remplissent depuis les utilisateurs connus et
  // les objets tracés — pas de saisie libre à côté de la plaque.
  ($('journal-table') as HTMLSelectElement).innerHTML =
    '<option value="">Tous les objets</option>' +
    Object.entries(OBJETS_JOURNAL)
      .map(([cle, libelle]) => `<option value="${cle}">${echapper(libelle)}</option>`)
      .join('');

  const filtrer = (): void => {
    pageJournal = 0;
    void rechargeJournal();
  };
  $('btn-journal-filtrer').addEventListener('click', filtrer);
  for (const id of ['journal-du', 'journal-au', 'journal-qui', 'journal-table']) {
    $(id).addEventListener('change', filtrer);
  }
  $('btn-journal-prec').addEventListener('click', () => {
    if (pageJournal === 0) return;
    pageJournal -= 1;
    void rechargeJournal();
  });
  $('btn-journal-suiv').addEventListener('click', () => {
    if (entreesJournal.length < PAGE_JOURNAL) return;
    pageJournal += 1;
    void rechargeJournal();
  });

  $('btn-journal-csv').addEventListener('click', () => {
    // L'export porte sur le FILTRE courant, pas sur la seule page affichée :
    // exporter 100 lignes en croyant tout avoir serait trompeur.
    void provider
      .listJournal({ ...filtreJournal(), limite: 5000, depuis: 0 })
      .then((tout) => {
        const blob = new Blob([journalVersCsv(tout)], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `journal-exploitation-${dateISO(0)}.csv`;
        a.click();
        URL.revokeObjectURL(a.href);
        toast(`${tout.length} ligne(s) exportée(s)`);
      })
      .catch(erreurVersToast);
  });
}

function initParametres(): void {
  $('machines').addEventListener('change', (e) => {
    const champ = e.target as HTMLInputElement;
    const rangee = champ.closest('.machine-row') as HTMLElement | null;
    const nomOriginal = rangee?.dataset.nom;
    const machine = params?.machines.find((m) => m.nom === nomOriginal);
    if (!machine || !rangee) return;
    const maj: Machine = { ...machine };
    if (champ.dataset.champ === 'couleur') maj.couleur = champ.value;
    if (champ.dataset.champ === 'cercle')
      maj.cercle =
        champ.value.toLowerCase() === '#ffffff' && machine.cercle == null ? null : champ.value;
    if (champ.dataset.champ === 'en_service') maj.en_service = champ.checked;
    if (champ.dataset.champ === 'nom') maj.nom = champ.value.trim() || machine.nom;
    const promesse =
      maj.nom !== machine.nom
        ? provider.deleteMachine(machine.nom).then(() => provider.saveMachine(maj))
        : provider.saveMachine(maj);
    void promesse
      .then(() => rechargeParams())
      .then(() => bump(`machine ${maj.nom} mise à jour`))
      .catch(erreurVersToast);
  });
  $('machines').addEventListener('click', (e) => {
    const bouton = e.target as HTMLElement;
    if (bouton.dataset.champ !== 'retirer') return;
    const nom = (bouton.closest('.machine-row') as HTMLElement | null)?.dataset.nom;
    if (!nom || !window.confirm(`Retirer la machine « ${nom} » ?`)) return;
    void provider
      .deleteMachine(nom)
      .then(() => rechargeParams())
      .then(() => bump(`machine retirée : ${nom}`))
      .catch(erreurVersToast);
  });
  $('btn-machine-ajout').addEventListener('click', () => {
    const nom = window.prompt('Nom de la nouvelle machine ?');
    if (!nom?.trim()) return;
    void provider
      .saveMachine({ nom: nom.trim(), couleur: '#708DA4', en_service: true })
      .then(() => rechargeParams())
      .then(() => bump(`machine ajoutée : ${nom.trim()}`))
      .catch(erreurVersToast);
  });

  $('btn-motif-ajout').addEventListener('click', () => {
    const fr = ($('nouveau-motif') as HTMLInputElement).value.trim();
    if (!fr) return;
    const en = ($('nouveau-motif-en') as HTMLInputElement).value.trim();
    const enregistre = (texteEn: string): void => {
      void provider
        .saveMotif({ fr, en: texteEn })
        .then(() => rechargeParams())
        .then(() => {
          bump(`motif ajouté : ${fr}`);
          ($('nouveau-motif') as HTMLInputElement).value = '';
          ($('nouveau-motif-en') as HTMLInputElement).value = '';
        })
        .catch(erreurVersToast);
    };
    if (en) enregistre(en);
    else void provider.traduire(fr).then((t) => enregistre(t ?? traductionLocale(fr)));
  });
  $('motifs').addEventListener('click', (e) => {
    const fr = (e.target as HTMLElement).dataset.motif;
    if (!fr) return;
    void provider
      .deleteMotif(fr)
      .then(() => rechargeParams())
      .then(() => bump(`motif retiré : ${fr}`))
      .catch(erreurVersToast);
  });

  $('btn-ciel-ajout').addEventListener('click', () => {
    const fr = ($('nouveau-ciel') as HTMLInputElement).value.trim();
    if (!fr) return;
    const en = ($('nouveau-ciel-en') as HTMLInputElement).value.trim();
    // Nouvel état ajouté en fin de liste (ordre = max + 10).
    const ordre = (params?.ciels ?? []).reduce((m, c) => Math.max(m, c.ordre), 0) + 10;
    const enregistre = (texteEn: string): void => {
      void provider
        .saveCiel({ fr, en: texteEn, ordre })
        .then(() => rechargeParams())
        .then(() => {
          bump(`état du ciel ajouté : ${fr}`);
          ($('nouveau-ciel') as HTMLInputElement).value = '';
          ($('nouveau-ciel-en') as HTMLInputElement).value = '';
        })
        .catch(erreurVersToast);
    };
    if (en) enregistre(en);
    else void provider.traduire(fr).then((t) => enregistre(t ?? traductionLocale(fr)));
  });
  $('ciels').addEventListener('change', (e) => {
    const champ = e.target as HTMLInputElement;
    const rangee = champ.closest('.machine-row') as HTMLElement | null;
    const ciel = params?.ciels.find((c) => c.fr === rangee?.dataset.fr);
    if (!ciel || !rangee) return;
    const maj: Ciel = { ...ciel };
    if (champ.dataset.champ === 'fr') maj.fr = champ.value.trim() || ciel.fr;
    if (champ.dataset.champ === 'en') maj.en = champ.value.trim();
    if (champ.dataset.champ === 'ordre') maj.ordre = Number(champ.value) || ciel.ordre;
    // Renommer le FR (clé primaire) = créer la nouvelle ligne puis retirer
    // l'ancienne ; on enregistre AVANT de supprimer pour ne rien perdre.
    const promesse =
      maj.fr !== ciel.fr
        ? provider.saveCiel(maj).then(() => provider.deleteCiel(ciel.fr))
        : provider.saveCiel(maj);
    void promesse
      .then(() => rechargeParams())
      .then(() => bump(`état du ciel ${maj.fr} mis à jour`))
      .catch(erreurVersToast);
  });
  $('ciels').addEventListener('click', (e) => {
    const bouton = e.target as HTMLElement;
    if (bouton.dataset.champ !== 'retirer') return;
    const fr = (bouton.closest('.machine-row') as HTMLElement | null)?.dataset.fr;
    if (!fr) return;
    // Un état actuellement affiché en gare ne peut pas être supprimé.
    if (params && cielUtilise(fr, params.meteo_sommet.ciel_fr)) {
      toast(`Impossible : « ${fr} » est l'état météo affiché en gare.`);
      return;
    }
    if (!window.confirm(`Supprimer l'état du ciel « ${fr} » ?`)) return;
    void provider
      .deleteCiel(fr)
      .then(() => rechargeParams())
      .then(() => bump(`état du ciel retiré : ${fr}`))
      .catch(erreurVersToast);
  });

  $('btn-user-ajout').addEventListener('click', () => {
    const f = $('form-user');
    f.style.display = f.style.display === 'none' ? '' : 'none';
  });
  $('btn-user-inviter').addEventListener('click', () => {
    const nom = ($('user-nouveau-nom') as HTMLInputElement).value.trim();
    const email = ($('user-nouveau-email') as HTMLInputElement).value.trim();
    const choisis = [
      ...document.querySelectorAll<HTMLInputElement>('#user-nouveau-roles input:checked'),
    ].map((c) => c.dataset.role as Role);
    if (!nom || !email) {
      toast('Nom et email requis');
      return;
    }
    if (choisis.length === 0) {
      toast('Cochez au moins un rôle pour cette personne');
      return;
    }
    void provider
      .inviteUser(email, nom, choisis)
      .then(() => provider.listUsers())
      .then((liste) => {
        utilisateurs = liste;
        bump(`utilisateur invité : ${email}`);
        toast(`Invitation envoyée à ${email}`);
        rendreParametres();
      })
      .catch(erreurVersToast);
  });
  $('user-filtre').addEventListener('input', filtreUtilisateurs);
  $('users').addEventListener('change', (e) => {
    const champ = e.target as HTMLInputElement;
    const id = (champ.closest('.user-row') as HTMLElement | null)?.dataset.user;
    const u = utilisateurs.find((x) => x.user_id === id);
    if (!u) return;

    // Rôles : on envoie l'ENSEMBLE voulu, le fournisseur en déduit ce qu'il
    // faut attribuer puis retirer — dans cet ordre, celui qu'impose la base.
    if (champ.dataset.role) {
      const role = champ.dataset.role as Role;
      const voulus = champ.checked ? [...u.roles, role] : u.roles.filter((r) => r !== role);
      void provider
        .setRolesUser(u.user_id, voulus)
        .then(() => provider.listUsers())
        .then((liste) => {
          utilisateurs = liste;
          bump(
            `${champ.checked ? 'rôle attribué' : 'rôle retiré'} : ${LIBELLE_ROLE[role]} — ${u.email}`,
          );
          toast(
            champ.checked
              ? `${LIBELLE_ROLE[role]} attribué à ${u.nom}`
              : `${LIBELLE_ROLE[role]} retiré à ${u.nom}`,
          );
          rendreParametres();
        })
        .catch((erreur: unknown) => {
          erreurVersToast(erreur);
          rendreParametres(); // la case revient à l'état réel
        });
      return;
    }

    if (champ.dataset.champ === 'actif') {
      const voulu = { ...u, actif: champ.checked };
      void provider
        .saveUser(voulu)
        .then(() => provider.listUsers())
        .then((liste) => {
          utilisateurs = liste;
          bump(`compte ${champ.checked ? 'réactivé' : 'désactivé'} : ${u.email}`);
          rendreParametres();
        })
        .catch((erreur: unknown) => {
          erreurVersToast(erreur);
          rendreParametres();
        });
    }
  });
  $('users').addEventListener('click', (e) => {
    const bouton = e.target as HTMLElement;
    const id = (bouton.closest('.user-row') as HTMLElement | null)?.dataset.user;
    const u = utilisateurs.find((x) => x.user_id === id);
    if (!u) return;
    if (bouton.dataset.champ === 'reset') {
      void provider
        .resetMotDePasse(u.email)
        .then(() => toast(`Réinitialisation du mot de passe envoyée à ${u.email}`))
        .catch(erreurVersToast);
    } else if (bouton.dataset.champ === 'supprimer') {
      if (!window.confirm(`Supprimer définitivement le compte de ${u.nom} (${u.email}) ?`)) return;
      void provider
        .deleteUser(u.user_id)
        .then(() => provider.listUsers())
        .then((liste) => {
          utilisateurs = liste;
          bump(`utilisateur supprimé : ${u.email}`);
          toast(`Compte supprimé : ${u.email}`);
          rendreParametres();
        })
        .catch(erreurVersToast);
    }
  });

  // Périodes d'ouverture (site web) : enregistrées dès que la saisie est
  // complète et cohérente, comme le délai « à quai » juste au-dessus.
  const lignesPeriodes = (): { du: string; au: string }[] =>
    [...$('periodes-liste').querySelectorAll<HTMLElement>('[data-i]')].map((ligne) => ({
      du: ligne.querySelector<HTMLInputElement>('[data-champ="du"]')?.value ?? '',
      au: ligne.querySelector<HTMLInputElement>('[data-champ="au"]')?.value ?? '',
    }));
  $('periodes-liste').addEventListener('change', () => enregistrePeriodes(lignesPeriodes()));
  $('periodes-liste').addEventListener('click', (ev) => {
    const bouton = (ev.target as HTMLElement).closest<HTMLElement>('[data-champ="retirer"]');
    const ligne = bouton?.closest<HTMLElement>('[data-i]');
    if (!ligne) return;
    const lignes = lignesPeriodes();
    lignes.splice(Number(ligne.dataset.i), 1);
    (document.activeElement as HTMLElement | null)?.blur();
    enregistrePeriodes(lignes);
  });
  $('btn-periode-ajout').addEventListener('click', () => {
    periodesSaisie = [...lignesPeriodes(), { du: '', au: '' }];
    rendrePeriodesOuverture();
  });

  // « À quai » en gare d'origine : exprimé en MINUTES à la saisie, stocké en
  // secondes comme le reste du moteur.
  $('a-quai-origine').addEventListener(
    'input',
    antiRebond(() => {
      const minutes = Math.min(
        30,
        Math.max(0, Number(($('a-quai-origine') as HTMLInputElement).value) || 0),
      );
      void provider
        .saveParams({ a_quai_origine_s: minutes * 60 })
        .then(() => rechargeParams())
        .then(() => {
          bump(`« à quai » en gare d'origine → ${minutes} min`);
          toast(`Les gares d'origine annoncent « À QUAI » ${minutes} min avant le départ`);
        })
        .catch(erreurVersToast);
    }),
  );
}

// ---------------------------------------------------------------------------
// Publication
// ---------------------------------------------------------------------------

/**
 * Publie le brouillon : c'est ICI, et seulement ici, que les écritures
 * réseau des onglets Bandeau et Circulations ont lieu (docs/01 §5.6 révisé
 * le 29/08/2026). Chaque catégorie (météo/vitesse, messages, circulations,
 * bascule Terminus) est écrite indépendamment : l'échec d'une catégorie ne
 * doit ni bloquer les autres, ni être annoncé comme un succès (même
 * principe que « jamais de succès silencieux » déjà en vigueur ailleurs).
 * Seules les catégories qui ont RÉUSSI sont vidées de leur brouillon.
 */
async function publieLeBrouillon(): Promise<boolean> {
  const echecs: string[] = [];
  /**
   * Échec consigné AVEC sa cause. Jusqu'ici `erreurVersToast()` affichait le
   * vrai message, que le toast « Publication incomplète » écrasait une
   * fraction de seconde plus tard : l'agent ne voyait jamais la cause, ce qui
   * a coûté deux allers-retours le 04/09/2026. Les causes réelles sont
   * désormais gardées et affichées dans un bandeau PERSISTANT.
   */
  const causes: string[] = [];
  const echoue = (quoi: string, erreur: unknown): void => {
    echecs.push(quoi);
    causes.push(`${quoi} : ${erreur instanceof Error ? erreur.message : String(erreur)}`);
  };

  if (Object.keys(brouillonParams).length > 0) {
    try {
      await provider.saveParams(brouillonParams);
      brouillonParams = {};
    } catch (erreur) {
      echoue('météo, vitesse ou journée sans train', erreur);
    }
  }

  if (brouillonMessages.size > 0) {
    const entrees = [...brouillonMessages.entries()];
    for (const [id, message] of entrees) {
      try {
        if (message === null) {
          await provider.deleteMessage(id);
        } else if (estIdMessageBrouillon(id)) {
          await provider.saveMessage({ ...message, id: '' }); // création : id attribué par la base
        } else {
          await provider.saveMessage(message);
        }
        brouillonMessages.delete(id);
      } catch (erreur) {
        echoue(`message ${id}`, erreur);
      }
    }
  }

  // Suppressions de trains supplémentaires D'ABORD : si l'agent a supprimé
  // puis recréé un train au même numéro, la création doit gagner.
  for (const [date, numeros] of [...brouillonSupSupprimes.entries()]) {
    for (const numeroMontee of [...numeros]) {
      try {
        await provider.supprimerTrainSup(date, numeroMontee);
        numeros.delete(numeroMontee); // ce qui a réussi sort du brouillon
      } catch (erreur) {
        echoue(`suppression du train supplémentaire ${numeroMontee} du ${date}`, erreur);
      }
    }
    if (numeros.size === 0) brouillonSupSupprimes.delete(date);
  }

  // La SECTION avant la bascule Terminus : la section est la borne
  // extérieure, l'écrire d'abord évite un état intermédiaire où la colonne
  // Terminus désignerait une gare déjà hors service.
  for (const [date, section] of [...brouillonSection.entries()]) {
    try {
      await provider.setSectionJour(date, section);
      brouillonSection.delete(date);
    } catch (erreur) {
      echoue(`ligne exploitée du ${date}`, erreur);
    }
  }

  // La bascule Terminus AVANT les circulations (M-21). Elle PRÉ-REMPLIT la
  // colonne Terminus, et « la colonne reste prioritaire et ajustable »
  // (docs/01 §2.3) : la publier en dernier écrasait le geste de l'agent, de
  // sorte que la journée publiée ne ressemblait pas à celle qu'il venait de
  // relire. Un train supplémentaire créé plus bas porte son propre terminus
  // (`creerTrainSup` insère la ligne complète), il n'attend rien du
  // pré-remplissage.
  for (const [date, flag] of [...brouillonTerminus.entries()]) {
    try {
      await provider.setTerminusBellevue(date, flag);
      brouillonTerminus.delete(date);
    } catch (erreur) {
      echoue(`bascule de terminus du ${date}`, erreur);
    }
  }

  // MACHINES DU JOUR avant les circulations : la liste et les rames qu'elle a
  // recalculées partent dans la même publication ; si la liste échoue, les
  // rames partent quand même (elles sont ce que l'agent a relu), et la liste
  // reste en attente, dite dans le bandeau des causes.
  for (const [date, machines] of [...brouillonMachines.entries()]) {
    try {
      await provider.setMachinesJour(date, machines);
      brouillonMachines.delete(date);
    } catch (erreur) {
      echoue(`machines du jour du ${date}`, erreur);
    }
  }

  for (const [date, parNumero] of [...brouillonCirc.entries()]) {
    // Rotations sup NEUVES → creerTrainSup (insert des deux lignes) ; tout le
    // reste, modification d'un renfort déjà en base comprise → écriture
    // groupée. La nouveauté est MARQUÉE, jamais devinée (`routageCirculations`).
    let routage;
    try {
      routage = routageCirculations([...parNumero.values()], brouillonSupNeufs.get(date));
    } catch (erreur) {
      echoue(`circulations du ${date}`, erreur);
      continue;
    }

    // CHAQUE écriture réussie sort du brouillon immédiatement. Vider la date
    // entière seulement « si tout passe » faisait réapparaître comme « en
    // attente » des trains DÉJÀ enregistrés en base — observé en production
    // le 04/09/2026 sur le train sup 101/102.
    for (const { montee, descente } of routage.creations) {
      try {
        await provider.creerTrainSup(date, montee, descente);
        parNumero.delete(montee.numero);
        parNumero.delete(descente.numero);
        brouillonSupNeufs.get(date)?.delete(montee.numero);
      } catch (erreur) {
        echoue(`création du train supplémentaire ${montee.numero} du ${date}`, erreur);
      }
    }

    if (routage.misesAJour.length > 0) {
      try {
        await provider.saveCirculations(routage.misesAJour);
        for (const c of routage.misesAJour) parNumero.delete(c.numero);
      } catch (erreur) {
        // Écriture groupée : en cas d'échec on garde TOUT le lot. Une reprise
        // est idempotente (upsert sur date + numéro), alors qu'oublier une
        // ligne réellement non écrite la perdrait pour de bon.
        echoue(`circulations du ${date}`, erreur);
      }
    }

    if (parNumero.size === 0) brouillonCirc.delete(date);
    if (brouillonSupNeufs.get(date)?.size === 0) brouillonSupNeufs.delete(date);
  }

  rafraichitMessagesEffectifs();
  rafraichitParamsEffectifs();
  rafraichitJourEffectif();

  if (echecs.length > 0) {
    // La CAUSE dans un bandeau persistant, le résumé dans le toast : un
    // diagnostic qui s'efface avant d'être lu ne sert à personne.
    // Le COMPTE, lui, alimente la barre : c'est lui qui la fait passer en
    // état « échec » — filet rouge, barre plus haute, « Réessayer ».
    echecsEnAttente = echecs.length;
    echecPublicationISO = new Date().toISOString();
    afficheEchecPublication(causes);
    toast(
      `⚠ Publication incomplète — resté(e) en attente : ${echecs.join(', ')}. Réessayez « Publier ».`,
    );
    // Publication partielle : on recompte ce qui reste réellement en écart
    // plutôt que de réafficher un total devenu faux.
    recalculeEcarts();
    return false;
  }
  afficheEchecPublication([]);
  return true;
}

/**
 * Bandeau des causes d'une publication incomplète. Persistant : il n'est
 * effacé que par une publication qui réussit, ou par une nouvelle tentative.
 */
function afficheEchecPublication(causes: string[], titre = 'Publication incomplète'): void {
  const bloc = $('echec-publication');
  if (causes.length === 0) {
    bloc.style.display = 'none';
    bloc.textContent = '';
    // La barre repasse de l'état « échec » à l'état réel : c'est le SEUL
    // endroit qui efface l'échec, appelé par une réussite ou par une nouvelle
    // tentative. Jamais par le simple écoulement du temps.
    echecsEnAttente = 0;
    echecPublicationISO = null;
    majBarrePublication();
    return;
  }
  bloc.style.display = '';
  bloc.innerHTML =
    `<b>⚠ ${echapper(titre)}</b><ul>` +
    causes.map((c) => `<li>${echapper(c)}</li>`).join('') +
    '</ul>';
}

/**
 * Publie la hauteur RÉELLE de la barre « Publier » dans `--barre-publier-h`.
 *
 * `body { padding-bottom }` était calé sur sa hauteur de bureau (92 px). Or
 * la barre n'a pas une hauteur : au téléphone (≤ 768 px) elle passe sur deux
 * rangs, et un échec de publication y ajoute encore sa cause. Mesuré à 390 px
 * avant correction : 124 px de barre pour 92 de réserve — la dernière ligne
 * du tableau restait cachée derrière elle. La feuille consomme la variable
 * (`calc(var(--barre-publier-h, 70px) + 22px)`) et garde sa valeur de bureau
 * si l'observateur manque.
 */
function suitHauteurBarrePublier(): void {
  if (typeof ResizeObserver === 'undefined') return;
  const barre = $('barre-publier');
  new ResizeObserver(() => {
    // Barre masquée (avant connexion) : hauteur nulle, on garde le repli.
    const hauteur = barre.getBoundingClientRect().height;
    if (hauteur > 0) {
      document.documentElement.style.setProperty('--barre-publier-h', `${Math.ceil(hauteur)}px`);
    }
  }).observe(barre);
}

function initPublication(): void {
  suitHauteurBarrePublier();
  $('btn-apercu').addEventListener('click', () =>
    window.open(`ecran.html?gare=saint-gervais${suffixeDemo()}`, '_blank'),
  );
  $('btn-publier').addEventListener('click', () => {
    // Le résumé consigné décrit les ÉCARTS RÉELS : une température revenue à
    // sa valeur d'origine n'y figure pas.
    const resume = resumeEcarts(ecartsCourants);
    afficheEchecPublication([]); // la tentative précédente n'a plus cours
    void publieLeBrouillon()
      .then((succes) => {
        if (!succes) return; // les catégories en échec restent en attente, rien n'est journalisé
        journal.length = 0;
        referenceMajMs = Date.now(); // nouvelle référence de fraîcheur des écrans : les écrans reçoivent seulement maintenant
        return chargeTout()
          .then(() => {
            rendreTout();
            // Le bulletin lit la journée PUBLIÉE : ouvert, il se relit.
            if (ongletBulletin && $('t-bulletin').classList.contains('on')) void ouvreBulletin();
            return provider.logPublication(resume);
          })
          .then(() => provider.dernierePublication().catch(() => null))
          .then((quand) => {
            dernierePublicationVue = quand;
            void rendreEcrans().then(fixeReference);
            fixeReference(); // référence remise à jour immédiatement
            toast('✓ Publié — les 6 gares sont synchronisées · consigné dans l’historique');
          });
      })
      .catch(erreurVersToast);
  });
}

// ---------------------------------------------------------------------------
// Démarrage
// ---------------------------------------------------------------------------

async function demarre(): Promise<void> {
  poseFavicon();
  ($('logo') as HTMLImageElement).src = __LOGO_ROND_BLANC__;
  // Logo sur les cartes de connexion : les seuls écrans vus avant d'être
  // identifié, et les seuls où le logo COULEUR a sa place (fond blanc).
  // THÈME SOMBRE (20/10/2026) : la carte devient sombre, et le logo couleur
  // y perd ses traits NOIRS (#0a0b09) — on prend alors le logo rond BLANC,
  // celui de l'en-tête. Il suit le thème EFFECTIF (choix du poste, sinon
  // réglage de l'appareil), en direct : changer l'un ou l'autre suffit.
  monteChoixTheme({
    conteneurs: document.querySelectorAll<HTMLElement>('[data-choix-theme]'),
    racine: document.documentElement,
    stockage: () => localStorage,
    appareilSombre: window.matchMedia('(prefers-color-scheme: dark)'),
    surChangement: (theme) =>
      document
        .querySelectorAll<HTMLImageElement>('.logo-connexion')
        .forEach((img) => (img.src = theme === 'sombre' ? __LOGO_ROND_BLANC__ : __LOGO_ROND__)),
  });
  rendreBaseServie();
  rendreVersion();
  rendreSimulation();
  initOnglets();
  initCirculations();
  initMessages();
  initMedias();
  initEcrans();
  initBibliotheque();
  initBandeau();
  initJournal();
  initParametres();
  initPublication();
  ongletHoraires = initOngletHoraires({
    provider,
    $,
    toast,
    erreurVersToast,
    roles: () => roles,
    // Une grille chargée ou (dés)activée change les grilles ACTIVES et donc
    // la journée affichée : on relit tout, comme après une publication.
    apresChangement: async () => {
      await chargeTout();
      rendreTout();
    },
  });

  // SORTIE DE L'APERÇU. Le bouton vit dans le bandeau, au-dessus des onglets :
  // il est donc atteignable depuis n'importe lequel, en un clic (§4).
  $('apercu-sortir').addEventListener('click', sortApercu);

  // ENTRÉE 1 — à côté de la carte « Onglets visibles par rôle » : c'est là
  // qu'on décide ce que chaque rôle voit, donc là qu'on veut le vérifier.
  $('apercu-lancer').addEventListener('click', () => {
    const choix = $('apercu-choix') as HTMLSelectElement;
    const role = choix.value as Role;
    if (!ROLES.includes(role)) return;
    entreApercu([role]);
  });

  // ENTRÉE 2 — sur chaque ligne de l'annuaire. On prévisualise les RÔLES de ce
  // compte (§2), pas le compte : rien de personnel n'est simulé, et deux
  // comptes aux mêmes rôles donnent rigoureusement le même aperçu.
  $('users').addEventListener('click', (e) => {
    const bouton = e.target as HTMLElement;
    if (bouton.dataset.champ !== 'voir-comme') return;
    const id = (bouton.closest('.user-row') as HTMLElement | null)?.dataset.user;
    const u = utilisateurs.find((x) => x.user_id === id);
    if (u) entreApercu(u.roles);
  });

  $('btn-deconnexion').addEventListener('click', () => {
    // Le brouillon (Bandeau, Circulations) ne vit qu'en mémoire : se
    // déconnecter sans publier le perdrait silencieusement.
    // LE COMPTE VIENT DU BROUILLON PENDANT L'APERÇU. `modifs` compte les
    // écarts avec ce qui est AFFICHÉ, et l'aperçu suspend la surimpression du
    // brouillon : il vaudrait donc ZÉRO, et l'avertissement annoncerait
    // « 0 modification(s) seront perdues » alors qu'il y en a. Le garde-fou
    // lui-même (`rienEnAttente`) lit déjà le brouillon et n'a jamais menti ;
    // c'est le NOMBRE qui devenait faux.
    const enAttente = enApercu() ? nbEnAttente() : modifs;
    if (
      !rienEnAttente() &&
      !window.confirm(
        `${enAttente} modification(s) en attente de publication seront perdues. Se déconnecter quand même ?`,
      )
    ) {
      return;
    }
    // DÉCONNEXION RÉELLE (E-01). Avant, ce bouton vidait `sessionStorage` et
    // rechargeait : or le jeton de rafraîchissement de Supabase vit dans
    // `localStorage`. La session survivait donc à la sortie, sur un poste de
    // gare éventuellement partagé, et un simple rechargement y rentrait.
    //
    // L'ordre compte. On ferme la session D'ABORD, on nettoie ensuite, et on
    // ne recharge qu'à la fin : un rechargement anticipé interromprait
    // l'appel réseau et laisserait la session ouverte. Un échec — réseau
    // coupé — ne doit pas retenir l'agent devant un écran connecté : on
    // nettoie et on recharge quand même, et le fournisseur a de son côté
    // déjà oublié le profil qu'il gardait en mémoire.
    sortieVoulue = true; // la fermeture qui suit est la nôtre : pas de verrou
    garde?.arrete();
    void provider
      .signOut()
      .catch(() => undefined)
      .finally(() => {
        sessionStorage.clear();
        window.location.reload();
      });
  });

  // Même risque en cas de fermeture d'onglet ou de rechargement accidentel.
  window.addEventListener('beforeunload', (e) => {
    // Sortie déjà confirmée par l'agent (Quitter, changement de compte) : le
    // navigateur n'a pas à reposer la question.
    if (sortieVoulue || rienEnAttente()) return;
    e.preventDefault();
  });

  // GARDE DU POSTE PARTAGÉ (src/core/garde-session.ts). Sur ordinateur
  // seulement : l'appli Android et les téléphones gardent la connexion
  // jusqu'à la durée maximale imposée par le serveur.
  const lit = (cle: string): string | null => {
    try {
      return localStorage.getItem(cle);
    } catch {
      return null; // stockage interdit : la garde redemandera le mot de passe
    }
  };
  const garde = posteGarde(navigator.userAgent)
    ? creeGarde({
        stockage: { getItem: lit, setItem: (cle, valeur) => localStorage.setItem(cle, valeur) },
        maintenant: () => Date.now(),
        cible: window,
        page: document,
        chaque: (fn, ms) => {
          const battement = window.setInterval(fn, ms);
          return () => window.clearInterval(battement);
        },
        surPreavis: (visible) => {
          $('avis-session').hidden = !visible;
        },
        surFermeture: () => verrouille('inactivite'),
      })
    : null;

  /** Ce que l'écran de connexion recouvre : rendu inerte, clavier compris. */
  const sousLeVerrou = (): HTMLElement[] => [
    $('contenu'),
    $('barre-publier'),
    ...document.querySelectorAll<HTMLElement>('.barre-haute'),
  ];

  /** Dit, sur la carte de connexion, pourquoi le mot de passe est redemandé. */
  function annonceFermeture(motif: MotifFermeture | 'session-fermee', conserve: boolean): void {
    $('login-info').textContent =
      messageFermeture(motif) +
      (conserve ? ' Vos modifications non publiées sont conservées sur cette page.' : '');
    $('login-info').hidden = false;
  }

  /**
   * Recouvre la page de l'écran de connexion SANS la recharger : le brouillon
   * (Bandeau, Circulations) ne vit qu'en mémoire, et une fermeture que l'agent
   * n'a pas demandée ne doit pas le lui faire perdre.
   *
   * Pour une inactivité, la session est RÉELLEMENT fermée (`signOut`) : ce
   * n'est pas un voile posé sur une session ouverte. Pour les autres motifs,
   * elle l'est déjà — c'est ce qui nous amène ici.
   */
  function verrouille(motif: MotifFermeture | 'session-fermee'): void {
    if (sessionVerrouillee || sortieVoulue) return;
    sessionVerrouillee = true;
    garde?.arrete();
    // L'APERÇU « voir comme » s'arrête ici. Il refuse `signIn` — à raison,
    // partout ailleurs — et l'agent ne pourrait donc pas se reconnecter. Ses
    // vrais rôles reviennent ; la page sera redessinée à la reconnexion.
    if (rolesSimules !== null) {
      rolesSimules = null;
      roles = rolesReels;
      try {
        sessionStorage.removeItem(CLE_APERCU);
      } catch {
        /* stockage indisponible */
      }
    }
    annonceFermeture(motif, !rienEnAttente());
    $('login-erreur').textContent = '';
    ($('login-email') as HTMLInputElement).value = profilConnecte?.email ?? '';
    ($('login-mdp') as HTMLInputElement).value = '';
    for (const zone of sousLeVerrou()) zone.inert = true;
    $('connexion').style.display = '';
    ($('login-mdp') as HTMLInputElement).focus();
    if (motif === 'inactivite') void provider.signOut().catch(() => undefined);
  }

  /**
   * Reconnexion sur une page verrouillée. Le MÊME compte, avec les mêmes
   * rôles, retrouve la page telle qu'il l'a laissée. Tout autre cas repart
   * d'une page neuve : le brouillon d'un agent ne se publie pas sous le nom
   * d'un autre (l'agent l'a confirmé avant de se connecter, voir le formulaire).
   */
  async function reprendApresVerrou(): Promise<void> {
    const profil = await provider.getProfil();
    const memeCompte =
      profilConnecte !== null &&
      profil.email.toLowerCase() === profilConnecte.email.toLowerCase() &&
      [...profil.roles].sort().join() === [...rolesReels].sort().join();
    if (!memeCompte) {
      sortieVoulue = true;
      // La page neuve ne doit pas refermer la session qu'on vient d'ouvrir.
      garde?.marque();
      try {
        sessionStorage.removeItem(CLE_APERCU); // l'aperçu d'un autre ne se transmet pas
      } catch {
        /* stockage indisponible */
      }
      window.location.reload();
      return;
    }
    profilConnecte = profil;
    sessionVerrouillee = false;
    for (const zone of sousLeVerrou()) zone.inert = false;
    $('connexion').style.display = 'none';
    $('login-info').hidden = true;
    ($('login-mdp') as HTMLInputElement).value = '';
    garde?.demarre();
    // Relecture complète : la base a pu changer pendant le verrou, et un
    // aperçu a pu être quitté. Le brouillon se repose par-dessus, comme après
    // chaque signal temps réel.
    rechargePourApercu();
  }

  let veilleBranchee = false;

  /** Charge le profil de la session ouverte et entre dans la supervision. */
  async function entreAvecSession(): Promise<void> {
    profilConnecte = await provider.getProfil();
    roles = profilConnecte.roles;
    rolesReels = roles;
    // APERÇU RESTAURÉ. `sessionStorage` survit à un rechargement accidentel de
    // l'onglet : sans cela, la page reviendrait en mode normal SANS le dire,
    // et l'agent croirait lire ses propres droits. Le droit d'entrée est
    // revérifié sur les rôles RÉELS — une valeur forgée à la main n'ouvre
    // rien, et de toute façon elle n'accorde aucun droit, elle en retire.
    const simules = rolesApercuStockes(sessionStorage);
    if (simules !== null && aLeDroit(rolesReels, 'comptes.lire')) {
      rolesSimules = simules;
      roles = simules;
    }
    // Un échec ne bloque RIEN : `null` fait retomber la barre sur la matrice
    // du code, exactement comme avant l'existence de ce réglage.
    visibiliteOnglets = await provider.getOngletsParRole().catch(() => null);
    utilisateurs = await provider.listUsers().catch(() => []);
    await apresConnexion();
    $('login-info').hidden = true;
    // Les comptes de poste du guichet ne sont pas gardés (`compteDePoste`).
    if (!compteDePoste(rolesReels)) garde?.demarre();
    if (!veilleBranchee) {
      veilleBranchee = true;
      provider.onSessionFermee(() => verrouille('session-fermee'));
    }
  }

  $('form-connexion').addEventListener('submit', (e) => {
    e.preventDefault();
    const email = ($('login-email') as HTMLInputElement).value.trim();
    const mdp = ($('login-mdp') as HTMLInputElement).value;
    $('login-erreur').textContent = '';
    if (sessionVerrouillee) {
      const autreCompte = email.toLowerCase() !== (profilConnecte?.email ?? '').toLowerCase();
      if (
        autreCompte &&
        !rienEnAttente() &&
        !window.confirm(
          `${modifs} modification(s) non publiée(s) de ${libelleUtilisateur(profilConnecte)} seront perdues. Continuer avec un autre compte ?`,
        )
      ) {
        return;
      }
      void provider
        .signIn(email, mdp)
        .then(reprendApresVerrou)
        .catch((erreur: unknown) => {
          $('login-erreur').textContent = messageRefusConnexion(erreur);
        });
      return;
    }
    void provider
      .signIn(email, mdp)
      .then(entreAvecSession)
      .catch((erreur: unknown) => {
        // Un compte désactivé refusait sans dire quoi faire (§5) : le refus ne
        // change pas, seul son libellé devient actionnable.
        $('login-erreur').textContent = messageRefusConnexion(erreur);
      });
  });

  // « Mot de passe oublié » : l'agent demande son propre lien. Aucun appel
  // réseau ici, seulement des écouteurs — la page de connexion ne charge rien
  // de plus qu'avant.
  brancheMotDePasseOublie({
    dom: {
      formConnexion: $('form-connexion'),
      formOubli: $('form-oubli'),
      lienOubli: $('lien-oubli'),
      lienRetour: $('oubli-retour'),
      formulaireOubli: $('form-oubli'),
      champLogin: $('login-email') as HTMLInputElement,
      champOubli: $('oubli-email') as HTMLInputElement,
      bouton: $('oubli-envoyer') as HTMLButtonElement,
      zone: $('oubli-erreur'),
    },
    reset: (email) => provider.resetMotDePasse(email),
    // Le MÊME discriminant que le reste de la page : présence de la
    // configuration Supabase. Pas de second mécanisme à tenir à jour.
    modeDemo: !configSupabasePresente(),
    horlogerie: {
      maintenantMs: () => Date.now(),
      chaqueSeconde: (fn) => {
        const battement = window.setInterval(fn, 1000);
        return () => window.clearInterval(battement);
      },
    },
  });

  // Lien reçu par e-mail refusé par Supabase (expiré, déjà utilisé…) : on le
  // dit clairement au-dessus du formulaire plutôt que de laisser la personne
  // chercher un mot de passe qu'elle n'a jamais choisi.
  if (lienAuth && 'erreur' in lienAuth) {
    $('login-erreur').textContent = lienAuth.erreur;
    history.replaceState(null, '', window.location.pathname + window.location.search);
    return;
  }

  // Invitation ou réinitialisation : la session est ouverte par le jeton du
  // lien, mais aucun mot de passe n'existe encore — on le fait choisir ici.
  if (lienAuth && 'type' in lienAuth && lienAuth.type !== 'autre') {
    await accueilMotDePasse(lienAuth.type, entreAvecSession);
    return;
  }

  // Session déjà ouverte (Supabase persiste, mock via sessionStorage)
  try {
    // POSTE PARTAGÉ : le navigateur a été fermé, ou personne n'a touché le
    // poste depuis une heure. La session mémorisée est fermée et le mot de
    // passe redemandé — y compris quand le navigateur rouvre tout seul les
    // onglets de la veille, ce qu'un simple stockage « par onglet » laisserait
    // passer. Le profil est lu AVANT de fermer : il dit si le compte est gardé.
    const motif = garde
      ? motifAuDemarrage(Date.now(), lit(CLE_ACTIVITE), lit(CLE_BATTEMENT))
      : null;
    if (motif !== null && (await provider.sessionPresente())) {
      const profil = await provider.getProfil();
      if (!compteDePoste(profil.roles)) {
        await provider.signOut().catch(() => undefined);
        ($('login-email') as HTMLInputElement).value = profil.email;
        annonceFermeture(motif, false);
        return;
      }
    }
    // Le profil vient de la base, pas de l'onglet : un onglet rouvert
    // affichait « agent connecté » puisque la clé de session lui manquait.
    await entreAvecSession();
  } catch {
    // pas de session : formulaire de connexion
  }
}

/**
 * Formulaire « choisissez votre mot de passe » affiché à la place de la
 * connexion après un lien d'invitation ou de réinitialisation. Une fois le mot
 * de passe enregistré, on entre directement dans la supervision.
 */
async function accueilMotDePasse(
  type: 'invite' | 'recovery',
  entreAvecSession: () => Promise<void>,
): Promise<void> {
  const textes = texteFormulaireMotDePasse(type);
  $('form-connexion').hidden = true;
  $('form-mdp').hidden = false;
  $('mdp-titre').textContent = textes.titre;
  $('mdp-consigne').textContent = textes.consigne;
  ($('mdp-valider') as HTMLButtonElement).textContent = textes.bouton;

  // Rappelle pour quel compte on agit ; si le SDK n'a pas pu ouvrir la
  // session (jeton mort, horloge fausse), on le signale tout de suite.
  try {
    const profil = await provider.getProfil();
    $('mdp-compte').textContent = `Compte : ${profil.email}`;
  } catch {
    $('mdp-compte').textContent = '';
    $('mdp-erreur').textContent =
      'Le lien n’a pas permis d’ouvrir votre compte (expiré ou déjà utilisé). ' +
      'Demandez un nouvel envoi à un administrateur.';
    ($('mdp-valider') as HTMLButtonElement).disabled = true;
  }

  $('form-mdp').addEventListener('submit', (e) => {
    e.preventDefault();
    const mdp = ($('mdp-nouveau') as HTMLInputElement).value;
    const confirmation = ($('mdp-confirmation') as HTMLInputElement).value;
    const probleme = verifieMotDePasse(mdp, confirmation);
    $('mdp-erreur').textContent = probleme ?? '';
    if (probleme) return;
    const bouton = $('mdp-valider') as HTMLButtonElement;
    bouton.disabled = true;
    void provider
      .definirMotDePasse(mdp)
      .then(async () => {
        toast('Mot de passe enregistré');
        await entreAvecSession();
        $('form-mdp').hidden = true;
        $('form-connexion').hidden = false;
      })
      .catch((erreur: unknown) => {
        bouton.disabled = false;
        $('mdp-erreur').textContent = String(
          erreur instanceof Error ? erreur.message : 'Enregistrement impossible',
        );
      });
  });
}

void demarre();
