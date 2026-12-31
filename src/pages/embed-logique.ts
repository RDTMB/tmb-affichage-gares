// Page d'horaires pour le SITE WEB (embed.html, dans une iframe) — rendu PUR.
//
// Tout ce que la page montre se décide et s'écrit ici, sans DOM : `embed.ts`
// ne fait que charger les données, poser cette chaîne et câbler les clics.
// C'est ce qui permet de verrouiller par un test la règle la plus importante
// de la page (aucune fermeture annoncée), en rendant VRAIMENT la page plutôt
// qu'en cherchant des mots dans son code.
//
// UNE SEULE SOURCE POUR LES RÈGLES. Rien n'est recalculé ici : quels trains,
// dans quel ordre, barrés jusqu'à quand, en retard de combien, privés,
// complets, quelles gares hors section, quels messages — tout vient des
// fonctions qu'appellent déjà l'écran de gare et la grille du jour
// (`passagesPourGare`, `appliqueAffluence`, `mentionCourse`, `compteARebours`,
// `etatTronconFerme`, `messagesVisibles`, `tableHtml`…). Ce module ne garde
// que la MISE EN PAGE propre à un site web.
import {
  A_QUAI_ORIGINE_DEFAUT_S,
  arriveeAuTerminusExceptionnel,
  compteARebours,
  etatTronconFerme,
  fermetureGare,
  finDeService,
  formatHeure,
  gareNonDesservie,
  libelleTrainCourt,
  lignesDuTableau,
  messageTronconDefaut,
  passagesPourGare,
  positionsTrains,
  sectionComplete,
  sectionDuJour,
  sommetDeLaGrille,
  terminusDeGrille,
  trainsDuJour,
  type VueJournee,
} from '../core/horaires';
import { annonceSansTrain } from '../core/sans-exploitation';
import { MESSAGE_NEUTRE, messageSansHoraires } from '../core/periodes-exploitation';
import { saisonDepuisPeriodes } from '../core/saison';
import { garesSautees } from '../core/train-sup';
import { courseFermee, garesDesGrilles, horsGrille, ORDRE_GARES } from '../core/types';
import type {
  Affluence,
  GareId,
  Grille,
  Jour,
  Message,
  Params,
  PassageGare,
  Sens,
  TrainJour,
} from '../core/types';
import {
  appliqueAffluence,
  echapper,
  LIBELLE_MENTION,
  mentionCourse,
  messagesVisibles,
  MOT_ARRIVEE,
  neContinuePas,
  styleRame,
  sansTrainHtml,
} from './affichage-commun';
import { RAME_INCONNUE, tableHtml, titresDesSens } from './grille-tableau';

// ---------------------------------------------------------------------------
// Constantes de la page
// ---------------------------------------------------------------------------

/** Départs montrés par sens, dans l'onglet d'une gare (décision du 15/10/2026). */
export const DEPARTS_PAR_SENS = 4;

/**
 * Relecture des données. JAMAIS de temps réel : un canal par visiteur, sur le
 * projet Supabase des six écrans de gare, pourrait épuiser le quota de
 * connexions simultanées et empêcher un écran de se reconnecter.
 */
export const INTERVALLE_RELECTURE_MS = 60_000;

/**
 * Re-rendu local (compte à rebours, trains qui passent), sans requête. Dix
 * secondes : la page se consulte, elle ne se lit pas sur un quai — l'écran de
 * gare, lui, se rafraîchit chaque seconde.
 */
export const INTERVALLE_RENDU_MS = 10_000;

/** Type du message envoyé à la page parente pour ajuster la hauteur de l'iframe. */
export const TYPE_MESSAGE_HAUTEUR = 'tmb-embed-hauteur';

// ---------------------------------------------------------------------------
// Les mots
// ---------------------------------------------------------------------------
// Les mentions de course viennent de `LIBELLE_MENTION`, partagée avec l'écran
// de gare et la grille. Les mots ci-dessous sont écrits dans `ecran.ts`, au
// fil de son gabarit, et ne sont pas exportés : ils sont donc RECOPIÉS ici,
// et un test (`embed.test.ts`) vérifie que l'écran de gare emploie toujours
// chacun d'eux. Si l'écran change un mot, le test tombe et force l'alignement.

export const MOTS_EMBED = {
  supprime: { fr: 'Supprimé', en: 'Cancelled' },
  retard: { fr: 'Retard', en: 'Delayed' },
  aLHeure: { fr: "À l'heure", en: 'On time' },
  theorique: 'théorique',
  express: 'EXPRESS — sans arrêt / non-stop : Col de Voza & Bellevue',
  sansArret: 'SANS ARRÊT — non-stop : ',
  terminusExceptionnel: 'Terminus exceptionnel / Exceptional terminus',
  departConfirme: 'Horaire confirmé / Departure confirmed',
  velos: 'Vélos acceptés / Bikes allowed',
  prive: 'Train privé / Private charter',
  montee: 'Montée / Ascent',
  descente: 'Descente / Descent',
  serviceTermine: 'Service terminé',
} as const;

/**
 * Les messages de repli. Ni l'un ni l'autre ne dit « fermé » : l'absence de
 * grille en ligne ne prouve pas que le Tramway ne roule pas — seules les
 * grilles d'été étaient saisies le 15/10/2026, et une fermeture annoncée à
 * tort sur le site public est pire qu'un horaire absent. Le SEUL cas où
 * « fermé » s'écrit est l'intersaison DÉCLARÉE en supervision
 * (`messageSansHoraires`, src/core/periodes-exploitation.ts).
 */
export const MESSAGES_REPLI = {
  sansGrille: MESSAGE_NEUTRE,
  injoignable: {
    fr: 'Horaires en direct momentanément indisponibles',
    en: 'Live timetable temporarily unavailable',
  },
  lien: { fr: "Plus d'informations", en: 'More information' },
} as const;

// ---------------------------------------------------------------------------
// Paramètres d'URL
// ---------------------------------------------------------------------------

/**
 * `?gare=` retenu, ou `null`. Une valeur inconnue est IGNORÉE, sans écran
 * d'erreur : c'est une page publique, une faute de frappe dans le CMS ne doit
 * rien casser — l'onglet par défaut s'affiche.
 */
export function gareDemandee(valeur: string | null): GareId | null {
  return valeur !== null && (ORDRE_GARES as readonly string[]).includes(valeur)
    ? (valeur as GareId)
    : null;
}

export type VueEmbed = 'departs' | 'jour';

/**
 * `?vue=jour` ouvre la grille complète ; toute autre valeur, les départs. La vue
 * se décide UNIQUEMENT par l'URL : la page n'a plus de bouton de bascule (le
 * site WordPress porte un cadre par vue, décision de l'exploitant du
 * 05/11/2026).
 */
export function vueDemandee(valeur: string | null): VueEmbed {
  return valeur === 'jour' ? 'jour' : 'departs';
}

/**
 * Lien vers la page d'informations du site, fixé AU BUILD (`embed-reglages.ts`,
 * ou `VITE_EMBED_URL_INFOS`) avec l'URL fournie par l'exploitant. Jamais
 * inventé : absent ou mal formé, pas de lien.
 * `https:` seulement — un `javascript:` collé par erreur ne doit pas devenir
 * un lien cliquable.
 */
export function urlInfosValide(valeur: string | undefined | null): string | null {
  const brute = (valeur ?? '').trim();
  if (brute === '') return null;
  try {
    const u = new URL(brute);
    return u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Ce que la page peut montrer
// ---------------------------------------------------------------------------

/**
 * - `horaires` : une grille couvre la journée ;
 * - `sans-grille` : `vueJournee()` répond `fermee` OU `indisponible`. Les écrans
 *   de gare distinguent les deux ; le site NON, par décision de l'exploitant
 *   du 15/10/2026 : seules les grilles saisies existent, et la déduction des
 *   écrans dirait « fermé » pour toute période pas encore saisie. Ce que le
 *   site affiche alors dépend des périodes DÉCLARÉES (décision du 16/10/2026,
 *   `messageSansHoraires`) : intersaison avec date de réouverture, ou message
 *   neutre ;
 * - `injoignable` : aucune donnée, ou données trop vieilles (`duree_cache_min`).
 *   L'horloge du visiteur n'en fait plus partie : l'embed se cale sur l'heure
 *   du serveur (`embed.ts`), le visiteur n'ayant aucun moyen de régler la
 *   sienne.
 *
 * `vueJournee()` n'est PAS modifiée : c'est cette page qui traduit sa réponse.
 */
export type EtatEmbed = 'horaires' | 'sans-grille' | 'injoignable';

export function etatEmbed(donneesUtilisables: boolean, vue: VueJournee | null): EtatEmbed {
  if (!donneesUtilisables || vue === null) return 'injoignable';
  return vue === 'horaires' ? 'horaires' : 'sans-grille';
}

/** Raison bilingue d'un onglet grisé, en infobulle. */
export interface RaisonInactif {
  texte_fr: string;
  texte_en: string;
}

/** Gare que la grille du jour ne dessert jamais, hors le cas ci-dessous. */
export const NON_DESSERVIE: RaisonInactif = {
  texte_fr: 'Non desservie aujourd’hui',
  texte_en: 'Not served today',
};

/**
 * Nid d'Aigle que la grille d'HIVER ne dessert pas : le texte de l'exploitant
 * (20/10/2026), espace fine insécable avant le « ! ». Jamais en été — une
 * grille d'été qui n'ouvre pas encore le Nid d'Aigle (« fin juin ») garde
 * `NON_DESSERVIE`.
 */
export const NID_DAIGLE_HIVER: RaisonInactif = {
  texte_fr: 'Le Nid d’Aigle n’est pas ouvert pendant la période hivernale\u202f!',
  texte_en: 'Nid d’Aigle is closed during the winter season!',
};

/** Raison d'une gare que la grille ne dessert pas : la saison se lit sur la grille. */
function raisonNonDesservie(grille: Grille, id: GareId): RaisonInactif {
  return id === 'nid-daigle' && saisonDepuisPeriodes(grille.periodes) === 'hiver'
    ? NID_DAIGLE_HIVER
    : NON_DESSERVIE;
}

/** Un onglet de gare : son nom officiel, et sa fermeture du moment s'il y en a une. */
export interface OngletGare {
  id: GareId;
  nom: string;
  /** Altitude de la gare : pose l'onglet sur la pente du sélecteur. */
  altitude_m: number;
  /**
   * Non nul quand l'écran de cette gare afficherait « ligne fermée » à cet
   * instant (`etatTronconFerme`) : hors de la section exploitée, ou Nid d'Aigle
   * sous le terminus Bellevue. À défaut, non nul quand aucune montée de la
   * GRILLE du jour ne l'atteint (`gareNonDesservie`). L'onglet est alors
   * grisé et n'ouvre rien : un clic ou un toucher montre cette raison sous
   * les onglets (`etatApresClic`).
   */
  inactif: RaisonInactif | null;
}

export function ongletsGares(grille: Grille, jour: Jour, maintenant_s: number): OngletGare[] {
  const nomGare = (id: GareId): string => grille.gares.find((g) => g.id === id)?.nom ?? id;
  // La FERMETURE annoncée l'emporte : c'est un état du jour, que l'écran de la
  // gare affiche avec son propre message. « Non desservie » ne parle que de
  // ce que la saison ne prévoit pas.
  const raison = (id: GareId): RaisonInactif | null => {
    if (etatTronconFerme(grille, jour, id, maintenant_s)) {
      const f = fermetureGare(jour, id, nomGare, sommetDeLaGrille(grille, jour.date));
      if (f) return f;
    }
    return gareNonDesservie(grille, jour.date, id) ? raisonNonDesservie(grille, id) : null;
  };
  const altitude = (id: GareId): number => grille.gares.find((g) => g.id === id)?.altitude_m ?? 0;
  return garesDesGrilles(grille).map((id) => ({
    id,
    nom: nomGare(id),
    altitude_m: altitude(id),
    inactif: raison(id),
  }));
}

/** L'onglet affiché : celui demandé s'il est actif, sinon le premier actif de la ligne. */
export function ongletRetenu(
  onglets: readonly OngletGare[],
  demande: GareId | null,
): GareId | null {
  const actif = (id: GareId | null): boolean =>
    id !== null && onglets.some((o) => o.id === id && o.inactif === null);
  if (actif(demande)) return demande;
  return onglets.find((o) => o.inactif === null)?.id ?? null;
}

/** Ce que les clics ont décidé : onglet demandé, et raison montrée sous les onglets. */
export interface EtatClic {
  ongletDemande: GareId | null;
  /** Onglet grisé dont la raison s'affiche, ou `null`. */
  raisonDe: GareId | null;
}

/** Durée d'affichage de la raison d'un onglet grisé, après un toucher. */
export const DUREE_RAISON_MS = 5_000;

/**
 * Un clic (ou un toucher, ou Entrée / Espace au clavier) sur un élément de la
 * page, lu par ses attributs `data-*`. Un onglet GRISÉ ne devient JAMAIS
 * l'onglet demandé : il ne fait que montrer sa raison — sur téléphone, il
 * n'y a pas de survol pour lire l'infobulle. Tout autre clic l'efface.
 */
export function etatApresClic(
  etat: EtatClic,
  cible: { gare?: string; inactif?: string },
): EtatClic {
  if (cible.inactif !== undefined) return { ...etat, raisonDe: gareDemandee(cible.inactif) };
  return {
    ongletDemande: cible.gare !== undefined ? gareDemandee(cible.gare) : etat.ongletDemande,
    raisonDe: null,
  };
}

/** Les prochains départs d'une gare, par sens — mêmes trains, même ordre que l'écran de gare. */
export interface DepartsGare {
  montee: PassageGare[];
  descente: PassageGare[];
  /** Le sens existe-t-il AUJOURD'HUI à cette gare (Le Fayet n'a pas de descente) ? */
  sensDuJour: Record<Sens, boolean>;
}

export function departsParSens(
  grille: Grille,
  jour: Jour,
  gare: GareId,
  maintenant_s: number,
  affluence: readonly Affluence[],
): DepartsGare {
  // EXACTEMENT la liste de l'écran de gare (`ecran.ts`, `rendre()`), avant sa
  // coupe à cinq lignes : mêmes trains, même ordre, mêmes trains barrés — et
  // la même ligne d'arrivée au terminus exceptionnel (`lignesDuTableau`).
  const departs = lignesDuTableau(
    appliqueAffluence(passagesPourGare(grille, jour, gare, maintenant_s), affluence),
  );
  const duJour = passagesPourGare(grille, jour, gare).filter((p) => p.depart_s !== null);
  const pourSens = (sens: Sens): PassageGare[] =>
    departs.filter((p) => p.sens === sens).slice(0, DEPARTS_PAR_SENS);
  return {
    montee: pourSens('montee'),
    descente: pourSens('descente'),
    sensDuJour: {
      montee: duJour.some((p) => p.sens === 'montee'),
      descente: duJour.some((p) => p.sens === 'descente'),
    },
  };
}

// ---------------------------------------------------------------------------
// Rendu
// ---------------------------------------------------------------------------

/** Tout ce que la page a chargé ou décidé, et dont le rendu a besoin. */
export interface EntreeRendu {
  etat: EtatEmbed;
  /** Grille de la journée — non nulle quand `etat === 'horaires'`. */
  grille: Grille | null;
  /** Grille du lendemain, pour « premier départ demain ». */
  grilleDemain: Grille | null;
  /** Toutes les grilles : la date de reprise après une journée sans train s'y lit. */
  grilles?: Grille[];
  jour: Jour | null;
  params: Params | null;
  messages: readonly Message[];
  affluence: readonly Affluence[];
  /** Gare de `?gare=` : cible des messages. `null` = seuls les messages « toutes gares ». */
  gareUrl: GareId | null;
  /** Onglet demandé (clic ou `?gare=`) : ne sert qu'à la vue des départs. */
  ongletDemande: GareId | null;
  /** Onglet grisé touché, dont la raison s'affiche sous les onglets (`etatApresClic`). */
  raisonDe: GareId | null;
  /** Vue décidée par l'URL (`vueDemandee`) : aucun clic ne la change. */
  vue: VueEmbed;
  maintenant_s: number;
  maintenantMs: number;
  /** « AAAA-MM-JJ » du jour regardé : se compare aux périodes déclarées. */
  dateISO: string;
  /** « Mercredi 15 juillet ». */
  dateLongue: string;
  /** « HH:MM » de la dernière lecture réussie. */
  heureSync: string | null;
  /** Badge de fraîcheur (`badgeFraicheur()`), vide s'il se tait. */
  badge: string;
  /** Bandeau d'heure ou de journée simulée (`bandeauSimulation()`). */
  simulation: { fr: string; en: string } | null;
  urlInfos: string | null;
}

function bilingue(fr: string, en: string, balise = 'span'): string {
  return `<${balise} class="fr">${echapper(fr)}</${balise}> <${balise} class="en" lang="en">${echapper(en)}</${balise}>`;
}

function lienInfos(url: string | null): string {
  if (url === null) return '';
  return `<p class="infos"><a href="${echapper(url)}" target="_top">${bilingue(
    MESSAGES_REPLI.lien.fr,
    MESSAGES_REPLI.lien.en,
  )}</a></p>`;
}

/**
 * Les messages, en entier ou par moitié.
 *
 * Dans la vue PAR GARE, la page s'ouvre sur ce qu'on est venu chercher : les
 * prochains départs (refonte du 10/11/2026). Mesuré sur un téléphone de
 * 390 px : trois messages ordinaires repoussaient le premier horaire à 500 px
 * du haut, sous le pli. Un message IMPORTANT reste au-dessus — c'est le sens
 * de sa priorité ; les autres passent SOUS les horaires. Aucun n'est retiré.
 */
function messagesHtml(
  e: EntreeRendu,
  lesquels: 'tous' | 'importants' | 'ordinaires' = 'tous',
): string {
  // MÊMES règles de ciblage et d'expiration que le bandeau des écrans : une
  // gare précise (`?gare=`), ou seulement les messages « toutes gares ». Les
  // passages restants servent aux messages ciblant un TRAIN.
  const passages =
    e.etat === 'horaires' && e.grille && e.jour && e.gareUrl
      ? passagesPourGare(e.grille, e.jour, e.gareUrl, e.maintenant_s)
      : [];
  const visibles = messagesVisibles([...e.messages], e.gareUrl, passages, e.maintenantMs).filter(
    (m) =>
      lesquels === 'tous' ||
      (lesquels === 'importants' ? m.priorite === 'importante' : m.priorite !== 'importante'),
  );
  if (visibles.length === 0) return '';
  const items = visibles
    .map((m) => {
      const en = (m.texte_en ?? '').trim();
      return `<li class="message${m.priorite === 'importante' ? ' importante' : ''}"><span class="fr">${echapper(
        m.texte_fr,
      )}</span>${en ? ` <span class="en" lang="en">${echapper(en)}</span>` : ''}</li>`;
    })
    .join('');
  return `<ul class="messages">${items}</ul>`;
}

function enteteHtml(e: EntreeRendu): string {
  const simulation = e.simulation
    ? `<p class="simulation">${bilingue(e.simulation.fr, e.simulation.en)}</p>`
    : '';
  const maj =
    e.etat !== 'injoignable' && e.heureSync
      ? `<span class="maj">Mis à jour à ${echapper(e.heureSync)} · <span lang="en">Updated ${echapper(e.heureSync)}</span></span>`
      : '';
  return `${simulation}<header class="entete"><h1>${bilingue('Horaires en direct', 'Live timetable')}</h1><p class="date"><span class="jour">${echapper(e.dateLongue)}</span>${maj}</p></header>`;
}

/**
 * Bloc de repli : première ligne française en titre, les suivantes dessous,
 * puis l'anglais. Pour l'intersaison : « …fermé pour l'intersaison. » en
 * titre, « Réouverture le … » dessous.
 */
function repliHtml(
  fr: readonly string[],
  en: readonly string[],
  url: string | null,
  classe = '',
): string {
  const [titre = '', ...suite] = fr;
  const lignesFr = suite.map((l) => `<p>${echapper(l)}</p>`).join('');
  const lignesEn = en.map(echapper).join('<br>');
  return `<div class="repli${classe ? ` ${classe}` : ''}" role="status"><p class="titre">${echapper(titre)}</p>${lignesFr}<p class="en" lang="en">${lignesEn}</p>${lienInfos(url)}</div>`;
}

/** Retard, ou suppression, avec son motif dans les deux langues quand il est connu. */
function motifBilingue(params: Params | null, fr: string): string {
  const en = params?.motifs.find((m) => m.fr === fr)?.en;
  return en ? `${fr} / ${en}` : fr;
}

function ligneDepart(
  p: PassageGare,
  e: EntreeRendu,
  grille: Grille,
  trains: Map<number, TrainJour>,
  nomGare: (id: GareId) => string,
): string {
  const supprime = p.statut === 'supprime';
  const retard = p.statut === 'retard';
  const machine = e.params?.machines.find((m) => m.nom === p.rame) ?? {
    ...RAME_INCONNUE,
    nom: p.rame,
  };

  // Montée LIMITÉE avant son terminus de grille (décision de l'exploitant du
  // 20/10/2026) : la destination et la mention prennent l'orange du RETARD, la
  // mention en gras — la perturbation doit se voir. Le rouge reste réservé à
  // « Supprimé » et « Complet ». Un train supprimé garde son seul barré.
  const limitee = !supprime && p.terminusExceptionnel && p.sens === 'montee';
  // …et à la gare où elle s'arrête, sa ligne est une ARRIVÉE : heure
  // d'arrivée, pas de compte à rebours, pas de « PARTI ».
  const arrivee = arriveeAuTerminusExceptionnel(p);

  const reelle = arrivee ? p.arrivee_s : p.depart_s;
  const theorique = arrivee ? p.arrivee_theorique_s : p.depart_theorique_s;
  const heure =
    retard && reelle !== null
      ? `${formatHeure(reelle)}<s class="theorique" aria-label="${MOTS_EMBED.theorique}">${formatHeure(theorique)}</s>`
      : formatHeure(theorique);

  const statut = supprime
    ? `<span class="statut supp">${bilingue(MOTS_EMBED.supprime.fr, MOTS_EMBED.supprime.en)}</span>`
    : retard
      ? `<span class="statut retard">${bilingue(`${MOTS_EMBED.retard.fr} +${p.retard_min} min`, MOTS_EMBED.retard.en)}</span>`
      : `<span class="statut ok">${bilingue(MOTS_EMBED.aLHeure.fr, MOTS_EMBED.aLHeure.en)}</span>`;

  // Compte à rebours : la MÊME fonction que la case de l'écran de gare, qui
  // dit « PARTI » d'un train encore listé — sans elle, un train parti depuis
  // une minute se lirait comme le prochain.
  let rebours = '';
  if (arrivee) {
    rebours = `<span class="rebours arrivee-terminus">${bilingue(MOT_ARRIVEE.fr, MOT_ARRIVEE.en)}</span>`;
  } else if (!supprime && p.depart_s !== null) {
    const c = compteARebours(
      p.depart_s,
      e.maintenant_s,
      p.arrivee_s,
      e.params?.a_quai_origine_s ?? A_QUAI_ORIGINE_DEFAUT_S,
    );
    const contenu = c.libelle_en
      ? `${echapper(c.libelle)} <span class="en" lang="en">${echapper(c.libelle_en)}</span>`
      : echapper(c.libelle);
    rebours = `<span class="rebours ${c.type}">${contenu}</span>`;
  }

  const mention = mentionCourse({ supprime, acces: p.acces, affluence: p.affluence });
  const pastilleMention = mention
    ? `<span class="mention ${mention}">${echapper(LIBELLE_MENTION[mention].fr)} <span lang="en">${echapper(LIBELLE_MENTION[mention].en)}</span></span>`
    : '';

  // Gares non desservies par un train hors grille : même calcul que l'écran.
  let sansArret = '';
  const train = trains.get(p.numero);
  if (train && horsGrille(train)) {
    try {
      const sautees = garesSautees(
        grille,
        train.sens,
        train.passages.map((x) => x.gare),
      );
      if (sautees.length > 0) {
        sansArret = `${MOTS_EMBED.sansArret}${sautees.map(nomGare).join(' & ')}`;
      }
    } catch {
      // grille inexploitable : on n'invente rien
    }
  }

  // Morceaux de note DÉJÀ échappés : la mention d'alerte porte sa balise.
  const notes: string[] = [];
  const note = (texte: string): void => {
    notes.push(echapper(texte));
  };
  const alerte = (texte: string): void => {
    notes.push(`<b class="alerte">${echapper(texte)}</b>`);
  };
  if (supprime) {
    note(motifBilingue(e.params, p.motif ?? MOTS_EMBED.supprime.fr));
  } else if (arrivee) {
    const vers = terminusDeGrille(grille, p.numero, e.jour?.date ?? e.dateISO);
    const mots = neContinuePas(vers, nomGare(vers));
    alerte(`${mots.fr} / ${mots.en}`);
    if (retard && p.motif) note(motifBilingue(e.params, p.motif));
  } else {
    if (courseFermee(p)) note(MOTS_EMBED.prive);
    note(
      p.express
        ? MOTS_EMBED.express
        : sansArret || (p.sens === 'montee' ? MOTS_EMBED.montee : MOTS_EMBED.descente),
    );
    if (limitee) alerte(MOTS_EMBED.terminusExceptionnel);
    if (p.departConfirme) note(MOTS_EMBED.departConfirme);
    if (p.velos) note(MOTS_EMBED.velos);
    if (retard && p.motif) note(motifBilingue(e.params, p.motif));
  }

  const badge = libelleTrainCourt({ numero: p.numero, nature: p.nature, libelle: p.libelle }, [
    ...trains.values(),
  ]);

  return `<li class="depart${supprime ? ' supprime' : ''}${retard ? ' en-retard' : ''}${arrivee ? ' arrivee-terminus' : ''}">
<span class="heure">${heure}</span>
<span class="corps"><span class="dest"><span class="badge-train">${echapper(badge)}</span> <span class="nom-dest${limitee ? ' alerte' : ''}">${echapper(nomGare(p.destination))}</span>${pastilleMention}${
    p.express ? '<span class="express">EXPRESS</span>' : ''
  }</span><span class="note">${notes.join(' · ')}</span><span class="rame"><span class="pastille" style="${styleRame(machine)}"></span>${echapper(p.rame)}</span></span>
<span class="etat">${rebours}${statut}</span>
</li>`;
}

/**
 * Part de la montée déjà faite à cette gare, de 0 (la plus basse) à 1 (la plus
 * haute) : c'est elle qui pose l'onglet sur la pente du sélecteur. Arrondie à
 * trois décimales — elle part dans un attribut `style`.
 */
export function partDeMontee(onglets: readonly OngletGare[], altitude_m: number): number {
  const altitudes = onglets.map((o) => o.altitude_m);
  const bas = Math.min(...altitudes);
  const etendue = Math.max(...altitudes) - bas;
  if (!(etendue > 0)) return 0;
  return Math.round(((altitude_m - bas) / etendue) * 1000) / 1000;
}

/**
 * LE SÉLECTEUR DE GARE EST LA LIGNE ELLE-MÊME (refonte du 10/11/2026) : six
 * gares posées sur la pente, à l'échelle de leurs altitudes, au lieu de six
 * pastilles en vrac sur deux rangées. On choisit sa gare là où elle est sur la
 * montagne — et l'altitude, qui n'apparaissait nulle part, se lit sous le nom.
 *
 * Les BOUTONS n'ont pas changé : mêmes classes, mêmes attributs, même texte
 * (le nom reste le seul contenu du bouton, c'est lui qu'un lecteur d'écran
 * annonce). La pente tient à deux ajouts : `--alt`, la part de montée, d'où la
 * feuille de style tire la hauteur du point ; et le tracé SVG derrière, aux
 * MÊMES proportions (18 % de marge en bas et en haut, 64 % de course — voir
 * `.onglets` dans embed.css, qui porte les mêmes chiffres).
 */
function ongletsHtml(
  onglets: readonly OngletGare[],
  retenu: GareId | null,
  raisonDe: GareId | null,
): string {
  const pente = (o: OngletGare): string => {
    const part = partDeMontee(onglets, o.altitude_m);
    const altitude = `${o.altitude_m.toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, '\u00a0')}\u00a0m`;
    return ` style="--alt:${part}" data-alt="${echapper(altitude)}"`;
  };
  const boutons = onglets
    .map((o) => {
      if (o.inactif) {
        // `aria-disabled` et NON `disabled` : un bouton `disabled` ne reçoit ni
        // clic ni toucher, et sur téléphone l'infobulle ne se lit jamais. Pas de
        // `data-gare` : rien ne peut en faire l'onglet choisi (`etatApresClic`).
        const raison = `${o.inactif.texte_fr} / ${o.inactif.texte_en}`;
        return `<button type="button" role="tab"${pente(o)} class="onglet inactif" data-inactif="${o.id}" aria-disabled="true" aria-selected="false" title="${echapper(raison)}">${echapper(o.nom)}</button>`;
      }
      const choisi = o.id === retenu;
      return `<button type="button" role="tab"${pente(o)} class="onglet${choisi ? ' choisi' : ''}" data-gare="${o.id}" aria-selected="${choisi}">${echapper(o.nom)}</button>`;
    })
    .join('');
  // Le tracé : un point par gare, au milieu de sa colonne (viewBox de 100 par
  // gare), à la hauteur que la feuille donne au bouton — 18 + 64 × part, en %
  // de la hauteur, comptés depuis le bas.
  const points = onglets
    .map(
      (o, i) =>
        `${i * 100 + 50},${Math.round((82 - 64 * partDeMontee(onglets, o.altitude_m)) * 10) / 10}`,
    )
    .join(' ');
  const voie = `<svg class="onglets-voie" viewBox="0 0 ${onglets.length * 100} 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${points}" /></svg>`;
  // La ligne existe TOUJOURS, vide au repos : une zone `aria-live` doit être
  // en place avant que son texte change pour être annoncée.
  const touche = onglets.find((o) => o.id === raisonDe)?.inactif ?? null;
  const ligne = touche ? bilingue(touche.texte_fr, touche.texte_en) : '';
  return `<nav class="onglets" role="tablist" aria-label="Gares / Stations" style="--gares:${onglets.length}">${voie}${boutons}</nav><p class="raison-inactif" role="status" aria-live="polite">${ligne}</p>`;
}

function bandeauSectionHtml(jour: Jour, nomGare: (id: GareId) => string): string {
  // Même formulation que les écrans et la grille du jour : le message saisi en
  // supervision, à défaut le texte construit sur la section réelle.
  if (sectionComplete(jour)) return '';
  const { debut, fin } = sectionDuJour(jour);
  const defaut = messageTronconDefaut(debut, fin, nomGare);
  const fr = (jour.message_troncon_fr ?? '').trim() || defaut.fr;
  const en = (jour.message_troncon_en ?? '').trim() || defaut.en;
  return `<p class="bandeau-section">${bilingue(fr, en)}</p>`;
}

function departsHtml(
  e: EntreeRendu,
  grille: Grille,
  jour: Jour,
  gare: GareId,
  nomGare: (id: GareId) => string,
): string {
  const d = departsParSens(grille, jour, gare, e.maintenant_s, e.affluence);
  const trains = new Map(trainsDuJour(grille, jour).map((t) => [t.numero, t]));

  if (d.montee.length === 0 && d.descente.length === 0) {
    // Plus aucun départ ici aujourd'hui : la même décision que l'écran de gare
    // (`finDeService`), avec le premier départ du lendemain quand une grille
    // le couvre.
    // La veille d'une journée sans train : jamais « premier départ demain ».
    const demainSansTrain = annonceSansTrain(
      'veille',
      e.params?.jours_sans_exploitation,
      e.grilles ?? [],
      jour.date,
      gare,
    );
    if (demainSansTrain) {
      return `<p class="titre avant-sans-train">${bilingue(MOTS_EMBED.serviceTermine, 'Service ended')}</p>${sansTrainHtml(demainSansTrain)}`;
    }
    const fin = finDeService(grille, jour, gare, e.maintenant_s, e.grilleDemain);
    const demain =
      fin && fin.premierDepart_s !== null
        ? bilingue(
            `Premier départ demain à ${formatHeure(fin.premierDepart_s)}`,
            `First departure tomorrow at ${formatHeure(fin.premierDepart_s)}`,
          )
        : bilingue('Plus de départ aujourd’hui', 'No more departures today');
    return `<div class="fin-service"><p class="titre">${bilingue(MOTS_EMBED.serviceTermine, 'Service ended')}</p><p>${demain}</p></div>`;
  }

  // Le haut de la ligne est celui de la GRILLE du jour : Bellevue en hiver.
  // Une bascule ou une section ne le change pas — ce sont des fermetures du
  // moment, annoncées par leur propre bandeau.
  const sommet = sommetDeLaGrille(grille, jour.date);
  const versLeHaut =
    sommet === 'nid-daigle'
      ? { fr: 'Vers le Nid d’Aigle', en: 'To Nid d’Aigle' }
      : { fr: `Vers ${nomGare(sommet)}`, en: `To ${nomGare(sommet)}` };
  const versLeBas = { fr: 'Vers Le Fayet', en: 'To Le Fayet' };
  const bloc = (sens: Sens, liste: PassageGare[]): string => {
    if (!d.sensDuJour[sens]) return '';
    // Même schéma que l'écran de gare : la DESTINATION en grand (français puis
    // anglais), le sens en plus petit — « Montée / Ascent », « Descente /
    // Descent », les mots de l'écran de gare (`MOTS_EMBED`).
    const vers = sens === 'montee' ? versLeHaut : versLeBas;
    const mot = sens === 'montee' ? MOTS_EMBED.montee : MOTS_EMBED.descente;
    const titre = `${bilingue(vers.fr, vers.en)} <span class="en sens-mot">${echapper(mot)}</span>`;
    const corps =
      liste.length > 0
        ? `<ol class="liste-departs">${liste.map((p) => ligneDepart(p, e, grille, trains, nomGare)).join('')}</ol>`
        : `<p class="vide">${bilingue('Plus de départ aujourd’hui dans ce sens', 'No more departures today in this direction')}</p>`;
    return `<section class="sens sens-${sens}"><h2>${titre}</h2>${corps}</section>`;
  };
  return `<div class="departs">${bloc('montee', d.montee)}${bloc('descente', d.descente)}</div>`;
}

function grilleJourHtml(
  e: EntreeRendu,
  grille: Grille,
  jour: Jour,
  nomGare: (id: GareId) => string,
): string {
  // LE MÊME CODE que `grille.html` (`grille-tableau.ts`) : colonnes triées à
  // l'heure, trains barrés, retards, mentions, gares hors section retirées,
  // position des trains (à quai, ou à mi-chemin entre deux gares).
  // UNE différence, voulue : AUCUNE colonne éclairée (`sansProchain`). Le
  // « prochain départ » est affaire de la vue des départs d'une gare ; la
  // grille complète se lit comme un horaire, sans colonne rouge.
  const ctx = {
    grille,
    jour,
    gare: null,
    machines: e.params?.machines ?? [],
    affluence: e.affluence,
    sansProchain: true,
  };
  const positions = new Map(
    positionsTrains(grille, jour, e.maintenant_s).map((p) => [p.numero, p]),
  );
  // Mêmes titres que `grille.html`, par la même fonction : la section du
  // jour, coupée au sommet de la grille (Bellevue en hiver).
  const titres = titresDesSens(grille, jour, nomGare);
  const tableau = (sens: Sens): string => {
    const titre = titres[sens];
    return `<section class="sens-jour"><h2>${titre}</h2><div class="defile" tabindex="0"><table class="grille">${tableHtml(ctx, sens, e.maintenant_s, positions)}</table></div></section>`;
  };
  const rames = (e.params?.machines ?? [])
    .filter((m) => m.en_service)
    .map(
      (m) =>
        `<span class="item"><span class="pastille" style="${styleRame(m)}"></span>${echapper(m.nom)}</span>`,
    )
    .join('');
  const legende = `<p class="legende">${rames}<span class="item">| ${bilingue('express sans arrêt', 'non-stop')}</span><span class="item retard">${bilingue('retard', 'delay')}</span><span class="item supp">${bilingue('supprimé', 'cancelled')}</span><span class="item"><span class="train-pos"></span>${bilingue('en ligne', 'running')}</span></p>`;
  return `<div class="jour-complet">${tableau('montee')}${tableau('descente')}${legende}</div>`;
}

/** Le contenu ENTIER de la page, dans l'état décidé. */
export function rendEmbed(e: EntreeRendu): string {
  const entete = enteteHtml(e);
  const badge = e.badge ? `<p class="fraicheur">${echapper(e.badge)}</p>` : '';

  if (e.etat === 'injoignable') {
    return `${entete}${repliHtml([MESSAGES_REPLI.injoignable.fr], [MESSAGES_REPLI.injoignable.en], e.urlInfos)}`;
  }
  if (e.etat === 'sans-grille' || !e.grille || !e.jour) {
    // PAS DE MESSAGES sans grille — la règle de l'écran de gare hors saison,
    // et pour sa raison : un message de saison SANS ÉCHÉANCE continuerait
    // d'être annoncé. Constaté sur la base de TEST le 15/10/2026, date sans
    // grille : « Tronçon Bellevue – Nid d'Aigle fermé pour raisons
    // météorologiques », message d'été jamais désactivé, s'affichait
    // au-dessus de « Horaires pas encore disponibles en ligne ». La page
    // d'informations du site (le lien ci-dessous) est l'endroit des annonces
    // de saison. Intersaison comprise : son annonce est le message lui-même.
    //
    // Le texte vient de `messageSansHoraires`, la fonction même dont la
    // supervision tire sa phrase d'aperçu : « fermé pour l'intersaison » SEULEMENT
    // si la date tombe strictement entre deux périodes déclarées, le message
    // neutre partout ailleurs.
    const m = messageSansHoraires(e.params?.periodes_exploitation ?? [], e.dateISO);
    return `${entete}${repliHtml(m.fr, m.en, e.urlInfos, m.intersaison ? 'intersaison' : '')}`;
  }

  const grille = e.grille;
  const jour = e.jour;
  const nomGare = (id: GareId): string => grille.gares.find((g) => g.id === id)?.nom ?? id;
  // Journée sans aucun train, déclarée en supervision : ni onglets ni horaires.
  const sansTrain = annonceSansTrain(
    'jour',
    e.params?.jours_sans_exploitation,
    e.grilles ?? [],
    jour.date,
    e.gareUrl,
  );
  if (sansTrain) return `${entete}${badge}${messagesHtml(e)}${sansTrainHtml(sansTrain)}`;

  const onglets = ongletsGares(grille, jour, e.maintenant_s);
  const retenu = ongletRetenu(onglets, e.ongletDemande);

  const section = bandeauSectionHtml(jour, nomGare);
  if (e.vue === 'jour') {
    // Grille complète : les messages restent en tête, comme sur l'écran — on
    // la consulte en entier, il n'y a pas de « premier horaire » à protéger.
    return `${entete}${badge}${messagesHtml(e)}${section}${grilleJourHtml(e, grille, jour, nomGare)}`;
  }
  const departs = retenu ? departsHtml(e, grille, jour, retenu, nomGare) : '';
  return `${entete}${badge}${messagesHtml(e, 'importants')}${section}${ongletsHtml(onglets, retenu, e.raisonDe)}${departs}${messagesHtml(e, 'ordinaires')}`;
}
