// Écran de gare — étapes 2 (rendu maquette), 4 (résilience) et 7 (médias).
// Paramètres d'URL : gare (obligatoire), ecran (identifiant du POSTE, SANS
// défaut : sans lui la page ne se signale pas), simule=HH:MM, zoom, cache=N
// (minutes, tests du mode dégradé) et
// demo=1 (démonstration EXPLICITE : horaires fictifs, bandeau permanent) et,
// en mode démo, terminus=N (bascule « à partir du TRAIN N »),
// &terminus-gare=col-de-voza (bascule au Col de Voza).
import '@fontsource/amaranth/400.css';
import '@fontsource/amaranth/700.css';
import '@fontsource/lato/300.css';
import '@fontsource/lato/400.css';
import '@fontsource/lato/700.css';
import '@fontsource/lato/900.css';
import '../styles/tokens.css';
import '../styles/profil.css';
import '../styles/ecran.css';

import type { EtatCycle } from '../core/cycle-medias';
import { garesSautees } from '../core/train-sup';
import { etatInitial, prochainEtat } from '../core/cycle-medias';
import {
  A_QUAI_ORIGINE_DEFAUT_S,
  arriveeAuTerminusExceptionnel,
  compteARebours,
  enVeille,
  dateSuivante,
  etatTronconFerme,
  fermetureGare,
  finDeService,
  formatHeure,
  grillePourJour,
  libelleTrainCourt,
  lignesDuTableau,
  passagesPourGare,
  machinesSurLaLigne,
  prochaineArrivee,
  serviceActif,
  sommetDeLaGrille,
  terminusDeGrille,
  veilleEffective,
  quaiOccupe,
  trainsDuJour,
  vueJournee,
} from '../core/horaires';
import { annonceSansTrain } from '../core/sans-exploitation';
import type { FermetureGare } from '../core/horaires';
import { vitesseTickerEffective } from '../core/ticker';
import { paramsValides } from '../core/params';
import { courseFermee, GARES_ORDINAIRES, horsGrille, ORDRE_GARES } from '../core/types';
import type {
  Affluence,
  FinDeService,
  GareId,
  Grille,
  Jour,
  Machine,
  Media,
  Message,
  Params,
  PassageGare,
  TrainJour,
} from '../core/types';
import { etatHorloge } from '../core/horloge';
import { creeProviderDemo, creeProviderReel } from '../data';
import type { DataProvider } from '../data/provider';
import { configSupabasePresente, estModeDemo, modeDonnees } from '../data/config';
import {
  appliqueAffluence,
  badgeFraicheur,
  bandeauSimulation,
  LIBELLE_MENTION,
  mentionCourse,
  styleRame,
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
  MOT_ARRIVEE,
  neContinuePas,
  sansTrainHtml,
} from './affichage-commun';
import { poseFavicon } from './favicon';
import { poseMarquePreversion, titrePage } from './preversion';
import { creeSourceHeure } from './horloge-source';
import { profilSvg } from './profil-ligne';
import { identifiantEcran } from './supervision-logique';
import {
  creeSynchronisation,
  demarreAntiBurnIn,
  enregistreServiceWorker,
  SEUIL_BADGE_MS,
  type Synchronisation,
} from './resilience';

// Flèches obliques ↗ / ↙ de la maquette (inline, aucune ressource externe)
// Marque de préversion (cadre rouge) : posée UNIQUEMENT dans le build de
// `/preview/`, jamais dans celui de la production. Avant tout le reste :
// si la page échoue plus bas, elle doit déjà dire qu'elle n'est pas la gare.
poseMarquePreversion();
poseFavicon();

const FLECHE_UP =
  '<svg viewBox="0 0 24 24" fill="none"><path d="M7 17 L17 7 M17 7 H9.5 M17 7 V14.5" stroke="#BDDCF4" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const FLECHE_DOWN =
  '<svg viewBox="0 0 24 24" fill="none"><path d="M17 7 L7 17 M7 17 H14.5 M7 17 V9.5" stroke="#8FB2D4" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const RAME_INCONNUE: Machine = { nom: '?', couleur: '#708DA4', en_service: true };

function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Élément #${id} introuvable`);
  return el;
}

/** « 7:00 am » — format du texte anglais de la maquette. */
function formatHeureEN(secondes: number): string {
  const total = ((secondes % 86400) + 86400) % 86400;
  const h24 = Math.floor(total / 3600);
  const mm = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${mm} ${h24 < 12 ? 'am' : 'pm'}`;
}

// ---------------------------------------------------------------------------
// Paramètres d'URL et état de la page
// ---------------------------------------------------------------------------

const url = new URLSearchParams(window.location.search);
const gareParam = url.get('gare');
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
// jamais de la gare — sans quoi n'importe quel onglet ouvert sur la même gare
// battrait à la place du Raspberry et couvrirait son silence (19/09/2026).
// Sans identifiant, la page s'affiche normalement mais ne bat pas.
const idEcran = identifiantEcran(url.get('ecran'));
if (idEcran) document.body.dataset.ecran = idEcran;

// Bandeau de titre : logo HORIZONTAL. Les écrans CENTRÉS (neutre, fin de
// service, tronçon fermé) gardent le logo rond blanc — il n'existe pas de
// version horizontale blanche exploitable, et une marque circulaire au-dessus
// d'une horloge fonctionne là où un logo étiré en plein écran non.
($('logo') as HTMLImageElement).src = __LOGO_LONG__;
($('logo-neutre') as HTMLImageElement).src = __LOGO_ROND_BLANC__;

interface DonneesEcran {
  grilles: Grille[];
  jour: Jour;
  params: Params;
  messages: Message[];
  medias: Media[];
  /**
   * Remplissage déclaré du jour. Dans l'INSTANTANÉ, donc : un écran qui
   * redémarre sans réseau doit réafficher la pastille qu'il avait, pas
   * l'oublier. Absent d'un instantané écrit avant ce déploiement — d'où le
   * repli à [] côté application (leçon C-01).
   */
  affluence: Affluence[];
}

let grille: Grille | null = null;
/** Grilles actives connues : c'est sur leurs périodes que se juge le hors-saison. */
let grilles: Grille[] = [];
let jour: Jour | null = null;
let grilleDemain: Grille | null = null;
let params: Params | null = null;
let messages: Message[] = [];
let medias: Media[] = [];
let affluence: Affluence[] = [];
let dernierEtatSpecial = '';
let sync: Synchronisation | null = null;
/**
 * Fournisseur retenu, gardé au niveau du module : la boucle de rendu a besoin
 * de lui interroger l'écart d'horloge à chaque seconde, et il est choisi dans
 * la fonction de démarrage.
 */
let fournisseur: DataProvider | null = null;

const majTicker = creeTicker($('ticker'));

// Cycle médias : la décision vit dans src/core/cycle-medias.ts (PURE et
// testée). Ici, uniquement l'état courant et le rendu.
let etatCycle: EtatCycle | null = null;
/** Média réellement à l'écran : sert à ne re-rendre que sur changement. */
let mediaAffiche: Media | null = null;

function nomGare(id: GareId): string {
  return grille?.gares.find((g) => g.id === id)?.nom ?? id;
}

function machineDe(nomRame: string): Machine {
  return params?.machines.find((m) => m.nom === nomRame) ?? { ...RAME_INCONNUE, nom: nomRame };
}

function motifBilingue(fr: string): string {
  const en = params?.motifs.find((m) => m.fr === fr)?.en;
  return en ? `${fr} / ${en}` : fr;
}

/** Durée du cache avant écran neutre (paramètre, surchargée par ?cache=N pour les tests). */
function dureeCacheMs(): number {
  // La surcharge d'URL est bornée comme la colonne en base (3–60 min) :
  // `?cache=99999` repoussait l'écran neutre de plusieurs mois.
  return dureeCacheMinutes(url.get('cache'), params?.duree_cache_min) * 60_000;
}

// ---------------------------------------------------------------------------
// Rendu du tableau (port fidèle du gabarit de la maquette)
// ---------------------------------------------------------------------------

function chipHtml(p: PassageGare, maintenant_s: number): string {
  // Arrivée au terminus exceptionnel : une case NEUTRE, de la même taille que
  // les autres (charte) — ni compte à rebours, ni « PARTI » : ce train ne
  // repart pas d'ici.
  if (arriveeAuTerminusExceptionnel(p)) {
    return `<span class="chip arrivee-terminus"><b>${MOT_ARRIVEE.fr.toUpperCase()}</b><small>${MOT_ARRIVEE.en.toUpperCase()}</small></span>`;
  }
  if (p.depart_s === null) return '';
  const c = compteARebours(
    p.depart_s,
    maintenant_s,
    // Heure d'arrivée RÉELLE (retard inclus) ; null au point d'origine.
    p.arrivee_s,
    params?.a_quai_origine_s ?? A_QUAI_ORIGINE_DEFAUT_S,
  );
  const cls =
    c.type === 'quai' || c.type === 'imminent' || c.type === 'parti'
      ? ` ${c.type}`
      : c.type === 'minutes' && c.minutes <= 5
        ? ' proche'
        : '';
  // Les états nommés sont bilingues sur deux lignes ; les nombres, identiques
  // dans les deux langues, restent sur une seule.
  const contenu = c.libelle_en
    ? `<b>${echapper(c.libelle)}</b><small>${echapper(c.libelle_en)}</small>`
    : echapper(c.libelle);
  return `<span class="chip${cls}">${contenu}</span>`;
}

/**
 * Trains du jour, par numéro : sert au libellé (« TRAIN SUP 2 ») et à la
 * mention « SANS ARRÊT » d'un train supplémentaire, qui a besoin de SES
 * passages — le PassageGare d'une gare ne les porte pas.
 */
function trainsParNumero(): Map<number, TrainJour> {
  if (!grille || !jour) return new Map();
  return new Map(trainsDuJour(grille, jour).map((t) => [t.numero, t]));
}

/** Gares non desservies par un train sup, en clair et bilingue. */
function mentionSansArret(train: TrainJour | undefined): string {
  if (!grille || !train || !horsGrille(train)) return '';
  let sautees: GareId[] = [];
  try {
    sautees = garesSautees(
      grille,
      train.sens,
      train.passages.map((p: { gare: GareId }) => p.gare),
    );
  } catch {
    return ''; // grille inexploitable : on n'invente rien
  }
  if (sautees.length === 0) return '';
  const noms = sautees.map((g) => nomGare(g)).join(' & ');
  return `<span class="exp">SANS ARRÊT — non-stop : ${echapper(noms)}</span>`;
}

function ligneHtml(p: PassageGare, maintenant_s: number, trains: Map<number, TrainJour>): string {
  const supprime = p.statut === 'supprime';
  const retard = p.statut === 'retard';
  const machine = machineDe(p.rame);

  // Couleurs VALIDÉES, pas seulement échappées : elles atterrissent dans un
  // `style=""` construit par concaténation (voir couleurSure()).
  const pastille = `<span class="pastille" style="${styleRame(machine)}"></span>`;

  const sansArret = mentionSansArret(trains.get(p.numero));
  // Le STATUT, en tête de note, avant le sens de marche.
  //
  // FORMULATION ARRÊTÉE PAR LA MESURE (11/09/2026). « Ne prend pas de
  // voyageurs / No boarding » a été écarté pour deux raisons :
  //  - il est littéralement FAUX pour le groupe affrété qui monte à bord sous
  //    les yeux des autres ; une course réellement vide est `sans_voyageurs`,
  //    et celle-là ne s'affiche nulle part ;
  //  - il ne TIENT PAS. Mesuré à 1920×1080 : avec la mention express sur la
  //    même ligne (« EXPRESS — sans arrêt / non-stop : Col de Voza &
  //    Bellevue », 56 caractères), la note est tronquée par ellipse dès 65
  //    caractères de mention privée. « Train privé / Private charter » en fait
  //    29 et laisse l'express entier — or c'est l'express qui doit survivre :
  //    il dit aux voyageurs de Voza et de Bellevue que ce train ne s'arrête
  //    pas chez eux.
  // « Private » se lit bien au-delà de l'anglais ; « charter » non, d'où le
  // couple entier plutôt que le seul mot anglais.
  //
  // DÉFAUT CORRIGÉ (12/09/2026) : la mention se déduisait de
  // `nature === 'special'`. « Privé » n'était donc pas une donnée mais une
  // conséquence de l'origine du train, alors que la pastille a toujours voulu
  // dire « ce train n'est pas pour vous » et jamais « ce train a été créé hors
  // grille ». Elle suit désormais `acces` (docs/01 §2.12), ce qui couvre les
  // deux cas que le modèle ne savait pas représenter : un TRAIN 11 de grille
  // affrété pour la journée, et un spécial `mixte` dont une partie de la rame
  // reste en vente.
  const prive = courseFermee(p) ? '<span class="prive">Train privé / Private charter</span>' : '';
  let note = p.express
    ? '<span class="exp">EXPRESS — sans arrêt / non-stop : Col de Voza &amp; Bellevue</span>'
    : sansArret !== ''
      ? sansArret
      : p.sens === 'montee'
        ? 'Montée / Ascent'
        : 'Descente / Descent';
  // Montée LIMITÉE avant son terminus de grille (décision de l'exploitant du
  // 20/10/2026) : destination et mention dans l'orange du retard, la mention
  // en gras. Le rouge reste réservé à « Supprimé » et « Complet ».
  const limitee = !supprime && p.terminusExceptionnel && p.sens === 'montee';
  // À la gare où elle s'arrête, la ligne est une ARRIVÉE : son heure est celle
  // d'arrivée, et la note dit qu'elle ne va pas plus haut.
  const arrivee = arriveeAuTerminusExceptionnel(p);
  if (arrivee) {
    const vers = grille && jour ? terminusDeGrille(grille, p.numero, jour.date) : p.destination;
    const mots = neContinuePas(vers, nomGare(vers));
    note = `<b class="alerte">${echapper(`${mots.fr} / ${mots.en}`)}</b>`;
  } else if (limitee) {
    note += ' · <b class="alerte">Terminus exceptionnel / Exceptional terminus</b>';
  }
  // Départ CONSTATÉ depuis le terminus (descente de renfort) : mention NEUTRE.
  // Surtout pas le traitement d'un retard — ce train n'est pas en retard, son
  // heure n'était simplement pas encore ferme. Même couleur que « Descente ».
  if (p.departConfirme) note += ' · Horaire confirmé / Departure confirmed';
  if (p.velos) note += ' · Vélos acceptés / Bikes allowed';
  if (retard && p.motif) note += ` · <b>${echapper(motifBilingue(p.motif))}</b>`;
  // La note ne reprend « privé » QUE si elle a la place — c'est-à-dire quand
  // aucune mention express ou « sans arrêt » ne l'occupe déjà. Mesuré à 1280×720
  // avec les deux : 456,5 px disponibles pour 456,5 px de contenu, zéro marge.
  // Ça tenait, et ça n'aurait pas tenu au premier mot de plus.
  //
  // Ce n'est pas une perte : la pastille « PRIVÉ / PRIVATE » porte déjà
  // l'information sur la ligne au-dessus. La mention express, elle, n'a pas
  // d'autre endroit où aller, et c'est elle qui dit aux voyageurs du Col de
  // Voza et de Bellevue que ce train ne s'arrête pas chez eux.
  // La ligne d'ARRIVÉE n'est pas libre non plus : « Terminus — ne continue
  // pas vers … » occupe déjà la note, dans les deux langues.
  const noteLibre = !p.express && sansArret === '' && !arrivee;
  if (prive !== '' && !supprime && noteLibre) note = `${prive} · ${note}`;
  if (supprime) {
    note = `<span class="motif-supprime">${echapper(motifBilingue(p.motif ?? 'Supprimé'))}</span>`;
  }

  const reelle = arrivee ? p.arrivee_s : p.depart_s;
  const theorique = arrivee ? p.arrivee_theorique_s : p.depart_theorique_s;
  const depart =
    retard && reelle !== null
      ? `${formatHeure(reelle)}<span class="retard-old">théorique ${formatHeure(theorique)}</span>`
      : formatHeure(theorique);

  const statut = supprime
    ? '<span class="st-supp">Supprimé<small>Cancelled</small></span>'
    : retard
      ? `<span class="st-retard">Retard +${p.retard_min} min<small>Delayed</small></span>`
      : '<span class="st-ok">À l&#39;heure<small>On time</small></span>';

  const motrice = p.express
    ? `<img class="motrice-dest" src="${__MOTRICE_BLANC__}" alt="Express" />`
    : '';

  // REMPLISSAGE. Après le nom de la gare et AVANT le picto express : le picto
  // termine la ligne, la pastille se lit avec le nom. Rien sur un train
  // SUPPRIMÉ — il n'existe plus pour le voyageur, et « complet » sur un train
  // barré n'a aucun sens. Le FR passe en majuscules par CSS, l'anglais reste
  // en minuscules et plus petit (maquette validée le 09/09/2026).
  // TRAIN SPÉCIAL : la mention « privé ». Pastille COURTE sur la ligne de
  // destination, phrase complète sur la ligne de note juste en dessous.
  //
  // Pourquoi les deux mots et pas un seul : « Train privé » dit le STATUT et
  // laisse le voyageur en tirer la conséquence ; « Ne prend pas de voyageurs »
  // dit la conséquence mais est littéralement FAUX pour le groupe affrété qui
  // monte à bord sous les yeux des autres. La pastille porte le statut —
  // « PRIVATE » est un mot reconnu bien au-delà de l'anglais, « charter » non
  // — et la note porte la conséquence, en toutes lettres et dans les deux
  // langues.
  //
  // Rien sur un train SUPPRIMÉ : il n'existe plus pour le voyageur.
  // La RÈGLE et les MOTS viennent de `mentionCourse` / `LIBELLE_MENTION`
  // (affichage-commun.ts) : la grille du jour affiche les mêmes mentions, et
  // deux écrans qui diraient deux choses du même train est le défaut à éviter.
  // Ne reste ici que la mise en forme, propre à l’écran de gare.
  const mention = mentionCourse({ supprime, acces: p.acces, affluence: p.affluence });
  const priveHtml =
    mention === 'prive'
      ? `<span class="pill-prive">${LIBELLE_MENTION.prive.fr} <small>${LIBELLE_MENTION.prive.en}</small></span>`
      : '';

  // …et JAMAIS de pastille de remplissage sur une course FERMÉE. Deux raisons,
  // et la seconde est mesurée : un train affrété ne vend pas ses places au
  // comptoir (il est exclu de l'onglet « Places », docs/01 §2.8), et les deux
  // pastilles ne tiennent PAS ensemble — « PRIVÉ » + « DERNIÈRES PLACES » +
  // picto déborde de 140 px à 1920×1080, ce qui tronquerait le nom de la gare
  // de destination. L'interface ne peut pas produire ce cas ; une ligne
  // écrite à la main en base, si. Mesuré le 11/09/2026.
  //
  // Le critère est `acces`, pas `nature` : un spécial `mixte` VEND ses places
  // restantes, et sa pastille de remplissage est exactement ce dont le
  // voyageur a besoin. Il ne porte pas « Privé », donc les deux ne se
  // rencontrent pas — la mesure de collision reste tenue.
  const affluenceHtml =
    mention === 'complet' || mention === 'limite'
      ? `<span class="pill-affluence ${mention}">${LIBELLE_MENTION[mention].fr} <small>${LIBELLE_MENTION[mention].en}</small></span>`
      : '';

  // Badge du numéro DEVANT le nom de la gare de destination : c'est là que
  // l'œil du voyageur va déjà. « TRAIN 11 » reste le libellé canonique en
  // supervision et dans la grille du jour ; ici on écrit « T11 ».
  // Le texte vit dans un ENFANT du badge, et c'est ce qui permet de le
  // plafonner sans toucher au badge lui-même : celui-ci reste `inline-flex`,
  // donc l'alignement vertical du 11/09 (badge, nom, pastille, picto sur un
  // même axe) est intact. Mesuré : centres identiques à 0 px près.
  const badge = `<span class="badge-train"><span class="badge-txt">${echapper(
    libelleTrainCourt({ numero: p.numero, nature: p.nature, libelle: p.libelle }, [
      ...trains.values(),
    ]),
  )}</span></span>`;

  return `<div class="gridrow rangee${supprime ? ' supprime' : ''}${arrivee ? ' arrivee-terminus' : ''}">
    <div class="r-dep">${depart}</div>
    <div class="r-dest">
      <div class="fleche ${p.sens === 'montee' ? 'up' : 'down'}">${p.sens === 'montee' ? FLECHE_UP : FLECHE_DOWN}</div>
      <div class="txt"><div class="dest">${badge}<span class="nom-dest${limitee ? ' alerte' : ''}">${echapper(nomGare(p.destination))}</span>${priveHtml}${affluenceHtml}${motrice}</div><div class="note${
        p.express || sansArret !== '' || prive !== '' || arrivee ? ' note-exp' : ''
      }">${note}</div></div>
    </div>
    <div class="r-train">${pastille}<div class="txt"><span class="nom-rame">${echapper(p.rame)}</span></div></div>
    <div>${supprime ? '' : chipHtml(p, maintenant_s)}</div>
    <div class="r-statut">${statut}</div>
  </div>`;
}

function afficheEtatSpecial(html: string): void {
  $('corps').style.display = 'none';
  $('entetes').style.visibility = 'hidden';
  const special = $('etat-special');
  special.style.display = 'flex';
  if (dernierEtatSpecial !== html) {
    dernierEtatSpecial = html;
    special.innerHTML = html;
  }
}

function afficheTableau(lignes: string[]): void {
  dernierEtatSpecial = '';
  $('etat-special').style.display = 'none';
  $('corps').style.display = 'flex';
  $('entetes').style.visibility = 'visible';
  $('corps').innerHTML = lignes.join('');
}

/**
 * Gare FERMÉE : hors de la section exploitée (travaux) ou sous le tronçon
 * Bellevue – Nid d'Aigle. Jamais muet, et jamais confondu avec « service
 * terminé » : le message vient de la supervision, à défaut d'un texte
 * bilingue construit sur la section réelle (`fermetureGare()`).
 */
function htmlTronconFerme(fermeture: FermetureGare): string {
  return `<h2>${echapper(fermeture.titre_fr)}</h2>
    <p>${echapper(fermeture.texte_fr)}<br>
    <span class="en">${echapper(fermeture.texte_en)}</span></p>
    <img class="logo-fin" src="${__LOGO_ROND_BLANC__}" alt="" />`;
}

function htmlFinDeService(fin: FinDeService): string {
  const contenu =
    fin.premierDepart_s !== null
      ? `Premier départ demain à <b style="color:#fff">${formatHeure(fin.premierDepart_s)}</b><br>
    <span class="en">Service ended — first departure tomorrow at ${formatHeureEN(fin.premierDepart_s)}</span>`
      : `Reprise selon le calendrier saisonnier<br>
    <span class="en">Service ended — see seasonal timetable</span>`;
  return `<h2>Service terminé</h2>
    <p>${contenu}</p>
    <img class="logo-fin" src="${__LOGO_ROND_BLANC__}" alt="" />`;
}

// ---------------------------------------------------------------------------
// Prochaine arrivée, messages, météo
// ---------------------------------------------------------------------------

function rendsArrivee(gare: GareId, maintenant_s: number): void {
  if (!grille || !jour) return;
  // Tolérance maquette : l'arrivée reste affichée 1 min après l'heure réelle.
  const prochaine = prochaineArrivee(grille, jour, gare, maintenant_s - 60);
  const lbl = '<span class="lbl">Prochaine arrivée / Next arrival</span>';
  if (!prochaine) {
    $('arrivee').innerHTML = `${lbl}<span>— demain / tomorrow</span>`;
    return;
  }
  // La rame se reconnaît à sa PASTILLE, la même que dans le tableau au-dessus
  // — plus à un nom écrit dans sa couleur : le bleu de Marie et le rose de
  // Jeanne passaient mal sur le marine, et Marguerite (blanche) réclamait un
  // halo rouge pour exister.
  const machine = machineDe(prochaine.rame);
  $('arrivee').innerHTML = `${lbl}
    <b>${formatHeure(prochaine.heure_s)}</b>
    <span class="pastille" style="${styleRame(machine)}"></span><span class="rame-col">${echapper(prochaine.rame)}</span>
    <span>TRAIN ${prochaine.numero}, en provenance de ${echapper(nomGare(prochaine.provenance))}</span>`;
}

/** Dernier profil posé : le dessin ne change que quand un train bouge. */
let dernierProfil = '';

/**
 * Profil de la ligne dans le bandeau de titre : la gare du poste, et les
 * machines en ligne avec leur sens de marche. Leur position est ESTIMÉE le
 * long de la voie (`machinesSurLaLigne`, qui ajoute les machines à quai entre
 * deux trains et sorties du dépôt — décision du 13/12/2026 ; `avancementsTrains` : au prorata du temps entre deux gares,
 * retard déclaré compris — décision de l'exploitant du 10/11/2026, pour ce
 * dessin seulement). Réécrit seulement quand le dessin change : la position
 * est arrondie au demi-point — 28 réécritures en 60 s mesurées avec trois
 * machines en route, pour une boucle qui tourne à la seconde.
 */
function rendsProfil(gare: GareId, maintenant_s: number, sansTrain: boolean): void {
  if (!grille || !jour) return;
  const html = profilSvg({
    gares: grille.gares,
    sommet: sommetDeLaGrille(grille, jour.date),
    ici: gare,
    positions: sansTrain ? [] : machinesSurLaLigne(grille, jour, maintenant_s),
    machines: params?.machines ?? [],
  });
  if (html === dernierProfil) return;
  dernierProfil = html;
  $('profil').innerHTML = html;
}

function rendsMeteo(): void {
  if (!params || !grille) return;
  $('meteo').innerHTML = meteoHtml(params, grille);
}

// ---------------------------------------------------------------------------
// Cycle médias plein écran (docs/01 §2.5 — étape 7)
// ---------------------------------------------------------------------------

function mediasAffichables(): Media[] {
  const nowMs = heure.maintenantMs();
  return medias.filter(
    (m) => m.actif && (!m.expire_at || new Date(m.expire_at).getTime() >= nowMs),
  );
}

/** Veille ou écran neutre : plus de média, et le cycle repart des horaires. */
function arreteCycleMedias(): void {
  etatCycle = null;
  rendMedia(null, null);
}

/** Affiche (ou retire) le média voulu. Rendu seulement : aucune décision. */
function rendMedia(media: Media | null, suivant: Media | null): void {
  if (media === mediaAffiche) return; // rien n’a changé
  mediaAffiche = media;
  const conteneur = $('media-plein');
  if (!media) {
    document.body.classList.remove('mode-media');
    conteneur.innerHTML = '';
    return;
  }
  // `crossorigin="anonymous"` : Supabase Storage renvoie
  // `Access-Control-Allow-Origin: *` sur les objets publics. Sans cet
  // attribut la réponse est OPAQUE — son statut est illisible, donc un 404 ou
  // un 403 ne se distingue pas d'un succès. C'est aussi la moitié du
  // correctif de M-06 (le service worker met en cache définitivement les
  // réponses opaques, erreurs comprises), et elle n'attend rien de lui.
  conteneur.innerHTML =
    media.type === 'video'
      ? `<video src="${echapper(media.url)}" muted playsinline autoplay crossorigin="anonymous"></video>`
      : `<img src="${echapper(media.url)}" alt="" crossorigin="anonymous" />`;

  /** Rend la main aux horaires, comme le fait la fin normale d'une vidéo. */
  const cloreVue = (): void => {
    if (etatCycle) etatCycle = { ...etatCycle, finMs: heure.maintenantMs() };
  };

  /**
   * Le média ne s'affichera pas : on rend la main TOUT DE SUITE.
   *
   * Avant ce garde, `mode-media` était posé sans attendre et seul `ended`
   * était écouté : un fichier supprimé du bucket sans désactiver la ligne
   * `medias`, ou une 5G dégradée au Nid d'Aigle, peignait l'écran en NOIR
   * plein écran pendant toute la durée annoncée (3 à 120 s, 8 par défaut),
   * puis recommençait à chaque tour. Vu d'un voyageur ou d'un agent, l'écran
   * paraissait en panne — ça déclenchait des interventions inutiles en gare.
   */
  const abandonne = (raison: string): void => {
    // Dit franchement dans la console du poste : une panne muette se répète,
    // et c'est cette ligne qui dira à l'exploitant de désactiver le média.
    console.warn(`[media] « ${media.nom} » injoignable (${raison}) : retour aux horaires`);
    document.body.classList.remove('mode-media');
    conteneur.innerHTML = '';
    cloreVue();
  };

  /** Le média est DÉCODÉ : c'est seulement là qu'il peut couvrir l'écran. */
  const montre = (): void => {
    document.body.classList.add('mode-media');
  };

  if (media.type === 'video') {
    const video = conteneur.querySelector('video');
    if (!video) return abandonne('élément vidéo absent');
    // `loadeddata` : la première image est décodée, donc il y a quelque chose
    // à montrer. `canplay` arriverait plus tôt mais sans garantie d'image.
    video.addEventListener('loadeddata', montre);
    video.addEventListener('error', () => abandonne('erreur de chargement'));
    // Une vidéo plus courte que sa durée annoncée rend la main tout de suite.
    video.addEventListener('ended', cloreVue);
    // Déjà décodée (média rejoué, cache du service worker) : l'événement a pu
    // partir avant la pose de l'écouteur. HAVE_CURRENT_DATA = 2.
    if (video.readyState >= 2) montre();
  } else {
    const image = conteneur.querySelector('img');
    if (!image) return abandonne('élément image absent');
    image.addEventListener('load', montre);
    image.addEventListener('error', () => abandonne('erreur de chargement'));
    // `complete` vaut aussi VRAI après un échec : c'est `naturalWidth` qui
    // distingue une image décodée d'une image manquante.
    if (image.complete) {
      if (image.naturalWidth > 0) montre();
      else abandonne('erreur de chargement');
    }
  }

  // Préchargement du suivant (les vidéos sont mises en cache par le SW)
  if (suivant?.type === 'image') new Image().src = suivant.url;
}

function gereMedias(departs: PassageGare[], maintenant_s: number): void {
  const nowMs = heure.maintenantMs();
  const dureeHoraires = params?.duree_horaires_s ?? 20;
  // JAMAIS de média tant qu'un train occupe le quai (de son arrivée jusqu'à
  // son retrait de l'affichage), ni dans les 2 min avant un départ
  // (docs/01 §3). La règle vit dans le moteur, avec celle de la case de
  // compte à rebours : deux sources divergentes laissaient passer les médias
  // pendant les arrêts longs.
  const departProche = quaiOccupe(
    departs,
    maintenant_s,
    params?.a_quai_origine_s ?? A_QUAI_ORIGINE_DEFAUT_S,
  );
  const liste = mediasAffichables();
  etatCycle ??= etatInitial(dureeHoraires, nowMs);
  etatCycle = prochainEtat(
    etatCycle,
    liste,
    params?.mode_medias ?? 'alterne',
    dureeHoraires,
    departProche,
    nowMs,
  );
  const vue = etatCycle.vue;
  const courant = vue.vue === 'media' ? (liste[vue.index] ?? null) : null;
  const suivant = vue.vue === 'media' ? (liste[vue.index + 1] ?? liste[0] ?? null) : null;
  rendMedia(courant, suivant);
}

// ---------------------------------------------------------------------------
// États d'erreur et veille nuit
// ---------------------------------------------------------------------------

function afficheErreur(titre: string, detail: string): void {
  document.body.classList.add('mode-erreur');
  $('erreur-config').innerHTML = `<h2>${echapper(titre)}</h2><p>${detail}</p>`;
}

/** Délai de réessai quand aucune source de données n'est disponible. */
const REESSAI_SANS_SOURCE_MS = 5 * 60_000;

/**
 * Écran neutre PERMANENT : logo, horloge et message bilingue déjà présents
 * dans la page, exactement comme au-delà de `duree_cache_min`. Aucun horaire
 * n'est affiché puisque aucune source fiable n'est disponible (C-02).
 *
 * Le rechargement périodique est indispensable : la décision est prise une
 * seule fois au chargement, et un échec TRANSITOIRE de `config.js` (coupure
 * au démarrage) figerait sinon l'écran en neutre jusqu'à une intervention sur
 * place. `config.js` étant servi réseau d'abord par le service worker,
 * l'écran se répare seul dès qu'il redevient joignable.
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

function majHorloge(maintenant_s: number): void {
  $('horloge').innerHTML =
    `${formatHeure(maintenant_s)}<span class="sec">${String(maintenant_s % 60).padStart(2, '0')}</span>`;
  $('date-jour').textContent = heure.dateLongue();
}

/**
 * Veille propre à CE poste, rapportée par le signal de vie (donc rafraîchie
 * au plus tard au cycle suivant, sans rechargement de page).
 */
let veillePoste: { debut?: string | null; fin?: string | null } | null = null;
/**
 * Vitesse du bandeau PROPRE à ce poste (px/s), reçue par le signal de vie ;
 * null = il suit le réglage global. La bonne vitesse dépend de l'écran :
 * taille, distance de lecture et quantité d'information diffusée diffèrent
 * d'une gare à l'autre. Appliquée sans rechargement, comme la veille.
 */
let vitessePoste: number | null = null;

/** Vitesse retenue à cet écran : la sienne, sinon celle du réglage global. */
function vitesseBandeau(): number {
  return vitesseTickerEffective(params?.vitesse_ticker_px_s, vitessePoste).px_s;
}

function estEnVeille(maintenant_s: number): boolean {
  if (!params) return false;
  const { fenetre } = veilleEffective(params.veille_nuit, veillePoste);
  return enVeille(fenetre.debut, fenetre.fin, maintenant_s);
}

// ---------------------------------------------------------------------------
// Boucle principale — re-rendu 1×/s maximum (contrainte CLAUDE.md)
// ---------------------------------------------------------------------------

function rendre(gare: GareId): void {
  const maintenant = heure.maintenantS();
  majHorloge(maintenant);

  // ÉCART D'HORLOGE (lot 5). Le Raspberry n'a pas de pile : à froid il repart
  // sur une date fantaisiste. La mesure ne coûte aucune requête, elle lit
  // l'en-tête `Date` des réponses déjà demandées (src/core/horloge.ts).
  //   - écart modéré : l'écran continue d'afficher, et il le DIT ;
  //   - écart important : plus aucun horaire, la fenêtre des états de quai ne
  //     dure que 30 s et « PARTI » ferait s'en aller un voyageur.
  const horloge = etatHorloge(fournisseur?.ecartHorlogeMs() ?? null);
  document.body.classList.toggle('mode-horloge', horloge === 'ecart-dit');

  // Données inutilisables : périmées, ou horloge trop fausse pour que les
  // états de quai — et la DATE elle-même — veuillent encore dire quelque chose.
  const age = sync?.ageMs() ?? null;
  const neutreDonnees = age === null || age > dureeCacheMs() || horloge === 'ecart-bloquant';

  // Ce que la journée permet de montrer, tranché par src/core/ AVANT toute
  // sortie sur `!grille` : c'est `grille === null` qui DÉFINIT le hors-saison
  // (défaut du 28/09/2026 — en-têtes vides, message de fermeture
  // inatteignable). Jamais sur des données qu'on sait inutilisables : un
  // Raspberry reparti sur une date fantaisiste annoncerait une fermeture.
  const vue = neutreDonnees ? null : vueJournee(grilles, jour, grille);
  const fermee = vue === 'fermee';

  // Badge calculé AVANT toute sortie : sinon il resterait peint par-dessus
  // l'écran neutre ou la veille nuit (z-index supérieur). Il porte DEUX faits
  // — l'âge des données et la nature de la journée (F-16) — et la décision
  // vit dans badgeFraicheur(), PURE et testée, partagée avec la grille.
  // Hors saison, la veille est PERMANENTE : la plage de nuit est sans objet.
  const veille = fermee || estEnVeille(maintenant);
  // JOURNÉE SANS AUCUN TRAIN, déclarée en supervision (31/12/2026) : le grand
  // bandeau remplace le tableau. La veille de nuit et l'écran neutre gardent
  // la priorité ; hors saison, c'est le message de saison qui parle.
  const declarees = params?.jours_sans_exploitation;
  const sansTrain =
    vue === 'horaires' && jour
      ? annonceSansTrain('jour', declarees, grilles, jour.date, gare)
      : null;
  const badge = badgeFraicheur({
    ageMs: age,
    seuilBadgeMs: SEUIL_BADGE_MS,
    dureeCacheMs: dureeCacheMs(),
    heureSync: sync?.heureSync() ?? null,
    // Journée sans train : aucun horaire à l'écran, donc rien de « théorique ».
    jour: sansTrain ? null : jour,
    veille,
  });
  document.body.classList.toggle('mode-degrade', badge.visible);
  if (badge.visible) $('badge-cache').textContent = badge.texte;

  // 1. Veille (écran noir + horloge discrète) : la nuit, ou HORS SAISON, où
  //    le message de fermeture s'affiche sous l'horloge (`mode-fermee`). Le
  //    bandeau de messages ne défile pas : un bandeau qui bouge sur un écran
  //    en veille contredit l'économie cherchée, et des messages de saison
  //    sans échéance continueraient d'être annoncés sur une ligne fermée.
  document.body.classList.toggle('mode-fermee', fermee);
  document.body.classList.toggle('mode-veille', veille);
  if (veille) {
    $('horloge-veille').textContent = formatHeure(maintenant);
    arreteCycleMedias();
    return;
  }

  // 2. Écran neutre : données inutilisables, ou journée sur laquelle on ne
  //    peut rien affirmer — dont le TROU DE SAISIE entre deux périodes
  //    (etatSaison()) : « informations momentanément indisponibles » est
  //    vrai, « le Tramway est fermé » ne le serait pas. JAMAIS d'horaires dont
  //    on sait qu'ils trompent.
  const neutre = neutreDonnees || vue === 'indisponible';
  document.body.classList.toggle('mode-neutre', neutre);
  if (neutre) {
    $('horloge-neutre').textContent = formatHeure(maintenant);
    arreteCycleMedias();
    return;
  }

  // Garde de TYPAGE seulement : `vue === 'horaires'` garantit les deux.
  if (!grille || !jour) return;

  rendsProfil(gare, maintenant, sansTrain !== null);

  if (sansTrain) {
    document.body.classList.add('mode-sans-train');
    afficheEtatSpecial(sansTrainHtml(sansTrain));
    arreteCycleMedias();
    $('arrivee').style.display = 'none';
    majTicker(messagesVisibles(messages, gare, [], heure.maintenantMs()), vitesseBandeau());
    return;
  }

  // Le moteur horaires ignore le remplissage : la jointure (date, numéro) se
  // fait ici, sur ce qu'il vient de calculer.
  const passages = appliqueAffluence(passagesPourGare(grille, jour, gare, maintenant), affluence);
  // Les départs, et l'arrivée d'une montée qui finit EXCEPTIONNELLEMENT ici
  // (`lignesDuTableau`) — la même liste que l'embed.
  const departs = lignesDuTableau(passages).slice(0, 5);

  // Gare fermée AVANT fin de service : une gare fermée pour travaux ne doit
  // jamais annoncer « service terminé », qui laisserait croire à une reprise
  // le lendemain.
  const tronconFerme = etatTronconFerme(grille, jour, gare, maintenant);
  const fermeture = tronconFerme
    ? fermetureGare(jour, gare, nomGare, sommetDeLaGrille(grille, jour.date))
    : null;
  const fin = tronconFerme ? null : finDeService(grille, jour, gare, maintenant, grilleDemain);
  // La VEILLE d'une journée sans train : après le dernier départ, « premier
  // départ demain » serait faux. Une gare FERMÉE garde son propre message.
  const demainSansTrain = fin
    ? annonceSansTrain('veille', declarees, grilles, jour.date, gare)
    : null;
  document.body.classList.toggle('mode-sans-train', demainSansTrain !== null);
  if (demainSansTrain)
    afficheEtatSpecial(
      sansTrainHtml(
        demainSansTrain,
        '<p class="avant">Service terminé<span class="en" lang="en">Service ended</span></p>',
      ),
    );
  else if (fermeture) afficheEtatSpecial(htmlTronconFerme(fermeture));
  else if (fin) afficheEtatSpecial(htmlFinDeService(fin));
  else {
    const trains = trainsParNumero();
    afficheTableau(departs.map((p) => ligneHtml(p, maintenant, trains)));
  }

  // Les médias ne recouvrent JAMAIS un état spécial (tronçon fermé, fin de
  // service) : l'information voyageur prime.
  if (tronconFerme || fin) arreteCycleMedias();
  else gereMedias(departs, maintenant);

  // Gare FERMÉE : pas de bandeau « prochaine arrivée — demain », qui
  // promettrait un train là où il n'en viendra aucun tant que la section
  // reste restreinte. C'est la même faute que « service terminé ».
  const bandeauArrivee = $('arrivee');
  bandeauArrivee.style.display = fermeture || demainSansTrain ? 'none' : '';
  if (!fermeture && !demainSansTrain) rendsArrivee(gare, maintenant);
  majTicker(messagesVisibles(messages, gare, passages, heure.maintenantMs()), vitesseBandeau());
}

async function demarre(): Promise<void> {
  if (!gareParam || !(ORDRE_GARES as readonly string[]).includes(gareParam)) {
    const liste = GARES_ORDINAIRES.map((g) => `<code>${g}</code>`).join(' · ');
    afficheErreur(
      'Écran non configuré / Screen not configured',
      `Le paramètre <code>?gare=</code> est manquant ou inconnu. / The <code>?gare=</code> parameter is missing or unknown.<br><br>Gares valides / valid stations : ${liste}<br><br>Exemple / example : <code>ecran.html?gare=saint-gervais</code>`,
    );
    window.setInterval(() => majHorloge(heure.maintenantS()), 1000);
    return;
  }
  const gare = gareParam as GareId;

  // HORLOGE ARMÉE AVANT TOUT AWAIT. Elle était lancée à la toute fin de
  // `demarre()` : si une attente ne rendait jamais la main, elle ne démarrait
  // jamais et l'écran restait sur la coquille HTML, horloge figée. Ce minuteur
  // de secours est LIBÉRÉ dès que la boucle de rendu prend le relais — elle
  // met l'heure à jour elle-même, et deux minuteurs à la seconde tourneraient
  // pour rien 18 h par jour.
  const horlogeSecours = window.setInterval(() => majHorloge(heure.maintenantS()), 1000);
  majHorloge(heure.maintenantS());

  enregistreServiceWorker();
  demarreAntiBurnIn();

  // C-02 — Aucune donnée réelle et aucune démonstration explicitement demandée :
  // on n'invente RIEN. Sans ce garde-fou, l'écran retombait silencieusement sur
  // le fournisseur de démonstration, qui annonce en gare un retard et une
  // suppression INVENTÉS par-dessus la vraie grille officielle.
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

  const charge = async (): Promise<DonneesEcran> => {
    const dateJour = heure.dateISO();
    const [grilles, p, m, j, med, aff] = await Promise.all([
      provider.getGrilles(),
      provider.getParams(),
      provider.getMessages(gare),
      provider.getJour(dateJour),
      provider.getMedias(gare),
      provider.getAffluence(dateJour),
    ]);
    return { grilles, params: p, messages: m, jour: j, medias: med, affluence: aff };
  };

  const applique = (d: DonneesEcran): void => {
    jour = d.jour;
    params = d.params;
    messages = d.messages;
    medias = d.medias;
    // Un instantané écrit AVANT ce déploiement n'a pas le champ : sans ce
    // repli, la première image après une mise à jour hors ligne planterait
    // sur un `undefined`. C'est exactement la leçon C-01.
    affluence = d.affluence ?? [];
    grilles = d.grilles;
    grille = grillePourJour(d.grilles, d.jour);
    grilleDemain = serviceActif(d.grilles, dateSuivante(d.jour.date));
    if (!grille) return;
    document.title = titrePage(`TMB — ${nomGare(gare)}`);
    $('gare-nom').textContent = nomGare(gare);
    const altitude = grille.gares.find((g) => g.id === gare)?.altitude_m;
    // L'altitude est un CHIFFRE, pas une étiquette : « 786 m », comme sur une
    // plaque de gare de montagne. Le mot « altitude » n'ajoutait rien.
    $('gare-alt').textContent =
      altitude !== undefined ? `${altitude.toLocaleString('fr-FR')}\u00a0m` : '';
    rendsMeteo();
  };

  sync = creeSynchronisation<DonneesEcran>({
    cleSnapshot: `tmb-ecran-${gare}`,
    charge,
    applique,
    // L'instantané relu ne passe pas par getParams() : même assainissement.
    valide: (d) => ({ ...d, params: paramsValides(d.params) }),
  });
  // BORNÉE DANS LE TEMPS : tant que la première synchronisation n'a pas rendu
  // la main, la boucle de rendu n'est pas armée et l'écran reste sur la
  // coquille HTML — tableau VIDE, qui se lit en gare comme « plus aucun train
  // aujourd'hui ». L'expiration vaut échec : écran neutre, jamais un tableau
  // vide. Sans réseau ni cache, la boucle affiche l'écran neutre de même.
  await avecDelai(sync.demarre(), DELAI_PREMIERE_SYNCHRO_MS, false);

  // Resynchronisation : temps réel (onChange), périodique 30 s, retour réseau,
  // et changement de date (minuit) détecté dans la boucle.
  provider.onChange(() => sync?.resynchronise());
  window.setInterval(() => sync?.resynchronise(), 30_000);
  window.addEventListener('online', () => sync?.resynchronise());

  // Signal de vie — la commande « recharger » est honorée par le provider.
  // JAMAIS en mode aperçu (?apercu=1) : un onglet de supervision battrait sous
  // l'identifiant du Raspberry Pi, fausserait sa dernière vue et consommerait
  // son ordre de rechargement. JAMAIS non plus sans `?ecran=` : une page qui
  // ne sait pas quel poste elle est ne doit rien affirmer sur aucun poste.
  // L'aperçu, lui, ne s'en plaint pas : il SAIT qu'il n'est pas un poste.
  if (url.get('apercu') === '1') {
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
          type: 'ecran',
          version_app: import.meta.env.MODE,
          // Preuve de FRAÎCHEUR : l'écran peut tourner en affichant un
          // instantané périmé — la supervision doit pouvoir le voir.
          donnees_maj: sync?.derniereSyncISO() ?? null,
          date_affichee: jour?.date ?? null,
        })
        .then((reglages) => {
          // Veille propre au poste : appliquée sans rechargement, au plus tard
          // au cycle de signal de vie suivant.
          veillePoste = reglages.veille;
          vitessePoste = reglages.vitesse_ticker_px_s;
        })
        .catch(journaliseHeartbeat);
    };
    bat();
    window.setInterval(bat, INTERVALLE_HEARTBEAT_MS);
  }

  window.clearInterval(horlogeSecours); // la boucle ci-dessous s'en charge
  rendre(gare);
  window.setInterval(() => {
    if (jour && jour.date !== heure.dateISO()) sync?.resynchronise(); // passage de minuit
    rendre(gare);
  }, 1000);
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
