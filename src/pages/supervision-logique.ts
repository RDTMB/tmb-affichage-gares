// Logique PURE de la supervision, extraite pour être testable sans DOM :
// aller-retour entre un message et son formulaire (la cible et l'expiration
// doivent survivre à une simple correction de texte) et construction des
// identifiants d'écran.
import { dureeCycleS } from '../core/cycle-medias';
import { silenceLisible } from '../core/surveillance-ecrans';
import { DUREE_HORAIRES_MAX_S, DUREE_HORAIRES_MIN_S } from '../core/params';
import type { ModeMedias } from '../core/cycle-medias';
import type {
  Circulation,
  EcranInfo,
  GareId,
  Grille,
  Jour,
  Media,
  Message,
  PassageGrille,
  Profil,
  Sens,
  TrainGrille,
  Perturbation,
} from '../core/types';
import type { Onglet, VisibiliteOnglets } from '../core/types';
import type { NatureCirculation } from '../core/types';
import { GARES_ORDINAIRES, horsGrille, ORDRE_GARES } from '../core/types';
import {
  LIBELLE_ROLE,
  ONGLETS_REGLABLES,
  ROLES,
  motifOngletVerrouille,
  ongletsVisibles,
  plafondOnglets,
} from '../core/roles';
import {
  heureVersSecondes,
  limiteEffective,
  origineReelle,
  sectionComplete,
  terminusAffiche,
  terminusReel,
  valeurTerminus,
} from '../core/horaires';
import type { FormeCourse } from '../core/train-sup';
import { echapper } from './affichage-commun';
import { INTERVALLE_HEARTBEAT_MS } from './affichage-commun';

/** État du formulaire Messages (miroir exact des champs de l'onglet). */
export interface FormulaireMessage {
  texte_fr: string;
  texte_en: string;
  cible_type: Message['cible_type'];
  gares: GareId[];
  train_numero: number | null;
  priorite: Message['priorite'];
  /** « » = jamais, sinon valeur d'un champ datetime-local (heure locale). */
  expire_local: string;
}

/** ISO 8601 → valeur d'un champ datetime-local (« YYYY-MM-DDTHH:MM », heure locale). */
export function isoVersDatetimeLocal(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Valeur d'un champ datetime-local → ISO 8601, ou null si vide/invalide. */
export function datetimeLocalVersIso(valeur: string): string | null {
  if (!valeur) return null;
  const d = new Date(valeur);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * Message existant → état du formulaire : c'est ce qui garantit qu'ouvrir
 * « Modifier » restitue la cible ET l'expiration réelles du message (sans
 * quoi une correction de texte pouvait transformer un message ciblé en
 * message diffusé partout, sans expiration).
 */
export function valeursFormulaireMessage(m: Message): FormulaireMessage {
  return {
    texte_fr: m.texte_fr,
    texte_en: m.texte_en,
    cible_type: m.cible_type,
    gares: [...(m.gares ?? [])],
    train_numero: m.train_numero ?? null,
    priorite: m.priorite,
    expire_local: isoVersDatetimeLocal(m.expire_at),
  };
}

/**
 * État du formulaire → message à enregistrer. Le formulaire est l'UNIQUE
 * source de vérité : ce qui est affiché est ce qui sera enregistré (y
 * compris le retrait d'une expiration ou le changement de cible).
 */
export function messageDepuisFormulaire(f: FormulaireMessage, id: string): Message {
  return {
    id,
    texte_fr: f.texte_fr.trim(),
    texte_en: f.texte_en.trim(),
    cible_type: f.cible_type,
    gares: f.cible_type === 'gares' ? f.gares : null,
    train_numero: f.cible_type === 'train' ? f.train_numero : null,
    priorite: f.priorite,
    actif: true,
    expire_at: datetimeLocalVersIso(f.expire_local),
  };
}

/**
 * Dictionnaire de repli des PHRASES TYPES (docs/02 §5), utilisé quand le
 * service de traduction est indisponible. Volontairement limité aux
 * formulations récurrentes de l'exploitation, et apparié sur la phrase
 * ENTIÈRE : une substitution mot à mot produirait du franglais
 * (« le chef de station »), c'est-à-dire un autre faux anglais. Liste
 * extensible au fil des besoins de l'exploitant.
 */
const PHRASES_TYPES: [string, string][] = [
  [
    'réservation obligatoire pour tous les trajets — pensez à réserver votre descente',
    'Booking is compulsory for all journeys — remember to book your descent.',
  ],
  ['réservation obligatoire pour tous les trajets', 'Booking is compulsory for all journeys.'],
  ['réservation obligatoire', 'Booking is compulsory.'],
  [
    'restez derrière la ligne jaune à l’approche du train',
    'Please stand behind the yellow line when the tram approaches.',
  ],
  [
    'trains vélos : transport limité à 5 vélos, selon affluence',
    'Bike trains: limited to 5 bikes, subject to capacity.',
  ],
  ['forte affluence attendue', 'High demand expected.'],
  ['service interrompu', 'Service suspended.'],
  ['adressez-vous au personnel en gare', 'Please contact station staff.'],
];

/** Comparaison indulgente : casse, accents d'apostrophe et ponctuation finale. */
function normalise(texte: string): string {
  return texte
    .trim()
    .toLowerCase()
    .replace(/['’]/g, '’')
    .replace(/[.!…]+$/, '')
    .replace(/\s+/g, ' ');
}

/**
 * Traduction de repli. Renvoie une chaîne VIDE si la phrase n'est pas une
 * phrase type connue : on ne fabrique JAMAIS de faux anglais — ni un texte
 * français préfixé « [EN] », ni du franglais mot à mot. L'écran n'affiche
 * alors que le français, et la supervision avertit l'agent.
 */
export function traductionLocale(fr: string): string {
  const source = normalise(fr);
  if (!source) return '';
  return PHRASES_TYPES.find(([type]) => normalise(type) === source)?.[1] ?? '';
}

/**
 * Convention d'identifiant d'un poste, qui sert à l'administrateur qui le
 * DÉCLARE en supervision : le TYPE de page en fait partie, sinon l'écran des
 * départs et l'écran grille d'une même gare s'écrasent dans « État des
 * écrans » et le bouton « Recharger » vise le mauvais poste.
 *
 * Ce n'est plus qu'une PROPOSITION de nom : la page, elle, ne la recalcule
 * pas pour elle-même (voir `identifiantEcran`). C'est le poseur qui recopie
 * la chaîne déclarée dans l'URL du kiosque.
 */
export function identifiantEcranDeclare(
  type: 'ecran' | 'grille',
  gare: string,
  numero = 1,
): string {
  return `${gare}-${type}-${numero}`;
}

/**
 * Identifiant du POSTE qui bat — `null` quand la page n'en a pas, et alors
 * elle ne bat PAS du tout.
 *
 * Il ne se déduit plus de la gare ni du type de page. Le 19/09/2026, l'écran
 * de Saint-Gervais est resté muet trois heures et la supervision l'a dit sain
 * pendant une heure : un onglet `ecran.html?gare=saint-gervais` ouvert sur un
 * poste de bureau tombait sur `saint-gervais-ecran-1`, exactement comme le
 * Raspberry, et son signal de vie MASQUAIT le silence de l'écran réel. Depuis
 * la mise en service du guetteur, un tel onglet empêche l'alerte de partir.
 *
 * D'où la règle : SEUL `?ecran=` désigne un poste. Un identifiant ne peut
 * plus être usurpé par accident, puisqu'il n'est plus devinable — il faut
 * l'avoir écrit. Un onglet ouvert par curiosité n'existe pas en supervision,
 * ce qui est exactement ce qu'on veut : il affiche les horaires (l'affichage
 * voyageurs ne dépend JAMAIS de la supervision) sans rien prétendre sur
 * l'état d'une machine.
 *
 * Les blancs ne font pas un identifiant : `?ecran=` vide ou réduit à des
 * espaces vaut absence, sinon une URL mal recopiée déclarerait un poste
 * nommé « » que rien ne pourrait rapprocher d'une ligne déclarée.
 */
export function identifiantEcran(parametre: string | null): string | null {
  const nom = parametre?.trim() ?? '';
  return nom === '' ? null : nom;
}

// ---------------------------------------------------------------------------
// Preuve de mise à jour par écran
// ---------------------------------------------------------------------------

/**
 * Silence toléré avant de déclarer un écran hors ligne (docs/01 §5.4) :
 * deux cycles et demi de signal de vie. Un cycle manqué (réseau qui hoquette,
 * page qui redémarre) ne doit pas faire passer un écran sain au rouge.
 */
export const SEUIL_HORS_LIGNE_MS = 2.5 * INTERVALLE_HEARTBEAT_MS;

/**
 * Deux délais s'additionnent avant qu'une modification soit VISIBLE en
 * supervision : l'écran se resynchronise dans les 30 s, puis n'en informe la
 * supervision qu'à son signal de vie suivant (60 s). Pendant cette fenêtre,
 * un écran qui n'a pas encore rattrapé n'est pas « en retard » — sans elle,
 * TOUS les écrans passeraient à l'orange après chaque clic.
 */
export const DELAI_PROPAGATION_MS = 95_000;

export interface EtatFraicheur {
  /**
   * hors-ligne : plus de signal de vie depuis 90 s (la machine ne répond plus) ;
   * a-jour : ses données sont postérieures à la dernière publication ;
   * en-retard : la machine tourne, mais elle affiche encore d'anciennes données.
   */
  statut: 'a-jour' | 'en-retard' | 'hors-ligne';
  /** Écart en minutes entre la dernière publication et les données de l'écran. */
  retard_min: number;
  libelle: string;
}

/**
 * État de fraîcheur d'un écran : « à jour » ne veut PAS dire « allumé ». Un
 * Raspberry Pi peut très bien être en ligne tout en affichant un instantané
 * périmé (réseau coupé côté données) : c'est `donnees_maj` qui le prouve, pas
 * `derniere_vue`.
 */
export function etatFraicheurEcran(
  ecran: Pick<EcranInfo, 'derniere_vue' | 'donnees_maj'>,
  publicationMs: number | null,
  maintenantMs: number,
): EtatFraicheur {
  const vuMs = ecran.derniere_vue ? new Date(ecran.derniere_vue).getTime() : Number.NaN;
  if (!Number.isFinite(vuMs)) {
    // « hors ligne depuis 56 ans » serait la réponse d'un calcul sur une date
    // absente. Un poste déclaré mais jamais posé n'est pas en panne.
    return { statut: 'hors-ligne', retard_min: 0, libelle: 'jamais vu' };
  }
  if (maintenantMs - vuMs >= SEUIL_HORS_LIGNE_MS) {
    // DEPUIS QUAND, et non un simple « hors ligne » : décision de l'exploitant
    // du 31/08/2026, une durée chiffrée se lit, un point rouge finit par ne
    // plus être vu. Le 19/09, l'écran de Saint-Gervais était muet depuis trois
    // heures et la supervision n'en disait rien de plus qu'après trente
    // secondes.
    return {
      statut: 'hors-ligne',
      retard_min: 0,
      libelle: `hors ligne depuis ${silenceLisible(maintenantMs - vuMs)}`,
    };
  }

  const majMs = ecran.donnees_maj ? new Date(ecran.donnees_maj).getTime() : Number.NaN;
  // Aucune publication de référence, ou écran qui ne sait pas dater ses
  // données (version antérieure) : on ne prétend pas qu'il est en retard.
  if (publicationMs === null || !Number.isFinite(majMs)) {
    return { statut: 'a-jour', retard_min: 0, libelle: 'à jour' };
  }
  if (majMs >= publicationMs) return { statut: 'a-jour', retard_min: 0, libelle: 'à jour' };

  const retard_min = Math.max(1, Math.round((publicationMs - majMs) / 60_000));
  if (maintenantMs - publicationMs < DELAI_PROPAGATION_MS) {
    // Propagation normale en cours (prochaine synchro dans ≤ 30 s)
    return { statut: 'en-retard', retard_min, libelle: 'application en cours…' };
  }
  return { statut: 'en-retard', retard_min, libelle: `en retard de ${retard_min} min` };
}

/**
 * Au-delà de ce silence, on précise DEPUIS QUAND un écran est en attente :
 * cela distingue une synchronisation en cours d'un poste réellement mort.
 */
export const SILENCE_A_PRECISER_MS = 2 * 60_000;

// ---------------------------------------------------------------------------
// Le guetteur : a-t-il tourné ?
// ---------------------------------------------------------------------------

/**
 * Intervalle entre deux passages du guetteur : la planification `pg_cron` de
 * `supabase/migrations/2026-09-alerte-ecrans.sql`, « toutes les cinq
 * minutes ». Les deux ne peuvent pas diverger sans qu'un test tombe
 * (`src/data/alerte-ecrans.test.ts` lit la planification) ; la fonction Deno
 * en porte une copie, vérifiée de la même façon.
 */
export const CADENCE_GUETTEUR_MS = 5 * 60_000;

/**
 * Silence du guetteur au-delà duquel la supervision le déclare à l'arrêt.
 *
 * DÉRIVÉ de la cadence, et non écrit à côté : trois cadences en laissent
 * manquer deux avant de crier. Une cadence relevée sans toucher au seuil
 * ferait dire « À L'ARRÊT » à un guetteur sain — une fausse alarme sur
 * l'organe d'alarme (R-42, relecture de septembre 2026).
 *
 * C'est la seule façon de distinguer un guetteur qui DORT d'un guetteur qui
 * n'a rien à dire — les deux produisent exactement la même chose à l'écran :
 * aucune alerte. Le 19/09/2026, un `corrige-horloge.timer` visait un service
 * que systemd ne relance jamais : colonne NEXT vide, timer inerte, aucun
 * message. Une tâche `pg_cron` qui ne se déclenche pas a cette tête-là.
 */
export const SEUIL_GUETTEUR_MUET_MS = 3 * CADENCE_GUETTEUR_MS;

/**
 * Premier mot du résultat qu'écrit un passage qui n'a pas pu faire son
 * travail (lecture ou écriture refusée par la base). La fonction Deno porte le
 * même mot (`MARQUE_ECHEC`) ; `src/data/alerte-ecrans.test.ts` fait passer le
 * résultat qu'elle écrit réellement dans `bandeauGuetteur`.
 */
export const MARQUE_ECHEC_GUETTEUR = 'ÉCHEC';

export interface PastilleSurveillance {
  classe: 'surveille' | 'defaut' | 'repos' | 'hors';
  libelle: string;
}

/**
 * Ce qu'une carte d'écran dit de sa surveillance. PURE : le contrôleur peint.
 *
 * Quatre états, et le plus important est le TROISIÈME : « en défaut, mais
 * l'alerte n'est pas partie ». Sans lui, une clé Brevo absente donnerait une
 * supervision qui affiche la panne et personne qui reçoit le courriel, sans
 * que rien ne relie les deux. L'échec d'envoi est donc dit là où quelqu'un le
 * lira, et pas seulement dans les journaux de la fonction.
 */
export function pastilleSurveillance(
  etat: { defaut: boolean; motif: string | null; silence_ms: number | null },
  surveille: boolean,
  alerte?: { envoyee_at?: string | null; dernier_echec?: string | null } | null,
): PastilleSurveillance {
  if (!surveille) {
    return { classe: 'hors', libelle: 'Hors surveillance — aucune alerte ne partira' };
  }
  if (etat.defaut) {
    const depuis = `En défaut depuis ${silenceLisible(etat.silence_ms ?? 0)}`;
    if (alerte?.envoyee_at) {
      // FUSEAU EXPLICITE. L'horodatage vient de la base, en UTC, et cette
      // heure sera comparée à celle d'un courriel et à une pendule de gare :
      // elle doit être celle de PARIS, pas celle de la machine qui regarde.
      // Sans cette ligne, la supervision annonçait « 06:05 » pour un envoi de
      // 08:05 dès que le navigateur n'était pas à l'heure française — ce qui
      // est exactement ce qu'a montré le coureur d'intégration, en UTC.
      const heure = new Date(alerte.envoyee_at).toLocaleTimeString('fr-FR', {
        timeZone: 'Europe/Paris',
        hour: '2-digit',
        minute: '2-digit',
      });
      return { classe: 'defaut', libelle: `${depuis} · alerte envoyée à ${heure}` };
    }
    if (alerte?.dernier_echec) {
      return {
        classe: 'defaut',
        libelle: `${depuis} · ALERTE NON ENVOYÉE (${alerte.dernier_echec})`,
      };
    }
    // Le guetteur n'est pas encore repassé : il tourne toutes les cinq
    // minutes, et le dire évite de croire à une panne de l'alerte.
    return { classe: 'defaut', libelle: `${depuis} · alerte au prochain passage du guetteur` };
  }
  if (etat.motif === 'en-veille') {
    return { classe: 'repos', libelle: 'En veille de nuit — pas d’alerte avant le matin' };
  }
  if (etat.motif === 'jamais-vu') {
    return { classe: 'repos', libelle: 'Jamais vu — déclaré, pas encore posé' };
  }
  return { classe: 'surveille', libelle: 'Surveillé' };
}

export interface BandeauGuetteur {
  /** `alerte` = la surveillance elle-même est en panne, ce qui prime sur tout. */
  classe: 'ok' | 'alerte';
  libelle: string;
  /** Détail rendu par le guetteur à son dernier passage ; '' s'il n'y en a pas. */
  detail: string;
}

/**
 * Ce que la supervision affiche du guetteur. PURE : le contrôleur peint.
 *
 * « Jamais tourné » et « ne tourne plus » sont dits DIFFÉREMMENT : le premier
 * est un déploiement inachevé (la migration n'a pas été jouée, le coffre est
 * vide), le second une panne. Les confondre enverrait chercher le mauvais
 * problème, et le premier cas est le plus probable les jours qui suivent la
 * mise en service. « Tourne, mais n'a pas pu regarder » est le troisième état
 * rouge : la tâche planifiée marche, c'est la base qui refuse.
 *
 * Ordre : jamais → à l'arrêt → en échec → active. Un guetteur à l'arrêt dont
 * le dernier passage avait échoué est d'abord à l'arrêt : c'est l'état actuel.
 */
export function bandeauGuetteur(
  etat: { derniere_execution?: string | null; dernier_resultat?: string | null },
  maintenantMs: number,
): BandeauGuetteur {
  const detail = etat.dernier_resultat ?? '';
  const quandMs = etat.derniere_execution
    ? new Date(etat.derniere_execution).getTime()
    : Number.NaN;
  if (!Number.isFinite(quandMs)) {
    return {
      classe: 'alerte',
      libelle: 'Surveillance JAMAIS lancée — aucun écran muet ne sera signalé.',
      detail,
    };
  }
  const age = maintenantMs - quandMs;
  if (age >= SEUIL_GUETTEUR_MUET_MS) {
    // « Aucun passage ENREGISTRÉ », et non « aucun passage » : un guetteur qui
    // tourne mais ne peut plus rien écrire (clé révoquée) finit ici aussi. La
    // base ne peut pas distinguer les deux ; le libellé ne prétend pas le
    // faire, et le détail garde le dernier résultat qui a pu s'écrire.
    return {
      classe: 'alerte',
      libelle: `Surveillance À L'ARRÊT — aucun passage enregistré depuis ${silenceLisible(age)}.`,
      detail,
    };
  }
  // LE GUETTEUR TOURNE, MAIS N'A PAS PU REGARDER (R-02). L'horodatage est
  // frais, et c'est précisément le piège : avant ce cas, une lecture refusée
  // donnait « Surveillance active » en vert. Un exploitant qui regarde la
  // pastille un samedi matin doit pouvoir distinguer « le parc va bien » de
  // « je n'ai pas pu regarder » ; le détail dit ce qui a échoué.
  if (detail.startsWith(MARQUE_ECHEC_GUETTEUR)) {
    return {
      classe: 'alerte',
      libelle: `Surveillance EN ÉCHEC — le guetteur est passé il y a ${silenceLisible(age)} sans pouvoir faire son travail : l’absence d’alerte ne prouve rien.`,
      detail,
    };
  }
  return {
    classe: 'ok',
    libelle: `Surveillance active — dernier passage il y a ${silenceLisible(age)}.`,
    detail,
  };
}

/** Mémoire du bandeau entre deux rafraîchissements. */
export interface EtatBandeauApplication {
  /** Référence déjà affichée : sert à repérer une NOUVELLE modification. */
  derniereReferenceAffichee: number | null;
  /** Le bandeau a été masqué DÉFINITIVEMENT pour cette référence. */
  resumeResorbe: boolean;
}

export interface DecisionBandeau {
  afficher: boolean;
  libelle: string;
  classe: 'ok' | 'attente';
  /** Délai avant masquage définitif ; null = affichage CONTINU. */
  minuteurMs: number | null;
  /** État à mémoriser pour l'appel suivant. */
  etat: EtatBandeauApplication;
}

/**
 * Décide de l'affichage du bandeau « Appliqué sur N/N écrans ». PURE : le
 * contrôleur ne fait qu'appliquer la décision.
 *
 * Le bandeau apparaissait et disparaissait en boucle parce que chaque
 * rafraîchissement le réaffichait, le minuteur de 6 s le masquant aussitôt
 * après. D'où la mémoire `resumeResorbe` : une fois résorbé, le bandeau reste
 * masqué jusqu'à la modification SUIVANTE.
 *
 * Un écran en retard maintient l'affichage sans minuteur : l'information doit
 * rester sous les yeux tant que la situation dure.
 */
export function decisionBandeauApplication(
  ecrans: (Pick<EcranInfo, 'derniere_vue' | 'donnees_maj'> & { gare: string })[],
  referenceMajMs: number | null,
  maintenantMs: number,
  etat: EtatBandeauApplication,
  nomGare: (gare: string) => string = (g) => g,
  delaiResorptionMs = 6000,
): DecisionBandeau {
  const masque = (etatSuivant: EtatBandeauApplication): DecisionBandeau => ({
    afficher: false,
    libelle: '',
    classe: 'ok',
    minuteurMs: null,
    etat: etatSuivant,
  });

  if (referenceMajMs === null) return masque(etat); // rien n'a encore été modifié

  // Une nouvelle modification relance le cycle d'affichage.
  const etatCourant: EtatBandeauApplication =
    referenceMajMs === etat.derniereReferenceAffichee
      ? etat
      : { derniereReferenceAffichee: referenceMajMs, resumeResorbe: false };

  // Déjà résorbé : on ne réaffiche RIEN, sinon la boucle repart.
  if (etatCourant.resumeResorbe) return masque(etatCourant);

  const resume = resumeApplication(ecrans, referenceMajMs, maintenantMs, nomGare);
  const enAttente = resume.enAttente.length > 0;
  return {
    afficher: true,
    libelle: resume.libelle,
    classe: enAttente ? 'attente' : 'ok',
    // Un écran en retard : affichage continu, aucun minuteur.
    minuteurMs: enAttente ? null : delaiResorptionMs,
    etat: etatCourant,
  };
}

/** Synthèse pour le bandeau de publication : « Appliqué sur N/N écrans ». */
export function resumeApplication(
  ecrans: (Pick<EcranInfo, 'derniere_vue' | 'donnees_maj'> & { gare: string })[],
  publicationMs: number | null,
  maintenantMs: number,
  nomGare: (gare: string) => string = (g) => g,
): { total: number; aJour: number; enAttente: string[]; libelle: string } {
  const etats = ecrans.map((e) => ({
    gare: e.gare,
    etat: etatFraicheurEcran(e, publicationMs, maintenantMs),
  }));
  const aJour = etats.filter((e) => e.etat.statut === 'a-jour').length;
  // Un écran silencieux depuis plus de 2 min : on précise DEPUIS QUAND. Sans
  // cela, « en attente sur : Saint-Gervais » ne dit pas si la synchro est en
  // cours ou si le poste est mort.
  const enAttente = ecrans
    .map((e) => ({ e, etat: etatFraicheurEcran(e, publicationMs, maintenantMs) }))
    .filter((x) => x.etat.statut !== 'a-jour')
    .map((x) => {
      const nom = nomGare(x.e.gare);
      if (x.etat.statut !== 'hors-ligne') return nom;
      const vu = x.e.derniere_vue ? new Date(x.e.derniere_vue).getTime() : NaN;
      if (!Number.isFinite(vu)) return `${nom} (jamais vu)`;
      const silence = maintenantMs - vu;
      if (silence < SILENCE_A_PRECISER_MS) return nom;
      return `${nom} (hors ligne depuis ${Math.round(silence / 60_000)} min)`;
    });
  const total = etats.length;
  if (total === 0) return { total, aJour, enAttente, libelle: 'aucun écran connecté' };
  const libelle =
    enAttente.length === 0
      ? `Appliqué sur ${aJour}/${total} écrans`
      : `Appliqué sur ${aJour}/${total} écrans — en attente sur : ${[...new Set(enAttente)].join(', ')}`;
  return { total, aJour, enAttente, libelle };
}

// ============================================================================
// Trains facultatifs : action groupée et rotations appariées (docs/01 §5.1)
// ============================================================================

/** « 2026-08-25 » → « mardi 25 août » (midi UTC : insensible au fuseau). */
export function dateEnToutesLettres(dateISO: string): string {
  // L'ANNÉE en fait partie : la barre du jour et les confirmations doivent
  // désigner une date sans ambiguïté possible (un exploitant prépare la
  // saison suivante en consultant la précédente).
  return new Date(`${dateISO}T12:00:00Z`).toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

// ============================================================================
// Ordre d'affichage des rotations (onglet Circulations)
// ============================================================================

/**
 * Heure de départ d'un train à son ORIGINE, en secondes depuis minuit, ou
 * `null` si elle est indéterminable — passages absents (journée non ouverte),
 * ou premier passage sans heure.
 *
 * On lit le premier passage et lui seul : c'est le départ de la course, celui
 * qui situe la rotation dans la journée. Les heures sont THÉORIQUES, comme
 * partout dans ce tableau — un retard ne déplace pas une ligne, il s'affiche
 * dans sa colonne.
 *
 * Le paramètre est typé `PassageGrille`, c'est-à-dire CE QUE L'APPELANT PASSE
 * (`montee.passages`). La forme anonyme `{ a?, d? }` qu'il portait d'abord
 * était plus étroite que la réalité : elle refusait un passage complet, donc
 * les cas d'essai réalistes — or c'est justement une course entière qui a
 * attrapé la mutation « lire le dernier passage plutôt que le premier ».
 */
export function departOrigine(
  passages: readonly PassageGrille[] | null | undefined,
): number | null {
  const premier = passages?.[0];
  const heure = premier?.d ?? premier?.a;
  if (heure === undefined) return null;
  const secondes = heureVersSecondes(heure);
  return Number.isFinite(secondes) ? secondes : null;
}

/**
 * Une rotation de GRILLE : sa montée, sa descente appariée — et l'une des
 * deux peut manquer. Une DESCENTE SANS MONTÉE (TRAIN 20 d'hiver, au départ de
 * Col de Voza) est une rotation à elle seule, rangée au numéro de la montée
 * qu'elle n'a pas (19) et à l'heure de son propre départ : sans cela, le
 * tableau ne la montrait pas du tout, puisqu'il partait des montées.
 */
export interface RotationGrille {
  /** Numéro de la MONTÉE (impair) — celui de la rotation, même si elle manque. */
  numero: number;
  montee?: TrainGrille;
  descente?: TrainGrille;
}

export function rotationsDeGrille(grille: Pick<Grille, 'montees' | 'descentes'>): RotationGrille[] {
  const rotations: RotationGrille[] = grille.montees.map((montee) => ({
    numero: montee.numero,
    montee,
    descente: grille.descentes.find((d) => d.numero === montee.numero + 1),
  }));
  for (const descente of grille.descentes) {
    if (!grille.montees.some((m) => m.numero === descente.numero - 1)) {
      rotations.push({ numero: descente.numero - 1, descente });
    }
  }
  return rotations;
}

/** Une rotation à ranger : son numéro de MONTÉE, et l'heure de ce départ. */
export interface RotationAOrdonner {
  /** Numéro de la MONTÉE — c'est le rang de la rotation entière. */
  numero: number;
  /** Départ de la montée à son origine ; `null` = indéterminable. */
  depart_s: number | null;
}

/**
 * Numéros de montée, dans l'ordre où l'onglet Circulations doit les rendre.
 *
 * DÉFAUT CORRIGÉ LE 11/09/2026, relevé à la recette : le tableau était
 * construit en DEUX blocs concaténés — toute la grille, puis les trains hors
 * grille. Un renfort de 17 h se rangeait donc après le dernier train du soir,
 * et un train spécial de 10 h 30 aussi. Ce n'est pas le train spécial qui l'a
 * introduit : les renforts étaient affichés ainsi depuis toujours.
 *
 * Trois propriétés, et chacune a sa raison :
 *
 *  - le rang appartient à la ROTATION, pas à la ligne. Une descente ne se
 *    trie jamais pour elle-même : elle suit sa montée, sans quoi l'appariement
 *    — qui est la lecture même de ce tableau — se défait au premier renfort ;
 *  - à heure égale, le NUMÉRO départage. Les trains de grille sont déjà
 *    chronologiques et numérotés dans cet ordre : leur ordre relatif actuel
 *    est ainsi reproduit exactement, sans dépendre de la stabilité du tri ;
 *  - heure indéterminable → EN FIN de liste. Un tableau qui ne s'affiche pas
 *    est pire qu'un train mal placé.
 */
export function ordreRotations(rotations: readonly RotationAOrdonner[]): number[] {
  return [...rotations]
    .sort((a, b) => {
      const ha = a.depart_s ?? Number.POSITIVE_INFINITY;
      const hb = b.depart_s ?? Number.POSITIVE_INFINITY;
      return ha === hb ? a.numero - b.numero : ha - hb;
    })
    .map((r) => r.numero);
}

// ============================================================================
// LIBELLÉ LIBRE d'une course hors grille (docs/01 §2.10)
// ============================================================================

/**
 * Police du badge de l'écran de gare, à une taille de RÉFÉRENCE de 100 px.
 *
 * Elle doit rester identique à `.badge-train` dans src/styles/ecran.css —
 * `libelle-course.test.ts` compare les deux. Mesurer avec une autre police
 * n'est pas « approximatif », c'est FAUX dans le sens qui laisse passer :
 * relevé le 12/09/2026, Arial rend « WWWWII » plus ÉTROIT que Lato (4,778 em
 * contre 4,924), si bien qu'un repli accepterait un libellé que Lato déborde.
 */
export const POLICE_BADGE = '900 100px Lato, "Segoe UI", Arial, sans-serif';

/** Famille et graisse exigées, pour le contrôle de chargement. */
export const POLICE_BADGE_CHARGEMENT = '900 1em Lato';

/**
 * Largeur maximale d'un libellé, en em de la police du badge.
 *
 * MESURÉE le 12/09/2026 sur la ligne la plus chargée qui existe (« Nid
 * d'Aigle » + pastille « Privé / Private » + picto express), à 1280×720 et
 * 1920×1080. Le plafond CSS de `.badge-txt` est à 5 em ; cette borne-ci est
 * juste en dessous, pour que l'ellipse ne se déclenche JAMAIS sur un libellé
 * que la saisie a accepté.
 *
 * La marge de 0,1 em est ~20 fois l'écart mesuré entre le canevas et le rendu
 * (≤ 0,05 %), et ~2 px à 1280×720 — de quoi absorber l'arrondi sous-pixel.
 *
 * POURQUOI PAS UN NOMBRE DE CARACTÈRES. La largeur dépend des glyphes, pas du
 * compte : six capitales larges débordent là où neuf chiffres tiennent. Une
 * borne en caractères accepterait « MARIAGE » et rognerait le picto en gare.
 */
export const LARGEUR_BADGE_MAX_EM = 4.9;

/**
 * Largeur d'un texte dans la police du badge, en em.
 *
 * La mesure est INJECTÉE, comme l'heure l'est dans `src/core/` : cette
 * fonction reste pure et testable, et le seul appelant qui sait mesurer (le
 * navigateur, par un canevas) le fait chez lui.
 */
export function largeurLibelleEm(libelle: string, mesure: (texte: string) => number): number {
  return mesure(libelle.trim());
}

/** Ce que la saisie répond, et pourquoi. */
export interface ControleLibelle {
  /** Libellé retenu (rogné de ses espaces de bord), ou `null` s'il est vide. */
  valeur: string | null;
  /** Refus en une phrase, ou `null` si le libellé est acceptable. */
  refus: string | null;
  /**
   * Formes raccourcies qui TIENNENT, à SUGGÉRER — jamais appliquées d'office.
   * Vide partout sauf sur le refus de LARGEUR : un libellé déjà porté par un
   * autre train ne se répare pas en le raccourcissant, et sans la police
   * aucune mesure n'est possible.
   */
  propositions: string[];
}

/**
 * Forme COMPARABLE d'un libellé : sans espaces de bord, sans casse, espaces
 * internes réduits. « t17 », « T17 » et « T17 » (avec une espace finale) sont
 * le même nom — deux trains ainsi nommés seraient indiscernables en gare.
 */
export function formeComparable(libelle: string): string {
  return libelle.trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr');
}

/**
 * Le libellé est-il utilisable ? PURE : c'est la seule façon de verrouiller
 * que ce que la saisie accepte s'affiche ENTIER (le test compare cette borne
 * au plafond CSS, qui est le filet).
 *
 * `dejaPris` porte les libellés COURTS de tous les trains de la journée —
 * grille comprise, et y compris ce qui ne circule pas encore (facultatifs non
 * activés, courses à vide). Comparer à la seule liste de ce qui circule
 * laisserait entrer un libellé qui entrerait en collision le jour où
 * l'exploitant active le facultatif.
 */
export function controleLibelle(e: {
  saisi: string;
  /** Largeur en em, ou `null` quand la mesure est impossible (police absente). */
  largeurEm: number | null;
  dejaPris: readonly string[];
  /**
   * Oracle de mesure, le MÊME que celui qui a produit `largeurEm` : il sert à
   * proposer des formes raccourcies dont on a VÉRIFIÉ qu'elles tiennent.
   * Absent, le refus reste ce qu'il était et rien n'est proposé.
   */
  mesure?: (texte: string) => number | null;
}): ControleLibelle {
  const valeur = e.saisi.trim();
  // FACULTATIF (décision de l'exploitant du 12/09/2026) : sans libellé, le
  // badge affiche « SPÉ n » / « SUP n », ce qui est parfaitement valide.
  if (valeur === '') return { valeur: null, refus: null, propositions: [] };

  if (e.largeurEm === null) {
    return { valeur: null, refus: REFUS_POLICE, propositions: [] };
  }
  if (e.largeurEm > LARGEUR_BADGE_MAX_EM) {
    // SEUL refus qui propose : c'est le seul qu'un raccourcissement répare.
    return {
      valeur: null,
      refus: REFUS_TROP_LARGE,
      propositions: e.mesure ? propositionsLibelle(valeur, e.mesure) : [],
    };
  }
  const forme = formeComparable(valeur);
  if (e.dejaPris.some((pris) => formeComparable(pris) === forme)) {
    return {
      valeur: null,
      refus: `« ${valeur} » est déjà porté par un train de cette journée.`,
      propositions: [],
    };
  }
  return { valeur, refus: null, propositions: [] };
}

/**
 * Refus de largeur. Il dit ce qu'il refuse ET donne un exemple de ce qui
 * tient : un compteur de caractères mentirait, puisque la largeur dépend des
 * glyphes (« SCOLAIRE » tient, « WWWWWWWW » non, à nombre égal).
 */
export const REFUS_TROP_LARGE =
  'Trop large pour le badge de l’écran de gare — « SCOLAIRE » tient, « MARIAGE MARTIN » non.';

/**
 * La police du badge n'est pas chargée : la mesure serait fausse, et fausse
 * DANS LE SENS QUI LAISSE PASSER (un repli plus étroit accepte un libellé que
 * Lato déborde). On refuse donc le LIBELLÉ — jamais la création du train.
 *
 * Le libellé est facultatif ; bloquer une course d'exploitation pour une
 * police qui n'a pas chargé ferait payer un souci d'affichage à un matin de
 * perturbation. L'agent crée son train, qui s'appellera « SPÉ n », et le
 * nomme plus tard s'il y tient.
 */
export const REFUS_POLICE =
  'Mesure impossible : la police du badge n’est pas chargée. Le train s’appellera ' +
  '« SPÉ n » ; vous pourrez le renommer une fois la page rechargée.';

/**
 * Formes raccourcies du libellé saisi qui TIENNENT réellement dans le badge,
 * de la plus informative à la moins informative.
 *
 * CE N'EST PAS UN RACCOURCISSEMENT AUTOMATIQUE. Le libellé reste rendu
 * VERBATIM : l'agent accepte une de ces formes d'un clic, ou écrit la sienne.
 * Abréger sans qu'il l'ait vu lui ferait découvrir en gare un nom qu'il n'a
 * pas choisi — la troncature silencieuse du bandeau, réparée le 12/09/2026,
 * en version délibérée.
 *
 * CHAQUE candidat est MESURÉ par l'oracle et n'est rendu que s'il tient : une
 * proposition à son tour refusée serait pire que pas de proposition (un test
 * en fait un invariant). Estimer à la longueur en caractères mentirait, la
 * largeur dépendant des glyphes.
 *
 * LES TROIS STRATÉGIES, dans l'ordre de ce qu'elles conservent :
 *
 *   1. le premier mot ENTIER + l'initiale des suivants — « MARIAGE M. » :
 *      elle garde un mot complet ET une trace de chacun des autres ;
 *   2. les initiales de tous les mots, à partir de trois — « CMD » : elle ne
 *      garde plus un mot entier, mais encore une trace de chaque mot, ce qui
 *      distingue deux groupes là où le premier mot seul les confondrait
 *      (« CE MARTIN » et « CE DUPONT » sont tous deux « CE ») ;
 *   3. le premier mot seul — « MARIAGE ».
 *
 * CE QU'ELLE NE FAIT JAMAIS : couper en plein mot, avec ou sans points de
 * suspension. « MARIAGE MAR… » sur un écran de gare n'apprend rien et se lit
 * comme un défaut d'affichage. Un mot unique trop long n'a donc aucun
 * raccourci honnête, et la liste est alors VIDE — un résultat légitime, que
 * l'affichage traduit par le seul refus.
 *
 * PURE, comme `indexProchainDepart` ou `ongletAOuvrir` : l'oracle entre par
 * la porte, aucun DOM, aucun canevas — donc testable sans navigateur.
 */
export function propositionsLibelle(
  saisi: string,
  largeurEm: (texte: string) => number | null,
): string[] {
  // Les « mots » sans aucune lettre ni chiffre (un tiret isolé, une puce) ne
  // sont pas des mots : « MARIAGE - MARTIN » se raccourcit comme
  // « MARIAGE MARTIN », et non en « MARIAGE -. M. ».
  const estAlphanum = /[\p{L}\p{N}]/u;
  const mots = saisi
    .trim()
    .split(/\s+/)
    .filter((mot) => estAlphanum.test(mot));
  // Un seul mot : rien à retirer qui ne soit une coupe en plein mot.
  if (mots.length < 2) return [];

  // L'initiale est le premier caractère ALPHANUMÉRIQUE : « (privé) » donne
  // « p. », pas « (. ».
  const initiale = (mot: string): string => estAlphanum.exec(mot)?.[0] ?? '';
  const premier = mots[0] ?? '';
  const candidats = [
    `${premier} ${mots
      .slice(1)
      .map((mot) => `${initiale(mot)}.`)
      .join(' ')}`,
    ...(mots.length >= 3 ? [mots.map(initiale).join('')] : []),
    premier,
  ];

  const retenus: string[] = [];
  for (const candidat of candidats) {
    const forme = formeComparable(candidat);
    // Ni le libellé saisi lui-même (il ne tient pas, c'est le point de
    // départ), ni deux fois la même forme.
    if (forme === '' || forme === formeComparable(saisi)) continue;
    if (retenus.some((deja) => formeComparable(deja) === forme)) continue;
    // MESURÉ, jamais estimé — et `null` (police absente) n'est pas « tient ».
    const largeur = largeurEm(candidat);
    if (largeur === null || largeur > LARGEUR_BADGE_MAX_EM) continue;
    retenus.push(candidat);
  }
  return retenus;
}

// ============================================================================
// Train SPÉCIAL — création (docs/01 §2.9)
// ============================================================================

/**
 * Formes proposées selon la nature. Un RENFORT ne connaît que l'aller-retour :
 * il existe pour doubler une rotation de la grille, et l'exploitant n'a jamais
 * demandé autre chose. Les trois formes sont la décision du 10/09/2026 sur le
 * train SPÉCIAL — un groupe qu'on monte et qui redescend par ses propres
 * moyens, un train affrété qui attend en haut plusieurs heures.
 */
export function formesPossibles(nature: NatureCirculation): FormeCourse[] {
  return nature === 'special' ? ['rotation', 'aller-simple', 'stationnement'] : ['rotation'];
}

export interface ChampsFormulaireCourse {
  /** Le choix de forme n'a de sens que quand il y en a plusieurs. */
  forme: boolean;
  /** Battement : seulement quand l'heure de la descente est ESTIMÉE. */
  battement: boolean;
  /** Heure de départ de la descente : seulement pour un stationnement long. */
  departDescente: boolean;
  /** Desserte de la descente : pas de descente, pas de desserte. */
  garesDescente: boolean;
  /** Commanditaire : le spécial, et lui seul. */
  commanditaire: boolean;
  /**
   * ACCÈS (public / privé / mixte) : le spécial, et lui seul. Un RENFORT est
   * créé pour absorber une affluence, c'est-à-dire pour VENDRE — lui proposer
   * « privé » serait proposer un train qu'on n'aurait pas de raison de créer.
   * Un train de GRILLE, lui, se privatise depuis l'onglet Circulations et non
   * depuis ce formulaire, qui ne crée rien de tel.
   */
  acces: boolean;
  /**
   * Express et vélos : RÉGLAGES GARDÉS pour le spécial (décision du
   * 10/09/2026). Un renfort ne les a jamais eus — il double une rotation de
   * la grille et suit sa desserte.
   */
  express: boolean;
  velos: boolean;
}

/**
 * Quels champs le formulaire montre. PURE, parce que c'est la seule façon de
 * verrouiller qu'un aller simple ne demande pas de battement et qu'un renfort
 * ne demande pas de commanditaire — deux champs qui, laissés visibles,
 * seraient remplis et ignorés.
 */
export function champsFormulaireCourse(
  nature: NatureCirculation,
  forme: FormeCourse,
): ChampsFormulaireCourse {
  const avecDescente = forme !== 'aller-simple';
  return {
    forme: formesPossibles(nature).length > 1,
    battement: avecDescente && forme !== 'stationnement',
    departDescente: avecDescente && forme === 'stationnement',
    garesDescente: avecDescente,
    commanditaire: nature === 'special',
    acces: nature === 'special',
    express: nature === 'special',
    velos: nature === 'special',
  };
}

/**
 * Gares PRÉ-COCHÉES d'une desserte, selon que la course est express ou non.
 *
 * Décision de l'exploitant du 12/09/2026 : les cases SUIVENT « express » —
 * cochée, Col de Voza et Bellevue se décochent ; décochée, elles se recochent.
 * C'est la définition même d'un express sur cette ligne (docs/01 : « passages
 * absents à col-de-voza et bellevue »), et la ressaisir à la main à chaque
 * création était une corvée qui finissait par être oubliée.
 *
 * Mais c'est une AIDE À LA SAISIE, pas une barrière : l'appelant rend des
 * cases modifiables, et l'agent peut recocher Bellevue sur un express.
 *
 * Les gares OBLIGATOIRES l'emportent : si le terminus choisi EST Bellevue, la
 * course doit y aller, express ou non — la décocher produirait une desserte
 * qui n'atteint pas son propre terminus.
 */
/**
 * Ce que `definir_acces` doit écrire dans `commanditaire`, ou le refus.
 *
 * `ok: false` n'est pas une précaution de style : c'est la seule réponse juste
 * quand la colonne n'a pas été LUE.
 */
export type CommanditairePourAcces =
  { ok: true; valeur: string | null } | { ok: false; refus: string };

/**
 * DÉFAUT CORRIGÉ (relecture du 12/09/2026) : `c.commanditaire ?? null` était
 * une OMISSION DÉGUISÉE EN VALEUR.
 *
 * `commanditaire` est retiré à `anon` par droit de colonne, et n'est lu que
 * lorsque la journée est demandée avec `avecCommanditaire`. Quand elle ne
 * l'est pas, la clé est ABSENTE — `undefined`, pas `null` — et le `??` la
 * transformait en un effacement franc de la colonne en base.
 *
 * Personne ne l'aurait vu : l'agent voit l'accès changer, l'écran n'affiche
 * jamais cette colonne, et le journal d'exploitation consignerait
 * l'effacement sans que quiconque le lise. Le défaut n'apparaîtrait que le
 * jour où l'on chercherait qui a affrété la course — c'est-à-dire trop tard,
 * et sur la seule question à laquelle cette colonne sert à répondre.
 *
 * `null` reste une valeur ÉCRIVABLE, et c'est délibéré : un train qui cesse
 * d'être affrété doit pouvoir perdre son commanditaire. Refuser d'écrire
 * `null` aurait échangé une perte silencieuse contre une valeur ineffaçable,
 * et une trace FAUSSE est pire qu'une trace absente. Ce qu'on supprime, c'est
 * l'OMISSION — pas l'effacement voulu.
 */
export function commanditairePourAcces(c: {
  commanditaire?: string | null;
}): CommanditairePourAcces {
  if (c.commanditaire === undefined) {
    return {
      ok: false,
      refus:
        'Commanditaire non chargé pour cette course : rechargez la page avant de changer son accès (l’enregistrer maintenant l’effacerait).',
    };
  }
  return { ok: true, valeur: c.commanditaire };
}

/**
 * Durée d'affichage de l'écran horaires SAISIE, ou `null` si elle est à
 * refuser. PURE, donc éprouvable — c'est le seul moyen de vérifier qu'elle
 * emploie les MÊMES bornes que la lecture, et non deux constantes recopiées.
 *
 * `null` est la valeur utile : `Number(value) || 20` laissait passer
 * n'importe quoi, et `paramsValides()` le corrigeait ensuite en silence à la
 * lecture. L'agent voyait sa valeur acceptée, l'écran en affichait une autre,
 * et personne n'apprenait que les deux différaient.
 *
 * Les bornes viennent de `src/core/params.ts`, qui borne aussi la lecture.
 */
export function dureeHoraireSaisie(brut: string): number | null {
  // Pas de garde explicite sur la chaîne vide : `Number('')` et
  // `Number('   ')` valent 0, que la borne basse rejette déjà. Elle y était,
  // et la campagne de mutation du 13/09 l'a montrée REDONDANTE — aucun test
  // ne pouvait distinguer sa présence de son absence.
  //
  // ⚠ Elle redeviendrait nécessaire si `DUREE_HORAIRES_MIN_S` descendait à 0 :
  // la chaîne vide serait alors une durée valide. Le test
  // « la chaîne vide n'est refusée QUE parce que zéro est hors bornes » monte
  // la garde sur cette hypothèse.
  const n = Number(brut.trim());
  if (!Number.isFinite(n) || !Number.isInteger(n)) return null;
  if (n < DUREE_HORAIRES_MIN_S || n > DUREE_HORAIRES_MAX_S) return null;
  return n;
}

export function garesPrecochees(e: {
  ordre: readonly GareId[];
  obligatoires: readonly GareId[];
  express: boolean;
}): GareId[] {
  const sautees: GareId[] = ['col-de-voza', 'bellevue'];
  return e.ordre.filter((g) => e.obligatoires.includes(g) || !e.express || !sautees.includes(g));
}

/**
 * Terminus hors de ce que la journée dessert : AVERTISSEMENT, jamais refus.
 *
 * Décision de l'exploitant du 10/09/2026 : un train spécial n'a pas de limite
 * de terminus, l'agent choisit. Mais se taire serait pire que refuser — il
 * doit savoir ce que l'écran annoncera. On dit donc les deux cas où le train
 * ne sera pas affiché comme il l'imagine, et on laisse passer.
 */
export function avertissementTerminusCourse(e: {
  terminus: GareId;
  gareDebut: GareId;
  gareFin: GareId;
  /** Gare de la bascule « Terminus [gare] à partir du TRAIN N » du jour, null si levée. */
  gareBascule: GareId | null;
  /** Noms officiels, qui viennent de la grille — jamais écrits en dur ici. */
  nomGare: (g: GareId) => string;
  /** Gares de la grille du jour (`garesDesGrilles`). */
  gares?: readonly GareId[];
}): string | null {
  const rang = (g: GareId): number => ORDRE_GARES.indexOf(g);
  if (rang(e.terminus) > rang(e.gareFin) || rang(e.terminus) < rang(e.gareDebut)) {
    return (
      `Terminus hors de la section exploitée aujourd'hui (${e.nomGare(e.gareDebut)} → ` +
      `${e.nomGare(e.gareFin)}). Les gares situées au-delà affichent « Ligne fermée » : ` +
      `ce train n'y sera pas annoncé.`
    );
  }
  if (e.gareBascule !== null && rang(e.terminus) > rang(e.gareBascule)) {
    const fermees = (e.gares ?? GARES_ORDINAIRES)
      .filter((g) => rang(g) > rang(e.gareBascule ?? g))
      .map(e.nomGare)
      .join(' et ');
    return (
      `La journée est limitée à ${e.nomGare(e.gareBascule)} : ce train sera signalé « à traiter » ` +
      `en supervision, et l'écran de ${fermees} reste en « tronçon fermé ».`
    );
  }
  return null;
}

// ============================================================================
// Onglet « Places » : quelle journée, et peut-on encore la déclarer
// (docs/01 §2.8)
// ============================================================================

/**
 * Ce que la liste des places montre pour la date affichée.
 *
 * AUJOURD'HUI, elle ne montre que ce sur quoi on peut encore agir : un train
 * parti n'a plus de places à vendre. Sur TOUTE AUTRE date, il n'existe pas
 * d'heure courante à laquelle se comparer — la caisse qui prépare le
 * lendemain doit voir la journée entière, sans quoi elle ne verrait rien à
 * partir du milieu de l'après-midi.
 */
export type PorteeAffluence = 'departs-restants' | 'tous-les-trains';

export interface EnTeteAffluence {
  portee: PorteeAffluence;
  /** « Aujourd'hui — départs restants », « mardi 15 septembre 2026 — tous les trains ». */
  titre: string;
  /** Vrai le jour même : la liste se périme toute seule, minute par minute. */
  aujourdhui: boolean;
}

/** Titre de la carte « Places » et portée de sa liste, pour la date affichée. */
export function enTeteAffluence(date: string, aujourdhui: string): EnTeteAffluence {
  const cEstAujourdhui = date === aujourdhui;
  const portee: PorteeAffluence = cEstAujourdhui ? 'departs-restants' : 'tous-les-trains';
  // « Aujourd'hui » plutôt que la date : c'est le mot que l'agent cherche
  // pour vérifier d'un coup d'œil qu'il n'est pas resté sur la veille.
  //
  // Majuscule initiale posée ICI, et pas par `text-transform: capitalize` :
  // la règle CSS en mettait une à chaque mot, ce qui donnait « Tous Les
  // Trains » dès que le titre a cessé d'être une date seule.
  const enLettres = dateEnToutesLettres(date);
  const jour = cEstAujourdhui
    ? "Aujourd'hui"
    : enLettres.charAt(0).toLocaleUpperCase('fr') + enLettres.slice(1);
  return {
    portee,
    titre: `${jour} — ${cEstAujourdhui ? 'départs restants' : 'tous les trains'}`,
    aujourdhui: cEstAujourdhui,
  };
}

/**
 * Bandeau affiché quand la caisse ne peut PAS déclarer : la journée n'est pas
 * ouverte. Le texte dit qui l'ouvre, parce que la caisse n'en a pas le droit
 * (RLS : « roles: jours ecriture » est réservée à la supervision).
 */
export const BANDEAU_JOURNEE_NON_OUVERTE =
  "Journée pas encore ouverte par l'exploitation — les places ne peuvent pas " +
  "encore être déclarées pour cette date. Demandez à la supervision d'ouvrir la journée.";

/** Même journée non ouverte, mais vue par quelqu'un qui PEUT l'ouvrir. */
export const BANDEAU_JOURNEE_A_OUVRIR =
  'Journée pas encore ouverte — ouvrez-la dans l’onglet Circulations pour ' +
  'pouvoir déclarer le remplissage.';

/** Le jour même, la caisse peut ouvrir la journée elle-même (27/12/2026). */
export const BANDEAU_JOURNEE_A_OUVRIR_CAISSE =
  'Journée pas encore ouverte. Ouvrez-la pour déclarer les places, un retard ou une suppression.';

/** Date passée : on consulte ce qui a été déclaré, on ne le réécrit pas. */
export const BANDEAU_JOURNEE_PASSEE = 'Journée passée — consultation seulement.';

export interface SaisieAffluence {
  /** Les trois boutons sont-ils actifs ? */
  saisie: boolean;
  /** Pourquoi pas, en une phrase — `null` quand la saisie est ouverte. */
  bandeau: string | null;
}

/**
 * La saisie du remplissage est-elle ouverte pour la date affichée ?
 *
 * Trois refus, dans cet ordre :
 *  1. une date PASSÉE ne se réécrit pas — pour personne, pas même la
 *     supervision : ce serait réécrire ce qui s'est passé ;
 *  2. une journée pas encore OUVERTE n'a pas de ligne dans `jours`, et
 *     `affluence` ne s'y raccroche pas ;
 *  3. HORS SAISON, il n'y a aucun train — l'appelant affiche alors son état
 *     vide, ce cas ne passe pas par ici.
 *
 * PURE, et c'est ce qui compte : le refus se calcule ici, l'interface ne fait
 * que le poser. Le vrai verrou reste RLS — la caisse ne peut de toute façon
 * pas écrire dans `jours`, et un bouton resté cliquable n'écrirait rien.
 */
export function saisieAffluence(e: {
  date: string;
  aujourdhui: string;
  enregistre: boolean;
  /** L'agent a-t-il `circulations` ou `journee.reinitialiser` ? */
  peutOuvrirLaJournee: boolean;
  /** Le guichet a-t-il `circulations.perturbation` ? Il ouvre alors le jour même. */
  guichetPeutOuvrir?: boolean;
}): SaisieAffluence {
  if (e.date < e.aujourdhui) return { saisie: false, bandeau: BANDEAU_JOURNEE_PASSEE };
  if (!e.enregistre) {
    if (!e.peutOuvrirLaJournee && e.guichetPeutOuvrir === true && e.date === e.aujourdhui) {
      return { saisie: false, bandeau: BANDEAU_JOURNEE_A_OUVRIR_CAISSE };
    }
    return {
      saisie: false,
      bandeau: e.peutOuvrirLaJournee ? BANDEAU_JOURNEE_A_OUVRIR : BANDEAU_JOURNEE_NON_OUVERTE,
    };
  }
  return { saisie: true, bandeau: null };
}

/**
 * Liste vide : le dire dans les termes de la date affichée. « Plus aucun
 * départ aujourd'hui » sur une journée à venir serait faux — il n'y a pas
 * d'heure de référence, et la journée entière est devant.
 */
export function messageAucunDepart(
  date: string,
  aujourdhui: string,
  nomGare: string | null,
): string {
  if (date === aujourdhui) {
    return nomGare === null
      ? 'Plus aucun départ aujourd’hui.'
      : `Plus aucun départ de ${nomGare} aujourd’hui.`;
  }
  return nomGare === null ? 'Aucun train ce jour.' : `Aucun train au départ de ${nomGare} ce jour.`;
}

/**
 * Combien de temps un train reste modifiable au guichet APRÈS son heure de
 * départ, retard compris. Un retard se constate justement quand l'heure est
 * passée et que le train n'est pas là : le retirer de la liste à l'heure
 * théorique retirerait le bouton au moment où il sert.
 */
export const DELAI_PERTURBATION_S = 60 * 60;

/** Le train est-il encore modifiable au guichet ? */
export function encoreModifiable(depart_s: number, retard_min: number, maintenant_s: number) {
  return depart_s + retard_min * 60 + DELAI_PERTURBATION_S >= maintenant_s;
}

/** Bornes d'un retard, communes au guichet et à la supervision (minutes). */
export const RETARD_MIN = 1;
export const RETARD_MAX = 180;

export function retardValide(minutes: number): boolean {
  return Number.isInteger(minutes) && minutes >= RETARD_MIN && minutes <= RETARD_MAX;
}

/** Boutons − et + de la supervision : une minute à la fois, dans les bornes. */
export function retardAjuste(minutes: number, pas: 1 | -1): number {
  return Math.min(RETARD_MAX, Math.max(RETARD_MIN, minutes + pas));
}

const REFUS_RETARD = `Indiquez un retard entre ${RETARD_MIN} et ${RETARD_MAX} minutes.`;

/** Refus d'un retard tapé au clavier, ou `null` s'il est bon. */
export function refusRetard(minutes: number): string | null {
  return retardValide(minutes) ? null : REFUS_RETARD;
}

/**
 * Contrôle de la fenêtre du guichet AVANT l'appel. La base refait les mêmes
 * refus ; ici on les dit sans aller-retour. `null` = tout est bon.
 */
export function refusPerturbation(p: Perturbation): string | null {
  return p.statut === 'retard' ? refusRetard(p.retard_min) : null;
}

export interface ActionGroupeeFacultatifs {
  /** true = le clic ACTIVE, false = il désactive. */
  activer: boolean;
  /** false = aucun train facultatif ce jour : bouton grisé. */
  disponible: boolean;
  /** Trains que le clic changera réellement. */
  numeros: number[];
  /** Parmi eux, ceux qui resteront invisibles car marqués « sans voyageurs ». */
  aVide: number[];
  libelle: string;
  confirmation: string;
}

/**
 * Bouton d'action groupée sur les facultatifs de la journée affichée.
 * Le nombre annoncé est celui des trains que le clic changera VRAIMENT —
 * jamais un total flatteur incluant des trains déjà dans l'état visé.
 * Le drapeau « sans voyageurs » n'est jamais touché par cette action.
 */
export function actionGroupeeFacultatifs(
  circulations: Pick<
    Circulation,
    'numero' | 'facultatif' | 'facultatif_actif' | 'sans_voyageurs'
  >[],
  dateISO: string,
): ActionGroupeeFacultatifs {
  const facultatifs = circulations.filter((c) => c.facultatif);
  if (facultatifs.length === 0) {
    return {
      activer: true,
      disponible: false,
      numeros: [],
      aVide: [],
      libelle: 'Aucun train facultatif ce jour',
      confirmation: '',
    };
  }
  const inactifs = facultatifs.filter((c) => !c.facultatif_actif);
  // Tous activés → le bouton désactive ; sinon il active ce qui reste.
  const activer = inactifs.length > 0;
  const cibles = activer ? inactifs : facultatifs;
  const numeros = cibles.map((c) => c.numero).sort((a, b) => a - b);
  const n = numeros.length;
  const verbe = activer ? 'Activer' : 'Désactiver';
  const groupe = n === 1 ? 'le train facultatif' : `les ${n} trains facultatifs`;
  // Un facultatif marqué « sans voyageurs » reste invisible même activé :
  // l'annoncer, plutôt que promettre une apparition qui n'aura pas lieu.
  const aVide = cibles.filter((c) => c.sans_voyageurs).map((c) => c.numero);
  const reserve =
    !activer || aVide.length === 0
      ? ''
      : `\nTRAIN ${aVide.join(', TRAIN ')} : sans voyageurs, donc ${
          aVide.length === 1 ? 'il restera invisible' : 'ils resteront invisibles'
        } sur les écrans.`;
  return {
    activer,
    disponible: true,
    numeros,
    aVide,
    libelle: `${verbe} ${groupe}`,
    confirmation:
      `${verbe} ${groupe} du ${dateEnToutesLettres(dateISO)} ?\n` +
      // DÉFAUT CORRIGÉ (13/09/2026) : la confirmation promettait « Ils
      // apparaîtront IMMÉDIATEMENT sur les écrans », alors que l'appelant met
      // la bascule au BROUILLON depuis le 29/08/2026 — rien n'atteint la base
      // avant « Publier » (docs/01 §5.6). La phrase mentait à l'agent au
      // moment précis où il décide, et deux tests la verrouillaient.
      //
      // La barre de publication avait déjà été corrigée de la même phrase ;
      // celle-ci avait été oubliée. C'est la même classe de défaut, au même
      // endroit du raisonnement : une interface qui décrit un logiciel
      // antérieur à elle-même.
      (activer
        ? 'Ils apparaîtront sur les écrans APRÈS publication.'
        : 'Ils disparaîtront des écrans APRÈS publication.') +
      reserve,
  };
}

export interface PropositionAppariement {
  /** Train apparié à basculer avec celui sur lequel l'agent vient d'agir. */
  numero: number;
  /** État visé pour ce train apparié (le même que celui qui vient d'être posé). */
  actif: boolean;
  question: string;
}

/**
 * Activer ou désactiver un facultatif propose la même opération sur son train
 * apparié (montée n ↔ descente n+1) — même principe que la suppression d'une
 * montée. Aucune proposition si l'apparié est déjà dans l'état visé, s'il
 * n'est pas facultatif, ou s'il est SANS VOYAGEURS : la rotation est alors
 * assurée, simplement à vide.
 */
export function propositionAppariementFacultatif(
  circulations: Pick<
    Circulation,
    'numero' | 'sens' | 'facultatif' | 'facultatif_actif' | 'sans_voyageurs'
  >[],
  numero: number,
  actif: boolean,
): PropositionAppariement | null {
  const train = circulations.find((c) => c.numero === numero);
  if (!train || !train.facultatif) return null;
  const estMontee = train.sens === 'montee';
  const numeroApparie = estMontee ? numero + 1 : numero - 1;
  const apparie = circulations.find((c) => c.numero === numeroApparie);
  if (!apparie || !apparie.facultatif) return null;
  if (apparie.sans_voyageurs) return null; // rotation assurée à vide
  if (apparie.facultatif_actif === actif) return null; // déjà dans l'état visé

  const quoi = estMontee ? 'la descente appariée' : 'la montée appariée';
  // Si le train sur lequel on agit roule lui-même à vide, l'enjeu est la rame,
  // pas les voyageurs : le dire autrement plutôt qu'affirmer un faux.
  const aVide = train.sans_voyageurs === true;
  const motif = actif
    ? estMontee
      ? aVide
        ? `Sans elle, la rame du TRAIN ${numero} resterait en haut de la ligne.`
        : `Sans elle, le TRAIN ${numero} monterait des voyageurs sans train pour les redescendre.`
      : `Sans elle, aucune rame ne serait montée pour assurer le TRAIN ${numero}.`
    : estMontee
      ? `Maintenue seule, elle redescendrait une rame qui n'est pas montée.`
      : aVide
        ? `Maintenue seule, la montée laisserait sa rame en haut de la ligne.`
        : `Maintenue seule, la montée porterait des voyageurs sans train pour les redescendre.`;
  return {
    numero: numeroApparie,
    actif,
    question:
      `${actif ? 'Activer' : 'Désactiver'} aussi ${quoi} (TRAIN ${numeroApparie}) ?\n` +
      `${motif}\nCliquez Annuler pour ne changer que le TRAIN ${numero}.`,
  };
}

// ============================================================================
// Identité de l'agent connecté (en-tête de la supervision)
// ============================================================================

/**
 * Ce qu'affiche l'en-tête : le nom du profil, à défaut l'e-mail, à défaut une
 * mention neutre. Jamais de repli déduit de l'onglet courant — c'est ce qui
 * faisait afficher « agent connecté » dès qu'un onglet était rouvert.
 */
export function libelleUtilisateur(profil: Pick<Profil, 'nom' | 'email'> | null): string {
  const nom = profil?.nom?.trim();
  if (nom) return nom;
  const email = profil?.email?.trim();
  if (email) return email;
  return 'Agent connecté';
}

/**
 * Initiales de la pastille : les premières lettres des deux premiers mots du
 * nom (« Thomas Musset » → « TM »), sinon les deux premières lettres du seul
 * mot, sinon celles de l'e-mail, sinon « AG ». Majuscules, accents conservés
 * (« Élodie Perrin » → « ÉP »).
 */
export function initiales(profil: Pick<Profil, 'nom' | 'email'> | null): string {
  const majuscules = (texte: string): string => texte.toLocaleUpperCase('fr');
  const mots = (profil?.nom ?? '').trim().split(/\s+/).filter(Boolean);
  if (mots.length >= 2) {
    return majuscules((mots[0]?.charAt(0) ?? '') + (mots[1]?.charAt(0) ?? ''));
  }
  if (mots.length === 1) return majuscules((mots[0] ?? '').slice(0, 2));
  const email = (profil?.email ?? '').trim();
  if (email) return majuscules(email.slice(0, 2));
  return 'AG';
}

// ============================================================================
// Récapitulatif du cycle des médias (onglet Médias)
// ============================================================================

/**
 * Phrase récapitulative du cycle, recalculée en direct sous le choix de mode.
 * PURE : elle décrit exactement ce que fera l'écran, durées comprises.
 */
export function recapCycle(
  liste: Pick<Media, 'duree_s'>[],
  mode: ModeMedias,
  dureeHorairesS: number,
): string {
  if (liste.length === 0) {
    return `Cycle actuel : horaires en continu — aucun média actif.`;
  }
  const etapes: string[] = [`horaires ${dureeHorairesS} s`];
  if (mode === 'serie') {
    liste.forEach((m, i) => etapes.push(`média ${i + 1} (${m.duree_s} s)`));
    etapes.push('horaires');
  } else {
    // Alterné : un retour aux horaires entre chaque média.
    liste.forEach((m, i) => {
      etapes.push(`média ${i + 1} (${m.duree_s} s)`);
      if (i < liste.length - 1) etapes.push(`horaires ${dureeHorairesS} s`);
    });
    etapes.push('horaires');
  }
  const total = dureeCycleS(liste as Media[], mode, dureeHorairesS);
  return `Cycle actuel : ${etapes.join(' → ')} — ${total} s au total`;
}

// ---------------------------------------------------------------------------
// Section exploitée (travaux) — contrainte d'interface
// ---------------------------------------------------------------------------

/**
 * Bornes admissibles des deux listes « Ligne exploitée de … à … ».
 * `gare_debut` doit précéder STRICTEMENT `gare_fin` dans l'ordre de la ligne :
 * l'interface doit l'empêcher, pas seulement la base — une section inversée
 * viderait tous les écrans, et un message d'erreur après coup ne rattrape pas
 * un affichage voyageurs déjà faux.
 *
 * Gares ORDINAIRES seulement, toujours : une section qui finit au Nid d'Aigle
 * veut dire « jusqu'en haut », et le sommet de la grille borne le reste —
 * Bellevue l'hiver, Mont Lachat s'il est le terminus. La base ne connaît
 * d'ailleurs que ces six bornes (`jours_section_valide`).
 */
export function bornesSectionPossibles(cote: 'debut' | 'fin', autre: GareId): GareId[] {
  const rang = GARES_ORDINAIRES.indexOf(autre);
  return cote === 'debut'
    ? GARES_ORDINAIRES.slice(0, Math.max(rang, 1))
    : GARES_ORDINAIRES.slice(rang + 1);
}

/**
 * Section corrigée après un choix de l'exploitant : la borne qu'il vient de
 * bouger est respectée, l'AUTRE se décale du minimum nécessaire pour rester
 * ordonnée. Rien n'est refusé silencieusement, rien n'est laissé incohérent.
 */
export function ajusteSection(
  debut: GareId,
  fin: GareId,
  bougee: 'debut' | 'fin',
): { debut: GareId; fin: GareId } {
  const iDebut = GARES_ORDINAIRES.indexOf(debut);
  const iFin = GARES_ORDINAIRES.indexOf(fin);
  if (iDebut >= 0 && iFin >= 0 && iDebut < iFin) return { debut, fin };
  if (bougee === 'debut') {
    const suivante = GARES_ORDINAIRES[Math.min(iDebut + 1, GARES_ORDINAIRES.length - 1)];
    return { debut, fin: suivante ?? fin };
  }
  const precedente = GARES_ORDINAIRES[Math.max(iFin - 1, 0)];
  return { debut: precedente ?? debut, fin };
}

/**
 * Bandeau d'information de la restriction de ligne. Il énonce ce qui est
 * certain et utile : la section, les gares fermées, et le fait que la
 * restriction se REPORTE sur les journées suivantes tant qu'elle n'est pas
 * levée — c'est ce report qui évite qu'une journée oubliée annonce des trains
 * qui ne circulent pas, l'erreur la plus grave que ce système puisse
 * commettre. Renvoie null sur une ligne entière : rien à signaler.
 */
export function bandeauSection(
  section: { gare_debut: GareId; gare_fin: GareId },
  nomGare: (gare: GareId) => string,
  gares: readonly GareId[] = GARES_ORDINAIRES,
): string | null {
  const iDebut = ORDRE_GARES.indexOf(section.gare_debut);
  const iFin = ORDRE_GARES.indexOf(section.gare_fin);
  if (iDebut < 0 || iFin < 0 || (iDebut === 0 && iFin === ORDRE_GARES.length - 1)) return null;
  const fermees = gares
    .filter((g) => ORDRE_GARES.indexOf(g) < iDebut || ORDRE_GARES.indexOf(g) > iFin)
    .map(nomGare);
  return (
    `⚠ Ligne exploitée de ${nomGare(section.gare_debut)} à ${nomGare(section.gare_fin)} — ` +
    `${fermees.length > 1 ? 'gares fermées' : 'gare fermée'} : ${fermees.join(', ')}. ` +
    'Cette restriction est reportée sur les journées suivantes tant qu’elle n’est pas levée.'
  );
}

// ---------------------------------------------------------------------------
// Cellule « Terminus » du tableau des circulations
// ---------------------------------------------------------------------------

export interface EntreesCelluleTerminus {
  /** La circulation de la ligne rendue. */
  circulation: Circulation;
  /** La MONTÉE de la rotation (la ligne elle-même pour une montée). */
  circulationMontee: Circulation | null;
  sens: Sens;
  express: boolean;
  /** Facultatif non activé : il ne circule pas, il n'y a rien à traiter. */
  inactif: boolean;
  lectureSeule: boolean;
  nomGare: (gare: GareId) => string;
  /**
   * Passages tels que le MOTEUR les rendra (`trainsDuJour()`), quand le train
   * circule vraiment. Ils peuvent être plus courts que ceux enregistrés : une
   * bascule Terminus Bellevue activée APRÈS la création d'un renfort le
   * tronque. La supervision doit annoncer le terminus que les écrans
   * afficheront, pas celui qui dort en base.
   */
  passagesEffectifs?: readonly { gare: GareId }[] | null;
  /**
   * La montée de la rotation est-elle DÉJÀ arrivée à son terminus ? Tant
   * qu'elle ne l'est pas, il n'y a aucun départ à constater — le bouton
   * n'apparaît pas.
   */
  monteeArrivee?: boolean;
  /**
   * Terminus proposés à une montée de GRILLE, sommet du jour d'abord
   * (`terminusProposes()`). Défaut : l'été sur la ligne complète.
   */
  choix?: readonly GareId[];
  /**
   * Sommet de la GRILLE du jour (`sommetDeLaGrille()`) : une colonne qui ne
   * descend pas au-dessous ne limite rien (« bellevue » en hiver). Défaut :
   * Nid d'Aigle.
   */
  sommetGrille?: GareId;
}

/** Terminus proposés par défaut : l'été, ligne complète. */
const CHOIX_ETE: readonly GareId[] = ['nid-daigle', 'bellevue', 'col-de-voza'];

/** Infobulle du terminus d'un train supplémentaire : il se change en le recréant. */
export const AIDE_TERMINUS_SUP =
  'Terminus défini à la création du train supplémentaire. Pour le modifier, supprimez ce train et recréez-le.';

/**
 * Contenu de la cellule Terminus. PURE, donc testable : c'est la cellule qui
 * avait fini par MENTIR sur les trains supplémentaires, en affichant la
 * colonne `circulations.terminus` ('nid-daigle' ou 'bellevue', imposées par la
 * contrainte CHECK) au lieu du terminus réellement choisi par l'agent.
 *
 * Un train SUPPLÉMENTAIRE est donc traité EN PREMIER, avant toute autre
 * ramification : son terminus se lit sur ses `passages` (`terminusReel()` /
 * `origineReelle()`, partagées avec l'écran de gare et la grille du jour) et
 * s'affiche en TEXTE FIXE. Aucun `<select>` n'est rendu pour ces lignes — pas
 * même grisé : une écriture sur `circulations.terminus` ne changerait rien aux
 * écrans et produirait un toast de succès mensonger. Ce projet a déjà payé ce
 * type de faux succès deux fois ; une commande qui ne peut rien faire ne doit
 * pas rester cliquable.
 */
export function celluleTerminus(e: EntreesCelluleTerminus): string {
  const {
    circulation: c,
    circulationMontee,
    sens,
    express,
    inactif,
    lectureSeule,
    nomGare,
    passagesEffectifs,
    monteeArrivee,
    choix = CHOIX_ETE,
    sommetGrille = 'nid-daigle',
  } = e;
  const sommet = choix[0] ?? sommetGrille;
  const n = c.numero;
  const verrou = lectureSeule ? ' disabled' : '';
  const montee = sens === 'montee';

  // --- Train SUPPLÉMENTAIRE : le terminus vient des passages, jamais de la
  //     colonne. Montée → son terminus ; descente → sa gare de départ, qui
  //     n'est pas forcément Le Fayet (un renfort peut ne pas redescendre en bas).
  if (horsGrille(c)) {
    const source =
      passagesEffectifs && passagesEffectifs.length > 0 ? { passages: passagesEffectifs } : c;
    const gare = montee ? terminusReel(source) : origineReelle(source);
    const libelle = gare === null ? '—' : nomGare(gare);
    const texte = montee ? libelle : `Départ de ${libelle}`;
    const fixe = `<span class="term-fixe" title="${echapper(AIDE_TERMINUS_SUP)}">${echapper(texte)}</span>`;
    if (montee) return fixe;

    // DESCENTE de renfort : son heure de départ du terminus n'est qu'une
    // ESTIMATION tant que l'agent ne l'a pas constatée. Le bouton n'apparaît
    // qu'une fois la montée arrivée — avant, il n'y a rien à constater.
    const constate = (c.depart_reel ?? '').trim();
    const parti =
      constate === ''
        ? ''
        : `<span class="depart-constate">parti à ${echapper(constate.slice(0, 5))}</span>`;
    const bouton = monteeArrivee
      ? `<button class="leger" data-action="depart-sup" data-numero="${n}"${verrou}>${
          constate === '' ? 'Le train est reparti' : "Corriger l'heure de départ"
        }</button>`
      : '';
    return `${fixe}${parti}${bouton}`;
  }

  // Rotation limitée = colonne Terminus de la MONTÉE sur une gare au-dessous
  // du sommet de la GRILLE (pour une montée, circulationMontee est la ligne
  // elle-même) — même borne qu'`expressATraiter()`. Un facultatif non activé
  // ou un train supprimé ne circule pas : plus rien à traiter (sinon toute
  // journée grand service afficherait le signalement par défaut).
  const limite = limiteEffective(circulationMontee?.terminus, sommetGrille);
  const aTraiter = limite !== null && c.statut !== 'supprime' && !inactif;
  const nomLimite = limite === null ? '' : echapper(nomGare(limite));

  if (montee && express) {
    if (aTraiter) {
      // Express dans une plage limitée : il n'est jamais tronqué (il ne
      // dessert ni Voza ni Bellevue) — l'agent tranche explicitement.
      return `<span class="term-bv" title="Un express ne dessert pas ${nomLimite} : à supprimer, ou à maintenir jusqu'au ${echapper(nomGare(sommetGrille))}">À traiter ⚠</span>
           <span class="a-traiter">
             <button class="leger" data-action="express-supprimer" data-numero="${n}"${verrou}>Supprimer</button>
             <button class="leger" data-action="express-maintenir" data-numero="${n}"${verrou}>Maintenir</button>
           </span>`;
    }
    return limite !== null
      ? '<span class="term-fixe">Rotation limitée</span>'
      : `<span class="term-fixe" title="Un express ne peut pas être limité à Bellevue ni au Col de Voza">${echapper(nomGare(sommet))}</span>`;
  }

  if (montee) {
    // Une seule gare possible (section qui s'arrête sous le Col de Voza) :
    // rien à choisir, donc pas de commande.
    if (choix.length <= 1) return `<span class="term-fixe">${echapper(nomGare(sommet))}</span>`;
    // Le SOMMET DU JOUR s'écrit « non limité » (`valeurTerminus`) : en hiver,
    // la valeur 'nid-daigle' s'affiche donc « Bellevue », jamais « Nid d'Aigle ».
    const affiche = terminusAffiche(c.terminus, sommet);
    const options = choix
      .map(
        (g, i) =>
          `<option value="${valeurTerminus(g, sommet)}" ${g === affiche ? 'selected' : ''}>${echapper(
            nomGare(g),
          )}${i > 0 ? ' ⚠' : ''}</option>`,
      )
      .join('\n          ');
    return `<select data-action="terminus" data-numero="${n}"${verrou}>
          ${options}
        </select>`;
  }

  if (limite === null) return '<span class="term-fixe">Le Fayet</span>';
  if (!express) return `<span class="term-bv">Départ de ${nomLimite}</span>`;
  // Descente EXPRESS d'une rotation limitée : elle ne dessert pas la gare de
  // limite, elle partirait donc du sommet sur un tronçon fermé.
  return !aTraiter
    ? '<span class="term-fixe">Rotation limitée</span>'
    : `<span class="term-bv" title="Un express ne part pas de ${nomLimite} : à supprimer, ou à maintenir depuis le ${echapper(nomGare(sommetGrille))}">À traiter ⚠</span>
             <span class="a-traiter">
               <button class="leger" data-action="express-supprimer" data-numero="${n}"${verrou}>Supprimer</button>
               <button class="leger" data-action="express-maintenir-descente" data-numero="${n}"${verrou}>Maintenir</button>
             </span>`;
}

// ---------------------------------------------------------------------------
// Routage des circulations à la publication
// ---------------------------------------------------------------------------

/** Rotation supplémentaire à INSÉRER : les deux lignes vont ensemble. */
export interface CreationSup {
  montee: Circulation;
  descente: Circulation;
}

export interface RoutageCirculations {
  /** Rotations sup NEUVES → `creerTrainSup()` (insert des deux lignes). */
  creations: CreationSup[];
  /** Tout le reste → `saveCirculations()` (upsert sur date + numéro). */
  misesAJour: Circulation[];
}

/**
 * Aiguillage des circulations en attente entre création et mise à jour.
 *
 * BUG du 04/09/2026 : le tri se faisait sur `c.supplementaire && sens ===
 * 'montee'`, qui ne distingue PAS une création d'une modification. Modifier la
 * rame d'un renfort déjà en base routait sa montée vers `creerTrainSup()`, qui
 * exige la descente dans le même brouillon — or la rame est portée par la
 * montée seule. La publication échouait donc systématiquement, et l'échec
 * conservait tout le brouillon de la date.
 *
 * La nouveauté est désormais MARQUÉE (`brouillonSupNeufs`), jamais devinée :
 * seule la création d'un train sup y inscrit un numéro. Tout le reste part par
 * `saveCirculations()`, qui gère déjà `passages` et `supplementaire` en
 * upsertant les objets complets.
 *
 * @throws si une montée marquée neuve n'a pas sa descente dans le brouillon :
 *         c'est une incohérence INTERNE (les deux lignes sont mises en attente
 *         ensemble), pas une erreur d'exploitation, et le message le dit.
 */
export function routageCirculations(
  enAttente: readonly Circulation[],
  neufs: ReadonlySet<number> = new Set(),
): RoutageCirculations {
  const creations: CreationSup[] = [];
  const consommes = new Set<number>();

  for (const c of enAttente) {
    if (!horsGrille(c) || c.sens !== 'montee' || !neufs.has(c.numero)) continue;
    const descente = enAttente.find((x) => x.numero === c.numero + 1);
    if (!descente) {
      throw new Error(
        `Incohérence interne : le train supplémentaire ${c.numero} est marqué comme neuf ` +
          `mais sa descente ${c.numero + 1} est absente du brouillon. ` +
          `Rechargez la page et recréez le train.`,
      );
    }
    creations.push({ montee: c, descente });
    consommes.add(c.numero);
    consommes.add(descente.numero);
  }

  return { creations, misesAJour: enAttente.filter((c) => !consommes.has(c.numero)) };
}

// ---------------------------------------------------------------------------
// Résumé de la journée affichée (barre du jour, onglet Circulations)
// ---------------------------------------------------------------------------

export type EtatJournee = 'enregistree' | 'apercu' | 'hors-saison';

export interface ResumeJournee {
  /** « jeudi 4 septembre 2026 » — le format ISO seul fait travailler sur le mauvais jour. */
  jourEnLettres: string;
  /** NOM du service seul — « Petit service ». */
  service: string;
  /**
   * Périodes de validité, en jj/mm. Rendues en GRIS et séparées du nom : elles
   * répondent à une question qu'on se pose rarement, la date à celle qu'on se
   * pose toujours. Collées au nom, elles faisaient de l'étiquette l'élément le
   * plus lourd du rang, devant la date.
   */
  servicePeriodes: string;
  etat: EtatJournee;
  etatLibelle: string;
  /** Trains facultatifs : on compte les CIRCULATIONS, comme le bouton d'action groupée. */
  facultatifsActifs: number;
  facultatifsTotal: number;
  facultatifsLibelle: string;
  /** Rotations supplémentaires du jour (une rotation = une montée + sa descente). */
  sups: number;
  supsLibelle: string;
  sectionRestreinte: boolean;
  terminusActif: boolean;
}

/**
 * Libellés et compteurs de la barre du jour. PURE : la barre ne fait que
 * poser ces chaînes, et les tests couvrent les cas d'exploitation réels
 * (journée non enregistrée, petit service à deux périodes, section
 * restreinte, aucun facultatif, plusieurs renforts).
 */
export function resumeJournee(
  jour: Jour,
  service: Pick<Grille, 'libelle' | 'periodes'> | null,
): ResumeJournee {
  const facultatifs = jour.circulations.filter((c) => c.facultatif);
  const actifs = facultatifs.filter((c) => c.facultatif_actif).length;
  // Les RENFORTS seulement : un train spécial n'est pas un renfort, et le
  // compteur de la barre du jour annonce « renfort(s) ».
  const sups = jour.circulations.filter(
    (c) => c.nature === 'supplementaire' && c.sens === 'montee',
  ).length;

  const etat: EtatJournee =
    jour.hors_saison === true
      ? 'hors-saison'
      : jour.enregistre === false
        ? 'apercu'
        : 'enregistree';

  return {
    jourEnLettres: dateEnToutesLettres(jour.date),
    // LE NOM SEUL. Les périodes de validité étaient collées ici, ce qui
    // faisait de l'étiquette de service l'élément le plus lourd du rang —
    // devant la date, qui est pourtant ce qu'on vient lire. Elles ont
    // maintenant leur propre champ, rendu en gris.
    service: service
      ? (service.libelle.split('—')[0]?.trim() ?? '')
      : 'Hors saison / service hiver',
    // Périodes en jj/mm : le petit service en a DEUX, et les écrire en entier
    // doublerait la longueur sans rien apprendre.
    servicePeriodes: service
      ? service.periodes
          .map((p) => `${p.du.slice(8)}/${p.du.slice(5, 7)}→${p.au.slice(8)}/${p.au.slice(5, 7)}`)
          .join(' · ')
      : '',
    etat,
    etatLibelle:
      etat === 'hors-saison'
        ? 'aucun service ne circule'
        : etat === 'apercu'
          ? 'aperçu théorique — non enregistrée, lecture seule'
          : 'journée enregistrée',
    facultatifsActifs: actifs,
    facultatifsTotal: facultatifs.length,
    facultatifsLibelle:
      facultatifs.length === 0 ? 'aucun ce jour' : `${actifs} activés sur ${facultatifs.length}`,
    sups,
    // Vide quand il n'y en a pas : un « (0 ce jour) » permanent est du bruit.
    supsLibelle: sups === 0 ? '' : `${sups} ce jour`,
    sectionRestreinte: !sectionComplete(jour),
    terminusActif: jour.terminus_bellevue !== false,
  };
}

// ---------------------------------------------------------------------------
// Barre de publication : trois états (canevas 1d)
// ---------------------------------------------------------------------------

const HEURE_PARIS = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
});

/** « HH:MM » d'un horodatage ISO, ou null s'il est absent ou illisible. */
export function heureCourte(iso: string | null): string | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? HEURE_PARIS.format(new Date(t)) : null;
}

export type EtatBarrePublication = 'publie' | 'en-cours' | 'echec';

export interface BarrePublication {
  etat: EtatBarrePublication;
  /**
   * Contenu de la pastille : « ✓ », le compte, ou « ! ». Elle est TOUJOURS
   * présente — c'est l'un des trois signaux redondants qui distinguent les
   * états à deux mètres, avec le liseré et la hauteur de barre.
   */
  pastille: string;
  /** Compteur numérique, null quand il n'y a rien à compter. */
  compteur: number | null;
  titre: string;
  /**
   * CE QUI A CHANGÉ, en une ligne (état 2 seulement). C'est `resumeEcarts()`,
   * déjà calculé côté code : l'agent doit pouvoir relire ce qu'il s'apprête à
   * publier sans quitter la barre.
   */
  resume: string;
  /** Ce que les écrans affichent MAINTENANT — l'information qui manquait. */
  detail: string;
  libelleBouton: string;
  boutonActif: boolean;
}

/**
 * État de la barre de publication, PUR et testable.
 *
 * Le vocabulaire est celui du canevas et il n'est pas cosmétique : « en
 * attente de publication » décrivait le brouillon, « pas encore sur les
 * écrans » décrit ce que voient les voyageurs. Même fait, formulé du point de
 * vue du guichet — et c'est ce point de vue qui compte quand on se demande si
 * ce qu'on lit à l'écran est bien en gare.
 *
 * La ligne de détail répond toujours à la même question : « ce que je vois
 * est-il en gare ? ». Elle remplace la phrase fixe qui prétendait que les
 * modifications s'appliquaient immédiatement — ce qui était faux depuis
 * l'introduction du brouillon.
 */
export function barrePublication(etat: {
  modifs: number;
  /** Modifications restées en attente après une publication incomplète. */
  echecs: number;
  /** Horodatage ISO de la dernière publication réussie. */
  derniereISO: string | null;
  /** Horodatage ISO de la tentative incomplète, s'il y en a eu une. */
  echecISO?: string | null;
  /** `resumeEcarts()` : ce qui a changé, pour l'état 2. */
  resume?: string;
}): BarrePublication {
  const heure = heureCourte(etat.derniereISO);
  // « les 6 gares » n'est pas une approximation : c'est le périmètre exact de
  // la publication, et le bouton porte le même nombre.
  const publieA = heure
    ? `Les 6 gares affichent l’état publié à ${heure}.`
    : 'Les 6 gares affichent le dernier état publié.';

  if (etat.echecs > 0) {
    const h = heureCourte(etat.echecISO ?? null);
    const n = etat.echecs;
    return {
      etat: 'echec',
      pastille: '!',
      compteur: n,
      titre:
        `Publication incomplète${h ? ` à ${h}` : ''} — ` +
        `${n} modification${n > 1 ? 's ne sont pas' : ' n’est pas'} en gare`,
      resume: '',
      // La CAUSE est dans son encart juste au-dessus ; cette ligne dit que le
      // message ne s'effacera pas tout seul. C'est ce que l'agent a besoin de
      // savoir pour aller chercher de l'aide sans craindre de le perdre.
      detail: 'Ce message reste affiché jusqu’à la prochaine publication réussie.',
      libelleBouton: 'Réessayer la publication',
      boutonActif: true,
    };
  }

  if (etat.modifs > 0) {
    const n = etat.modifs;
    return {
      etat: 'en-cours',
      pastille: String(n),
      compteur: n,
      titre: `${n} modification${n > 1 ? 's' : ''} pas encore sur les écrans`,
      resume: etat.resume ?? '',
      detail: heure
        ? `Les 6 gares affichent toujours l’état publié à ${heure}.`
        : 'Les 6 gares affichent toujours le dernier état publié.',
      libelleBouton: 'Publier sur les 6 gares',
      boutonActif: true,
    };
  }

  return {
    etat: 'publie',
    // Le SEUL vert de la barre : il ne sert qu'à dire « rien à faire ».
    pastille: '✓',
    compteur: null,
    titre: 'Tout est publié',
    resume: '',
    detail: publieA,
    libelleBouton: 'Publier sur les 6 gares',
    boutonActif: false,
  };
}

// ---------------------------------------------------------------------------
// Barre de navigation : deux groupes, une seule rangée (canevas 1b)
// ---------------------------------------------------------------------------

/**
 * Onglets d'ADMINISTRATION : ceux qui ouvrent quelque chose qu'on règle une
 * fois pour toutes, ou qu'on consulte après coup. Tout le reste est de
 * l'EXPLOITATION — ce qui sert en cours de journée.
 *
 * L'appartenance est fixe et vit dans le CODE ; la VISIBILITÉ, elle, est une
 * donnée (`onglets_par_role`). Les deux ne se confondent pas : masquer
 * « Journal » à un rôle ne le fait pas changer de groupe, cela le retire de
 * la barre.
 *
 * Ce n'est PAS une notion de droits : aucun onglet n'est ouvert ni fermé par
 * son groupe. C'est de la mise en page.
 */
const ONGLETS_ADMINISTRATION: readonly Onglet[] = [
  'parametres',
  'utilisateurs',
  'journal',
  'version',
];

export interface GroupesNavigation {
  exploitation: Onglet[];
  administration: Onglet[];
}

/**
 * Répartit les onglets VISIBLES en deux groupes, dans l'ordre de la barre.
 *
 * ⚠ La liste d'onglets est réglable en exploitation : la barre doit rester
 * juste pour n'importe quel sous-ensemble, de huit entrées à deux. D'où le
 * contrat que respecte l'appelant : un groupe VIDE n'est pas rendu — ni son
 * intitulé, ni son filet. Sans cela, un « Administration » suivi de rien
 * flotterait à droite d'une barre de quatre onglets.
 */
export function groupesNavigation(visibles: readonly Onglet[]): GroupesNavigation {
  return {
    exploitation: visibles.filter((o) => !ONGLETS_ADMINISTRATION.includes(o)),
    administration: visibles.filter((o) => ONGLETS_ADMINISTRATION.includes(o)),
  };
}

/**
 * Quel onglet doit être OUVERT après un redessin de la barre ?
 *
 * ON GARDE CELUI QU'ON REGARDE, tant qu'il reste visible. On ne retombe sur le
 * premier que s'il a DISPARU — et cela arrive vraiment, de deux façons :
 *   • au chargement, `supervision.html` marque Circulations `on` en dur, or la
 *     caisse ne le voit pas : il faut bien ouvrir autre chose ;
 *   • un agent peut se masquer à lui-même, depuis la carte « Onglets visibles
 *     par rôle », l'onglet qu'il a sous les yeux.
 *
 * LE DÉFAUT QUE CETTE RÈGLE RÉPARE (signalé le 15/09/2026) : `appliqueRoles()`
 * rallumait sans condition le premier onglet visible. Il est appelé à la
 * connexion, aux deux bascules de l'aperçu « voir comme », ET à chaque case
 * cochée dans la carte de réglage : cocher une case — même pour un rôle qui
 * n'est pas le sien — renvoyait donc l'agent sur Circulations. Le réglage
 * partait bien en base ; c'est l'affichage qui déménageait.
 * Seul le premier de ces appels a le droit de choisir l'onglet ouvert : régler
 * la barre de navigation n'est pas naviguer.
 *
 * `undefined` quand plus rien n'est visible : l'appelant n'allume alors aucun
 * onglet, plutôt que d'en inventer un.
 */
export function ongletAOuvrir(
  actif: Onglet | null | undefined,
  visibles: readonly Onglet[],
): Onglet | undefined {
  if (actif && visibles.includes(actif)) return actif;
  return visibles[0];
}

/**
 * Lien du courriel « bulletin prêt à signer » (21/12/2026) :
 * `supervision.html?bulletin=AAAA-MM-JJ` ouvre l'onglet Bulletin sur cette
 * date. Toute autre valeur est ignorée.
 */
export function dateBulletinDuLien(parametres: URLSearchParams): string | null {
  const v = parametres.get('bulletin') ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : null;
}

/** Identifiant de l'appli Android « TMB Supervision » (android/app/build.gradle). */
export const PAQUET_APPLI_ANDROID = 'fr.rdtmb.supervision';

/**
 * Pages que l'appli Android sait ouvrir : celles de son filtre d'intention
 * (android/app/src/main/AndroidManifest.xml). Les deux listes vont ensemble.
 */
const PAGES_APPLI_ANDROID = [
  '/tmb-affichage-gares/supervision.html',
  '/tmb-affichage-gares/preview/supervision.html',
];

/**
 * Lien « Ouvrir dans l'appli » (22/12/2026) : un téléphone Android qui ouvre
 * le courriel « bulletin prêt à signer » atterrit dans le NAVIGATEUR, car
 * Brevo réécrit les liens pour compter les clics et l'appli ne reconnaît pas
 * l'adresse de suivi. Un lien `intent:` nommant le paquet ouvre l'appli si
 * elle est installée, sans vérification de domaine ; sinon Chrome revient à
 * la même page (`browser_fallback_url`).
 *
 * `null` hors Android, DANS l'appli (elle ajoute `TMBSupervision/` à son
 * agent), hors lien de bulletin valide, ou hors des pages de l'appli.
 */
export function lienAppliAndroid(adresse: URL, agent: string): string | null {
  if (!/\bAndroid\b/.test(agent) || /\bTMBSupervision\//.test(agent)) return null;
  if (adresse.protocol !== 'https:' || adresse.host !== 'rdtmb.github.io') return null;
  if (!PAGES_APPLI_ANDROID.includes(adresse.pathname)) return null;
  const date = dateBulletinDuLien(adresse.searchParams);
  if (!date) return null;
  const cible = `${adresse.host}${adresse.pathname}?bulletin=${date}`;
  const repli = encodeURIComponent(`https://${cible}`);
  return `intent://${cible}#Intent;scheme=https;package=${PAQUET_APPLI_ANDROID};S.browser_fallback_url=${repli};end`;
}

/** Un onglet relève-t-il du groupe d'administration ? (rendu de la barre) */
export function estOngletAdministration(onglet: Onglet): boolean {
  return ONGLETS_ADMINISTRATION.includes(onglet);
}

// ---------------------------------------------------------------------------
// Carte « Onglets visibles par rôle » (onglet Utilisateurs)
// ---------------------------------------------------------------------------

/** Libellés de la barre de navigation, dans son ordre. */
const LIBELLE_ONGLET: Record<Onglet, string> = {
  circulations: 'Circulations',
  // UN MOT, comme Bandeau, Médias, Écrans. « Remplissage » ou « Trains
  // complets » tiendraient dans la barre, mais pas au téléphone, où les neuf
  // onglets défilent horizontalement.
  affluence: 'Places',
  // Libellé demandé par l'exploitant (13/12/2026), en entier.
  bulletin: 'Bulletin journalier',
  horaires: 'Horaires',
  bandeau: 'Bandeau',
  medias: 'Médias',
  ecrans: 'Écrans',
  simulation: 'Simulation',
  parametres: 'Paramètres',
  utilisateurs: 'Utilisateurs',
  journal: 'Journal',
  version: 'Version',
};

/**
 * Grille rôles × onglets de la carte de réglage. PURE, donc testable sans DOM.
 *
 * ⚠ Une case DÉCOCHÉE et une case GRISÉE ne disent pas la même chose :
 *  - décochée : le rôle a le droit, l'exploitant a choisi de masquer l'onglet ;
 *  - grisée : le rôle n'a AUCUN droit dessus — la cocher n'ouvrirait rien, et
 *    le front ignorerait la ligne de toute façon (l'intersection de
 *    `ongletsVisibles()`).
 * Une case cochable mais qui enfermerait tout le monde dehors est grisée elle
 * aussi, avec son propre motif : la base la refuserait, autant le dire avant.
 */
export function grilleOngletsHtml(visibilite: VisibiliteOnglets): string {
  const entetes = ONGLETS_REGLABLES.map((o) => `<th>${echapper(LIBELLE_ONGLET[o])}</th>`).join('');
  const lignes = ROLES.map((role) => {
    const vus = ongletsVisibles([role], visibilite);
    const cases = ONGLETS_REGLABLES.map((onglet) => {
      const coche = vus.includes(onglet);
      // Motif calculé sur l'état APRÈS décochage : c'est ce geste-là que l'on
      // veut empêcher, pas l'état courant.
      const apres = { ...(visibilite ?? {}), [role]: vus.filter((o) => o !== onglet) };
      const motif = motifOngletVerrouille(role, onglet, apres);
      // Un onglet hors plafond est toujours verrouillé ; un onglet déjà masqué
      // doit rester recochable, le motif d'enfermement ne s'applique qu'au
      // décochage.
      const horsPlafond = !plafondOnglets(role).includes(onglet);
      const bloque = horsPlafond || (coche && motif !== null);
      const titre = bloque && motif ? ` title="${echapper(motif)}"` : '';
      return (
        `<td><input type="checkbox" data-role="${echapper(role)}" ` +
        `data-onglet="${echapper(onglet)}"${coche ? ' checked' : ''}` +
        `${bloque ? ' disabled' : ''}${titre} /></td>`
      );
    }).join('');
    return `<tr><th scope="row">${echapper(LIBELLE_ROLE[role])}</th>${cases}</tr>`;
  }).join('');
  return `<table class="onglets-roles"><thead><tr><th></th>${entetes}</tr></thead><tbody>${lignes}</tbody></table>`;
}

/**
 * Phrase d'état sous la grille. Elle doit dire franchement quand le réglage
 * n'est PAS lu depuis la base : sans cela, un technique croirait avoir masqué
 * un onglet alors que la table est injoignable et que rien n'est appliqué.
 */
export function etatVisibiliteOnglets(visibilite: VisibiliteOnglets): string {
  if (visibilite === null) {
    return (
      'Réglage indisponible : chaque rôle voit tout ce que ses droits ouvrent. ' +
      'C’est le comportement de repli — la table n’a pas encore été créée, ou elle est injoignable.'
    );
  }
  const sansReglage = ROLES.filter((r) => (visibilite[r] ?? []).length === 0);
  if (sansReglage.length === 0) return '';
  return (
    `Aucun réglage pour : ${sansReglage.map((r) => LIBELLE_ROLE[r]).join(', ')} — ` +
    'ces rôles voient tout ce que leurs droits ouvrent.'
  );
}

// ---------------------------------------------------------------------------
// Onglet « Simulation » : les liens d'aperçu à un jour et une heure choisis
// ---------------------------------------------------------------------------

/** Ce que l'agent a saisi : un jour, une heure, et pour chacun « ne pas simuler ». */
export interface ReglageSimulation {
  jour: string;
  heure: string;
  sansJour: boolean;
  sansHeure: boolean;
}

export type GroupeLiensSimulation = 'ecran' | 'grille' | 'embed-gare' | 'embed-general';

export interface LienSimulation {
  groupe: GroupeLiensSimulation;
  /** Gare visée, `null` pour les embeds généraux. */
  gare: GareId | null;
  /** Variante des embeds généraux : prochains départs ou grille complète. */
  vue: 'departs' | 'jour' | null;
  /** URL RELATIVE : en préversion `/preview/`, le lien reste dans la préversion. */
  href: string;
}

/**
 * Jour valide : format strict ET date RÉELLE (même règle que `jourRetenu`, de
 * horloge-source.ts — le 31 juin passe le test de forme et glisse au 1er juillet).
 */
export function jourSimulationValide(jour: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(jour)) return false;
  const [a = 0, m = 0, j = 0] = jour.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1, j));
  return d.getUTCFullYear() === a && d.getUTCMonth() === m - 1 && d.getUTCDate() === j;
}

/**
 * Heure normalisée en HH:MM:SS, ou `null`. `<input type="time" step="1">` rend
 * « 08:29 » quand les secondes sont nulles : on les complète, car ce sont elles
 * qui jouent « À QUAI » / « DÉPART IMMINENT » (fenêtre de 30 s).
 */
export function heureSimulationNormalisee(heure: string): string | null {
  const m = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(heure);
  if (!m) return null;
  const [h, mi, s] = [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
  if (h > 23 || mi > 59 || s > 59) return null;
  return `${m[1]}:${m[2]}:${String(s).padStart(2, '0')}`;
}

/**
 * Suffixe `&jour=…&simule=…`, ou `null` quand un champ SIMULÉ est invalide :
 * un lien qui ouvrirait le jour réel à la place de celui demandé tromperait.
 * « Ne pas simuler » retire simplement le paramètre.
 */
export function suffixeSimulation(r: ReglageSimulation): string | null {
  let suffixe = '';
  if (!r.sansJour) {
    if (!jourSimulationValide(r.jour)) return null;
    suffixe += `&jour=${r.jour}`;
  }
  if (!r.sansHeure) {
    const heure = heureSimulationNormalisee(r.heure);
    if (heure === null) return null;
    suffixe += `&simule=${heure}`;
  }
  return suffixe;
}

/**
 * Tous les liens de l'onglet, dans l'ordre de la ligne, ou `null` si le réglage
 * est invalide. PURE : `demo` (configuration Supabase absente) vient de l'appelant.
 *
 * `apercu=1` sur écran et grille UNIQUEMENT : sans lui l'onglet ouvert battrait
 * le signal de vie du Raspberry de la gare. L'embed n'a ni signal de vie ni
 * `apercu`.
 */
export function liensSimulation(r: ReglageSimulation, demo: boolean): LienSimulation[] | null {
  const simu = suffixeSimulation(r);
  if (simu === null) return null;
  const fin = `${simu}${demo ? '&demo=1' : ''}`;
  const liens: LienSimulation[] = [];
  const parGare = (groupe: GroupeLiensSimulation, page: string, apercu: boolean): void => {
    for (const gare of GARES_ORDINAIRES) {
      liens.push({
        groupe,
        gare,
        vue: null,
        href: `${page}?gare=${gare}${apercu ? '&apercu=1' : ''}${fin}`,
      });
    }
  };
  parGare('ecran', 'ecran.html', true);
  parGare('grille', 'grille.html', true);
  parGare('embed-gare', 'embed.html', false);
  // Les embeds généraux n'ont pas de `gare=` : le premier paramètre porte « ? ».
  const sansPremier = fin.replace(/^&/, '?');
  liens.push({
    groupe: 'embed-general',
    gare: null,
    vue: 'departs',
    href: `embed.html${sansPremier}`,
  });
  liens.push({
    groupe: 'embed-general',
    gare: null,
    vue: 'jour',
    href: `embed.html?vue=jour${fin}`,
  });
  return liens;
}
