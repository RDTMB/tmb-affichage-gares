// Grille du jour — étapes 3 (rendu maquette) et 4 (résilience).
// Deux tableaux (montée, descente) : colonnes = trains effectivement en
// circulation, lignes = gares avec altitudes officielles. Paramètres d'URL :
// gare (cible des messages), ecran, simule=HH:MM, zoom, cache=N (tests) et
// demo=1 (démonstration EXPLICITE : horaires fictifs, bandeau permanent) et,
// en mode démo, terminus=N (bascule « à partir du TRAIN N »),
// &terminus-gare=col-de-voza (bascule au Col de Voza).
import '@fontsource/amaranth/400.css';
import '@fontsource/amaranth/700.css';
import '@fontsource/lato/400.css';
import '@fontsource/lato/700.css';
import '@fontsource/lato/900.css';
import '../styles/tokens.css';
import '../styles/profil.css';
import '../styles/grille.css';

import {
  machinesSurLaLigne,
  formatHeure,
  grillePourJour,
  messageTronconDefaut,
  sectionComplete,
  sectionDuJour,
  passagesPourGare,
  positionsTrains,
  sommetDeLaGrille,
  vueJournee,
} from '../core/horaires';
import { annonceSansTrain } from '../core/sans-exploitation';
import { profilSvg } from './profil-ligne';
import { paramsValides } from '../core/params';
import { GARES_ORDINAIRES, ORDRE_GARES } from '../core/types';
import type { Affluence, GareId, Grille, Jour, Message, Params } from '../core/types';
import { etatHorloge } from '../core/horloge';
import { creeProviderDemo, creeProviderReel } from '../data';
import type { DataProvider } from '../data/provider';
import { configSupabasePresente, estModeDemo, modeDonnees } from '../data/config';
import {
  badgeFraicheur,
  bandeauSimulation,
  avertitPosteAnonyme,
  creeJournalHeartbeat,
  creeTicker,
  echapper,
  avecDelai,
  DELAI_PREMIERE_SYNCHRO_MS,
  dureeCacheMinutes,
  INTERVALLE_HEARTBEAT_MS,
  messagesVisibles,
  meteoHtml,
  styleRame,
  sansTrainHtml,
} from './affichage-commun';
import { creeSourceHeure } from './horloge-source';
import { identifiantEcran } from './supervision-logique';
// Les tableaux montée / descente : construits par un module PUR, partagé
// avec la page du site web (embed.ts) — une seule source pour leurs règles.
import { tableHtml, titresDesSens } from './grille-tableau';
import { creeAnimateur } from './grille-transition';
import {
  creeSynchronisation,
  demarreAntiBurnIn,
  enregistreServiceWorker,
  SEUIL_BADGE_MS,
  type Synchronisation,
} from './resilience';

import { poseFavicon } from './favicon';
import { poseMarquePreversion } from './preversion';

// Marque de préversion (cadre rouge) : posée UNIQUEMENT dans le build de
// `/preview/`, jamais dans celui de la production. Avant tout le reste :
// si la page échoue plus bas, elle doit déjà dire qu'elle n'est pas la gare.
poseMarquePreversion();
poseFavicon();

function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Élément #${id} introuvable`);
  return el;
}

// ---------------------------------------------------------------------------
// Paramètres d'URL et état de la page
// ---------------------------------------------------------------------------

const url = new URLSearchParams(window.location.search);
const gareParam = url.get('gare');
/** Gare d'installation de l'écran (cible des messages) — la grille reste celle de toute la ligne. */
const gare: GareId | null =
  gareParam && (ORDRE_GARES as readonly string[]).includes(gareParam)
    ? (gareParam as GareId)
    : null;
const heure = creeSourceHeure(url.get('simule'), url.get('jour'));

// SIMULATION : le drapeau existait dans horloge-source.ts mais aucune page
// d'affichage ne le lisait — seule la supervision s'en servait. Un écran
// lancé avec ?simule= affichait un tableau parfaitement crédible mais
// décalé, sans aucune marque. Posé ICI, avant tout await : le bandeau est là
// même si le démarrage échoue ensuite.
//
// ?jour= relève du MÊME bandeau, et c'est le cas le plus grave des deux : une
// heure décalée de trois heures se remarque, la grille de demain a l'air
// parfaitement normale. Le texte nomme donc la journée regardée.
if (heure.simulee || heure.jourSimule) document.body.classList.add('mode-simule');
const bandeau = bandeauSimulation({ heureSimulee: heure.simulee, jourSimule: heure.jourSimule });
if (bandeau) {
  const poser = (id: string, texte: string): void => {
    const el = document.getElementById(id);
    if (el) el.textContent = texte;
  };
  poser('bandeau-simule-fr', bandeau.fr);
  poser('bandeau-simule-en', bandeau.en);
}
const zoom = url.get('zoom');
if (zoom && Number(zoom) > 0) document.body.style.setProperty('zoom', zoom);
// Identifiant du POSTE (signal de vie) : il vient UNIQUEMENT de `?ecran=`,
// comme sur l'écran des départs. Un onglet grille ouvert sur une gare ne peut
// plus battre à la place du poste qui y est installé.
const idEcran = identifiantEcran(url.get('ecran'));
if (idEcran) document.body.dataset.ecran = idEcran;

// Bandeau de titre : logo HORIZONTAL, comme sur l'écran des départs.
// L'écran neutre garde le rond blanc (voir ecran.ts).
($('logo') as HTMLImageElement).src = __LOGO_LONG__;
($('logo-neutre') as HTMLImageElement).src = __LOGO_ROND_BLANC__;
($('logo-fermeture') as HTMLImageElement).src = __LOGO_ROND_BLANC__;

interface DonneesGrille {
  grilles: Grille[];
  jour: Jour;
  params: Params;
  messages: Message[];
  /**
   * Remplissage déclaré du jour. DANS l’instantané, comme sur l’écran de
   * gare : une grille qui redémarre sans réseau doit réafficher les
   * pastilles qu’elle avait, pas les oublier. Absent d’un instantané écrit
   * avant ce déploiement — d’où le repli côté application (leçon C-01).
   */
  affluence: Affluence[];
}

let grille: Grille | null = null;
/** Grilles actives connues : c'est sur leurs périodes que se juge le hors-saison. */
let grilles: Grille[] = [];
let jour: Jour | null = null;
let params: Params | null = null;
let messages: Message[] = [];
let affluence: Affluence[] = [];
let sync: Synchronisation | null = null;
/** Dernier profil de ligne posé : le dessin ne change que quand un train bouge. */
let dernierProfil = '';
/**
 * Fournisseur retenu, gardé au niveau du module : la boucle de rendu a besoin
 * de lui interroger l'écart d'horloge à chaque seconde, et il est choisi dans
 * la fonction de démarrage.
 */
let fournisseur: DataProvider | null = null;

const majTicker = creeTicker($('ticker'));

/** Nom officiel d'une gare, tel que la grille le porte. */
function nomGare(id: GareId): string {
  return grille?.gares.find((g) => g.id === id)?.nom ?? id;
}

function dureeCacheMs(): number {
  // La surcharge d'URL est bornée comme la colonne en base (3–60 min) :
  // `?cache=99999` repoussait l'écran neutre de plusieurs mois.
  return dureeCacheMinutes(url.get('cache'), params?.duree_cache_min) * 60_000;
}

// ---------------------------------------------------------------------------
// Légende, en-têtes, erreur
// ---------------------------------------------------------------------------

function rendsLegende(): void {
  if (!params) return;
  const rames = params.machines
    .filter((m) => m.en_service)
    .map(
      (m) =>
        `<span class="item"><span class="rame-dot" style="${styleRame(m)}"></span><b>${echapper(m.nom)}</b></span>`,
    )
    .join('');
  $('legende').innerHTML =
    rames +
    `<span class="item"><img class="motrice" src="${__MOTRICE_BLANC__}" alt=""> <b>Express</b> : sans arrêt / non-stop Col de Voza &amp; Bellevue ( | )</span>` +
    '<span class="item" style="color:var(--bleu-clair)">🚲 vélos / bikes</span>' +
    '<span class="item" style="color:var(--retard)">■ retard / delay</span>' +
    '<span class="item" style="color:var(--supprime)">■ supprimé / cancelled</span>' +
    '<span class="item">● en ligne / running</span>';
}

/** En-têtes et blocs statiques, réappliqués après CHAQUE synchronisation. */
function rendsEntetesEtPied(): void {
  if (!params) return;
  if (!grille) {
    // Hors saison ou journée indéterminée : rien de la grille PRÉCÉDENTE ne
    // doit survivre en tête ou en pied (passage de minuit au lendemain de la
    // dernière période : « Petit service » sous un message de fermeture).
    $('sous-titre').textContent = "Today's timetable";
    $('bandeau-section').style.display = 'none';
    $('meteo').innerHTML = '';
    return;
  }
  // « Today's timetable · Grand service » — libellé du service depuis la grille
  const service = jour?.hors_saison ? 'Hors saison' : (grille.libelle.split('—')[0]?.trim() ?? '');
  $('sous-titre').textContent = service ? `Today's timetable · ${service}` : "Today's timetable";

  // SECTION EXPLOITÉE : les titres des deux sens suivent les bornes réelles,
  // et une restriction est annoncée en tête de page — la grille du jour dit
  // la même chose que les écrans de gare.
  // Les TITRES s'arrêtent au sommet de la grille (Bellevue en hiver) ; le
  // bandeau, lui, annonce la section — une fermeture, pas une saison.
  const { debut, fin } = jour
    ? sectionDuJour(jour)
    : { debut: 'le-fayet' as GareId, fin: 'nid-daigle' as GareId };
  const titres = titresDesSens(grille, jour, nomGare);
  // HTML échappé par `titresDesSens` : trajet en grand, sens en plus petit.
  $('titre-montee').innerHTML = titres.montee;
  $('titre-descente').innerHTML = titres.descente;
  const restreinte = jour !== null && !sectionComplete(jour);
  const bandeau = $('bandeau-section');
  bandeau.style.display = restreinte ? '' : 'none';
  if (restreinte && jour) {
    // Même formulation que les écrans de gare : message saisi en
    // supervision, à défaut le texte bilingue construit sur la section.
    const defaut = messageTronconDefaut(debut, fin, nomGare);
    bandeau.innerHTML =
      `<b>${echapper((jour.message_troncon_fr ?? '').trim() || defaut.fr)}</b>` +
      `<span class="en">${echapper((jour.message_troncon_en ?? '').trim() || defaut.en)}</span>`;
  }
  rendsLegende();
  $('meteo').innerHTML = meteoHtml(params, grille);
}

function afficheErreur(titre: string, detail: string): void {
  document.body.classList.add('mode-erreur');
  $('erreur-config').innerHTML = `<h2>${echapper(titre)}</h2><p>${detail}</p>`;
}

function majHorloge(maintenant_s: number): void {
  $('horloge').innerHTML =
    `${formatHeure(maintenant_s)}<span class="sec">${String(maintenant_s % 60).padStart(2, '0')}</span>`;
  $('date-jour').textContent = heure.dateLongue();
}

/** Délai de réessai quand aucune source de données n'est disponible. */
const REESSAI_SANS_SOURCE_MS = 5 * 60_000;

/**
 * Écran neutre PERMANENT : logo, horloge et message bilingue déjà présents
 * dans la page, exactement comme au-delà de `duree_cache_min`. Aucun horaire
 * n'est affiché puisque aucune source fiable n'est disponible (C-02).
 *
 * Le rechargement périodique évite qu'un échec TRANSITOIRE de `config.js`
 * (coupure au démarrage) ne fige l'écran en neutre jusqu'à une intervention
 * sur place : `config.js` étant servi réseau d'abord, l'écran se répare seul.
 */
function afficheNeutrePermanent(): void {
  document.body.classList.add('mode-neutre');
  const tic = (): void => {
    const maintenant = heure.maintenantS();
    majHorloge(maintenant);
    $('horloge-neutre').textContent = formatHeure(maintenant);
  };
  tic();
  window.setInterval(tic, 1000);
  window.setTimeout(() => window.location.reload(), REESSAI_SANS_SOURCE_MS);
}

// ---------------------------------------------------------------------------
// Boucle principale — re-rendu 1×/s maximum (contrainte CLAUDE.md)
// ---------------------------------------------------------------------------

/** Rendu de la grille : un tick par seconde (`window.setInterval` de `demarre`). */
const INTERVALLE_RENDU_MS = 1000;
const animateur = creeAnimateur(INTERVALLE_RENDU_MS);
// Retour d'un onglet en veille : le tableau a pu changer de plusieurs états, la
// position finale se pose directement, sans rien jouer.
document.addEventListener('visibilitychange', () => animateur.oublie());

/**
 * Dernier balisage posé dans chaque tableau. Le tableau n'est RÉÉCRIT que s'il a
 * changé : avant, `innerHTML` était réaffecté chaque seconde, ce qui recréait
 * le rond et relançait son pulse à zéro à chaque tick (mesuré le 05/11/2026 :
 * l'opacité retombait de 0,5 à 1 toutes les secondes), et aurait tué toute
 * transformation en cours. Le contenu affiché est strictement le même.
 */
const derniersTableaux = new Map<HTMLElement, string>();
function poseTableau(id: string, html: string): void {
  const el = $(id);
  if (derniersTableaux.get(el) === html) return;
  el.innerHTML = html;
  derniersTableaux.set(el, html);
}

function rendre(): void {
  const maintenant = heure.maintenantS();
  majHorloge(maintenant);

  // ÉCART D'HORLOGE (lot 5), même règle que l'écran de gare : la grille
  // affiche les mêmes heures, et son lecteur en tire les mêmes conclusions.
  const horloge = etatHorloge(fournisseur?.ecartHorlogeMs() ?? null);
  document.body.classList.toggle('mode-horloge', horloge === 'ecart-dit');

  const age = sync?.ageMs() ?? null;
  const neutreDonnees = age === null || age > dureeCacheMs() || horloge === 'ecart-bloquant';

  // Décision de la journée AVANT toute sortie sur `!grille` — c'est
  // `grille === null` qui définit le hors-saison (défaut du 28/09/2026, le
  // même que sur l'écran de gare). Jamais sur des données inutilisables.
  const vue = neutreDonnees ? null : vueJournee(grilles, jour, grille);
  const fermee = vue === 'fermee';
  // Journée sans aucun train : le même grand bandeau que l'écran de gare.
  const sansTrain =
    vue === 'horaires' && jour
      ? annonceSansTrain('jour', params?.jours_sans_exploitation, grilles, jour.date, gare)
      : null;
  document.body.classList.toggle('mode-sans-train', sansTrain !== null);

  // Badge calculé AVANT toute sortie (sinon il resterait peint par-dessus
  // l'écran neutre), puis écran neutre au-delà de duree_cache_min. Il porte
  // DEUX faits — l'âge des données et la nature de la journée (F-16) — et la
  // décision vit dans badgeFraicheur(), PURE et partagée avec l'écran de gare.
  // La grille n'a pas de veille de nuit : `veille: false`.
  const badge = badgeFraicheur({
    ageMs: age,
    seuilBadgeMs: SEUIL_BADGE_MS,
    dureeCacheMs: dureeCacheMs(),
    heureSync: sync?.heureSync() ?? null,
    jour: sansTrain ? null : jour,
    veille: false,
  });
  document.body.classList.toggle('mode-degrade', badge.visible);
  if (badge.visible) $('badge-cache').textContent = badge.texte;

  // Écran neutre : données inutilisables, ou journée sur laquelle on ne peut
  // rien affirmer — dont le TROU DE SAISIE entre deux périodes (etatSaison()).
  const neutre = neutreDonnees || vue === 'indisponible';
  document.body.classList.toggle('mode-neutre', neutre);
  document.body.classList.toggle('mode-fermee', fermee);
  if (neutre) {
    $('horloge-neutre').textContent = formatHeure(maintenant);
    return;
  }

  // HORS SAISON : pas de veille ici — la grille se consulte de près et sur
  // demande. Le message de fermeture prend la place des tableaux, en pleine
  // page. Le bandeau de messages CONTINUE : c'est là que l'exploitation peut
  // annoncer la date de réouverture, et cette page est éclairée de toute
  // façon — l'économie d'énergie qui l'arrête sur l'écran de gare n'a pas
  // d'objet ici.
  if (fermee) {
    majTicker(
      messagesVisibles(messages, gare, [], heure.maintenantMs()),
      params?.vitesse_ticker_px_s,
    );
    return;
  }

  // Garde de TYPAGE seulement : `vue === 'horaires'` garantit les deux.
  if (!grille || !jour) return;

  const enLigne = positionsTrains(grille, jour, maintenant);
  const positions = new Map(enLigne.map((p) => [p.numero, p]));
  // Profil de la ligne dans le bandeau de titre. Les machines y AVANCENT le
  // long de la pente (`avancementsTrains`, position estimée — décision de
  // l'exploitant du 10/11/2026) ; le TABLEAU, lui, garde sa règle du 05/11 :
  // rond à quai, flèche à mi-chemin, jamais interpolé. Réécrit seulement quand
  // le dessin change (position arrondie au demi-point). Une machine qui
  // attend entre deux trains, ou sortie du dépôt, y reste dessinée à quai
  // (`machinesSurLaLigne`, décision du 13/12/2026) — jamais dans le tableau.
  const profil = profilSvg({
    gares: grille.gares,
    sommet: sommetDeLaGrille(grille, jour.date),
    ici: gare,
    positions: sansTrain ? [] : machinesSurLaLigne(grille, jour, maintenant),
    machines: params?.machines ?? [],
  });
  if (profil !== dernierProfil) {
    dernierProfil = profil;
    $('profil').innerHTML = profil;
  }
  if (sansTrain) {
    poseTableau('sans-train', sansTrainHtml(sansTrain));
    majTicker(
      messagesVisibles(messages, gare, [], heure.maintenantMs()),
      params?.vitesse_ticker_px_s,
    );
    return;
  }
  const ctx = { grille, jour, gare, machines: params?.machines ?? [], affluence };
  poseTableau('tab-montee', tableHtml(ctx, 'montee', maintenant, positions));
  poseTableau('tab-descente', tableHtml(ctx, 'descente', maintenant, positions));
  // Le passage d'un train de « à quai » à « en route » (et inversement) se joue
  // par-dessus le tableau qui vient d'être posé : voir `grille-transition.ts`.
  animateur.apres(document, maintenant);

  const passagesGare = gare ? passagesPourGare(grille, jour, gare, maintenant) : [];
  majTicker(
    messagesVisibles(messages, gare, passagesGare, heure.maintenantMs()),
    params?.vitesse_ticker_px_s,
  );
}

async function demarre(): Promise<void> {
  if (gareParam && gare === null) {
    // Paramètre présent mais inconnu (faute de frappe à l'installation)
    const liste = GARES_ORDINAIRES.map((g) => `<code>${g}</code>`).join(' · ');
    afficheErreur(
      'Écran non configuré / Screen not configured',
      `Le paramètre <code>?gare=</code> est inconnu. / The <code>?gare=</code> parameter is unknown.<br><br>Gares valides / valid stations : ${liste}<br><br>Exemple / example : <code>grille.html?gare=saint-gervais</code>`,
    );
    window.setInterval(() => majHorloge(heure.maintenantS()), 1000);
    return;
  }

  // Horloge armée AVANT tout await, même raison que sur l'écran de gare, et
  // libérée dès que la boucle de rendu prend le relais.
  const horlogeSecours = window.setInterval(() => majHorloge(heure.maintenantS()), 1000);
  majHorloge(heure.maintenantS());

  enregistreServiceWorker();
  demarreAntiBurnIn();

  // C-02 — Aucune donnée réelle et aucune démonstration explicitement demandée :
  // on n'invente RIEN. Sans ce garde-fou, la page retombait silencieusement sur
  // le fournisseur de démonstration et affichait en gare des horaires fictifs.
  const mode = modeDonnees(configSupabasePresente(), estModeDemo(url));
  if (mode === 'aucune') {
    window.clearInterval(horlogeSecours); // l'écran neutre a sa propre horloge
    afficheNeutrePermanent();
    return;
  }
  if (mode === 'demo') document.body.classList.add('mode-demo');

  const terminusParam = url.get('terminus');
  // `?ecart=N` (secondes) : écart d'horloge SIMULÉ, lu par le seul
  // fournisseur de démonstration. Les deux seuils du lot 5 ne se provoquent
  // pas autrement — il faudrait dérégler l'horloge d'un Raspberry.
  const ecartParam = Number(url.get('ecart'));
  const optionsDemo = {
    ...(terminusParam !== null && Number(terminusParam) > 0
      ? {
          terminusAPartirDuTrain: Number(terminusParam),
          // Démo : bascule au Col de Voza (`&terminus-gare=col-de-voza`), Bellevue sinon.
          ...(url.get('terminus-gare') === 'col-de-voza'
            ? { terminusGare: 'col-de-voza' as const }
            : {}),
        }
      : {}),
    ...(Number.isFinite(ecartParam) && ecartParam !== 0 ? { ecartHorlogeS: ecartParam } : {}),
  };
  const provider =
    mode === 'demo'
      ? creeProviderDemo(optionsDemo)
      : creeProviderReel(window.TMB_CONFIG!.supabaseUrl!, window.TMB_CONFIG!.supabaseKey!);
  fournisseur = provider;

  const charge = async (): Promise<DonneesGrille> => {
    const dateJour = heure.dateISO();
    const [grilles, p, m, j] = await Promise.all([
      provider.getGrilles(),
      provider.getParams(),
      provider.getMessages(gare ?? 'le-fayet'),
      provider.getJour(dateJour),
    ]);
    // LE REMPLISSAGE EST CHARGÉ À PART, ET SON ÉCHEC N'EMPORTE PAS LA PAGE.
    //
    // L'écran de gare le demande DANS son `Promise.all` : là-bas, une pastille
    // « Complet » manquante envoie un voyageur vers un train plein, et l'écran
    // a un repli propre (instantané, puis écran neutre). Ici, la même écriture
    // ferait disparaître TOUTE la grille du jour parce qu'une information
    // secondaire n'a pas chargé — une page d'horaires qui s'efface pour ça
    // serait une régression bien plus grave que l'absence d'une pastille.
    //
    // En cas d'échec on garde le DERNIER remplissage connu plutôt qu'un
    // tableau vide : vide voudrait dire « toutes les places sont disponibles »,
    // ce que personne n'a constaté. Une pastille périmée se voit et vieillit
    // avec le badge de fraîcheur ; une pastille effacée ment en silence.
    const aff = await provider.getAffluence(dateJour).catch(() => affluence);
    return { grilles, params: p, messages: m, jour: j, affluence: aff };
  };

  const applique = (d: DonneesGrille): void => {
    jour = d.jour;
    params = d.params;
    messages = d.messages;
    affluence = d.affluence ?? [];
    grilles = d.grilles;
    grille = grillePourJour(d.grilles, d.jour);
    rendsEntetesEtPied();
  };

  sync = creeSynchronisation<DonneesGrille>({
    cleSnapshot: `tmb-grille-${gare ?? 'ligne'}`,
    charge,
    applique,
    // L'instantané relu ne passe pas par getParams() : même assainissement.
    valide: (d) => ({ ...d, params: paramsValides(d.params) }),
  });
  // Bornée dans le temps, même raison que sur l'écran de gare : une attente
  // qui ne rend jamais la main laisserait la grille sur un tableau VIDE.
  await avecDelai(sync.demarre(), DELAI_PREMIERE_SYNCHRO_MS, false);

  provider.onChange(() => sync?.resynchronise());
  window.setInterval(() => sync?.resynchronise(), 30_000);
  window.addEventListener('online', () => sync?.resynchronise());

  // Jamais de signal de vie en aperçu (?apercu=1) ni sans gare : un poste de
  // bureau consultant la ligne entière n'est pas un écran de gare. Jamais non
  // plus sans `?ecran=` : voir `identifiantEcran`, un onglet ne doit pas
  // pouvoir battre à la place d'un poste installé.
  if (url.get('apercu') === '1' || gare === null) {
    // rien : ni signal de vie, ni avertissement
  } else if (idEcran === null) {
    avertitPosteAnonyme();
  } else {
    const journaliseHeartbeat = creeJournalHeartbeat();
    const bat = (): void => {
      void provider
        .heartbeat({
          id: idEcran,
          gare,
          type: 'grille',
          version_app: import.meta.env.MODE,
          donnees_maj: sync?.derniereSyncISO() ?? null,
          date_affichee: jour?.date ?? null,
        })
        .catch(journaliseHeartbeat);
    };
    bat();
    window.setInterval(bat, INTERVALLE_HEARTBEAT_MS);
  }

  window.clearInterval(horlogeSecours); // la boucle ci-dessous s'en charge
  rendre();
  window.setInterval(() => {
    if (jour && jour.date !== heure.dateISO()) sync?.resynchronise(); // passage de minuit
    rendre();
  }, INTERVALLE_RENDU_MS);
}

// Un démarrage qui échoue ne doit JAMAIS laisser le tableau vide : sans ce
// filet, une exception (getGrilles() qui rejette, erreur dans applique())
// arrêtait tout et l'écran affichait une coquille sans départs.
void demarre().catch(() =>
  afficheErreur(
    'Écran indisponible / Screen unavailable',
    'Le démarrage a échoué. / Startup failed.<br><br>L’écran retentera automatiquement. / The screen will retry automatically.',
  ),
);
