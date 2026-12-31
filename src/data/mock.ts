// DataProvider factice — démo complète SANS Supabase : l'état d'exploitation
// (circulations modifiées, terminus, messages, paramètres, médias, écrans)
// vit dans localStorage et se propage entre onglets (événement `storage`) :
// une modification en supervision mock apparaît sur les écrans mock < 2 s.
// Démo par défaut (maquette validée) : facultatifs 3/4/9/10/17/18 activés,
// retard +10 min (Météo) sur le TRAIN 11, descente 16 supprimée (Météo).
// Paramètre d'URL écran : ?terminus=N (bascule « à partir du TRAIN N »),
// &terminus-gare=col-de-voza pour une bascule au Col de Voza (Bellevue sinon).
// Connexion mock : le préfixe de l'e-mail fixe les RÔLES, « + » permettant le
// cumul (« technique+admin@demo » ouvre une session portant les deux ; un
// préfixe inconnu retombe sur « supervision ») ; mot de passe libre.
import {
  A_QUAI_ORIGINE_DEFAUT_S,
  appliqueTerminusBellevue,
  basculeDuFlag,
  datePrecedente,
  deltaBascule,
  gareDeBascule,
  generationJour,
  sectionReportee,
  serviceActif,
} from '../core/horaires';
import { refusRemplacementGrille, refusSuppressionGrille } from '../core/suppression-grille';
import { GARE_DEBUT_DEFAUT, GARE_FIN_DEFAUT } from '../core/types';
import type { EtatDoubleAuth, InscriptionDoubleAuth } from '../core/double-auth';
import { bilanSurveillance } from '../core/surveillance-ecrans';
import {
  LIBELLE_ROLE,
  ROLES,
  estDernierDetenteur,
  aLeDroit,
  motifCompteVerrouille,
  motifOngletVerrouille,
  peutAttribuer,
  plafondOnglets,
  peutGererProfil,
  rolesDemoDepuisEmail,
} from '../core/roles';
import { paramsAvecCorrections } from '../core/params';
import type { CorrectionParam } from '../core/params';
import type {
  AffectationPlanning,
  ResumeBulletin,
  BulletinManuel,
  Roulement,
  SaisieBulletin,
  TrainRoulement,
  VisaBulletin,
  LigneJournalBulletin,
  ResultatPrevenir,
} from '../core/types';
import type {
  AccesCourse,
  Affluence,
  Circulation,
  EcranInfo,
  EtatGuetteur,
  GareId,
  Grille,
  Jour,
  Machine,
  Media,
  Message,
  MediaMeta,
  ModeleMessage,
  Motif,
  NiveauAffluence,
  Ciel,
  MetadonneesGrille,
  OptionsEnregistrementGrille,
  Profil,
  PassageGrille,
  Params,
  Perturbation,
  Onglet,
  Role,
  VisibiliteOnglets,
  Session,
  SectionJour,
  TerminusFlag,
  GareLimite,
  User,
  EntreeJournal,
  FiltreJournal,
} from '../core/types';
import { contenuSansMetadonnees } from '../core/grilles';
import type { DataProvider, ReglagesPoste } from './provider';
import { changeLeBulletin, visaTombe } from './visa-mock';
// Grilles de référence (docs/grilles-historique/) : URL de fichiers copiés au
// build, jamais inlinées dans le JS.
import grandServiceUrl from '../../docs/grilles-historique/2026-ete-grand-service.json?url';
import petitServiceUrl from '../../docs/grilles-historique/2026-ete-petit-service.json?url';

const CLE_ETAT = 'tmb-mock-etat';
/**
 * Les heartbeats vivent dans une clé SÉPARÉE : écrits dans CLE_ETAT, ils
 * déclenchaient l'événement `storage` des autres onglets (6 écrans toutes
 * les 30 s) et donc un rechargement complet en boucle.
 */
const CLE_ECRANS = 'tmb-mock-ecrans';
const CLE_SESSION = 'tmb-mock-session';
const EVENEMENT_LOCAL = 'tmb-mock-change';

const FACULTATIFS_ACTIVES = [3, 4, 9, 10, 17, 18];

/**
 * Perturbation de DÉMONSTRATION : le jeu d'exemples des maquettes validées.
 * Le TRAIN 5 est complet, le TRAIN 11 n'a plus que quelques places — les deux
 * pastilles sont donc visibles d'emblée en `?demo=1`, sans rien déclarer.
 * Écarté dès que l'état local porte des déclarations pour la journée.
 */
const AFFLUENCE_DEMO: Record<number, NiveauAffluence> = { 5: 'complet', 11: 'limite' };

const MESSAGES_DEMO: Message[] = [
  {
    id: 'demo-1',
    texte_fr: 'Réservation obligatoire pour tous les trajets — pensez à réserver votre descente.',
    texte_en: 'Booking is compulsory for all journeys — remember to book your descent.',
    cible_type: 'toutes',
    priorite: 'normale',
    actif: true,
  },
  {
    id: 'demo-2',
    texte_fr: 'Restez derrière la ligne jaune à l’approche du train.',
    texte_en: 'Please stand behind the yellow line when the tram approaches.',
    cible_type: 'toutes',
    priorite: 'normale',
    actif: true,
  },
  {
    id: 'demo-3',
    texte_fr: 'Trains vélos : transport limité à 5 vélos, selon affluence.',
    texte_en: 'Bike trains: limited to 5 bikes, subject to capacity.',
    cible_type: 'toutes',
    priorite: 'normale',
    actif: true,
  },
];

/** Bibliothèque initiale validée par l'exploitant (voir supabase/ajout-modeles.sql). */
const MODELES_DEMO: ModeleMessage[] = [
  [
    'Réservation obligatoire',
    'Réservation',
    'Réservation obligatoire pour tous les trajets.',
    'Booking is compulsory for all journeys.',
  ],
  [
    'Réserver sa descente',
    'Réservation',
    'Pensez à réserver votre descente.',
    'Remember to book your descent.',
  ],
  [
    'Ligne jaune',
    'Sécurité',
    'Restez derrière la ligne jaune à l’approche du train.',
    'Please stand behind the yellow line when the tram approaches.',
  ],
  [
    'Enfants sur les quais',
    'Sécurité',
    'Tenez les enfants par la main sur les quais.',
    'Please hold children by the hand on the platforms.',
  ],
  [
    'Vent fort au sommet',
    'Météo',
    'Vent fort au sommet : les circulations peuvent être adaptées.',
    'Strong wind at the summit: services may be adjusted.',
  ],
  [
    'Visibilité réduite',
    'Météo',
    'Visibilité réduite sur la ligne et au sommet : soyez prudents.',
    'Reduced visibility on the line and at the summit: please take care.',
  ],
  [
    'Tronçon supérieur fermé',
    'Météo',
    'Tronçon Bellevue – Nid d’Aigle fermé pour raisons météorologiques.',
    'The Bellevue – Nid d’Aigle section is closed due to weather conditions.',
  ],
  [
    'Terminus exceptionnel Bellevue',
    'Météo',
    'Terminus exceptionnel à Bellevue.',
    'Exceptional terminus at Bellevue.',
  ],
  [
    'Train complet',
    'Exploitation',
    'Train complet : présentez-vous au personnel en gare.',
    'This service is full: please speak to station staff.',
  ],
  [
    'Vélos',
    'Exploitation',
    'Vélos acceptés dans la limite de 5 par train, selon l’affluence.',
    'Bikes carried subject to availability, up to 5 per tram.',
  ],
  [
    'Vêtements chauds',
    'Confort',
    'Prévoyez des vêtements chauds : la température baisse fortement avec l’altitude.',
    'Please bring warm clothing: temperatures drop sharply with altitude.',
  ],
  [
    'Travaux en gare',
    'Travaux',
    'Travaux en gare : suivez la signalisation.',
    'Works in progress: please follow the signs.',
  ],
].map(([titre, categorie, texte_fr, texte_en], i) => ({
  id: `modele-${i + 1}`,
  titre: titre ?? '',
  categorie: categorie ?? '',
  texte_fr: texte_fr ?? '',
  texte_en: texte_en ?? '',
  ordre: (i + 1) * 10,
  actif: true,
}));

const PARAMS_DEMO: Params = {
  meteo_sommet: { t: 9, ciel_fr: 'Dégagé', ciel_en: 'Clear', heure_releve: '08:00' },
  veille_nuit: { debut: '21:00', fin: '06:00' },
  duree_horaires_s: 20,
  duree_cache_min: 15,
  mode_medias: 'alterne',
  a_quai_origine_s: A_QUAI_ORIGINE_DEFAUT_S,
  vitesse_ticker_px_s: 90,
  // Valeurs initiales données par l'exploitant le 16/10/2026.
  periodes_exploitation: [
    { du: '2026-06-13', au: '2026-09-27' },
    { du: '2026-12-12', au: '2027-03-29' },
  ],
  jours_sans_exploitation: [],
  machines: [
    { nom: 'Marie', couleur: '#2E74B5', en_service: true },
    { nom: 'Anne', couleur: '#7FA51E', en_service: true },
    { nom: 'Jeanne', couleur: '#C2447A', en_service: true },
    { nom: 'Marguerite', couleur: '#FFFFFF', cercle: '#E52A23', en_service: true },
  ],
  motifs: [
    { fr: 'Météo', en: 'Weather' },
    { fr: 'Croisement', en: 'Crossing' },
    { fr: 'Technique', en: 'Technical issue' },
    { fr: 'Affluence', en: 'High demand' },
    { fr: 'Exploitation', en: 'Operations' },
  ],
  ciels: [
    { fr: 'Dégagé', en: 'Clear', ordre: 10 },
    { fr: 'Ensoleillé', en: 'Sunny', ordre: 20 },
    { fr: 'Nuageux', en: 'Cloudy', ordre: 30 },
    { fr: 'Couvert', en: 'Overcast', ordre: 40 },
    { fr: 'Pluie', en: 'Rain', ordre: 50 },
    { fr: 'Neige', en: 'Snow', ordre: 60 },
    { fr: 'Brouillard', en: 'Fog', ordre: 70 },
  ],
};

/**
 * Visibilité des onglets en démonstration : la même photographie que le seed
 * de `supabase/schema.sql`, calculée depuis la matrice du code pour ne jamais
 * en diverger, avec l'unique décision de l'exploitant du 06/09/2026 —
 * l'onglet Horaires est masqué pour la CAISSE.
 *
 * La démo doit montrer ce que la production fait : un mock qui montrerait
 * Horaires à la caisse enseignerait un comportement qui n'existe pas.
 */
const ONGLETS_PAR_ROLE_DEMO: Partial<Record<Role, Onglet[]>> = Object.fromEntries(
  ROLES.map((role) => [
    role,
    plafondOnglets(role).filter((o) => !(role === 'caisse' && o === 'horaires')),
  ]),
);

// Les comptes de démonstration illustrent le CUMUL : le premier porte les deux
// rôles de gouvernance, comme le compte réel du chef d'exploitation qui assure
// aussi, temporairement, la fonction informatique.
const UTILISATEURS_DEMO: User[] = [
  {
    user_id: 'demo-technique-admin',
    nom: 'Thomas (démo)',
    email: 'technique+admin@demo',
    roles: ['technique', 'admin'],
    actif: true,
  },
  {
    user_id: 'demo-technique',
    nom: 'Prestataire informatique (démo)',
    email: 'technique@demo',
    roles: ['technique'],
    actif: true,
  },
  {
    user_id: 'demo-admin',
    nom: 'Chef d’exploitation (démo)',
    email: 'admin@demo',
    roles: ['admin', 'supervision'],
    actif: true,
  },
  {
    user_id: 'demo-sup',
    nom: 'Supervision (démo)',
    email: 'supervision@demo',
    roles: ['supervision'],
    actif: true,
  },
  {
    user_id: 'demo-responsable',
    nom: 'Responsable (démo)',
    email: 'responsable@demo',
    roles: ['responsable'],
    actif: true,
  },
  {
    user_id: 'demo-caisse',
    nom: 'Caisse (démo)',
    email: 'caisse@demo',
    roles: ['caisse'],
    actif: true,
  },
];

/** État persistant partagé entre onglets. */
export interface EtatMock {
  jours: Record<
    string,
    {
      terminus: number | null;
      /** Gare de la bascule ; absente ou null = Bellevue (état écrit avant le 20/10/2026). */
      terminusGare?: GareLimite | null;
      /**
       * Grille qui a généré la journée (`jours.grille_version` en base). ABSENT
       * sur un état d'avant la suppression de grille, ou sur une journée créée
       * par une écriture directe : on retombe alors sur la grille en vigueur à
       * la date (voir listJoursUtilisantGrille).
       */
      grilleVersion?: string;
      /** Section exploitée ; absente = ligne complète (état écrit avant la fonctionnalité). */
      section?: SectionJour;
      /** Machines du jour (`jours.machines`) ; absentes = non choisies. */
      machines?: string[] | null;
      circulations: Record<string, Partial<Circulation>>;
    }
  >;
  messages: Message[] | null; // null = messages de démo
  paramsSimples: Partial<
    Pick<
      Params,
      | 'meteo_sommet'
      | 'veille_nuit'
      | 'duree_horaires_s'
      | 'duree_cache_min'
      | 'vitesse_ticker_px_s'
    >
  > | null;
  machines: Machine[] | null;
  motifs: Motif[] | null;
  ciels: Ciel[] | null;
  modeles: ModeleMessage[] | null;
  medias: Media[];
  ecrans: Record<string, EcranInfo>;
  publications: { quand: string; qui: string; resume: string }[];
  /** Journal d'exploitation : en production, écrit par des DÉCLENCHEURS. */
  journal: EntreeJournal[];
  utilisateurs: User[] | null;
  /** Grilles importées en démo (table `grilles`), métadonnées comprises. */
  grillesImportees?: Grille[];
  /** Versions désactivées (grilles de référence ou importées) : retour arrière. */
  grillesDesactivees?: string[];
  /** Grilles de RÉFÉRENCE (JSON) supprimées : elles ne vivent pas dans `grillesImportees`. */
  grillesSupprimees?: string[];
  /** Métadonnées modifiées en place (nom, dates, commentaire), par version. */
  grillesMetadonnees?: Record<string, Partial<MetadonneesGrille>>;
  /**
   * Onglets visibles par rôle (table `onglets_par_role`). ABSENT ou vide =
   * aucun réglage, donc repli sur la matrice du code — c'est le même contrat
   * qu'en base, et c'est ce qui permet de reproduire en démo le cas « la table
   * n'existe pas encore ».
   */
  ongletsParRole?: Partial<Record<Role, Onglet[]>>;
  /**
   * Affluence déclarée, par date puis par numéro de train. Une date ABSENTE
   * retombe sur `AFFLUENCE_DEMO` ; une date PRÉSENTE mais vide veut dire
   * « tout a été remis à la normale » et ne doit surtout pas y retomber.
   * C'est la même distinction absence / vide qu'en base, où l'absence de
   * ligne vaut « places disponibles ».
   */
  affluence?: Record<string, Record<string, NiveauAffluence>>;
  /** Bulletin journalier : planning importé, saisies par date, roulements réglés. */
  planning?: AffectationPlanning[];
  bulletins?: Record<string, SaisieBulletin>;
  /** Visa par date, et image de signature par adresse de compte (18/12/2026). */
  visas?: Record<string, VisaBulletin>;
  /** Bulletins faits à la main (Word d’origine en base64). */
  bulletinsManuels?: Record<string, { fichier: string; contenu: string }>;
  signatures?: Record<string, string>;
  /** Journal des visas (21/12/2026). */
  journal_bulletins?: LigneJournalBulletin[];
  /** Absent = valeurs initiales de la migration (ROULEMENTS_INITIAUX). */
  roulements?: Roulement[];
}

function litEtat(): EtatMock {
  try {
    const brut = localStorage.getItem(CLE_ETAT);
    if (brut) return JSON.parse(brut) as EtatMock;
  } catch {
    // état corrompu : on repart de la démo
  }
  return {
    jours: {},
    messages: null,
    paramsSimples: null,
    machines: null,
    motifs: null,
    ciels: null,
    modeles: null,
    medias: [],
    ecrans: {},
    publications: [],
    journal: [],
    utilisateurs: null,
    grillesImportees: [],
    grillesDesactivees: [],
  };
}

/** Date de création prêtée aux grilles de référence : celle du document d'exploitation. */
const CREE_LE_REFERENCE = '2026-06-05T00:00:00.000Z';

/**
 * Reproduit le déclencheur `private.tracer_ecriture()` : une ligne de journal
 * par CHAMP réellement modifié. Le mock doit se comporter comme la base,
 * sinon les tests de traçabilité ne prouveraient rien.
 *
 * N'est JAMAIS appelé par heartbeat() : les signaux de vie ne sont pas des
 * écritures d'exploitation et noieraient le journal.
 */
/**
 * Adresse du compte connecté en démonstration, `null` si personne. Le mock
 * l'utilise là où la base pose la signature depuis le JETON — journal et
 * `affluence.maj_par` : les deux doivent porter la même adresse, sinon la
 * démonstration ne reproduit pas ce que fera la production.
 */
function emailSession(): string | null {
  const session = sessionStorage.getItem(CLE_SESSION);
  return session ? (JSON.parse(session) as { email: string }).email : null;
}

function trace(
  etat: EtatMock,
  table: string,
  cle: string,
  // `object` plutôt que `Record<string, unknown>` : les interfaces du domaine
  // (Circulation, Message…) n'ont pas de signature d'index, et les convertir
  // partout n'apporterait rien.
  avant: object | null,
  apres: object | null,
  champs?: string[],
  dateService?: string | null,
): void {
  etat.journal ??= [];
  const qui = emailSession();
  const surveilles =
    champs ??
    [...new Set([...Object.keys(apres ?? {}), ...Object.keys(avant ?? {})])].filter(
      (c) => c !== 'id' && c !== 'maj',
    );
  const texte = (v: unknown): string | null =>
    v === null || v === undefined ? null : typeof v === 'object' ? JSON.stringify(v) : String(v);

  const pose = (champ: string, a: unknown, b: unknown): void => {
    if (texte(a) === texte(b)) return;
    etat.journal.push({
      id: etat.journal.length + 1,
      quand: new Date().toISOString(),
      qui,
      table_cible: table,
      cle,
      champ,
      avant: texte(a),
      apres: texte(b),
      date_service: dateService ?? null,
    });
    if (dateService && changeLeBulletin(table, champ, texte(a), texte(b))) {
      visaTombe(etat, qui, dateService, dateAujourdhuiParis());
    }
  };

  for (const champ of surveilles) {
    const a = (avant as Record<string, unknown> | null)?.[champ];
    const b = (apres as Record<string, unknown> | null)?.[champ];
    // Valeur JSON (params) : on descend d'un cran, comme le déclencheur.
    const objetA = a !== null && typeof a === 'object' && !Array.isArray(a);
    const objetB = b !== null && typeof b === 'object' && !Array.isArray(b);
    if (objetA || objetB) {
      const sousCles = [
        ...new Set([
          ...Object.keys(objetB ? (b as object) : {}),
          ...Object.keys(objetA ? (a as object) : {}),
        ]),
      ];
      for (const sous of sousCles) {
        pose(
          sous,
          objetA ? (a as Record<string, unknown>)[sous] : undefined,
          objetB ? (b as Record<string, unknown>)[sous] : undefined,
        );
      }
    } else {
      pose(champ, a, b);
    }
  }
}

/** Médias triés comme en production : ordre de passage, puis ancienneté. */
function tousLesMedias(): Media[] {
  return [...litEtat().medias].sort((a, b) => (a.ordre ?? 100) - (b.ordre ?? 100));
}

function ecritEtat(etat: EtatMock): void {
  localStorage.setItem(CLE_ETAT, JSON.stringify(etat));
  window.dispatchEvent(new Event(EVENEMENT_LOCAL)); // même onglet ; autres onglets : `storage`
}

type EcransMock = Record<string, EcranInfo>;

function litEcrans(): EcransMock {
  try {
    const brut = localStorage.getItem(CLE_ECRANS);
    if (brut) return JSON.parse(brut) as EcransMock;
  } catch {
    // état corrompu : liste vide
  }
  return {};
}

/** Écriture SANS notification : un heartbeat ne doit réveiller personne. */
function ecritEcrans(ecrans: EcransMock): void {
  localStorage.setItem(CLE_ECRANS, JSON.stringify(ecrans));
}

export interface OptionsMock {
  /** Bascule Terminus Bellevue « à partir du TRAIN N » appliquée à l'affichage (démo écrans). */
  terminusAPartirDuTrain?: number;
  /** Gare de cette bascule de démonstration (Bellevue par défaut). */
  terminusGare?: GareLimite;
  /**
   * ÉCART D'HORLOGE SIMULÉ, en secondes (`?demo=1&ecart=45`). Comme
   * `echecSimule`, ce drapeau n'est lu que par le fournisseur de
   * DÉMONSTRATION : `creeProvider()` rend `SupabaseProvider` dès qu'une
   * configuration réelle est présente, et cet objet-là ignore complètement
   * `OptionsMock`. Une URL forgée sur la production ne trouve donc personne
   * pour l'écouter.
   *
   * Il existe parce que les deux seuils du lot 5 — écran qui le DIT, puis
   * écran neutre — ne se provoquent pas autrement : il faudrait dérégler
   * l'horloge d'un Raspberry pour les voir, et ils seraient donc découverts
   * un matin, en gare, par un agent seul.
   */
  ecartHorlogeS?: number;
  /** Date « du jour » figée (« YYYY-MM-DD ») — tests uniquement. */
  aujourdhui?: string;
  /**
   * ÉCHEC DE PUBLICATION SIMULÉ (`?demo=1&echec=1`). L'écriture des
   * circulations échoue, comme le ferait un refus de la base ; le reste
   * publie normalement — c'est bien un échec PARTIEL qu'on veut montrer.
   *
   * ⚠ POURQUOI L'OPTION VIT ICI, et nulle part ailleurs. L'état d'échec de la
   * barre de publication n'avait jamais été vu rendu : il ne se provoque pas,
   * et il aurait donc été découvert un matin, en production, par un agent
   * seul en gare. Il fallait pouvoir le montrer — sans ouvrir la moindre
   * porte ailleurs.
   *
   * Le garde-fou n'est pas une condition dans le code de publication : c'est
   * le fait que ce drapeau soit lu par le FOURNISSEUR DE DÉMONSTRATION, et
   * par lui seul. `creeProvider()` retourne `SupabaseProvider` dès qu'une
   * configuration réelle est présente, et cet objet-là ignore complètement
   * `OptionsMock`. Une URL forgée sur la production ne trouve donc personne
   * pour la lire — il n'y a rien à contourner, l'objet n'existe pas.
   */
  echecSimule?: boolean;
}

function dateAujourdhuiParis(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());
}

export class MockProvider implements DataProvider {
  /** Heure de chargement de CETTE page : référence de l’ordre de rechargement. */
  private readonly chargeeA = Date.now();
  private grillesJson: Promise<Grille[]> | null = null;

  constructor(private readonly options: OptionsMock = {}) {}

  /**
   * Les deux grilles JSON de référence (docs/grilles-historique/), copiées au
   * build comme simples fichiers (import `?url`) : seule la démonstration les
   * télécharge, le bundle des écrans n'en porte que deux URL. `no-store` : la
   * sonde traverse le service worker et détecte la coupure réseau (mode
   * dégradé) ; les données restent servies par l'instantané.
   */
  private grillesDeReference(): Promise<Grille[]> {
    this.grillesJson ??= Promise.all(
      [grandServiceUrl, petitServiceUrl].map(async (url) => {
        const reponse = await fetch(url, { cache: 'no-store' });
        if (!reponse.ok) throw new Error(`Grille de référence introuvable (${reponse.status})`);
        return (await reponse.json()) as Grille;
      }),
    ).catch((erreur: unknown) => {
      this.grillesJson = null; // nouvelle tentative à la prochaine synchro
      throw erreur;
    });
    return this.grillesJson;
  }

  /**
   * Toutes les grilles — référence + importées en démo — avec leurs
   * métadonnées, comme la table `grilles`. Les grilles de référence sont
   * datées du document d'exploitation : une grille importée ensuite, plus
   * récente, l'emporte sur les dates communes (serviceActif).
   */
  async listGrilles(): Promise<Grille[]> {
    const etat = litEtat();
    const desactivees = new Set(etat.grillesDesactivees ?? []);
    const supprimees = new Set(etat.grillesSupprimees ?? []);
    const reference = (await this.grillesDeReference())
      .filter((g) => !supprimees.has(g.version))
      .map((g) => ({
        ...g,
        cree_le: CREE_LE_REFERENCE,
        cree_par: 'grilles de référence (démo)',
        commentaire: null,
      }));
    return [...reference, ...(etat.grillesImportees ?? [])].map((g) => ({
      ...g,
      // Comme en base : la LIGNE (métadonnées modifiées) fait foi sur le contenu.
      ...(etat.grillesMetadonnees?.[g.version] ?? {}),
      actif: !desactivees.has(g.version),
    }));
  }

  async updateGrilleMetadonnees(version: string, meta: MetadonneesGrille): Promise<void> {
    const cible = (await this.listGrilles()).find((g) => g.version === version);
    if (!cible) throw new Error(`Grille « ${version} » introuvable`);
    const etat = litEtat();
    trace(
      etat,
      'grilles',
      version,
      { libelle: cible.libelle, periodes: cible.periodes, commentaire: cible.commentaire ?? null },
      { libelle: meta.libelle, periodes: meta.periodes, commentaire: meta.commentaire },
      ['libelle', 'periodes', 'commentaire'],
    );
    etat.grillesMetadonnees = {
      ...etat.grillesMetadonnees,
      [version]: {
        libelle: meta.libelle,
        periodes: meta.periodes.map((p) => ({ ...p })),
        commentaire: meta.commentaire,
      },
    };
    ecritEtat(etat);
  }

  /** Grilles ACTIVES seulement (écrans, génération des journées). */
  async getGrilles(): Promise<Grille[]> {
    return (await this.listGrilles()).filter((g) => g.actif !== false);
  }

  async saveGrille(g: Grille, options: OptionsEnregistrementGrille = {}): Promise<void> {
    if ((await this.listGrilles()).some((x) => x.version === g.version)) {
      // Comme la clé primaire en base : une version n'est JAMAIS réécrite.
      throw new Error(`Une grille « ${g.version} » existe déjà : elle n'a pas été écrasée`);
    }
    const etat = litEtat();
    const session = sessionStorage.getItem(CLE_SESSION);
    const enregistree: Grille = {
      ...contenuSansMetadonnees(g),
      actif: options.actif ?? true,
      cree_le: new Date().toISOString(),
      cree_par: session ? (JSON.parse(session) as { email: string }).email : null,
      commentaire: options.commentaire ?? null,
    };
    etat.grillesImportees = [...(etat.grillesImportees ?? []), enregistree];
    if (options.actif === false) {
      etat.grillesDesactivees = [...(etat.grillesDesactivees ?? []), g.version];
    }
    // Même trace que le déclencheur trg_journal_grilles : actif, libellé,
    // périodes, commentaire — jamais le contenu.
    trace(
      etat,
      'grilles',
      g.version,
      null,
      {
        actif: enregistree.actif,
        libelle: g.libelle,
        periodes: g.periodes,
        commentaire: enregistree.commentaire,
      },
      ['actif', 'libelle', 'periodes', 'commentaire'],
    );
    ecritEtat(etat);
  }

  async setGrilleActive(version: string, actif: boolean): Promise<void> {
    const cible = (await this.listGrilles()).find((g) => g.version === version);
    if (!cible) throw new Error(`Grille « ${version} » introuvable`);
    const etat = litEtat();
    const desactivees = new Set(etat.grillesDesactivees ?? []);
    trace(etat, 'grilles', version, { actif: !desactivees.has(version) }, { actif }, ['actif']);
    if (actif) desactivees.delete(version);
    else desactivees.add(version);
    etat.grillesDesactivees = [...desactivees];
    ecritEtat(etat);
  }

  async listJoursUtilisantGrille(version: string, depuis: string): Promise<string[]> {
    const etat = litEtat();
    const actives = (await this.listGrilles()).filter((g) => g.actif !== false);
    return Object.keys(etat.jours)
      .filter((d) => d >= depuis)
      .filter((d) => {
        const jour = etat.jours[d];
        // Journée sans repère : la grille en vigueur à sa date (c'est celle que
        // la base aurait retenue à sa génération).
        return (jour?.grilleVersion ?? serviceActif(actives, d)?.version) === version;
      })
      .sort();
  }

  async supprimerGrille(version: string): Promise<void> {
    // MÊMES garde-fous que SupabaseProvider (src/core/suppression-grille.ts) :
    // le mock se comporte comme la table `grilles`.
    const cible = (await this.listGrilles()).find((g) => g.version === version) ?? null;
    const aujourdhui = this.options.aujourdhui ?? dateAujourdhuiParis();
    const bloquantes =
      cible?.actif === false ? await this.listJoursUtilisantGrille(version, aujourdhui) : [];
    const refus = refusSuppressionGrille(
      cible ? { version, libelle: cible.libelle, actif: cible.actif !== false } : null,
      version,
      bloquantes,
    );
    if (refus !== null) throw new Error(refus);
    await this.retireGrille(version);
  }

  /** Retire la ligne et ses réglages (commun à la suppression et au remplacement). */
  private async retireGrille(version: string): Promise<void> {
    const cible = (await this.listGrilles()).find((g) => g.version === version);
    const etat = litEtat();
    // Même trace que le déclencheur trg_journal_grilles sur un delete.
    trace(
      etat,
      'grilles',
      version,
      {
        actif: false,
        libelle: cible?.libelle ?? null,
        periodes: cible?.periodes ?? null,
        commentaire: cible?.commentaire ?? null,
      },
      null,
      ['actif', 'libelle', 'periodes', 'commentaire'],
    );
    const importee = (etat.grillesImportees ?? []).some((g) => g.version === version);
    etat.grillesImportees = (etat.grillesImportees ?? []).filter((g) => g.version !== version);
    // Une grille de référence (JSON) ne se retire pas du fichier : on la note.
    if (!importee) etat.grillesSupprimees = [...(etat.grillesSupprimees ?? []), version];
    // La LIGNE disparaît avec ses réglages : une grille recréée sous la même
    // référence ne doit hériter ni du « désactivée » ni des métadonnées d'avant.
    etat.grillesDesactivees = (etat.grillesDesactivees ?? []).filter((v) => v !== version);
    if (etat.grillesMetadonnees) delete etat.grillesMetadonnees[version];
    ecritEtat(etat);
  }

  async supprimerGrilleRemplacee(version: string, par: string): Promise<void> {
    const toutes = await this.listGrilles();
    const ancienne = toutes.find((g) => g.version === version) ?? null;
    const successeur = toutes.find((g) => g.version === par) ?? null;
    const refus = refusRemplacementGrille(
      ancienne,
      successeur ? { ...successeur, actif: successeur.actif !== false } : null,
      version,
      par,
    );
    if (refus !== null) throw new Error(refus);
    await this.retireGrille(version);
  }

  async listJoursGeneres(du: string, au: string): Promise<string[]> {
    return Object.keys(litEtat().jours)
      .filter((d) => d >= du && d <= au)
      .sort();
  }

  /**
   * Retire `commanditaire` quand l'appelant ne l'a pas demandé. La production
   * ne le RETIRE pas : elle ne le lit pas, parce que `anon` n'a pas le droit
   * de SELECT sur cette colonne. Le mock, lui, n'a pas de droits — s'il
   * servait le commanditaire à tout le monde, l'aperçu écran de la démo
   * montrerait un nom d'affréteur que la gare ne verra jamais, et personne ne
   * s'en apercevrait avant la production.
   */
  private filtreCommanditaire(jour: Jour, avec: boolean): Jour {
    if (avec) return jour;
    return {
      ...jour,
      circulations: jour.circulations.map((c) => {
        if (c.commanditaire === undefined || c.commanditaire === null) return c;
        // LE RETRAIT EST DÉLIBÉRÉ, et la conversion aussi. PostgREST ne rend
        // PAS la clé quand le `select` ne la demande pas : l'objet réel n'a
        // pas la propriété, alors que le type de `Circulation` la déclare
        // obligatoire — parce que le fournisseur CONVERTIT sa réponse.
        //
        // Le mock reproduit donc le mensonge de cette conversion plutôt que
        // de l'effacer. C'est exactement la situation contre laquelle
        // `commanditairePourAcces()` garde, et un mock qui rendrait `null`
        // ici masquerait le seul cas où cette garde sert encore.
        const copie: Record<string, unknown> = { ...c };
        delete copie.commanditaire;
        return copie as unknown as Circulation;
      }),
    };
  }

  async getJour(
    date: string,
    options?: { creerSiAbsent?: boolean; avecCommanditaire?: boolean },
  ): Promise<Jour> {
    const avecCommanditaire = options?.avecCommanditaire === true;
    const grilles = await this.getGrilles();
    const grille = serviceActif(grilles, date);
    if (!grille) {
      // Hors saison : aucun service, aucune circulation, aucune écriture.
      return {
        date,
        grille_version: '',
        terminus_bellevue: false,
        gare_debut: GARE_DEBUT_DEFAUT,
        gare_fin: GARE_FIN_DEFAUT,
        message_troncon_fr: null,
        message_troncon_en: null,
        circulations: [],
        enregistre: false,
        hors_saison: true,
      };
    }

    const jour = generationJour(grille, date);
    // Perturbations de démonstration (état du jour de la maquette validée)
    for (const numero of FACULTATIFS_ACTIVES) {
      const c = jour.circulations.find((x) => x.numero === numero);
      if (c) c.facultatif_actif = true;
    }
    const t11 = jour.circulations.find((x) => x.numero === 11);
    if (t11) Object.assign(t11, { statut: 'retard', retard_min: 10, motif: 'Météo' });
    const t16 = jour.circulations.find((x) => x.numero === 16);
    if (t16) Object.assign(t16, { statut: 'supprime', motif: 'Météo' });

    // Ouverture en supervision d'une date non passée : la journée est créée
    // d'emblée (idempotent) — plus aucune action manuelle requise. Une date
    // PASSÉE sans données reste un aperçu théorique (pas d'historique inventé).
    //
    // …et SEULEMENT par qui écrit l'exploitation. `SupabaseProvider` exige
    // `circulations` ou `journee.reinitialiser` (`peutEcrireExploitation`),
    // parce que RLS le lui impose : « roles: jours ecriture » est réservée à
    // la supervision. Le mock se contentait d'une session ouverte, quelle
    // qu'elle soit — la démonstration ouvrait donc les journées pour la
    // caisse, ce que la production refuse. Une démo qui ment sur ce point
    // enseigne un comportement qui n'existe pas ; corrigé le 10/09/2026, en
    // ajoutant la navigation par date à l'onglet Places, où l'écart devenait
    // visible.
    let etatJour = litEtat().jours[date];
    const aujourdhui = this.options.aujourdhui ?? dateAujourdhuiParis();
    if (
      options?.creerSiAbsent === true &&
      !etatJour &&
      date >= aujourdhui &&
      this.peutOuvrirUneJournee()
    ) {
      // Calculé AVANT la lecture de l'état : aucun await entre litEtat() et ecritEtat().
      const repere = await this.grilleDuJour(date);
      const veilleLue = litEtat().jours[datePrecedente(date)];
      const reporteeLue = veilleLue?.section
        ? sectionReportee({ ...jour, ...veilleLue.section })
        : null;
      const reprise = await this.machinesALaCreation(date, jour, reporteeLue);
      const etat = litEtat();
      // REPORT DE LA VEILLE : un chantier dure des semaines, et une journée
      // créée sur la ligne complète afficherait des trains qui ne circulent
      // pas. Le report ne s'applique qu'à la CRÉATION, et reste modifiable.
      const veille = etat.jours[datePrecedente(date)];
      const reportee = veille?.section ? sectionReportee({ ...jour, ...veille.section }) : null;
      etat.jours[date] = {
        terminus: null,
        circulations: {},
        ...repere,
        ...(reportee ? { section: reportee } : {}),
        ...(reprise ?? {}),
      };
      localStorage.setItem(CLE_ETAT, JSON.stringify(etat)); // simple lecture : pas de notification
      etatJour = etat.jours[date];
    }
    jour.enregistre = etatJour !== undefined; // false = aperçu théorique
    if (etatJour) {
      for (const c of jour.circulations) {
        const modif = etatJour.circulations[String(c.numero)];
        if (modif) Object.assign(c, modif);
      }
      // Trains SUPPLÉMENTAIRES : ils n'ont aucune contrepartie dans la grille,
      // donc aucune circulation générée à compléter — il faut les AJOUTER,
      // sans quoi ils disparaîtraient à la relecture.
      const connus = new Set(jour.circulations.map((c) => c.numero));
      for (const brut of Object.values(etatJour.circulations)) {
        if (brut?.nature === undefined || brut.nature === 'grille') continue;
        if (connus.has(brut.numero ?? -1)) continue;
        jour.circulations.push(brut as Circulation);
      }
      jour.circulations.sort((x, y) => x.numero - y.numero);
      jour.terminus_bellevue =
        etatJour.terminus === null
          ? false
          : etatJour.terminusGare === 'col-de-voza'
            ? { a_partir_du_train: etatJour.terminus, gare: 'col-de-voza' }
            : { a_partir_du_train: etatJour.terminus };
      if (etatJour.section) Object.assign(jour, etatJour.section);
      jour.machines = etatJour.machines ?? null;
    }

    if (this.options.terminusAPartirDuTrain !== undefined) {
      return this.filtreCommanditaire(
        appliqueTerminusBellevue(
          grille,
          jour,
          this.options.terminusAPartirDuTrain,
          this.options.terminusGare,
        ).jour,
        avecCommanditaire,
      );
    }
    return this.filtreCommanditaire(jour, avecCommanditaire);
  }

  async getMessages(): Promise<Message[]> {
    return litEtat().messages ?? MESSAGES_DEMO;
  }

  async getAffluence(date: string, _options?: { avecSignature?: boolean }): Promise<Affluence[]> {
    const declare = litEtat().affluence?.[date];
    const niveaux = declare ?? AFFLUENCE_DEMO;
    return Object.entries(niveaux).map(([numero, niveau]) => ({
      date,
      numero: Number(numero),
      niveau,
      maj_par: declare ? emailSession() : 'demo@tramwaydumontblanc.fr',
      maj_le: new Date().toISOString(),
    }));
  }

  async setAffluence(date: string, numero: number, niveau: NiveauAffluence | null): Promise<void> {
    const etat = litEtat();
    etat.affluence ??= {};
    // La première déclaration d'une journée FIGE le jeu de démonstration : il
    // devient la base de travail, puis c'est l'état local qui fait foi — y
    // compris s'il finit vide.
    etat.affluence[date] ??= { ...AFFLUENCE_DEMO };
    const journee = etat.affluence[date];
    const cle = String(numero);
    const avant = journee[cle] ?? null;
    if (avant === niveau) return;
    trace(
      etat,
      'affluence',
      `${date} ${numero}`,
      avant === null ? null : { niveau: avant },
      niveau === null ? null : { niveau },
      ['niveau'],
      date,
    );
    if (niveau === null) delete journee[cle];
    else journee[cle] = niveau;
    ecritEtat(etat);
  }

  // --- Bulletin journalier ------------------------------------------------
  // Implémentation dans ./bulletin-mock, chargée À LA DEMANDE : ce fichier
  // entre dans les bundles des écrans, qui n'appellent jamais ces méthodes.
  // Le mock refuse ce que la base refuserait (lecture `bulletin.lire`,
  // écriture `bulletin`).
  private async bulletin(): Promise<import('./bulletin-mock').AccesBulletinMock> {
    const { accesBulletinMock } = await import('./bulletin-mock');
    return accesBulletinMock({
      litEtat,
      ecritEtat,
      emailSession,
      roles: () => this.rolesDeLaSession(),
      aujourdhui: () => this.options.aujourdhui ?? dateAujourdhuiParis(),
    });
  }

  async listAffectationsPlanning(du: string, au: string): Promise<AffectationPlanning[]> {
    return (await this.bulletin()).listAffectationsPlanning(du, au);
  }

  async remplacerAffectationsPlanning(
    dates: string[],
    lignes: AffectationPlanning[],
  ): Promise<void> {
    return (await this.bulletin()).remplacerAffectationsPlanning(dates, lignes);
  }

  async getBulletin(date: string): Promise<SaisieBulletin | null> {
    return (await this.bulletin()).getBulletin(date);
  }

  async getBulletinPrecedent(date: string): Promise<SaisieBulletin | null> {
    return (await this.bulletin()).getBulletinPrecedent(date);
  }

  async saveBulletin(b: SaisieBulletin): Promise<void> {
    return (await this.bulletin()).saveBulletin(b);
  }

  async listResumesBulletins(du: string, au: string): Promise<ResumeBulletin[]> {
    return (await this.bulletin()).listResumesBulletins(du, au);
  }

  async listBulletinsManuels(): Promise<BulletinManuel[]> {
    return (await this.bulletin()).listBulletinsManuels();
  }

  async verserBulletinManuel(m: BulletinManuel, contenu: string): Promise<void> {
    return (await this.bulletin()).verserBulletinManuel(m, contenu);
  }

  async getContenuBulletinManuel(date: string): Promise<string | null> {
    return (await this.bulletin()).getContenuBulletinManuel(date);
  }

  async getVisaBulletin(date: string): Promise<VisaBulletin | null> {
    return (await this.bulletin()).getVisaBulletin(date);
  }

  async signerBulletin(date: string, contenu: object): Promise<void> {
    return (await this.bulletin()).signerBulletin(date, contenu);
  }

  async retirerSignatureBulletin(date: string): Promise<void> {
    return (await this.bulletin()).retirerSignatureBulletin(date);
  }

  async getJournalBulletin(date: string): Promise<LigneJournalBulletin[]> {
    return (await this.bulletin()).getJournalBulletin(date);
  }

  async prevenirResponsable(date: string): Promise<ResultatPrevenir> {
    return (await this.bulletin()).prevenirResponsable(date);
  }

  async avertirSignature(date: string): Promise<string[]> {
    return (await this.bulletin()).avertirSignature(date);
  }

  /** Démonstration : niveau aal2 d'office — la démonstration ne protège rien. */
  async getDoubleAuth(): Promise<EtatDoubleAuth> {
    return { niveau: 'aal2', facteur: 'demonstration' };
  }

  async inscrireDoubleAuth(): Promise<InscriptionDoubleAuth> {
    throw new Error('Double authentification indisponible en démonstration.');
  }

  async verifierDoubleAuth(): Promise<void> {
    throw new Error('Double authentification indisponible en démonstration.');
  }

  async getMaSignature(): Promise<string | null> {
    return (await this.bulletin()).getMaSignature();
  }

  async saveMaSignature(image: string | null): Promise<void> {
    return (await this.bulletin()).saveMaSignature(image);
  }

  async listRoulements(): Promise<Roulement[]> {
    return (await this.bulletin()).listRoulements();
  }

  async saveRoulement(
    service: Roulement['service'],
    libelle: string,
    trains: TrainRoulement[],
  ): Promise<void> {
    return (await this.bulletin()).saveRoulement(service, libelle, trains);
  }

  async getMedias(gare: GareId): Promise<Media[]> {
    return tousLesMedias().filter((m) => m.actif && (!m.gares || m.gares.includes(gare)));
  }

  /** Supervision : TOUS les médias, y compris désactivés. */
  async listMedias(): Promise<Media[]> {
    return tousLesMedias();
  }

  async getParams(): Promise<Params> {
    const etat = litEtat();
    // `etat.paramsSimples` sort de JSON.parse(localStorage) : aucune garantie
    // de forme, comme le jsonb côté Supabase. Même point de validation unique
    // (C-01), et AVANT le tri : `localeCompare` lèverait sur un `fr` non
    // textuel, ce qui figerait l'écran.
    const lu = paramsAvecCorrections({
      ...PARAMS_DEMO,
      ...etat.paramsSimples,
      machines: etat.machines ?? PARAMS_DEMO.machines,
      motifs: etat.motifs ?? PARAMS_DEMO.motifs,
      ciels: etat.ciels ?? PARAMS_DEMO.ciels,
    });
    // Le mock REJOUE le signal : `?demo=1` sert à montrer la supervision, et
    // une démonstration qui n'afficherait jamais l'avertissement laisserait
    // croire qu'il n'existe pas. Un état local corrompu (bac à sable partagé)
    // le déclenche donc ici comme il le ferait en production.
    this.corrections = lu.corriges;
    const p = lu.params;
    // Même ordre que le provider Supabase (.order('ordre').order('fr')).
    return {
      ...p,
      ciels: [...p.ciels].sort((a, b) => a.ordre - b.ordre || a.fr.localeCompare(b.fr, 'fr')),
    };
  }

  private corrections: CorrectionParam[] = [];

  correctionsParams(): CorrectionParam[] {
    return this.corrections;
  }

  onChange(cb: () => void): () => void {
    const surStorage = (e: StorageEvent): void => {
      if (e.key === CLE_ETAT) cb();
    };
    const surLocal = (): void => cb();
    window.addEventListener('storage', surStorage);
    window.addEventListener(EVENEMENT_LOCAL, surLocal);
    return () => {
      window.removeEventListener('storage', surStorage);
      window.removeEventListener(EVENEMENT_LOCAL, surLocal);
    };
  }

  async heartbeat(e: EcranInfo): Promise<ReglagesPoste> {
    const ecrans = litEcrans();
    const existant = ecrans[e.id];
    // Fidèle à la production : un écran NON DÉCLARÉ ne s'inscrit pas tout
    // seul, son signal de vie ne touche aucune ligne.
    if (!existant) {
      throw new Error(
        `Écran « ${e.id} » non déclaré en supervision : son signal de vie n'est enregistré nulle part`,
      );
    }
    ecrans[e.id] = {
      ...existant,
      // Seules les colonnes du signal de vie : id, gare et type viennent de
      // la déclaration et ne sont pas réécrits par l'écran.
      derniere_vue: new Date().toISOString(),
      donnees_maj: e.donnees_maj ?? null,
      date_affichee: e.date_affichee ?? null,
      version_app: e.version_app ?? null,
      reseau: e.reseau ?? null,
    };
    ecritEcrans(ecrans); // clé séparée : ne réveille aucun autre client
    const demande = existant.recharger_demande_at;
    if (demande && new Date(demande).getTime() > this.chargeeA) window.location.reload();

    return {
      vitesse_ticker_px_s: existant.vitesse_ticker_px_s ?? null,
      veille:
        existant.veille_debut && existant.veille_fin
          ? { debut: existant.veille_debut.slice(0, 5), fin: existant.veille_fin.slice(0, 5) }
          : null,
    };
  }

  async saveVitesseEcran(id: string, px_s: number | null): Promise<void> {
    const ecrans = litEcrans();
    const ecran = ecrans[id];
    if (!ecran) throw new Error(`Écran ${id} inconnu`);
    const etat = litEtat();
    trace(
      etat,
      'ecrans',
      id,
      { vitesse_ticker_px_s: ecran.vitesse_ticker_px_s ?? null },
      { vitesse_ticker_px_s: px_s },
      ['vitesse_ticker_px_s'],
    );
    ecran.vitesse_ticker_px_s = px_s;
    ecritEcrans(ecrans);
    ecritEtat(etat);
  }

  async declareEcran(e: Pick<EcranInfo, 'id' | 'gare' | 'type'>): Promise<void> {
    const ecrans = litEcrans();
    if (ecrans[e.id]) throw new Error(`Écran ${e.id} déjà déclaré`);
    const etat = litEtat();
    trace(etat, 'ecrans', e.id, null, { gare: e.gare, type: e.type ?? null }, ['gare', 'type']);
    ecritEtat(etat);
    ecrans[e.id] = { id: e.id, gare: e.gare, type: e.type ?? null };
    ecritEcrans(ecrans);
  }

  // -------------------------------------------------------------- supervision

  async signIn(email: string, _mdp: string): Promise<Session> {
    const roles = this.rolesDeDemonstration(email);
    sessionStorage.setItem(CLE_SESSION, JSON.stringify({ email, roles }));
    return { user_id: `mock-${roles.join('+')}`, email };
  }

  /**
   * Déconnexion (E-01). La session de démonstration vit dans
   * `sessionStorage` : la retirer est tout ce qu'il y a à faire, et c'est le
   * seul état que ce fournisseur garde d'un compte.
   */
  async signOut(): Promise<void> {
    sessionStorage.removeItem(CLE_SESSION);
  }

  async sessionPresente(): Promise<boolean> {
    return sessionStorage.getItem(CLE_SESSION) !== null;
  }

  /**
   * Sans objet en démonstration : la session vit dans l'onglet
   * (`sessionStorage`), aucun serveur ni aucun autre onglet ne la ferme.
   */
  onSessionFermee(_cb: () => void): () => void {
    return () => undefined;
  }

  /**
   * Rôles d'une adresse en démonstration. L'ANNUAIRE fait foi quand l'adresse
   * y figure : ses rôles ont pu être modifiés dans l'onglet Utilisateurs, et
   * deux sources de vérité divergentes donneraient une démo incohérente.
   * Sinon, le préfixe décide, « + » permettant le cumul
   * (« technique+admin@… » ouvre une session portant les deux).
   */
  private rolesDeDemonstration(email: string): Role[] {
    const connu = (litEtat().utilisateurs ?? UTILISATEURS_DEMO).find((u) => u.email === email);
    if (connu) return connu.actif ? connu.roles : [];
    return rolesDemoDepuisEmail(email);
  }

  async getRoles(): Promise<Role[]> {
    return (await this.getProfil()).roles;
  }

  /**
   * Rôles de la session ouverte, ou `[]` si personne n'est connecté.
   * SYNCHRONE : `getJour` doit décider s'il ouvre la journée avant tout
   * `await`, et la session du mock vit en `sessionStorage`. Source unique —
   * `getProfil()` s'en sert aussi, pour qu'aucune des deux ne puisse dériver
   * de l'autre (l'annuaire fait foi, un compte désactivé n'a plus de rôle,
   * et `role` au singulier = session d'avant les rôles multiples).
   */
  private rolesDeLaSession(): Role[] {
    const brut = sessionStorage.getItem(CLE_SESSION);
    if (!brut) return [];
    const session = JSON.parse(brut) as { email: string; roles?: Role[]; role?: Role };
    const annuaire = this.rolesDeDemonstration(session.email);
    if (annuaire.length) return annuaire;
    return session.roles ?? (session.role ? [session.role] : []);
  }

  /**
   * L'agent connecté peut-il OUVRIR une journée ? Miroir exact de
   * `SupabaseProvider.peutEcrireExploitation()` : les deux seuls droits qui
   * écrivent dans `jours`, parce que RLS ne connaît que ceux-là.
   */
  private peutOuvrirUneJournee(): boolean {
    const roles = this.rolesDeLaSession();
    return aLeDroit(roles, 'circulations') || aLeDroit(roles, 'journee.reinitialiser');
  }

  async getProfil(): Promise<Profil> {
    const brut = sessionStorage.getItem(CLE_SESSION);
    if (!brut) throw new Error('Non connecté');
    const session = JSON.parse(brut) as { email: string };
    // L'annuaire fait foi : les rôles de l'agent connecté ont pu changer depuis
    // l'ouverture de sa session. Même lecture que `peutOuvrirUneJournee()`.
    const roles = this.rolesDeLaSession();
    // Quand l'adresse correspond à un compte de l'annuaire de démonstration, on
    // reprend SON identifiant : sans cela, l'interface ne reconnaîtrait pas sa
    // propre ligne dans la liste des utilisateurs et laisserait l'agent croire
    // qu'il peut modifier ses propres rôles.
    const connu = (litEtat().utilisateurs ?? UTILISATEURS_DEMO).find(
      (u) => u.email === session.email,
    );
    return {
      user_id: connu?.user_id ?? `mock-${roles.join('+')}`,
      // Faute d'annuaire, la démo déduit un nom présentable de l'e-mail :
      // « marie-claire.dupond@… » → « Marie Claire Dupond ».
      nom:
        connu?.nom ??
        (session.email.split('@')[0] ?? '')
          .split(/[.\-_+]+/)
          .filter(Boolean)
          .map((mot) => mot.charAt(0).toLocaleUpperCase('fr') + mot.slice(1))
          .join(' '),
      email: session.email,
      roles,
    };
  }

  /** Le mock relit la session : rien à rafraîchir, mais l'interface l'appelle. */
  async rafraichitProfil(): Promise<Profil> {
    return this.getProfil();
  }

  /** Version de la grille en vigueur à cette date (celle que la génération retient). */
  private async grilleDuJour(
    date: string,
  ): Promise<{ grilleVersion: string } | Record<string, never>> {
    const grille = serviceActif(await this.getGrilles(), date);
    return grille ? { grilleVersion: grille.version } : {};
  }

  async genererJour(date: string): Promise<void> {
    // Calculé AVANT la lecture de l'état : aucun await entre litEtat() et ecritEtat().
    const repere = await this.grilleDuJour(date);
    const reprise = await this.machinesALaCreation(date, null, null);
    const etat = litEtat();
    // Idempotent : n'écrase jamais les modifications déjà enregistrées
    etat.jours[date] ??= { terminus: null, circulations: {}, ...repere, ...(reprise ?? {}) };
    ecritEtat(etat);
  }

  async reinitialiseJour(date: string): Promise<void> {
    // Calculé AVANT la lecture de l'état : aucun await entre litEtat() et ecritEtat().
    const repere = await this.grilleDuJour(date);
    const reprise = await this.machinesALaCreation(date, null, null);
    const etat = litEtat();
    // Retour à l'horaire théorique : toutes les modifications du jour sont perdues,
    // et la journée renvoie à la grille en vigueur MAINTENANT. Les machines
    // sont reprises comme à toute création (dernière journée antérieure).
    etat.jours[date] = { terminus: null, circulations: {}, ...repere, ...(reprise ?? {}) };
    visaTombe(etat, emailSession(), date, dateAujourdhuiParis());
    ecritEtat(etat);
  }

  /**
   * MACHINES DU JOUR à la création d'une journée (même règle que
   * `SupabaseProvider.creeJour`) : celles de la dernière journée antérieure
   * qui en a, et les rames qui en découlent, stockées comme des
   * modifications de rame. null = aucune à reprendre (tour de rôle d'avant).
   * Module chargé À LA DEMANDE : ce fichier entre dans les bundles des écrans,
   * qui ne créent jamais de journée.
   *
   * `jour` : la journée générée telle qu'elle sera lue (perturbations de
   * démonstration comprises) ; null = génération brute de la grille.
   */
  async getMachinesAReprendre(date: string): Promise<string[] | null> {
    const { machinesReprises } = await import('../core/machines-du-jour');
    // Même lecture que la création (`machinesALaCreation`), sans rien écrire.
    const lignes = Object.entries(litEtat().jours).map(([d, j]) => ({
      date: d,
      machines: j.machines ?? null,
    }));
    return machinesReprises(date, lignes);
  }

  private async machinesALaCreation(
    date: string,
    jour: Jour | null,
    section: SectionJour | null,
  ): Promise<{ machines: string[]; circulations: Record<string, Partial<Circulation>> } | null> {
    const { appliqueAttribution, attribueMachines, machinesReprises } =
      await import('../core/machines-du-jour');
    const lignes = Object.entries(litEtat().jours).map(([d, j]) => ({
      date: d,
      machines: j.machines ?? null,
    }));
    const machines = machinesReprises(date, lignes);
    if (!machines) return null;
    const grille = serviceActif(await this.getGrilles(), date);
    if (!grille) return null;
    const genere = jour ?? generationJour(grille, date);
    const base = section ? { ...genere, ...section } : genere;
    const apres = appliqueAttribution(base, attribueMachines(grille, base, machines));
    const circulations: Record<string, Partial<Circulation>> = {};
    for (const c of apres.circulations) {
      const avant = genere.circulations.find((x) => x.numero === c.numero);
      if (avant && avant.rame !== c.rame) circulations[String(c.numero)] = { rame: c.rame };
    }
    return { machines, circulations };
  }

  /**
   * État d'une circulation AVANT écriture, tel que la base le contient : le
   * mock ne stocke que les modifications, mais en production la ligne existe
   * déjà (journée générée). Sans ce repli sur la circulation théorique, la
   * première écriture consignerait les SEPT champs au journal au lieu du seul
   * qui change.
   */
  private async circulationAvant(date: string, numero: number): Promise<Circulation | null> {
    const stocke = litEtat().jours[date]?.circulations[String(numero)];
    const grille = serviceActif(await this.getGrilles(), date);
    if (!grille) return (stocke as Circulation) ?? null;
    const theorique = generationJour(grille, date).circulations.find((x) => x.numero === numero);
    if (!theorique) return (stocke as Circulation) ?? null;
    return { ...theorique, ...(stocke ?? {}) };
  }

  async saveCirculation(c: Circulation): Promise<void> {
    const avant = await this.circulationAvant(c.date, c.numero);
    // Calculé AVANT la lecture de l'état : aucun await entre litEtat() et ecritEtat().
    const repere = await this.grilleDuJour(c.date);
    const etat = litEtat();
    etat.jours[c.date] ??= {
      terminus: null,
      circulations: {},
      ...repere,
    };
    const jour = etat.jours[c.date];
    if (jour) {
      trace(
        etat,
        'circulations',
        `${c.date} ${c.numero}`,
        avant,
        c,
        ['statut', 'retard_min', 'motif', 'rame', 'terminus', 'facultatif_actif', 'sans_voyageurs'],
        c.date,
      );
      jour.circulations[String(c.numero)] = c;
    }
    ecritEtat(etat);
  }

  async saveCirculations(cs: Circulation[]): Promise<void> {
    if (cs.length === 0) return;
    // ÉCHEC PARTIEL SIMULÉ (`?demo=1&echec=1`, voir `OptionsMock`). Le message
    // reprend la forme d'un vrai refus de la base : c'est ce que l'agent
    // lira, autant qu'il ressemble à ce qu'il verra un jour.
    if (this.options.echecSimule) {
      throw new Error(
        'new row for relation "circulations" violates check constraint "circulations_sup_passages"',
      );
    }
    const avants = new Map<string, Circulation | null>();
    for (const c of cs) {
      avants.set(`${c.date}|${c.numero}`, await this.circulationAvant(c.date, c.numero));
    }
    // Calculés AVANT la lecture de l'état : aucun await entre litEtat() et ecritEtat().
    const reperes = new Map<string, { grilleVersion?: string }>();
    for (const c of cs) {
      if (!reperes.has(c.date)) reperes.set(c.date, await this.grilleDuJour(c.date));
    }
    const etat = litEtat();
    for (const c of cs) {
      etat.jours[c.date] ??= {
        terminus: null,
        circulations: {},
        ...reperes.get(c.date),
      };
      const jour = etat.jours[c.date];
      if (jour) {
        trace(
          etat,
          'circulations',
          `${c.date} ${c.numero}`,
          avants.get(`${c.date}|${c.numero}`) ?? null,
          c,
          [
            'statut',
            'retard_min',
            'motif',
            'rame',
            'terminus',
            'facultatif_actif',
            'sans_voyageurs',
          ],
          c.date,
        );
        jour.circulations[String(c.numero)] = c;
      }
    }
    ecritEtat(etat); // une seule notification pour toute l'action groupée
  }

  async creerTrainSup(date: string, montee: Circulation, descente: Circulation): Promise<void> {
    // Calculé AVANT la lecture de l'état : aucun await entre litEtat() et ecritEtat().
    const repere = await this.grilleDuJour(date);
    const etat = litEtat();
    etat.jours[date] ??= { terminus: null, circulations: {}, ...repere };
    const jour = etat.jours[date];
    if (!jour) return;
    for (const c of [montee, descente]) {
      trace(etat, 'circulations', `${date} ${c.numero}`, null, c, undefined, date);
      jour.circulations[String(c.numero)] = c;
    }
    ecritEtat(etat);
  }

  async confirmerDepartSup(
    date: string,
    numeroDescente: number,
    departReel: string,
    passages: PassageGrille[],
  ): Promise<void> {
    const etat = litEtat();
    const jour = etat.jours[date];
    const descente = jour?.circulations[String(numeroDescente)];
    if (!jour || !descente) throw new Error(`TRAIN ${numeroDescente} introuvable au ${date}`);
    // Même garde-fou qu'en production : seule une DESCENTE supplémentaire a un
    // départ à constater.
    if (
      descente.nature === undefined ||
      descente.nature === 'grille' ||
      descente.sens !== 'descente'
    ) {
      throw new Error(
        `TRAIN ${numeroDescente} n'est pas une descente supplémentaire : départ réel refusé`,
      );
    }
    trace(
      etat,
      'circulations',
      `${date} ${numeroDescente}`,
      { depart_reel: descente.depart_reel ?? null, passages: descente.passages ?? null },
      { depart_reel: departReel, passages },
      ['depart_reel', 'passages'],
      date,
    );
    jour.circulations[String(numeroDescente)] = { ...descente, depart_reel: departReel, passages };
    ecritEtat(etat);
  }

  async supprimerTrainSup(date: string, numeroMontee: number): Promise<void> {
    const etat = litEtat();
    const jour = etat.jours[date];
    const montee = jour?.circulations[String(numeroMontee)];
    if (!jour || !montee) throw new Error(`TRAIN ${numeroMontee} introuvable au ${date}`);
    // Même garde-fou qu'en production : un train de grille ne se supprime pas.
    if (montee.nature === undefined || montee.nature === 'grille') {
      throw new Error(
        `TRAIN ${numeroMontee} n'est pas un train supplémentaire : suppression refusée`,
      );
    }
    for (const numero of [numeroMontee, numeroMontee + 1]) {
      const c = jour.circulations[String(numero)];
      if (!c) continue;
      trace(etat, 'circulations', `${date} ${numero}`, c, null, undefined, date);
      delete jour.circulations[String(numero)];
    }
    ecritEtat(etat);
  }

  async setMachinesJour(date: string, machines: string[] | null): Promise<void> {
    // RLS rejouée : « roles: jours ecriture » n'ouvre `jours` qu'à la
    // supervision (droit `circulations`). Un mock qui accepterait l'admin
    // ferait croire le contrôle du bulletin ouvert à qui la base le refuse.
    if (!aLeDroit(this.rolesDeLaSession(), 'circulations')) {
      throw new Error('new row violates row-level security policy for table "jours"');
    }
    // Calculé AVANT la lecture de l'état : aucun await entre litEtat() et ecritEtat().
    const repere = await this.grilleDuJour(date);
    const etat = litEtat();
    etat.jours[date] ??= { terminus: null, circulations: {}, ...repere };
    const etatJour = etat.jours[date];
    if (!etatJour) return;
    const propre = machines && machines.length > 0 ? [...machines] : null;
    trace(
      etat,
      'jours',
      date,
      { machines: etatJour.machines ?? null },
      { machines: propre },
      ['machines'],
      date,
    );
    etatJour.machines = propre;
    ecritEtat(etat);
  }

  async setSectionJour(date: string, section: SectionJour): Promise<void> {
    // Calculé AVANT la lecture de l'état : aucun await entre litEtat() et ecritEtat().
    const repere = await this.grilleDuJour(date);
    const etat = litEtat();
    etat.jours[date] ??= { terminus: null, circulations: {}, ...repere };
    const etatJour = etat.jours[date];
    if (!etatJour) return;
    const propre: SectionJour = {
      gare_debut: section.gare_debut,
      gare_fin: section.gare_fin,
      // Message vide → null : le défaut bilingue reprend la main côté écran.
      message_troncon_fr: section.message_troncon_fr?.trim() || null,
      message_troncon_en: section.message_troncon_en?.trim() || null,
    };
    const avant = etatJour.section ?? {
      gare_debut: GARE_DEBUT_DEFAUT,
      gare_fin: GARE_FIN_DEFAUT,
      message_troncon_fr: null,
      message_troncon_en: null,
    };
    trace(etat, 'jours', date, avant, propre, Object.keys(propre), date);
    etatJour.section = propre;
    ecritEtat(etat);
  }

  /**
   * ACCÈS d'une course. Le mock REJOUE le refus de la base plutôt que de le
   * supposer : `definir_acces` vérifie elle-même le rôle applicatif, donc la
   * démonstration doit refuser l'écriture à la caisse et au technique. Un
   * mock qui accepterait tout ferait croire la commande ouverte à tous, et
   * c'est exactement le piège qui avait fait passer `getJour` pour une
   * fonction que n'importe quelle session pouvait appeler.
   *
   * UNE SEULE LIGNE, jamais la course appariée : le cas « affrété à la montée
   * seulement » est la raison d'être du lot.
   */
  async setAccesCourse(
    date: string,
    numero: number,
    acces: AccesCourse,
    commanditaire: string | null,
  ): Promise<void> {
    if (!aLeDroit(this.rolesDeLaSession(), 'circulations.acces')) {
      throw new Error('permission denied: definir_acces');
    }
    const avant = await this.circulationAvant(date, numero);
    if (!avant) throw new Error(`Accès non enregistré pour le train ${numero} du ${date}`);
    // Calculé AVANT la lecture de l'état : aucun await entre litEtat() et ecritEtat().
    const repere = await this.grilleDuJour(date);
    const etat = litEtat();
    etat.jours[date] ??= { terminus: null, circulations: {}, ...repere };
    const jour = etat.jours[date];
    if (!jour) return;
    const apres: Circulation = { ...avant, acces, commanditaire };
    trace(
      etat,
      'circulations',
      `${date} ${numero}`,
      avant,
      apres,
      ['acces', 'commanditaire'],
      date,
    );
    jour.circulations[String(numero)] = apres;
    ecritEtat(etat);
  }

  /** Rejoue les refus de `public.declarer_perturbation`, puis ses écritures. */
  async declarerPerturbation(date: string, p: Perturbation): Promise<void> {
    if (!aLeDroit(this.rolesDeLaSession(), 'circulations.perturbation')) {
      throw new Error('permission denied: declarer_perturbation');
    }
    if (date !== (this.options.aujourdhui ?? dateAujourdhuiParis())) {
      throw new Error('Seuls les trains du jour peuvent être modifiés depuis la caisse');
    }
    const avant = await Promise.all(p.numeros.map((n) => this.circulationAvant(date, n)));
    const etat = litEtat();
    const jour = etat.jours[date];
    if (!jour || avant.some((c) => c === null)) {
      throw new Error('Train introuvable dans la journée : rechargez la page');
    }
    for (const c of avant) {
      if (!c) continue;
      const apres: Circulation = {
        ...c,
        statut: p.statut,
        retard_min: p.statut === 'retard' ? p.retard_min : 0,
        motif: p.statut === 'ok' ? null : p.motif,
      };
      const cle = `${date} ${c.numero}`;
      trace(etat, 'circulations', cle, c, apres, ['statut', 'retard_min', 'motif'], date);
      jour.circulations[String(c.numero)] = apres;
    }
    ecritEtat(etat);
  }

  async setTerminusBellevue(date: string, v: TerminusFlag): Promise<void> {
    const grilles = await this.getGrilles();
    const grille = serviceActif(grilles, date) ?? grilles[0];
    // Calculé AVANT la lecture de l'état : aucun await entre litEtat() et ecritEtat().
    const repere = await this.grilleDuJour(date);
    const etat = litEtat();
    etat.jours[date] ??= { terminus: null, circulations: {}, ...repere };
    const etatJour = etat.jours[date];
    if (!etatJour || !grille) return;
    // `null` = pas de bascule. Seuil normalisé (un pair vise sa montée N − 1).
    const nouvelle = basculeDuFlag(v);
    // Bascule PRÉCÉDENTE : c'est elle qui dit ce qui entre et ce qui sort.
    const ancienne = basculeDuFlag(
      etatJour.terminus === null
        ? false
        : { a_partir_du_train: etatJour.terminus, gare: etatJour.terminusGare ?? undefined },
    );
    const gareNouvelle = gareDeBascule(v) === 'col-de-voza' ? 'col-de-voza' : null;
    trace(
      etat,
      'jours',
      date,
      {
        terminus_bellevue_a_partir_du_train: etatJour.terminus,
        terminus_bascule_gare: etatJour.terminusGare ?? null,
      },
      {
        terminus_bellevue_a_partir_du_train: nouvelle?.seuil ?? null,
        terminus_bascule_gare: gareNouvelle,
      },
      ['terminus_bellevue_a_partir_du_train', 'terminus_bascule_gare'],
      date,
    );
    etatJour.terminus = nouvelle?.seuil ?? null;
    etatJour.terminusGare = gareNouvelle;
    // Pré-remplissage de la colonne Terminus (docs/01 §2.3), ajustable
    // ensuite, par la règle pure `deltaBascule()` — la même que l'aperçu et
    // que SupabaseProvider.setTerminusBellevue() (M-21 : seules les montées
    // qui entrent, sortent ou changent de gare sont touchées).
    const montees = grille.montees.map((m) => ({
      numero: m.numero,
      sens: 'montee' as const,
      terminus: etatJour.circulations[String(m.numero)]?.terminus ?? 'nid-daigle',
    }));
    deltaBascule(montees, ancienne, nouvelle).forEach((c, i) => {
      if (c.terminus === montees[i]?.terminus) return;
      const cle = String(c.numero);
      etatJour.circulations[cle] = { ...etatJour.circulations[cle], terminus: c.terminus };
    });
    ecritEtat(etat);
  }

  async saveMessage(m: Message): Promise<void> {
    const etat = litEtat();
    const liste = etat.messages ?? [...MESSAGES_DEMO];
    const complet: Message = { ...m, id: m.id || `msg-${Date.now()}` };
    const index = liste.findIndex((x) => x.id === complet.id);
    trace(etat, 'messages', complet.id, index >= 0 ? (liste[index] ?? null) : null, complet);
    if (index >= 0) liste[index] = complet;
    else liste.push(complet);
    etat.messages = liste;
    ecritEtat(etat);
  }

  async deleteMessage(id: string): Promise<void> {
    const etat = litEtat();
    const liste = etat.messages ?? [...MESSAGES_DEMO];
    trace(etat, 'messages', id, liste.find((m) => m.id === id) ?? null, null);
    etat.messages = liste.filter((m) => m.id !== id);
    ecritEtat(etat);
  }

  async uploadMedia(file: File, meta: MediaMeta): Promise<void> {
    if (!file.type.startsWith('image/') || file.size > 1_500_000) {
      throw new Error('Mode mock : images ≤ 1,5 Mo uniquement (vidéos : nécessite Supabase).');
    }
    const url = await new Promise<string>((resolve, reject) => {
      const lecteur = new FileReader();
      lecteur.onload = () => resolve(String(lecteur.result));
      lecteur.onerror = () => reject(new Error('Lecture du fichier impossible'));
      lecteur.readAsDataURL(file);
    });
    const etat = litEtat();
    // Comme en production : un nouveau média passe en DERNIER.
    const maximum = etat.medias.reduce((haut, m) => Math.max(haut, m.ordre ?? 0), 90);
    etat.medias.push({
      ...meta,
      ordre: meta.ordre ?? maximum + 10,
      id: `media-${Date.now()}`,
      url,
      actif: true,
    });
    ecritEtat(etat);
  }

  async saveMedia(m: Media): Promise<void> {
    const etat = litEtat();
    const index = etat.medias.findIndex((x) => x.id === m.id);
    // Échec bruyant, comme le provider Supabase (jamais de faux succès)
    if (index < 0) throw new Error(`Média ${m.id} introuvable`);
    trace(etat, 'medias', m.id, etat.medias[index] ?? null, m);
    etat.medias[index] = m;
    ecritEtat(etat);
  }

  async deleteMedia(id: string): Promise<void> {
    const etat = litEtat();
    trace(etat, 'medias', id, etat.medias.find((m) => m.id === id) ?? null, null);
    etat.medias = etat.medias.filter((m) => m.id !== id);
    ecritEtat(etat);
  }

  async saveParams(p: Partial<Params>): Promise<void> {
    const etat = litEtat();
    const { machines, motifs, ciels, ...simples } = p;
    if (machines) etat.machines = machines;
    if (motifs) etat.motifs = motifs;
    if (ciels) etat.ciels = ciels;
    // Une ligne de journal par CLÉ de paramètre, comme le déclencheur.
    const avant = { ...PARAMS_DEMO, ...etat.paramsSimples } as Record<string, unknown>;
    for (const [cle, valeur] of Object.entries(simples)) {
      trace(etat, 'params', cle, { [cle]: avant[cle] }, { [cle]: valeur }, [cle]);
    }
    etat.paramsSimples = { ...etat.paramsSimples, ...simples };
    ecritEtat(etat);
  }

  async saveMachine(m: Machine): Promise<void> {
    const etat = litEtat();
    const liste = etat.machines ?? [...PARAMS_DEMO.machines];
    const index = liste.findIndex((x) => x.nom === m.nom);
    trace(etat, 'machines', m.nom, index >= 0 ? (liste[index] ?? null) : null, m);
    if (index >= 0) liste[index] = m;
    else liste.push(m);
    etat.machines = liste;
    ecritEtat(etat);
  }

  async deleteMachine(nom: string): Promise<void> {
    const etat = litEtat();
    const liste = etat.machines ?? [...PARAMS_DEMO.machines];
    trace(etat, 'machines', nom, liste.find((m) => m.nom === nom) ?? null, null);
    etat.machines = liste.filter((m) => m.nom !== nom);
    ecritEtat(etat);
  }

  async getModelesMessages(): Promise<ModeleMessage[]> {
    const liste = litEtat().modeles ?? MODELES_DEMO;
    return [...liste].sort((a, b) => a.ordre - b.ordre || a.titre.localeCompare(b.titre));
  }

  async saveModeleMessage(m: ModeleMessage): Promise<void> {
    const etat = litEtat();
    const liste = etat.modeles ?? [...MODELES_DEMO];
    const complet: ModeleMessage = { ...m, id: m.id || `modele-${Date.now()}` };
    const index = liste.findIndex((x) => x.id === complet.id);
    trace(
      etat,
      'modeles_messages',
      complet.id,
      index >= 0 ? (liste[index] ?? null) : null,
      complet,
    );
    if (index >= 0) liste[index] = complet;
    else liste.push(complet);
    etat.modeles = liste;
    ecritEtat(etat);
  }

  async deleteModeleMessage(id: string): Promise<void> {
    const etat = litEtat();
    const liste = etat.modeles ?? [...MODELES_DEMO];
    trace(etat, 'modeles_messages', id, liste.find((m) => m.id === id) ?? null, null);
    if (!liste.some((m) => m.id === id)) throw new Error(`Modèle ${id} introuvable`);
    etat.modeles = liste.filter((m) => m.id !== id);
    ecritEtat(etat);
  }

  async saveMotif(m: Motif): Promise<void> {
    const etat = litEtat();
    const liste = etat.motifs ?? [...PARAMS_DEMO.motifs];
    const index = liste.findIndex((x) => x.fr === m.fr);
    trace(etat, 'motifs', m.fr, index >= 0 ? (liste[index] ?? null) : null, m);
    if (index >= 0) liste[index] = m;
    else liste.push(m);
    etat.motifs = liste;
    ecritEtat(etat);
  }

  async deleteMotif(fr: string): Promise<void> {
    const etat = litEtat();
    const liste = etat.motifs ?? [...PARAMS_DEMO.motifs];
    trace(etat, 'motifs', fr, liste.find((m) => m.fr === fr) ?? null, null);
    etat.motifs = liste.filter((m) => m.fr !== fr);
    ecritEtat(etat);
  }

  async saveCiel(c: Ciel): Promise<void> {
    const etat = litEtat();
    const liste = etat.ciels ?? [...PARAMS_DEMO.ciels];
    const index = liste.findIndex((x) => x.fr === c.fr);
    trace(etat, 'ciels', c.fr, index >= 0 ? (liste[index] ?? null) : null, c);
    if (index >= 0) liste[index] = c;
    else liste.push(c);
    etat.ciels = liste;
    ecritEtat(etat);
  }

  async deleteCiel(fr: string): Promise<void> {
    const etat = litEtat();
    const liste = etat.ciels ?? [...PARAMS_DEMO.ciels];
    trace(etat, 'ciels', fr, liste.find((c) => c.fr === fr) ?? null, null);
    etat.ciels = liste.filter((c) => c.fr !== fr);
    ecritEtat(etat);
  }

  async listUsers(): Promise<User[]> {
    return litEtat().utilisateurs ?? UTILISATEURS_DEMO;
  }

  /**
   * Nom et activation UNIQUEMENT (les rôles passent par setRolesUser), sous
   * les MÊMES règles que la base : règle stricte de gestion, refus de se
   * modifier soi-même, refus de désactiver le dernier détenteur d'un rôle
   * protégé. Le mock doit refuser ce que RLS refuserait, sinon la démo
   * enseignerait de mauvaises habitudes.
   */
  async saveUser(u: User): Promise<void> {
    const etat = litEtat();
    const liste = etat.utilisateurs ?? [...UTILISATEURS_DEMO];
    const index = liste.findIndex((x) => x.user_id === u.user_id);
    const avant = index >= 0 ? liste[index] : null;
    if (avant) {
      const mesRoles = (await this.getProfil()).roles;
      const moi = await this.identifiantMock(liste);
      const motif = motifCompteVerrouille(mesRoles, moi, { ...avant }, liste);
      // Un simple renommage d'un compte que l'on gère reste possible ; c'est la
      // DÉSACTIVATION du dernier détenteur, ou la gestion d'un compte hors de
      // son périmètre, que la base refuse.
      if (motif && (avant.actif !== u.actif || !peutGererProfil(mesRoles, avant.roles))) {
        throw new Error(motif);
      }
      trace(
        etat,
        'profils',
        u.email,
        { nom: avant.nom, actif: avant.actif },
        { nom: u.nom, actif: u.actif },
        ['nom', 'actif'],
      );
      liste[index] = { ...u, roles: avant.roles };
    } else {
      liste.push(u);
    }
    etat.utilisateurs = liste;
    ecritEtat(etat);
  }

  async setRolesUser(user_id: string, roles: Role[]): Promise<void> {
    const etat = litEtat();
    const liste = etat.utilisateurs ?? [...UTILISATEURS_DEMO];
    const index = liste.findIndex((x) => x.user_id === user_id);
    const cible = index >= 0 ? liste[index] : undefined;
    if (!cible) throw new Error('Compte introuvable');

    const mesRoles = (await this.getProfil()).roles;
    const moi = await this.identifiantMock(liste);
    if (cible.user_id === moi) throw new Error('Personne ne modifie ses propres rôles.');

    const voulus = ROLES.filter((r) => roles.includes(r));
    const aAjouter = voulus.filter((r) => !cible.roles.includes(r));
    const aRetirer = cible.roles.filter((r) => !voulus.includes(r));
    for (const role of [...aAjouter, ...aRetirer]) {
      if (!peutAttribuer(mesRoles, role)) {
        throw new Error(
          `Le rôle « ${LIBELLE_ROLE[role]} » ne fait pas partie de ceux que vous pouvez attribuer.`,
        );
      }
    }
    // Attribuer d'abord, retirer ensuite : c'est l'ordre qu'impose la base.
    for (const role of aRetirer) {
      if (estDernierDetenteur(liste, user_id, role)) {
        throw new Error(
          `Refusé : il doit toujours rester au moins un compte actif « ${LIBELLE_ROLE[role]} ».`,
        );
      }
    }
    for (const role of aAjouter)
      trace(etat, 'profils_roles', cible.email, null, { role }, ['role']);
    for (const role of aRetirer)
      trace(etat, 'profils_roles', cible.email, { role }, null, ['role']);

    liste[index] = { ...cible, roles: voulus };
    etat.utilisateurs = liste;
    ecritEtat(etat);
  }

  /**
   * Onglets visibles par rôle. Rend `null` quand rien n'est réglé — c'est le
   * cas d'une base d'avant la migration, et il doit se comporter en démo comme
   * en production : repli sur la matrice du code.
   */
  async getOngletsParRole(): Promise<VisibiliteOnglets> {
    return litEtat().ongletsParRole ?? ONGLETS_PAR_ROLE_DEMO;
  }

  /**
   * Le mock refuse ce que la base refuserait, sinon la démo enseignerait de
   * mauvaises habitudes — ici l'anti-enfermement (déclencheur
   * `trg_onglets_quorum`) et le plafond des droits.
   */
  async setOngletRole(role: Role, onglet: Onglet, visible: boolean): Promise<void> {
    if (!plafondOnglets(role).includes(onglet)) {
      throw new Error(
        `Le rôle « ${LIBELLE_ROLE[role]} » n’a aucun droit sur l’onglet « ${onglet} ».`,
      );
    }
    const etat = litEtat();
    // Premier réglage : on part de l'état COURANT (le seed de démo), pas d'un
    // ensemble vide — sinon cocher une case masquerait tout le reste d'un coup.
    const regle: Partial<Record<Role, Onglet[]>> = etat.ongletsParRole ?? ONGLETS_PAR_ROLE_DEMO;
    const actuels = regle[role] ?? plafondOnglets(role);
    const voulus = visible
      ? [...new Set([...actuels, onglet])]
      : actuels.filter((o) => o !== onglet);

    const apres = { ...regle, [role]: voulus };
    if (!visible && motifOngletVerrouille(role, onglet, apres) !== null) {
      throw new Error(
        'Refusé : au moins un rôle capable de rouvrir ce réglage doit garder l’onglet Utilisateurs.',
      );
    }

    // Une ligne de journal par onglet accordé ou masqué, comme en base.
    // `trace` prend l'auteur dans la session ouverte, comme le déclencheur le
    // prend dans le jeton.
    const ligne = { role, onglet };
    if (visible) trace(etat, 'onglets_par_role', `${role} ${onglet}`, null, ligne, ['onglet']);
    else trace(etat, 'onglets_par_role', `${role} ${onglet}`, ligne, null, ['onglet']);

    etat.ongletsParRole = apres;
    ecritEtat(etat);
  }

  async deleteUser(user_id: string): Promise<void> {
    const etat = litEtat();
    const liste = etat.utilisateurs ?? [...UTILISATEURS_DEMO];
    const cible = liste.find((u) => u.user_id === user_id);
    if (cible) {
      const mesRoles = (await this.getProfil()).roles;
      const moi = await this.identifiantMock(liste);
      const motif = motifCompteVerrouille(mesRoles, moi, cible, liste);
      if (motif) throw new Error(motif);
      trace(etat, 'profils', cible.email, { nom: cible.nom, actif: cible.actif }, null, [
        'nom',
        'actif',
      ]);
    }
    etat.utilisateurs = liste.filter((u) => u.user_id !== user_id);
    ecritEtat(etat);
  }

  async inviteUser(email: string, nom: string, roles: Role[]): Promise<void> {
    const mesRoles = (await this.getProfil()).roles;
    const voulus = ROLES.filter((r) => roles.includes(r));
    if (voulus.length === 0) throw new Error('Au moins un rôle est requis');
    for (const role of voulus) {
      if (!peutAttribuer(mesRoles, role)) {
        throw new Error(
          `Le rôle « ${LIBELLE_ROLE[role]} » ne fait pas partie de ceux que vous pouvez attribuer.`,
        );
      }
    }
    const etat = litEtat();
    const liste = etat.utilisateurs ?? [...UTILISATEURS_DEMO];
    liste.push({ user_id: `mock-${Date.now()}`, nom, email, roles: voulus, actif: true });
    trace(etat, 'profils', email, null, { nom, actif: true }, ['nom', 'actif']);
    for (const role of voulus) trace(etat, 'profils_roles', email, null, { role }, ['role']);
    etat.utilisateurs = liste;
    ecritEtat(etat);
  }

  /** Identifiant du compte connecté dans l'annuaire de démonstration. */
  private async identifiantMock(liste: User[]): Promise<string> {
    const profil = await this.getProfil();
    return liste.find((u) => u.email === profil.email)?.user_id ?? profil.user_id;
  }

  /**
   * Adresses pour lesquelles un lien a été DEMANDÉ pendant cette session de
   * démonstration. Aucun courriel ne part, mais la demande laisse une trace :
   * sans elle, un test ne peut pas distinguer « la carte a appelé le
   * fournisseur » de « la carte a affiché le message sans rien appeler » —
   * or c'est exactement la confusion qu'on veut interdire.
   */
  readonly reinitialisationsDemandees: string[] = [];

  async resetMotDePasse(email: string): Promise<void> {
    // Aucun envoi en mode mock ; on garde seulement la trace de la demande.
    this.reinitialisationsDemandees.push(email);
  }

  async definirMotDePasse(): Promise<void> {
    // rien à faire en mode mock (pas de mot de passe en démo)
  }

  async traduire(): Promise<string | null> {
    return null; // repli : dictionnaire local de phrases types
  }

  async dernierePublication(): Promise<string | null> {
    const publications = litEtat().publications;
    return publications[publications.length - 1]?.quand ?? null;
  }

  async listJournal(filtre: FiltreJournal): Promise<EntreeJournal[]> {
    // Le mock n'a pas de déclencheurs : il consigne à l'écriture (voir
    // `trace()`). Le filtrage reproduit celui de la base.
    const entrees = litEtat().journal ?? [];
    const filtrees = entrees.filter((e) => {
      if (filtre.du && e.quand < `${filtre.du}T00:00:00`) return false;
      if (filtre.au && e.quand > `${filtre.au}T23:59:59Z`) return false;
      if (filtre.qui && e.qui !== filtre.qui) return false;
      if (filtre.table_cible && e.table_cible !== filtre.table_cible) return false;
      return true;
    });
    filtrees.sort((a, b) => (a.quand < b.quand ? 1 : a.quand > b.quand ? -1 : b.id - a.id));
    const depuis = filtre.depuis ?? 0;
    return filtrees.slice(depuis, depuis + (filtre.limite ?? 100));
  }

  async logPublication(resume: string): Promise<void> {
    const etat = litEtat();
    const session = sessionStorage.getItem(CLE_SESSION);
    const qui = session ? (JSON.parse(session) as { email: string }).email : 'inconnu';
    etat.publications.push({ quand: new Date().toISOString(), qui, resume });
    ecritEtat(etat);
  }

  async listEcrans(): Promise<EcranInfo[]> {
    return Object.values(litEcrans());
  }

  async demanderRechargement(id: string): Promise<void> {
    const ecrans = litEcrans();
    const ecran = ecrans[id];
    if (!ecran) throw new Error(`Écran ${id} inconnu`);
    ecran.recharger_demande_at = new Date().toISOString();
    ecritEcrans(ecrans);
  }

  async saveVeilleEcran(id: string, debut: string | null, fin: string | null): Promise<void> {
    const ecrans = litEcrans();
    const ecran = ecrans[id];
    if (!ecran) throw new Error(`Écran ${id} inconnu`);
    const etat = litEtat();
    trace(
      etat,
      'ecrans',
      id,
      { veille_debut: ecran.veille_debut ?? null, veille_fin: ecran.veille_fin ?? null },
      { veille_debut: debut, veille_fin: fin },
      ['veille_debut', 'veille_fin'],
    );
    ecritEtat(etat);
    ecran.veille_debut = debut;
    ecran.veille_fin = fin;
    ecritEcrans(ecrans);
  }

  async saveSurveillanceEcran(id: string, surveille: boolean): Promise<void> {
    const ecrans = litEcrans();
    const ecran = ecrans[id];
    if (!ecran) throw new Error(`Écran ${id} inconnu`);
    const etat = litEtat();
    trace(etat, 'ecrans', id, { surveille: ecran.surveille ?? true }, { surveille }, ['surveille']);
    ecritEtat(etat);
    ecran.surveille = surveille;
    ecritEcrans(ecrans);
  }

  /**
   * En démonstration, il n'y a NI `pg_cron` NI Edge Function : aucun guetteur
   * ne tourne. Rendre un état vide afficherait pourtant « surveillance à
   * l'arrêt » sur une démo parfaitement saine, ce qui apprendrait le contraire
   * de ce qu'il faut retenir.
   *
   * Le mock REJOUE donc la règle du cœur sur ses propres écrans et se date de
   * l'instant. C'est une simulation, elle n'est écrite nulle part, et
   * `dernier_resultat` le dit en toutes lettres — un agent qui regarde la
   * démonstration ne doit pas croire qu'une alerte partira.
   */
  async getSurveillance(): Promise<EtatGuetteur> {
    const params = await this.getParams();
    const maintenant = new Date();
    const [h = 0, m = 0, s = 0] = new Intl.DateTimeFormat('fr-FR', {
      timeZone: 'Europe/Paris',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .format(maintenant)
      .split(':')
      .map(Number);
    const bilan = bilanSurveillance(
      Object.values(litEcrans()),
      params.veille_nuit,
      maintenant.getTime(),
      h * 3600 + m * 60 + s,
    );
    return {
      derniere_execution: maintenant.toISOString(),
      dernier_resultat: `démonstration (aucun envoi) — ${
        bilan.enDefaut.length
          ? `${bilan.enDefaut.length}/${bilan.surveilles} en défaut`
          : `${bilan.surveilles} surveillés, aucun défaut`
      }`,
      alertes: bilan.enDefaut.map((p) => ({
        ecran_id: p.id,
        depuis: p.derniere_vue,
        detectee_at: maintenant.toISOString(),
        envois_tentes: 0,
        envoyee_at: null,
        dernier_echec: 'démonstration : aucun courriel n’est envoyé',
      })),
    };
  }

  async oublierEcran(id: string): Promise<void> {
    const ecrans = litEcrans();
    const ecran = ecrans[id];
    if (!ecran) throw new Error(`Écran ${id} inconnu`);
    const etat = litEtat();
    trace(etat, 'ecrans', id, { gare: ecran.gare, type: ecran.type ?? null }, null, [
      'gare',
      'type',
    ]);
    ecritEtat(etat);
    delete ecrans[id];
    ecritEcrans(ecrans);
  }

  /**
   * Écart d'horloge simulé (`?demo=1&ecart=45`), en millisecondes. Zéro par
   * défaut : le mock tourne sur l'horloge du poste, elle est sa propre
   * référence, et il n'y a donc aucun écart à inventer.
   */
  ecartHorlogeMs(): number | null {
    const secondes = this.options.ecartHorlogeS;
    return typeof secondes === 'number' && Number.isFinite(secondes) ? secondes * 1000 : 0;
  }
}
