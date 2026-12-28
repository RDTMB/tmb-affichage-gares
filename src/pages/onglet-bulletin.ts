// Onglet « Bulletin journalier » de la supervision (docs/01 §2.13).
//
// Chargé À LA DEMANDE (import dynamique au premier clic sur l'onglet) : ni
// ce fichier, ni le lecteur Excel, ni l'écriture Word, ni le gabarit
// n'entrent dans les bundles des écrans — ni même dans le chargement initial
// de la supervision.
//
// CE QUE FAIT L'ONGLET, ET CE QU'IL NE FAIT PAS.
//  - Il LIT la journée publiée (`getJour`, sans jamais la créer), l'affluence,
//    le planning importé, la table des roulements ; il recalcule B, C, D, F
//    à chaque ouverture et à chaque export (src/core/bulletin.ts).
//  - Il n'ÉCRIT que dans `bulletins`, `planning_affectations` et
//    `roulements`. Il ne touche JAMAIS `circulations`, `jours` ni
//    `affluence` : rien de ce qu'il écrit n'atteint un écran. Enregistrement
//    à la saisie, avec anti-rebond.
//  - UNIQUE EXCEPTION (décision de l'exploitant du 13/12/2026) : le choix des
//    MACHINES DU JOUR de la rubrique C. Ce n'est pas ce fichier qui l'écrit :
//    le contrôle est servi par la supervision (`ctx.machines`), et le choix
//    passe par SON brouillon et SA barre « Publier », comme dans l'onglet
//    Circulations. Le bulletin ne publie rien lui-même. Jour À VENIR : la
//    supervision enregistre le choix aussitôt (28/12/2026).
//  - C et D suivent le choix TOUT DE SUITE (retouches du 13/12/2026) : elles
//    se calculent sur la journée publiée + machines et rames EN ATTENTE
//    (`jourDuBulletin`), et une mention dit « non publié » tant que c'est le
//    cas. Le Word imprime ce que l'onglet affiche. B et F, elles, ne lisent
//    que la journée PUBLIÉE.
//  - La caisse (`bulletin.lire`) voit tout en lecture seule et télécharge le
//    Word ; la base lui refuse toute écriture de toute façon (RLS).
import {
  changementsDepuisExport,
  composerBulletin,
  DOSSIER_BULLETINS,
  jourDuBulletin,
  donneesWord,
  instantane,
  LIBELLE_SERVICE,
  LIBELLES_ROULEMENTS,
  cleGareF,
  NOM_GARE_BULLETIN,
  nomFichierBulletin,
  ROULEMENTS_LIBRES,
  saisieVide,
  trainsRoulementDepuisTexte,
  trainsRoulementEnTexte,
  type BulletinCompose,
} from '../core/bulletin';
import { grillePourJour, sectionComplete } from '../core/horaires';
import {
  LIGNE_VIDE,
  lirePlanningExploitation,
  type LecturePlanning,
} from '../core/planning-exploitation';
import { aLeDroit } from '../core/roles';
import type {
  AffectationPlanning,
  Affluence,
  Consigne,
  EquipeConsigne,
  Grille,
  Jour,
  LigneEquipage,
  Machine,
  Profil,
  Role,
  Roulement,
  SaisieBulletin,
  ServiceBulletin,
} from '../core/types';
import { EQUIPES_CONSIGNES, garesDesGrilles, SERVICES_BULLETIN } from '../core/types';
import type { DataProvider } from '../data/provider';
import { contenuSigne } from '../core/bulletin-feuille';
import { memorisePhrase, phrasesCourantes, posePhrase } from '../core/bulletin-phrases';
import { basculeRouge, segmentsRouge } from '../core/bulletin-texte-rouge';
import { echapper } from './affichage-commun';
import { initEditeurFeuille, type Editeur } from './bulletin-editeur';
import type { EditionFeuille } from '../core/bulletin-feuille';
import {
  CLE_REPLIS,
  cleSection,
  estSectionFeuille,
  dateHeureLongue,
  iconeTelecharger,
  htmlVerrou,
  initAnnexe,
  replisDepuisTexte,
  type Annexe,
  type EntreesRendu,
} from './bulletin-annexe';
import { decaleDate, htmlBarreDate } from './barre-date';
import {
  brancheChoixMachines,
  htmlChoixMachines,
  jourAvecMachinesReprises,
  premierGesteMachines,
  type GesteMachines,
  type VueChoixMachines,
} from './choix-machines';
import { initiales } from './supervision-logique';

/** Initiales du profil, réduites aux LETTRES (« Supervision (démo) » → « S », pas « S( »). */
function initialesProfil(profil: Profil | null): string {
  return initiales(profil).replace(/[^\p{L}]/gu, '');
}

export interface ContexteBulletin {
  provider: DataProvider;
  /** Conteneur de l'onglet (section `t-bulletin`). */
  racine: HTMLElement;
  toast: (texte: string) => void;
  erreurVersToast: (erreur: unknown) => void;
  roles: () => readonly Role[];
  profil: () => Profil | null;
  /** « AAAA-MM-JJ » décalé de n jours, fuseau Europe/Paris. */
  dateDecalee: (jours: number) => string;
  /** Date à ouvrir d'abord (lien du courriel « à signer ») ; sinon demain. */
  dateInitiale?: string | null;
  /**
   * Machines du jour (rubrique C) : vue et gestes servis par la supervision,
   * qui tient le brouillon et la barre « Publier ». `base` = la journée lue
   * EN BASE par cet onglet. Absent : la rubrique C reste en lecture.
   */
  machines?: {
    vue: (base: Jour) => VueChoixMachines;
    /** Rend la journée relue en base si le choix a été ENREGISTRÉ (jour à venir), sinon null. */
    geste: (base: Jour, g: GesteMachines | 'recalcule') => Promise<Jour | null>;
    /** La même journée, brouillon de la supervision appliqué. */
    jour: (base: Jour) => Jour;
  };
  /** Logo de l'en-tête de la feuille (`data:` inliné au build). */
  logo?: string;
}

export interface OngletBulletin {
  /** À appeler à chaque ouverture de l'onglet : relit tout. */
  ouvrir(): Promise<void>;
  /** Un autre poste a pu écrire : relit, et ne redessine que si ça change. */
  actualise(): Promise<void>;
}

const LIBELLE_EQUIPE: Record<EquipeConsigne, string> = {
  ol: 'OL',
  conducteurs: 'Conducteurs',
  chefs_de_bord: 'Chefs de bord',
  caisses: 'Caisses',
  agents_de_gare: 'Agents de gare',
  pm: 'PM1/PM2',
};

/** Délai de l'anti-rebond d'enregistrement (même ordre que l'onglet Bandeau). */
const ANTI_REBOND_MS = 800;

/** Journées lues après la date pour dater une fermeture (rubrique B). */
const HORIZON_FERMETURE_JOURS = 31;

function dateCourteFr(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;
}

/**
 * Tout ce que l'onglet LIT pour une date. N'ÉCRIT RIEN : `getJour` SANS
 * `creerSiAbsent` — regarder un bulletin ne doit jamais ouvrir une journée
 * (défaut du 08/09/2026 : une alerte « journée non confirmée » détruite en
 * la regardant). Seul un geste volontaire sur les machines l'ouvre
 * (`premierGesteMachines`, décision de l'exploitant du 13/12/2026).
 */
export async function lectureBulletin(
  p: DataProvider,
  date: string,
): Promise<{
  grilles: Grille[];
  jour: Jour;
  affluence: Affluence[];
  machines: Machine[];
  affectations: AffectationPlanning[];
  /** Planning de la VEILLE : le bulletin de J se signe à J-1 (visa attendu). */
  affectationsVeille: AffectationPlanning[];
  roulements: Roulement[];
  saisie: SaisieBulletin | null;
  veille: SaisieBulletin | null;
  suivants: Jour[];
  /**
   * Journée pas encore ouverte : machines qu'elle reprendrait à sa création
   * (LUES, jamais écrites). null = journée ouverte, hors saison, ou aucune.
   */
  reprises: string[] | null;
}> {
  const [grilles, j, aff, par, affs, roul, s, v] = await Promise.all([
    p.getGrilles(),
    p.getJour(date, { avecCommanditaire: true }),
    p.getAffluence(date),
    p.getParams(),
    p.listAffectationsPlanning(decaleDate(date, -1), date),
    p.listRoulements(),
    p.getBulletin(date),
    p.getBulletinPrecedent(date),
  ]);
  let suivants: Jour[] = [];
  if (!j.hors_saison && !sectionComplete(j)) {
    // Une fermeture : on lit les journées DÉJÀ ENREGISTRÉES qui suivent, pour
    // en dater la fin. Rien d'enregistré = aucune date écrite.
    const dates = await p.listJoursGeneres(
      decaleDate(date, 1),
      decaleDate(date, HORIZON_FERMETURE_JOURS),
    );
    suivants = await Promise.all(dates.map((d) => p.getJour(d)));
  }
  const reprises =
    j.enregistre === false && !j.hors_saison ? await p.getMachinesAReprendre(date) : null;
  return {
    grilles,
    jour: j,
    affluence: aff,
    machines: par.machines,
    affectations: affs.filter((a) => a.date === date),
    affectationsVeille: affs.filter((a) => a.date !== date),
    roulements: roul,
    saisie: s,
    veille: v,
    suivants,
    reprises,
  };
}

export function initOngletBulletin(ctx: ContexteBulletin): OngletBulletin {
  let date = ctx.dateInitiale ?? ctx.dateDecalee(1); // demain par défaut, comme l'outil d'août
  let saisie: SaisieBulletin = saisieVide(date);
  let veille: SaisieBulletin | null = null;
  let grille: Grille | null = null;
  let jour: Jour | null = null;
  let suivants: Jour[] = [];
  let affluence: Affluence[] = [];
  let machines: Machine[] = [];
  let affectations: AffectationPlanning[] = [];
  let affectationsVeille: AffectationPlanning[] = [];
  let roulements: Roulement[] = [];
  let compose: BulletinCompose | null = null;
  /** C et D sont calculées sur des machines ou des rames NON PUBLIÉES. */
  let enAttente = false;
  /**
   * Journée pas encore ouverte, montrée avec les machines qu'elle reprendra
   * de la veille (décision de l'exploitant du 13/12/2026).
   */
  let repriseVeille = false;
  let initialesSaisies: string | null = null;
  let lecture: { resultat: LecturePlanning; fichier: string } | null = null;
  let minuterie = 0;
  let chargement = 0;
  /** Lectures en cours : l'actualisation automatique ne double jamais un geste. */
  let lecturesEnCours = 0;
  /**
   * Compte les saisies et les enregistrements de CE poste. Une relecture
   * automatique partie avant l'un d'eux rapporte un état dépassé : on la jette.
   */
  let gestes = 0;
  let enregistrements = 0;
  /** Échec d'ouverture de la journée, dit dans la ligne d'information du contrôle. */
  let erreurOuverture: { date: string; texte: string } | null = null;
  /** Une ouverture est en cours : les gestes suivants attendent qu'elle aboutisse. */
  let ouvertureEnCours = false;

  const peutEcrire = (): boolean => aLeDroit(ctx.roles(), 'bulletin');

  /**
   * VERROU DU BULLETIN SIGNÉ (décision de l'exploitant du 18/12/2026). Un
   * bulletin signé ne se modifie plus sans un geste volontaire, prévenu : « il
   * est déjà signé, il faudra le re-signer ». `deverrouille` = la date dont le
   * verrou a été levé ; `confirmation` = l'avertissement est affiché.
   */
  /** Choix du poste : section → repliée ou non. Sans choix, voir `estRepliee`. */
  const replis = ((): Map<string, boolean> => {
    try {
      return replisDepuisTexte(localStorage.getItem(CLE_REPLIS));
    } catch {
      return new Map<string, boolean>();
    }
  })();
  /**
   * PLIÉES PAR DÉFAUT, sauf la feuille (demande de l'exploitant du
   * 20/12/2026) : l'onglet s'ouvre sur ce qui s'imprime. Une section ouverte
   * ou refermée à la main garde ensuite l'état choisi sur ce poste.
   */
  const estRepliee = (cle: string): boolean => replis.get(cle) ?? !estSectionFeuille(cle);
  /** Une saisie attend d'être enregistrée. */
  let aEnregistrer = false;
  let deverrouille: string | null = null;
  /**
   * Dernière sélection faite dans un champ de B ou de D : le bouton « Rouge »
   * agit sur elle (demande de l'exploitant du 20/12/2026).
   */
  let selectionRouge: { id: string; debut: number; fin: number } | null = null;
  /** L'éditeur des cases de la feuille (21/12/2026). */
  let editeur: Editeur | null = null;
  let confirmation = false;
  const signe = (): boolean => annexe?.estSigne(date) ?? false;
  /**
   * Signé ET journée commencée (dès minuit, décision du 21/12/2026) : verrou
   * définitif, tenu par la base.
   */
  const fige = (): boolean => signe() && date <= ctx.dateDecalee(0);
  const verrouille = (): boolean => signe() && (fige() || deverrouille !== date);
  /** Écrire le CONTENU : le droit, et pas de verrou. */
  const peutModifier = (): boolean => peutEcrire() && !verrouille();

  // -------------------------------------------------------------------------
  // Données
  // -------------------------------------------------------------------------

  /**
   * Lit tout pour `date`. false = une autre date a été choisie entre-temps, ou
   * `garde` refuse ce qui vient d'être lu : rien n'est alors remplacé.
   */
  async function charge(garde: () => boolean = () => true): Promise<boolean> {
    const ticket = ++chargement;
    lecturesEnCours++;
    let lu: Awaited<ReturnType<typeof lectureBulletin>>;
    try {
      // Dossiers et visa se lisent en même temps ; leur échec n'est jamais
      // celui du bulletin (`charge` de l'annexe ne lève pas).
      [lu] = await Promise.all([lectureBulletin(ctx.provider, date), annexe?.charge(date)]);
    } finally {
      lecturesEnCours--;
    }
    if (ticket !== chargement) return false; // une autre date a été choisie entre-temps
    if (!garde()) return false;
    const j = lu.jour;
    grille = j.hors_saison ? null : grillePourJour(lu.grilles, j);
    // « Ce qu'on voit est ce qu'on obtient » : une journée d'aujourd'hui ou à
    // venir, pas encore ouverte, se montre avec les machines qu'elle
    // reprendra à sa création, et les rames qui en découlent. Calcul pur :
    // rien n'est écrit, la journée reste non ouverte. Date passée : rien de
    // repris, on ne fabrique pas d'historique.
    repriseVeille =
      !j.hors_saison &&
      grille !== null &&
      lu.reprises !== null &&
      lu.reprises.length > 0 &&
      date >= ctx.dateDecalee(0);
    jour = j.hors_saison
      ? null
      : repriseVeille && grille && lu.reprises
        ? jourAvecMachinesReprises(grille, j, lu.reprises)
        : j;
    affluence = lu.affluence;
    machines = lu.machines;
    affectations = lu.affectations;
    affectationsVeille = lu.affectationsVeille;
    roulements = lu.roulements;
    saisie = lu.saisie ?? saisieVide(date);
    veille = lu.veille;
    suivants = lu.suivants;
    return true;
  }

  /** La vue servie par la supervision, avec l'échec d'ouverture s'il y en a un. */
  function vueMachines(pilote: NonNullable<ContexteBulletin['machines']>, base: Jour) {
    const v = pilote.vue(base);
    return erreurOuverture && erreurOuverture.date === base.date
      ? { ...v, info: erreurOuverture.texte }
      : v;
  }

  /**
   * Geste sur le contrôle des machines. Journée pas encore ouverte (`aOuvrir`) :
   * ce geste VOLONTAIRE l'ouvre d'abord, par le chemin de Circulations, puis
   * s'applique au brouillon de la journée créée ; l'onglet se relit (B, C, D
   * et F sur la journée ouverte). Aucune fenêtre : un échec se lit dans la
   * ligne d'information du contrôle.
   */
  async function gesteSurMachines(g: GesteMachines | 'recalcule' | 'ouvre'): Promise<void> {
    const pilote = ctx.machines;
    const base = jour;
    if (!pilote || !base || ouvertureEnCours) return;
    if (!pilote.vue(base).aOuvrir) {
      if (g === 'ouvre') return;
      lieLesPhrases();
      const ecriture = pilote.geste(base, g);
      rendu(); // C et D suivent tout de suite, avant l'enregistrement
      await suitMachines(base.date, ecriture);
      return;
    }
    const dateGeste = base.date;
    ouvertureEnCours = true;
    erreurOuverture = null;
    let ecriture: Promise<Jour | null> = Promise.resolve(null);
    try {
      const r = await premierGesteMachines(ctx.provider, dateGeste, g, (ouverte, geste) => {
        // La date a changé pendant l'ouverture : le geste ne suit pas.
        if (date === dateGeste) ecriture = pilote.geste(ouverte, geste);
      });
      if (r.erreur) erreurOuverture = { date: dateGeste, texte: r.erreur };
      else ctx.toast(`Journée du ${dateCourteFr(dateGeste)} ouverte.`);
      await ecriture;
    } finally {
      ouvertureEnCours = false;
    }
    if (date !== dateGeste) return;
    // Relecture : la journée vient d'être créée (ou pas) en base.
    if (!(await charge())) return;
    rendu();
  }

  /**
   * Une ligne R* complétée avant le 28/12/2026 est enregistrée en toutes
   * lettres : juste avant que les machines changent, sa phrase du jour devient
   * liée, sinon elle garderait l'ancienne machine.
   */
  function lieLesPhrases(): void {
    if (!peutModifier()) return;
    let change = false;
    for (const l of compose?.d ?? []) {
      const texte = saisie.lignes_d[l.libelle];
      if (l.libre || texte === undefined) continue;
      const memo = memorisePhrase(texte, l.phrase);
      if (memo === texte) continue;
      if (memo === '') delete saisie.lignes_d[l.libelle];
      else saisie.lignes_d[l.libelle] = memo;
      change = true;
    }
    if (change) enregistreMaintenant();
  }

  /**
   * Machines d'un jour à venir : elles s'enregistrent sans « Publier »
   * (28/12/2026). L'onglet repart de la journée écrite, et relit le visa — la
   * base retire la signature d'un bulletin dont les machines changent.
   */
  async function suitMachines(dateGeste: string, ecriture: Promise<Jour | null>): Promise<void> {
    gestes++;
    enregistrements++;
    let ecrit: Jour | null;
    try {
      ecrit = await ecriture;
    } finally {
      enregistrements--;
      gestes++;
    }
    if (date !== dateGeste) return;
    if (ecrit) {
      jour = ecrit;
      await annexe?.apresEnregistrement(dateGeste);
    }
    if (date === dateGeste) rendu();
  }

  function recompose(): void {
    // Machines et rames EN ATTENTE superposées à la journée publiée : C et D
    // suivent le choix des machines sans attendre « Publier ».
    const calcul = jourDuBulletin(jour, jour && ctx.machines ? ctx.machines.jour(jour) : null);
    enAttente = calcul !== jour && !(jour && ctx.machines && ctx.machines.vue(jour).enregistrement);
    compose = composerBulletin({
      date,
      grille,
      jour: calcul,
      suivants,
      affluence,
      machines,
      affectations,
      affectationsVeille,
      roulements,
      saisie,
      veille,
    });
  }

  /** Ce que la feuille reçoit : exactement ce que le Word imprimerait maintenant. */
  /**
   * Cases de la feuille modifiables (21/12/2026) : chacune pointe le champ de
   * rubrique qu'elle pilote, dans l'ordre exact des lignes que la feuille
   * imprime (mêmes filtres que `donneesWord` et `htmlFeuille`).
   */
  function editionFeuille(b: BulletinCompose): EditionFeuille | undefined {
    if (!peutModifier()) return undefined;
    return {
      a: b.equipage
        .filter((l) => l.ligne !== 'autre' || (l.valeur !== '' && l.valeur !== LIGNE_VIDE))
        .map((l) => ({ champ: `bj-a-${l.ligne}`, main: Boolean(saisie.equipage[l.ligne]) })),
      b: { champ: 'bj-b', main: saisie.texte_b !== null },
      c: editionMachines(b),
      d: b.d.map((l, k) => ({
        champ: `bj-d-${k}`,
        main: l.libre || saisie.lignes_d[l.libelle] !== undefined,
      })),
      e: Object.fromEntries(
        EQUIPES_CONSIGNES.map((q) => [
          q,
          b.consignes[q]
            .map((c, k) => ({ c, k }))
            .filter((x) => x.c.texte.trim() !== '')
            .map((x) => ({ champ: `bj-e-${q}-${x.k}`, main: true })),
        ]),
      ),
      f: b.f.map((l) => ({
        texte: { champ: `bj-f-${l.numero}`, main: l.note !== '' },
        gare: { champ: `bj-fg-${l.numero}`, main: l.gareChoisie !== '' },
      })),
    };
  }

  /** Rubrique C : chaque ligne pilote la liste du contrôle des machines du jour. */
  function editionMachines(b: BulletinCompose): EditionFeuille['c'] {
    if (!ctx.machines || !jour) return undefined;
    const v = ctx.machines.vue(jour);
    if (v.lectureSeule) return undefined;
    const choisies = v.choisies ?? [];
    return {
      lignes: b.c.map((_l, k) =>
        choisies.length === b.c.length ? { champ: `bj-cm-rang-${k}` } : null,
      ),
      // Pas encore choisies : les lignes imprimées se déduisent des rames, et
      // le premier choix les remplace. Le bouton le dit.
      ajout: !v.machines.some((m) => m.en_service && !choisies.includes(m.nom))
        ? ''
        : choisies.length === 0
          ? 'choisir les machines'
          : '+ machine',
    };
  }

  function entreesFeuille(b: BulletinCompose): EntreesRendu {
    return {
      date,
      donnees: donneesWord(b, date),
      edition: editionFeuille(b),
      machines,
      enAttente,
      enModification: deverrouille === date && !fige(),
      fige: fige(),
    };
  }

  function enregistreBientot(): void {
    if (!peutModifier()) return;
    // La feuille suit la saisie TOUT DE SUITE : elle n'attend ni l'anti-rebond
    // ni l'aller-retour en base (défaut constaté le 18/12/2026).
    aEnregistrer = true;
    gestes++;
    recompose();
    if (compose) annexe?.rendFeuille(entreesFeuille(compose));
    window.clearTimeout(minuterie);
    minuterie = window.setTimeout(() => void enregistre(), ANTI_REBOND_MS);
  }

  async function enregistre(force = false): Promise<void> {
    window.clearTimeout(minuterie);
    if (!peutEcrire()) return;
    // Rien de saisi : rien à écrire. Sans cela, REGARDER une journée créait
    // son bulletin en quittant la date, et la liste des dossiers l'annonçait
    // « à signer » (constaté le 18/12/2026). `force` : la signature exige un
    // bulletin enregistré, même vierge.
    if (!force && !aEnregistrer) return;
    const attendait = aEnregistrer;
    gestes++;
    enregistrements++;
    try {
      aEnregistrer = false;
      await ctx.provider.saveBulletin(saisie);
      const etat = ctx.racine.querySelector('#bj-etat');
      if (etat) etat.textContent = 'Enregistré';
      // Modifier un bulletin signé retire la signature : l'annexe relit.
      void annexe?.apresEnregistrement(saisie.date);
    } catch (erreur) {
      // Échec : la saisie attend toujours.
      aEnregistrer = aEnregistrer || attendait;
      ctx.erreurVersToast(erreur);
    } finally {
      enregistrements--;
      gestes++;
    }
  }

  /** Un geste volontaire (service, consigne ajoutée ou retirée…) : on écrit tout de suite. */
  function enregistreMaintenant(): void {
    if (!peutModifier()) return;
    aEnregistrer = true;
    gestes++;
    void enregistre();
  }

  // -------------------------------------------------------------------------
  // Rendu
  // -------------------------------------------------------------------------

  function champ(
    id: string,
    valeur: string,
    options: {
      placeholder?: string;
      deduit?: boolean;
      lignes?: number;
      /** Champ à retours à la ligne, haut comme son texte (rubrique D). */
      multiligne?: boolean;
    } = {},
  ): string {
    const lecture = peutModifier() ? '' : ' disabled';
    const classe = options.deduit ? ' class="bj-deduit"' : '';
    const ph = options.placeholder ? ` placeholder="${echapper(options.placeholder)}"` : '';
    if (options.multiligne) {
      const lignes = Math.max(1, valeur.split('\n').length);
      return `<textarea id="${id}" rows="${lignes}" class="bj-multiligne${options.deduit ? ' bj-deduit' : ''}"${ph}${lecture}>${echapper(valeur)}</textarea>`;
    }
    if (options.lignes && options.lignes > 1) {
      return `<textarea id="${id}" rows="${options.lignes}"${classe}${ph}${lecture}>${echapper(valeur)}</textarea>`;
    }
    return `<input type="text" id="${id}" value="${echapper(valeur)}"${classe}${ph}${lecture} />`;
  }

  /**
   * Gare de la rubrique F : un CHOIX parmi les gares de la ligne (demande de
   * l'exploitant du 21/12/2026). Sans choix, la gare de départ que donne
   * l'affichage pour une course affrétée, s'il y en a une.
   */
  function choixGare(l: { numero: number; gareChoisie: string; gare: string }): string {
    const lecture = peutModifier() ? '' : ' disabled';
    const parDefaut = l.gareChoisie === '' && l.gare !== '' ? `${l.gare} (affichage)` : '—';
    return `<select id="bj-fg-${l.numero}" aria-label="Gare"${lecture}>
      <option value=""${l.gareChoisie === '' ? ' selected' : ''}>${echapper(parDefaut)}</option>
      ${garesDesGrilles(grille)
        .map(
          (g) =>
            `<option value="${g}"${l.gareChoisie === g ? ' selected' : ''}>${echapper(NOM_GARE_BULLETIN[g])}</option>`,
        )
        .join('')}
    </select>`;
  }

  function marque(differe: boolean, texte: string, bouton: string): string {
    if (!differe) return '';
    return `<span class="bj-differe">${echapper(texte)}</span>${
      peutEcrire()
        ? `<button class="leger bj-reprendre" data-reprendre="${bouton}">Reprendre</button>`
        : ''
    }`;
  }

  /** Ce que la ligne D libre imprimera, quand la table y ajoute une phrase. */
  /** Un texte de B ou de D tel qu'il s'imprime : `[[…]]` en rouge, marques retirées. */
  function htmlRouge(texte: string): string {
    return segmentsRouge(texte)
      .map((x) => {
        const html = echapper(x.texte).replace(/\n/g, '<br>');
        return x.rouge ? `<span class="bj-f-rouge">${html}</span>` : html;
      })
      .join('');
  }

  const BOUTON_ROUGE = (rubrique: 'b' | 'd'): string =>
    `<button class="leger bj-rouge" data-rouge="${rubrique}" title="Sélectionner une phrase ou quelques mots, puis cliquer : la sélection sort en rouge sur le bulletin. Un second clic retire le rouge.">Rouge</button>`;

  function imprime(l: { libre: boolean; texte: string }, base: string): string {
    return l.libre && l.texte !== (base.trim() || LIGNE_VIDE)
      ? `Imprimé : ${htmlRouge(l.texte)}`
      : '';
  }

  /**
   * Met à jour les marques « diffère » et la ligne « Imprimé » SANS redessiner
   * les champs. Un redessin complet à la sortie d'un champ remplaçait le
   * bouton que l'agent était en train de cliquer : le premier clic sur
   * « Télécharger le Word » se perdait (relevé au navigateur le 13/12/2026).
   */
  function majMarques(): void {
    recompose();
    const b = compose;
    if (!b) return;
    const r = ctx.racine;
    for (const l of b.equipage) {
      const cellule = r.querySelector(`#bj-ma-${l.ligne}`);
      if (cellule) cellule.innerHTML = marque(l.differe, 'diffère du planning', `a-${l.ligne}`);
      r.querySelector(`#bj-a-${l.ligne}`)?.classList.toggle('bj-deduit', !saisie.equipage[l.ligne]);
    }
    b.d.forEach((l, k) => {
      const base = l.libre ? (saisie.lignes_d[l.libelle] ?? veille?.lignes_d[l.libelle] ?? '') : '';
      const cellule = r.querySelector(`#bj-md-${k}`);
      if (cellule) cellule.innerHTML = marque(l.differe, 'diffère de l’affichage', `d-${k}`);
      const ligne = r.querySelector(`#bj-di-${k}`);
      if (ligne) ligne.innerHTML = imprime(l, base);
      if (!l.libre) {
        r.querySelector(`#bj-d-${k}`)?.classList.toggle(
          'bj-deduit',
          saisie.lignes_d[l.libelle] === undefined,
        );
      }
    });
    brancheReprendre();
  }

  const IDS_BARRE = {
    precedent: 'bj-jour-prec',
    champ: 'bj-date',
    suivant: 'bj-jour-suiv',
    aujourdhui: 'bj-auj',
    demain: 'bj-dem',
  };

  /**
   * Le squelette de l'onglet, posé UNE fois. La barre de date y vit et n'est
   * JAMAIS redessinée : un rendu complet remplaçait le champ date pendant
   * qu'on le tapait au clavier, et la saisie se perdait d'un segment à
   * l'autre (« 20122026 » donnait 2012-12-19, mesuré au navigateur le
   * 13/12/2026). Dans Circulations, le champ est statique : même geste, même
   * résultat, ici aussi. Le reste est redessiné dans les zones prévues.
   */
  let monSquelette: HTMLElement | null = null;
  let annexe: Annexe | null = null;

  function squelette(): void {
    // Le SIEN, pas seulement « un » squelette : une instance réinitialisée
    // ne doit pas réutiliser une barre câblée sur l'ancienne.
    if (monSquelette && ctx.racine.contains(monSquelette)) return;
    ctx.racine.innerHTML = `<div id="bj-squelette">
      <div id="bj-dossiers"></div>
      <div class="carte bj-tete">
        <h2>
          Bulletin journalier
          <span class="sous">préparé depuis la journée publiée et le planning — n’atteint aucun écran</span>
          <span class="sous" id="bj-etat"></span>
        </h2>
        <div class="bj-barre">
          <div class="bj-date">
            <span>Date du bulletin</span>
            <div class="bj-date-rang">${htmlBarreDate(IDS_BARRE, date, ctx.dateDecalee(0), ctx.dateDecalee(1), 'Date du bulletin')}</div>
          </div>
          <div id="bj-verrou"></div>
          <div class="bj-barre-suite" id="bj-barre-suite"></div>
        </div>
        <div id="bj-tete-suite"></div>
      </div>
      <div id="bj-feuille"></div>
      <div id="bj-rubriques"></div>
    </div>`;
    monSquelette = ctx.racine.querySelector<HTMLElement>('#bj-squelette');
    // Replis : UN écouteur pour tout l'onglet, les cartes sont redessinées.
    monSquelette?.addEventListener('click', (e) => {
      const bouton = (e.target as HTMLElement).closest<HTMLElement>('.bj-repli');
      const cle = bouton?.dataset.section;
      if (!cle) return;
      replis.set(cle, !estRepliee(cle));
      try {
        localStorage.setItem(CLE_REPLIS, JSON.stringify(Object.fromEntries(replis)));
      } catch {
        // Stockage indisponible : le repli vaut pour cette visite seulement.
      }
      appliqueReplis();
    });
    // Dossiers, feuille et visa (18/12/2026) : branchés sur CE squelette.
    annexe = initAnnexe({
      provider: ctx.provider,
      zoneDossiers: ctx.racine.querySelector('#bj-dossiers') as HTMLElement,
      zoneFeuille: ctx.racine.querySelector('#bj-feuille') as HTMLElement,
      roles: ctx.roles,
      aujourdhui: () => ctx.dateDecalee(0),
      demain: () => ctx.dateDecalee(1),
      toast: ctx.toast,
      erreurVersToast: ctx.erreurVersToast,
      allerA: (d) => void changeDate(d),
      enregistrer: () => enregistre(true),
      verifieAJour,
      logo: ctx.logo,
      apresRendu: () => {
        appliqueReplis();
        editeur?.marque();
      },
      // Icône de la liste : le Word de N'IMPORTE quel bulletin enregistré. On
      // ouvre sa date, puis on exporte comme le bouton de la barre — un
      // bulletin signé sort tel qu'il a été signé.
      telecharger: (d) => void telechargeDate(d),
      surVisa: (estSigne) => {
        // Signé : le verrou retombe, et les champs se ferment (rendu entier).
        // Signature tombée pendant une saisie : seul le bandeau change, pour
        // ne pas reprendre le curseur à qui écrit.
        if (estSigne) {
          deverrouille = null;
          confirmation = false;
          rendu();
        } else rendVerrou();
      },
    });
    editeur = initEditeurFeuille({
      zoneFeuille: ctx.racine.querySelector('#bj-feuille') as HTMLElement,
      racine: ctx.racine,
      peutModifier,
      toast: ctx.toast,
      surcharge: (champ) => cleSurchargee(champ.replace(/^bj-/, '')),
      reprendre: (champ) => reprendre(champ.replace(/^bj-/, '')),
      phrases: (champ) => {
        const l = /^bj-d-\d+$/.test(champ) ? compose?.d[Number(champ.slice(5))] : undefined;
        return l ? phrasesCourantes({ ...l, machines }) : [];
      },
      pose: (champ, texte, choix) =>
        posePhrase(texte, choix, compose?.d[Number(champ.slice(5))]?.phrase ?? null),
    });
    // Même barre, mêmes gestes que Circulations ; la date reste la SIENNE.
    const r = ctx.racine;
    r.querySelector<HTMLInputElement>('#bj-date')?.addEventListener('change', (e) => {
      const v = (e.target as HTMLInputElement).value;
      if (/^\d{4}-\d{2}-\d{2}$/.test(v)) void changeDate(v);
    });
    r.querySelector('#bj-jour-prec')?.addEventListener(
      'click',
      () => void changeDate(decaleDate(date, -1)),
    );
    r.querySelector('#bj-jour-suiv')?.addEventListener(
      'click',
      () => void changeDate(decaleDate(date, 1)),
    );
    r.querySelector('#bj-auj')?.addEventListener(
      'click',
      () => void changeDate(ctx.dateDecalee(0)),
    );
    r.querySelector('#bj-dem')?.addEventListener(
      'click',
      () => void changeDate(ctx.dateDecalee(1)),
    );
  }

  /** Remet la barre sur `date` (même rôle que `majBarresDate` en Circulations). */
  function majBarreDate(): void {
    const r = ctx.racine;
    const champ = r.querySelector<HTMLInputElement>('#bj-date');
    if (champ && champ.value !== date) champ.value = date;
    r.querySelector('#bj-auj')?.classList.toggle('on', date === ctx.dateDecalee(0));
    r.querySelector('#bj-dem')?.classList.toggle('on', date === ctx.dateDecalee(1));
  }

  /**
   * SECTIONS REPLIABLES (demande de l'exploitant du 18/12/2026) : chaque carte
   * de l'onglet se réduit à son titre pour prendre moins de place. Le choix
   * est gardé sur le poste. Les cartes étant redessinées à chaque rendu, le
   * bouton et l'état sont REPOSÉS après chacun.
   */
  function appliqueReplis(): void {
    ctx.racine
      .querySelectorAll<HTMLElement>('.carte:not(.bj-tete):not(.bj-verrou)')
      .forEach((carte) => {
        const titre = carte.querySelector<HTMLElement>(':scope > h2');
        if (!titre) return;
        let bouton = titre.querySelector<HTMLButtonElement>(':scope > .bj-repli');
        if (!bouton) {
          const cle = cleSection(titre.firstChild?.textContent ?? '');
          if (cle === '') return;
          bouton = document.createElement('button');
          bouton.type = 'button';
          bouton.className = 'bj-repli';
          bouton.dataset.section = cle;
          titre.prepend(bouton);
        }
        const replie = estRepliee(bouton.dataset.section ?? '');
        carte.classList.toggle('bj-replie', replie);
        bouton.setAttribute('aria-expanded', String(!replie));
        bouton.setAttribute(
          'aria-label',
          `${replie ? 'Agrandir' : 'Réduire'} la section ${bouton.dataset.section ?? ''}`,
        );
        bouton.textContent = replie ? '▸' : '▾';
      });
  }

  /** Bandeau du verrou, entre la feuille et les rubriques de saisie. */
  function rendVerrou(): void {
    const zone = ctx.racine.querySelector<HTMLElement>('#bj-verrou');
    if (!zone) return;
    zone.innerHTML = htmlVerrou({
      signe: signe(),
      definitif: fige(),
      deverrouille: deverrouille === date,
      confirmation,
      peutEcrire: peutEcrire(),
      manuel: annexe?.estManuel(date) ?? false,
      aResigner: annexe?.aResigner(date) ?? '',
    });
    zone.querySelector('#bj-deverrouiller')?.addEventListener('click', () => {
      confirmation = true;
      rendVerrou();
    });
    zone.querySelector('#bj-verrou-annuler')?.addEventListener('click', () => {
      confirmation = false;
      rendVerrou();
    });
    zone.querySelector('#bj-verrou-confirmer')?.addEventListener('click', () => {
      deverrouille = date;
      confirmation = false;
      rendu();
    });
  }

  function mentionNonPublie(): string {
    return '<span class="bj-non-publie">non publié : les écrans montrent encore l’ancien choix</span>';
  }

  function sousTitreMachines(publie: string): string {
    if (enAttente) return mentionNonPublie();
    return `<span class="sous">${repriseVeille ? 'reprises de la veille, journée pas encore ouverte' : publie}</span>`;
  }

  function rendu(): void {
    recompose();
    const b = compose;
    if (!b) return;
    const ecrit = peutModifier();
    const focus = document.activeElement instanceof HTMLElement ? document.activeElement.id : '';

    const changements =
      saisie.exporte_le && saisie.export_instantane
        ? changementsDepuisExport(saisie.export_instantane, instantane(b.trains), machines)
        : [];
    const initialesExport = initialesSaisies ?? saisie.redacteur ?? initialesProfil(ctx.profil());
    const nomFichier = nomFichierBulletin(
      ctx.dateDecalee(0),
      initialesExport,
      date,
      annexe?.visaDe(date)?.version ?? 1,
    );

    const avertissements: string[] = [];
    if (!jour)
      avertissements.push('Aucun service ce jour-là : les rubriques B, C, D et F sont vides.');
    else if (jour.enregistre === false) {
      avertissements.push(
        repriseVeille
          ? 'Journée pas encore ouverte en supervision : B et F suivent la grille théorique ; C et D, les machines reprises de la veille.'
          : 'Journée pas encore ouverte en supervision : B, C, D et F suivent la grille théorique.',
      );
    }
    if (affectations.length === 0) {
      avertissements.push(
        'Aucune affectation pour cette date : importez le planning d’exploitation pour remplir la rubrique A.',
      );
    }
    if (b.service === null) {
      avertissements.push('Choisissez le service du jour : les lignes D restent « / » d’ici là.');
    }

    const services = SERVICES_BULLETIN.map(
      (s) =>
        `<option value="${s}"${b.service === s ? ' selected' : ''}>${echapper(LIBELLE_SERVICE[s])}</option>`,
    ).join('');

    squelette();
    majBarreDate();
    // La feuille montre EXACTEMENT ce que le Word imprime (mêmes données).
    annexe?.rend(entreesFeuille(b));
    rendVerrou();
    const etat = ctx.racine.querySelector('#bj-etat');
    if (etat) etat.textContent = '';
    (ctx.racine.querySelector('#bj-barre-suite') as HTMLElement).innerHTML = `
          <label>Service
            <select id="bj-service"${ecrit ? '' : ' disabled'}>
              <option value=""${b.service === null ? ' selected' : ''}>— à choisir —</option>${services}
            </select>
          </label>
          <label>Initiales <input type="text" id="bj-initiales" maxlength="10" value="${echapper(initialesExport)}" /></label>
          ${
            ecrit
              ? `<button class="leger" id="bj-importer">Importer le planning d’exploitation…</button>
                 <input type="file" id="bj-fichier" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden />`
              : ''
          }
          <button class="principal bj-bouton-word" id="bj-word">${iconeTelecharger()} Télécharger le Word</button>
`;
    (ctx.racine.querySelector('#bj-tete-suite') as HTMLElement).innerHTML = `
        <p class="note bj-depot">
          <strong>${echapper(nomFichier)}</strong> — à déposer dans SharePoint,
          <code>${echapper(DOSSIER_BULLETINS)}</code>, dossier du mois (ex. « 1-Décembre 2026 »).
          ${
            saisie.exporte_le
              ? `Dernier export : ${echapper(new Date(saisie.exporte_le).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' }))}${saisie.exporte_par ? ` par ${echapper(saisie.exporte_par)}` : ''}.`
              : 'Jamais exporté.'
          }
        </p>
        ${
          changements.length > 0
            ? `<p class="note bj-alerte">La journée publiée a changé depuis le dernier export (${echapper(changements.join(', '))}). Réexportez le Word.</p>`
            : ''
        }
        ${avertissements.map((a) => `<p class="note bj-avert">${echapper(a)}</p>`).join('')}
        <div id="bj-import"></div>
        <p class="note bj-legende"><span class="bj-deduit-exemple">Texte en italique</span> : déduit de l’affichage ou du planning. Texte droit : saisi à la main.</p>
`;
    (ctx.racine.querySelector('#bj-rubriques') as HTMLElement).innerHTML = `
      <div class="carte">
        <h2>A — Équipages du jour <span class="sous">planning d’exploitation${affectations[0]?.source ? ` « ${echapper(affectations[0].source)} »` : ''}</span></h2>
        <table class="bj-table">
          <thead><tr><th>Affectation</th><th>Nom-Prénom</th><th></th></tr></thead>
          <tbody>${b.equipage
            .map(
              (l) => `<tr>
                <th>${echapper(l.libelle)}</th>
                <td>${champ(
                  `bj-a-${l.ligne}`,
                  l.valeur === LIGNE_VIDE && !saisie.equipage[l.ligne] ? '' : l.valeur,
                  {
                    placeholder: l.ligne === 'autre' ? 'ligne libre' : l.planning,
                    deduit: !saisie.equipage[l.ligne],
                  },
                )}</td>
                <td id="bj-ma-${l.ligne}">${marque(l.differe, 'diffère du planning', `a-${l.ligne}`)}</td>
              </tr>`,
            )
            .join('')}</tbody>
        </table>
      </div>

      <div class="carte">
        <h2>B — Graphique d’exploitation
          ${ecrit ? `<span class="actions">${BOUTON_ROUGE('b')}${saisie.texte_b !== null ? '<button class="leger" data-reprendre="b">Revenir au texte généré</button>' : ''}</span>` : ''}
        </h2>
        <div class="bj-corps">${champ('bj-b', b.b.join('\n'), { lignes: Math.max(3, b.b.length + 1), deduit: saisie.texte_b === null })}</div>
      </div>

      <div class="carte">
        <h2>C — Machines au roulement ${sousTitreMachines('machines du jour publiées')}</h2>
        <div class="bj-corps bj-deduit">${b.c.length > 0 ? b.c.map((l) => `<div>${echapper(l)}</div>`).join('') : '<div>—</div>'}</div>
        ${
          ctx.machines && jour
            ? `<div class="bj-machines" id="bj-machines">${htmlChoixMachines(vueMachines(ctx.machines, jour), 'bj-cm')}</div>
               <p class="note">Choisir les machines recalcule tout de suite les rames de la journée, ici (C et D) et dans Circulations. ${date > ctx.dateDecalee(0) ? 'Jour à venir : c’est enregistré aussitôt, sans « Publier ».' : 'Rien n’atteint les écrans avant « Publier ».'}</p>`
            : ''
        }
      </div>

      <div class="carte">
        <h2>D — Affectations du jour <span class="sous">${b.service ? `service ${echapper(LIBELLE_SERVICE[b.service].toLocaleLowerCase('fr'))}` : 'aucun service choisi'}</span>${enAttente ? ` ${mentionNonPublie()}` : ''}${ecrit ? `<span class="actions">${BOUTON_ROUGE('d')}</span>` : ''}</h2>
        <table class="bj-table">
          <thead><tr><th>Roulement</th><th>Opérations à réaliser</th><th></th></tr></thead>
          <tbody>${b.d
            .map((l, k) => {
              const base = l.libre
                ? (saisie.lignes_d[l.libelle] ?? veille?.lignes_d[l.libelle] ?? '')
                : '';
              return `<tr>
                <th>${echapper(l.libelle)}</th>
                <td>${champ(`bj-d-${k}`, l.libre ? base : l.texte, {
                  placeholder: l.libre ? 'texte libre (repris de la veille)' : l.calcule,
                  deduit: !l.libre && saisie.lignes_d[l.libelle] === undefined,
                  // Retours à la ligne permis (demande de l'exploitant du 20/12/2026).
                  multiligne: true,
                })}
                <div class="bj-imprime" id="bj-di-${k}">${imprime(l, base)}</div></td>
                <td id="bj-md-${k}">${marque(l.differe, 'diffère de l’affichage', `d-${k}`)}</td>
              </tr>`;
            })
            .join('')}</tbody>
        </table>
        <details class="bj-roulements">
          <summary>Roulements — table « roulement → train(s) » par service</summary>
          <p class="note">Un train par virgule, dans l’ordre : le premier qui circule ce jour-là fait la phrase. « T20 descente » pour un train pris à la descente.</p>
          ${SERVICES_BULLETIN.map(
            (s) => `<h3>${echapper(LIBELLE_SERVICE[s])}</h3>
              <table class="bj-table"><tbody>${LIBELLES_ROULEMENTS[s]
                .map((lib) => {
                  const r = roulements.find((x) => x.service === s && x.libelle === lib);
                  return `<tr><th>${echapper(lib)}${ROULEMENTS_LIBRES.has(lib) ? ' <span class="sous">(libre)</span>' : ''}</th>
                    <td><input type="text" data-roulement="${s}|${echapper(lib)}" value="${echapper(trainsRoulementEnTexte(r?.trains ?? []))}"${ecrit && r ? '' : ' disabled'} placeholder="aucun train" /></td></tr>`;
                })
                .join('')}</tbody></table>`,
          ).join('')}
        </details>
      </div>

      <div class="carte">
        <h2>E — Consignes particulières <span class="sous">${b.consignesReprises ? 'reprises du dernier bulletin — ' : ''}cochez « nouvelle » : elle sort en rouge</span></h2>
        <div class="bj-corps">${EQUIPES_CONSIGNES.map(
          (q) => `<div class="bj-equipe">
            <h3>${echapper(LIBELLE_EQUIPE[q])}${q === 'ol' || q === 'pm' ? ' <span class="sous">(imprimée seulement si elle a une consigne)</span>' : ''}</h3>
            ${b.consignes[q]
              .map(
                (c, k) => `<div class="bj-consigne${c.nouvelle ? ' nouvelle' : ''}">
                  ${champ(`bj-e-${q}-${k}`, c.texte, { lignes: 2 })}
                  <label><input type="checkbox" id="bj-en-${q}-${k}"${c.nouvelle ? ' checked' : ''}${ecrit ? '' : ' disabled'} /> nouvelle</label>
                  ${ecrit ? `<button class="leger" data-retire="${q}|${k}">Retirer</button>` : ''}
                </div>`,
              )
              .join('')}
            ${ecrit ? `<button class="leger" data-ajoute="${q}">+ Consigne</button>` : ''}
          </div>`,
        ).join('')}</div>
      </div>

      <div class="carte">
        <h2>F — Groupes et circulations spéciales</h2>
        <table class="bj-table">
          <thead><tr><th>Train</th><th>Gare</th><th>Depuis l’affichage</th><th>Groupe et nombre de personnes</th></tr></thead>
          <tbody>${b.f
            .map(
              (l) => `<tr>
                <th>${echapper(l.train)}</th>
                <td>${choixGare(l)}</td>
                <td class="bj-deduit">${echapper(l.automatique)}</td>
                <td>${champ(`bj-f-${l.numero}`, l.note)}</td>
              </tr>`,
            )
            .join('')}</tbody>
        </table>
        <p class="note">Visa : <strong>${echapper(b.visa || '—')}</strong> (responsable de la veille au planning : FX, sinon JO, sinon OX).</p>
      </div>`;

    if (lecture) rendImport();
    branche();
    // LECTURE SEULE (demande de l'exploitant du 20/12/2026) : qui consulte
    // sans pouvoir écrire ne voit que la feuille et les anciens bulletins —
    // ni rubriques de saisie, ni réglages, ni notes de rédaction. Le Word
    // reste téléchargeable (version papier des gares et des caisses).
    if (!peutEcrire()) {
      for (const id of ['#bj-rubriques', '#bj-tete-suite']) {
        const zone = ctx.racine.querySelector<HTMLElement>(id);
        if (zone) zone.innerHTML = '';
      }
      ctx.racine
        .querySelectorAll<HTMLElement>('#bj-barre-suite > label')
        .forEach((el) => el.remove());
    }
    appliqueReplis();
    if (focus) {
      const el = document.getElementById(focus);
      // Un champ qui a GARDÉ le focus (le champ date, qui n'est pas redessiné)
      // n'est pas re-focalisé : `focus()` sur un champ date déjà actif vide
      // sa saisie en cours — « 12 » tapé au clavier devenait « 02 » (mesuré
      // au navigateur le 13/12/2026).
      if (
        (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) &&
        document.activeElement !== el
      ) {
        el.focus();
        curseurEnFin(el);
      }
    }
  }

  function rendImport(): void {
    const zone = ctx.racine.querySelector('#bj-import');
    if (!zone || !lecture) return;
    const r = lecture.resultat;
    const premiere = r.dates[0];
    const derniere = r.dates[r.dates.length - 1];
    zone.innerHTML = `
      <div class="note bj-compte-rendu">
        <strong>Compte rendu de lecture — ${echapper(lecture.fichier)}</strong>
        <ul>
          <li>Onglets de mois lus : ${r.mois.length > 0 ? echapper(r.mois.join(', ')) : 'aucun'}</li>
          <li>Dates : ${premiere && derniere ? `${dateCourteFr(premiere)} → ${dateCourteFr(derniere)} (${r.dates.length})` : 'aucune'} ; ${r.affectations.length} affectation(s)</li>
          <li>Agents par section : conducteurs ${r.agentsParSection.conducteurs}, chefs de bord ${r.agentsParSection.chefs_de_bord}, caisses ${r.agentsParSection.caisses}, responsables ${r.agentsParSection.responsables}</li>
          <li>Codes inconnus : ${r.codesInconnus.length > 0 ? echapper(r.codesInconnus.map((c) => `${c.code} (${c.nom}, ${dateCourteFr(c.date)})`).join(' ; ')) : 'aucun'}</li>
          <li>Dates sans responsable d’exploitation : ${r.datesSansResponsable.length > 0 ? echapper(r.datesSansResponsable.map(dateCourteFr).join(', ')) : 'aucune'}</li>
        </ul>
        ${r.alertes.map((a) => `<p class="bj-alerte">${echapper(a)}</p>`).join('')}
        <p>L’import remplace les affectations de ces dates, et seulement de celles-là.</p>
        <button class="principal" id="bj-confirmer"${r.dates.length === 0 ? ' disabled' : ''}>Confirmer l’import</button>
        <button class="leger" id="bj-annuler">Annuler</button>
      </div>`;
    zone.querySelector('#bj-confirmer')?.addEventListener('click', () => void confirmeImport());
    zone.querySelector('#bj-annuler')?.addEventListener('click', () => {
      lecture = null;
      zone.innerHTML = '';
    });
  }

  // -------------------------------------------------------------------------
  // Gestes
  // -------------------------------------------------------------------------

  function branche(): void {
    const r = ctx.racine;
    const blocMachines = r.querySelector<HTMLElement>('#bj-machines');
    const pilote = ctx.machines;
    const base = jour;
    if (blocMachines && pilote && base) {
      brancheChoixMachines(blocMachines, {
        geste: (g) => void gesteSurMachines(g),
        recalcule: () => void gesteSurMachines('recalcule'),
        ouvre: () => void gesteSurMachines('ouvre'),
      });
    }
    r.querySelector<HTMLSelectElement>('#bj-service')?.addEventListener('change', (e) => {
      const v = (e.target as HTMLSelectElement).value;
      saisie.service = v === '' ? null : (v as ServiceBulletin);
      enregistreMaintenant();
      rendu();
    });
    r.querySelector<HTMLInputElement>('#bj-initiales')?.addEventListener('input', (e) => {
      initialesSaisies = (e.target as HTMLInputElement).value.trim();
      if (peutEcrire()) {
        saisie.redacteur = initialesSaisies || null;
        enregistreBientot();
      }
    });
    r.querySelector('#bj-importer')?.addEventListener('click', () =>
      r.querySelector<HTMLInputElement>('#bj-fichier')?.click(),
    );
    r.querySelector<HTMLInputElement>('#bj-fichier')?.addEventListener('change', (e) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      if (f) void litFichier(f);
      (e.target as HTMLInputElement).value = '';
    });
    r.querySelector('#bj-word')?.addEventListener('click', () => void exporte());

    // A — surcharges d'équipage
    r.querySelectorAll<HTMLInputElement>('input[id^="bj-a-"]').forEach((el) => {
      const ligne = el.id.slice('bj-a-'.length) as LigneEquipage;
      el.addEventListener('input', () => {
        const v = el.value.trim();
        if (v === '') delete saisie.equipage[ligne];
        else saisie.equipage[ligne] = v;
        enregistreBientot();
        majMarques();
      });
    });
    // B
    const champB = r.querySelector<HTMLTextAreaElement>('#bj-b');
    champB?.addEventListener('input', () => {
      saisie.texte_b = champB.value;
      enregistreBientot();
    });
    // D
    compose?.d.forEach((l, k) => {
      const el = r.querySelector<HTMLTextAreaElement>(`#bj-d-${k}`);
      el?.addEventListener('input', () => {
        // Le champ grandit avec son texte : une ligne par retour à la ligne.
        el.rows = Math.max(1, el.value.split('\n').length);
        // Ligne R* : la phrase du jour reste liée aux machines, seul ce qui
        // l'entoure est figé (28/12/2026).
        const phrase = compose?.d[k]?.phrase ?? null;
        const v = l.libre ? el.value.trim() : memorisePhrase(el.value, phrase);
        if (v === '' && !l.libre) delete saisie.lignes_d[l.libelle];
        else saisie.lignes_d[l.libelle] = v;
        enregistreBientot();
        majMarques();
      });
    });
    // ROUGE en B et D : on retient la dernière sélection de ces champs, le
    // bouton l'enveloppe de `[[…]]` (ou retire le rouge si tout l'est déjà).
    const champsRouge = r.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      'textarea#bj-b, textarea[id^="bj-d-"]',
    );
    champsRouge.forEach((el) => {
      const retient = (): void => {
        selectionRouge = {
          id: el.id,
          debut: el.selectionStart ?? 0,
          fin: el.selectionEnd ?? 0,
        };
      };
      for (const type of ['select', 'keyup', 'mouseup', 'focus'])
        el.addEventListener(type, retient);
    });
    r.querySelectorAll<HTMLButtonElement>('button[data-rouge]').forEach((bouton) => {
      // Le clic ne doit pas retirer le curseur du champ : la sélection reste visible.
      bouton.addEventListener('mousedown', (e) => e.preventDefault());
      bouton.addEventListener('click', () => {
        if (!peutModifier()) return;
        const rubrique = bouton.dataset.rouge === 'b' ? 'b' : 'd';
        const s = selectionRouge;
        const dansRubrique =
          s !== null && (rubrique === 'b' ? s.id === 'bj-b' : s.id.startsWith('bj-d-'));
        const el = dansRubrique
          ? r.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${s.id}`)
          : null;
        if (!s || !el || s.debut === s.fin) {
          ctx.toast(
            `Sélectionner d’abord, dans la rubrique ${rubrique.toUpperCase()}, la phrase ou les mots à mettre en rouge.`,
          );
          return;
        }
        const resultat = basculeRouge(el.value, s.debut, s.fin);
        if (resultat.valeur === el.value) return;
        el.value = resultat.valeur;
        el.focus();
        el.setSelectionRange(resultat.debut, resultat.fin);
        selectionRouge = { id: el.id, debut: resultat.debut, fin: resultat.fin };
        // Même chemin que la frappe : saisie, feuille et enregistrement suivent.
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
    });
    // Roulements
    r.querySelectorAll<HTMLInputElement>('input[data-roulement]').forEach((el) => {
      el.addEventListener('change', () => void regleRoulement(el));
    });
    // E
    for (const q of EQUIPES_CONSIGNES) {
      (compose?.consignes[q] ?? []).forEach((_c, k) => {
        const texte = r.querySelector<HTMLTextAreaElement>(`#bj-e-${q}-${k}`);
        const nouvelle = r.querySelector<HTMLInputElement>(`#bj-en-${q}-${k}`);
        texte?.addEventListener('input', () => {
          modifieConsignes(q, (liste) => {
            if (liste[k]) liste[k].texte = texte.value;
          });
          enregistreBientot();
        });
        nouvelle?.addEventListener('change', () => {
          modifieConsignes(q, (liste) => {
            if (liste[k]) liste[k].nouvelle = nouvelle.checked;
          });
          enregistreMaintenant();
          rendu();
        });
      });
    }
    r.querySelectorAll<HTMLButtonElement>('button[data-ajoute]').forEach((bt) =>
      bt.addEventListener('click', () => {
        modifieConsignes(bt.dataset.ajoute as EquipeConsigne, (liste) =>
          liste.push({ texte: '', nouvelle: true }),
        );
        enregistreMaintenant();
        rendu();
      }),
    );
    r.querySelectorAll<HTMLButtonElement>('button[data-retire]').forEach((bt) =>
      bt.addEventListener('click', () => {
        const [q, k] = (bt.dataset.retire ?? '').split('|');
        modifieConsignes(q as EquipeConsigne, (liste) => liste.splice(Number(k), 1));
        enregistreMaintenant();
        rendu();
      }),
    );
    // F
    compose?.f.forEach((l) => {
      const el = r.querySelector<HTMLInputElement>(`#bj-f-${l.numero}`);
      el?.addEventListener('input', () => {
        const v = el.value.trim();
        if (v === '') delete saisie.notes_trains[String(l.numero)];
        else saisie.notes_trains[String(l.numero)] = v;
        enregistreBientot();
      });
      const gare = r.querySelector<HTMLSelectElement>(`#bj-fg-${l.numero}`);
      gare?.addEventListener('change', () => {
        if (gare.value === '') delete saisie.notes_trains[cleGareF(l.numero)];
        else saisie.notes_trains[cleGareF(l.numero)] = gare.value;
        enregistreMaintenant();
        rendu();
      });
    });
    brancheReprendre();
  }

  /** « Reprendre » : abandonner une surcharge et revenir au déduit. */
  function brancheReprendre(): void {
    ctx.racine.querySelectorAll<HTMLButtonElement>('button[data-reprendre]').forEach((bt) => {
      if (bt.dataset.branche === '1') return;
      bt.dataset.branche = '1';
      bt.addEventListener('click', () => reprendre(bt.dataset.reprendre ?? ''));
    });
  }

  /** La case (`b`, `a-<ligne>`, `d-<k>`) porte-t-elle une saisie qui masque le déduit ? */
  function cleSurchargee(cle: string): boolean {
    if (cle === 'b') return saisie.texte_b !== null;
    if (cle.startsWith('a-')) return saisie.equipage[cle.slice(2) as LigneEquipage] !== undefined;
    if (cle.startsWith('d-')) {
      const l = compose?.d[Number(cle.slice(2))];
      return !!l && !l.libre && saisie.lignes_d[l.libelle] !== undefined;
    }
    return false;
  }

  /** Abandonner la saisie d'une case et revenir au texte déduit. */
  function reprendre(cle: string): void {
    if (cle === 'b') saisie.texte_b = null;
    else if (cle.startsWith('a-')) delete saisie.equipage[cle.slice(2) as LigneEquipage];
    else if (cle.startsWith('d-')) {
      const l = compose?.d[Number(cle.slice(2))];
      if (l) delete saisie.lignes_d[l.libelle];
    }
    enregistreMaintenant();
    rendu();
  }

  /**
   * Les consignes affichées peuvent venir de la VEILLE (rien saisi ce jour) :
   * la première modification les recopie dans la saisie du jour, toutes
   * équipes ensemble, pour qu'aucune ne disparaisse.
   */
  function modifieConsignes(q: EquipeConsigne, geste: (liste: Consigne[]) => void): void {
    if (
      compose?.consignesReprises ||
      EQUIPES_CONSIGNES.every((x) => !saisie.consignes[x]?.length)
    ) {
      for (const x of EQUIPES_CONSIGNES) {
        saisie.consignes[x] = (compose?.consignes[x] ?? []).map((c) => ({ ...c }));
      }
    }
    const liste = (saisie.consignes[q] ??= []);
    geste(liste);
  }

  async function regleRoulement(el: HTMLInputElement): Promise<void> {
    const [service, libelle] = (el.dataset.roulement ?? '').split('|') as [ServiceBulletin, string];
    const trains = trainsRoulementDepuisTexte(el.value);
    if (trains === null) {
      ctx.toast('Liste de trains illisible : écrivez par exemple « T1, T20 descente ».');
      return;
    }
    try {
      await ctx.provider.saveRoulement(service, libelle, trains);
      const r = roulements.find((x) => x.service === service && x.libelle === libelle);
      if (r) r.trains = trains;
      ctx.toast(
        `Roulement ${libelle} (${LIBELLE_SERVICE[service].toLocaleLowerCase('fr')}) enregistré.`,
      );
      rendu();
    } catch (erreur) {
      ctx.erreurVersToast(erreur);
    }
  }

  async function changeDate(nouvelle: string): Promise<void> {
    // La date change AVANT l'attente : deux clics rapprochés sur une flèche
    // avancent de deux jours, pas d'un. La saisie enregistrée est encore
    // celle de l'ancienne date (elle porte sa date) : rien ne se mélange.
    date = nouvelle;
    confirmation = false;
    initialesSaisies = null;
    erreurOuverture = null;
    await enregistre();
    await ouvrir();
  }

  async function telechargeDate(cible: string): Promise<void> {
    if (cible !== date) await changeDate(cible);
    if (date === cible) await exporte();
  }

  async function litFichier(f: File): Promise<void> {
    try {
      const { lireClasseur } = await import('../core/lecture-xlsx');
      const feuilles = lireClasseur(new Uint8Array(await f.arrayBuffer()), { italiques: true });
      lecture = { resultat: lirePlanningExploitation(feuilles, f.name), fichier: f.name };
      rendImport();
    } catch (erreur) {
      ctx.erreurVersToast(erreur);
    }
  }

  async function confirmeImport(): Promise<void> {
    if (!lecture) return;
    const { resultat } = lecture;
    try {
      await ctx.provider.remplacerAffectationsPlanning(resultat.dates, resultat.affectations);
      ctx.toast(
        `Planning importé : ${resultat.affectations.length} affectation(s) sur ${resultat.dates.length} date(s).`,
      );
      lecture = null;
      await ouvrir();
    } catch (erreur) {
      ctx.erreurVersToast(erreur);
    }
  }

  async function exporte(): Promise<void> {
    // Bulletin fait à la main : on rend le Word d'origine, jamais un recalcul.
    if (annexe?.estManuel(date)) {
      await annexe.telechargeManuel(date);
      return;
    }
    try {
      // Recalculé AU MOMENT de l'export : la journée publiée a pu changer.
      await enregistre();
      await charge();
      recompose();
      if (!compose) return;
      const [{ genererBulletinDocx }, gabarit] = await Promise.all([
        import('../core/bulletin-docx'),
        fetch(new URL('../assets/gabarit-bulletin-journalier.docx', import.meta.url).href).then(
          async (rep) => {
            if (!rep.ok) throw new Error(`Gabarit du bulletin introuvable (${rep.status}).`);
            return new Uint8Array(await rep.arrayBuffer());
          },
        ),
      ]);
      // BULLETIN SIGNÉ : le Word porte ce qui a été signé, le signataire, la
      // date et l'heure, l'image de sa signature et la version.
      const visa = annexe?.visaDe(date) ?? null;
      const contenu = visa?.signe_le ? contenuSigne(visa.signe_contenu) : null;
      const octets = genererBulletinDocx(
        gabarit,
        contenu ?? donneesWord(compose, date),
        {
          version: visa?.version ?? 1,
          signe: visa?.signe_le
            ? {
                nom: visa.signe_nom || visa.signe_par || 'Responsable d’exploitation',
                quand: dateHeureLongue(visa.signe_le),
              }
            : undefined,
          signature: visa?.signature_image ?? null,
        },
        machines,
      );
      const initialesExport = initialesSaisies ?? saisie.redacteur ?? initialesProfil(ctx.profil());
      const nom = nomFichierBulletin(ctx.dateDecalee(0), initialesExport, date, visa?.version ?? 1);
      const lien = document.createElement('a');
      lien.href = URL.createObjectURL(
        new Blob([octets as BlobPart], {
          type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        }),
      );
      lien.download = nom;
      document.body.appendChild(lien);
      lien.click();
      lien.remove();
      window.setTimeout(() => URL.revokeObjectURL(lien.href), 10_000);
      if (peutEcrire()) {
        saisie.redacteur = initialesExport || null;
        saisie.exporte_le = new Date().toISOString();
        saisie.export_instantane = instantane(compose.trains);
        await ctx.provider.saveBulletin(saisie);
        const relu = await ctx.provider.getBulletin(date);
        if (relu) saisie = relu;
      }
      ctx.toast(`Word téléchargé : ${nom}`);
      rendu();
    } catch (erreur) {
      ctx.erreurVersToast(erreur);
    }
  }

  async function ouvrir(): Promise<void> {
    // Le squelette d'abord : les dossiers et le visa se lisent avec le reste.
    squelette();
    try {
      // Lecture dépassée par une autre date : c'est la plus récente qui rend.
      if (!(await charge())) return;
      rendu();
    } catch (erreur) {
      // La barre de date reste : on peut toujours changer de date.
      squelette();
      majBarreDate();
      (ctx.racine.querySelector('#bj-barre-suite') as HTMLElement).innerHTML = '';
      (ctx.racine.querySelector('#bj-tete-suite') as HTMLElement).innerHTML = '';
      (ctx.racine.querySelector('#bj-rubriques') as HTMLElement).innerHTML =
        `<div class="carte"><p class="note bj-alerte">Lecture impossible : ${echapper(erreur instanceof Error ? erreur.message : String(erreur))}</p></div>`;
    }
  }

  /** Ce que l'écran montre : la feuille, et l'état du visa. */
  function empreinte(): string {
    const v = annexe?.visaDe(date);
    return JSON.stringify([
      date,
      compose ? donneesWord(compose, date) : null,
      v?.version ?? 1,
      v?.signe_le ?? null,
      annexe?.aResigner(date) ?? '',
    ]);
  }

  /**
   * Avant de signer ou de prévenir : relit tout, et refuse si la feuille n'est plus celle
   * qu'on avait sous les yeux. L'écran est alors remis à jour.
   */
  async function verifieAJour(): Promise<boolean> {
    await enregistre(); // la saisie de CE poste d'abord : elle est voulue
    const avant = empreinte();
    if (!(await charge())) return false;
    recompose();
    if (empreinte() === avant) return true;
    rendu();
    ctx.toast(
      'Le bulletin vient de changer. L’écran est maintenant à jour : relisez-le, puis recommencez.',
    );
    return false;
  }

  let actualisation = false;
  /**
   * Un autre poste a pu changer la journée ou le bulletin : on relit, et on ne
   * redessine que si quelque chose a changé. Jamais pendant un geste.
   */
  async function actualise(): Promise<void> {
    const occupe = (): boolean =>
      aEnregistrer ||
      enregistrements > 0 ||
      lecturesEnCours > 0 ||
      (deverrouille === date && signe()) ||
      confirmation ||
      lecture !== null ||
      ouvertureEnCours ||
      annexe?.occupe() === true ||
      document.querySelector('.bj-editeur') !== null ||
      (document.activeElement instanceof HTMLElement &&
        ctx.racine.contains(document.activeElement) &&
        // La barre de date garde le curseur après un choix : on n'y saisit rien.
        document.activeElement.id !== 'bj-date' &&
        document.activeElement.matches('input, select, textarea'));
    if (actualisation || document.hidden || !compose || occupe()) return;
    actualisation = true;
    const vue = empreinte();
    const avant = gestes;
    try {
      // Un geste de l'agent pendant la lecture l'emporte : rien n'est remplacé.
      if (!(await charge(() => gestes === avant && lecturesEnCours === 0 && !occupe()))) return;
      recompose();
      if (empreinte() === vue) return;
      rendu();
      ctx.toast('Bulletin mis à jour : la journée ou le bulletin vient de changer.');
    } catch {
      // Réseau coupé : l'écran garde ce qu'il montrait, on relira plus tard.
    } finally {
      actualisation = false;
    }
  }

  return { ouvrir, actualise };
}

/**
 * Types d'<input> qui admettent une sélection de texte (norme HTML). Les
 * autres — date, number, email… — LÈVENT une exception sur
 * `setSelectionRange` : l'appel optionnel ne protège pas, la méthode existe.
 * Défaut du 13/12/2026 : choisir la date du bulletin affichait « Lecture
 * impossible ».
 */
const TYPES_AVEC_SELECTION = new Set(['text', 'search', 'url', 'tel', 'password', 'textarea']);

/** Remet le curseur en fin de texte, sur les seuls champs qui l'admettent. */
export function curseurEnFin(el: {
  type: string;
  value: string;
  setSelectionRange?: (debut: number, fin: number) => void;
}): void {
  if (!TYPES_AVEC_SELECTION.has(el.type)) return;
  const n = el.value.length;
  el.setSelectionRange?.(n, n);
}
