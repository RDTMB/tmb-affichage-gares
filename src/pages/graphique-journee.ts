// LA JOURNÉE D'UN COUP D'ŒIL — le graphique de circulation de la supervision
// (demande de l'exploitant du 25/12/2026) : les heures en largeur, les gares en
// hauteur, un trait par train. Deux traits qui se coupent = deux trains qui se
// croisent ; un trait plat = un arrêt.
//
// LES GARES SONT ESPACÉES SELON LA DISTANCE, pas selon l'altitude (demande du
// 27/12/2026) : la pente d'un trait est donc la VITESSE du train. Ne pas y
// remettre `altitude_m`, qui sert au profil de la ligne (profil-ligne.ts).
//
// CE QU'IL MONTRE :
//   - la journée EFFECTIVE, brouillon compris : un retard déclaré décale le
//     trait avant même la publication, comme dans le tableau juste en dessous ;
//   - les courses SANS VOYAGEURS, en tirets : absentes des écrans, elles
//     occupent quand même la voie, et c'est ici l'exploitation qui regarde ;
//   - les trains SUPPRIMÉS, en pointillé gris, à leur heure de grille ;
//   - aujourd'hui seulement : l'heure qu'il est, et chaque machine posée sur
//     son trait.
//
// LA POSITION EST ESTIMÉE, PAS MESURÉE : même calcul que le profil de la ligne
// (`machinesSurLaLigne`, src/core/horaires.ts), d'après la grille et le retard
// déclaré. La page le dit à côté du dessin, en permanence.
//
// PUR : aucune lecture du DOM, aucune horloge. Les dimensions sont en pixels
// réels et non dans un `viewBox` étiré : au téléphone le dessin DÉFILE, il ne
// rapetisse pas ses textes sous les 12 px de la charte.
import {
  avancementsTrains,
  formatHeure,
  libelleTrainCourt,
  machinesSurLaLigne,
  sommetDeLaGrille,
  trainsDuJour,
} from '../core/horaires';
import type { GareId, Grille, Jour, Machine, TrainJour } from '../core/types';
import { anneauSur, couleurSure, echapper } from './affichage-commun';
import { sigleGare } from './profil-ligne';

/** En deçà, deux trains qui se suivent ne se distinguent plus : le dessin défile. */
export const PX_PAR_MINUTE_MIN = 1.6;
/** Largeur de cadre sous laquelle les gares s'écrivent en sigles (FAY, STG…). */
const SEUIL_COMPACT = 640;

/** Bandes horizontales : heure courante, numéros des descentes / des montées, heures. */
const BANDE_HEURE = 24;
const BANDE_NUMEROS = 20;
const BANDE_AXE = 22;
const MARGE_X = 16;
/**
 * Écart (px) sous lequel des machines partagent UNE pastille, coupée en autant
 * de parts. Toujours sur la ligne de l'heure : décalée à côté, une machine se
 * lisait en avance ou en retard (retour de l'exploitant du 27/12/2026). La
 * pastille partagée est plus large que cet écart : elle couvre les deux tracés.
 */
const MACHINES_ENSEMBLE = 8;
const RAYON_SEULE = 6.5;
const RAYON_ENSEMBLE = 10;

export interface EntreeGraphique {
  grille: Grille;
  jour: Jour;
  machines: readonly Machine[];
  /** Secondes depuis minuit, ou `null` si la journée affichée n'est pas aujourd'hui. */
  maintenant_s: number | null;
  /** Largeur disponible pour tout le graphique, noms de gares compris. */
  largeur: number;
}

export interface Graphique {
  /** Noms des gares : à part, pour rester en place quand le tracé défile. */
  gares: string;
  trace: string;
  legende: string;
  /** « 3 trains en ligne », « Premier départ à 09:00 »… ; vide hors aujourd'hui. */
  etat: string;
  /** Abscisse de l'heure courante dans le tracé, ou `null` si elle n'y est pas. */
  xMaintenant: number | null;
}

interface Trait {
  train: TrainJour;
  points: { gare: GareId; s: number }[];
  debut: number;
  fin: number;
}

/**
 * Position de chaque gare sur la voie, en km depuis Le Fayet. Constante de la
 * ligne, au dixième : assez pour espacer des gares sur un dessin, PAS une
 * référence pour l'exploitation. Ici et non dans la grille : les grilles déjà
 * enregistrées n'ont pas ce champ. Un `Record` : une gare ajoutée à la ligne
 * sans sa distance ne compile pas.
 */
export const DISTANCES_KM: Readonly<Record<GareId, number>> = {
  'le-fayet': 0,
  'saint-gervais': 1.7,
  motivon: 4.6,
  'col-de-voza': 7.7,
  bellevue: 9.1,
  'mont-lachat': 10.7,
  'nid-daigle': 12.7,
};

const r1 = (v: number): number => Math.round(v * 10) / 10;

/** Les heures RÉELLES d'un train, arrêt compris : arrivée puis départ de chaque gare. */
function traitDe(train: TrainJour): Trait | null {
  const decalage = train.statut === 'retard' ? train.retard_min * 60 : 0;
  const points: Trait['points'] = [];
  for (const p of train.passages) {
    if (p.arrivee_s !== null) points.push({ gare: p.gare, s: p.arrivee_s + decalage });
    if (p.depart_s !== null && p.depart_s !== p.arrivee_s) {
      points.push({ gare: p.gare, s: p.depart_s + decalage });
    }
  }
  const premier = points[0];
  const dernier = points[points.length - 1];
  if (!premier || !dernier || points.length < 2) return null;
  return { train, points, debut: premier.s, fin: dernier.s };
}

/** Une machine : un rond. Plusieurs au même endroit : un disque, une part chacune. */
function pastilleMachines(
  cx: number,
  cy: number,
  rames: readonly string[],
  machines: ReadonlyMap<string, Machine>,
): string {
  const noms = rames.map((r) => r || 'Machine à attribuer').join(', ');
  const titre = `<title>${echapper(`${noms}, position estimée`)}</title>`;
  if (rames.length === 1) {
    const m = machines.get(rames[0] ?? '');
    return `<circle class="gj-machine" cx="${cx}" cy="${cy}" r="${RAYON_SEULE}" fill="${couleurSure(m?.couleur)}" stroke="${
      anneauSur(m?.cercle) ?? '#ffffff'
    }">${titre}</circle>`;
  }
  const bord = (part: number, r: number): string => {
    const angle = (part / rames.length) * 2 * Math.PI - Math.PI / 2;
    return `${r1(cx + r * Math.cos(angle))} ${r1(cy + r * Math.sin(angle))}`;
  };
  const parts = rames.map((rame, i) => {
    const m = machines.get(rame);
    const anneau = anneauSur(m?.cercle);
    // Son contour est coloré, celui des autres est blanc : à rayon égal, elle déborderait.
    const r = RAYON_ENSEMBLE - (anneau ? 1 : 0);
    const d = `M${cx} ${cy}L${bord(i, r)}A${r} ${r} 0 0 1 ${bord(i + 1, r)}Z`;
    return {
      anneau,
      svg: `<path class="gj-part" d="${d}" fill="${couleurSure(m?.couleur)}" stroke="${anneau ?? '#ffffff'}" />`,
    };
  });
  // La part cerclée (Marguerite) en dernier : son contour reste entier.
  const dessin = [...parts.filter((p) => !p.anneau), ...parts.filter((p) => p.anneau)];
  return `<g class="gj-ensemble"><circle class="gj-halo" cx="${cx}" cy="${cy}" r="${RAYON_ENSEMBLE + 2}" />${dessin
    .map((p) => p.svg)
    .join('')}${titre}</g>`;
}

function etatLigne(traits: readonly Trait[], enLigne: number, maintenant: number): string {
  const actifs = traits.filter((t) => t.train.statut !== 'supprime');
  if (actifs.length === 0) return 'Aucun train ne circule';
  const premier = Math.min(...actifs.map((t) => t.debut));
  if (enLigne > 0) return `${enLigne} train${enLigne > 1 ? 's' : ''} en ligne`;
  if (maintenant < premier) return `Premier départ à ${formatHeure(premier)}`;
  if (maintenant > Math.max(...actifs.map((t) => t.fin))) return 'Service terminé';
  return 'Aucun train en ligne';
}

/** Le graphique de la journée, ou `null` quand il n'y a aucun train à dessiner. */
export function graphiqueJournee(e: EntreeGraphique): Graphique | null {
  // `trainsDuJour()` retire les courses à vide, pour les écrans. On les lui
  // présente ici comme ordinaires, et on retient lesquelles le sont.
  const aVide = new Set(e.jour.circulations.filter((c) => c.sans_voyageurs).map((c) => c.numero));
  const jour: Jour = {
    ...e.jour,
    circulations: e.jour.circulations.map((c) => ({ ...c, sans_voyageurs: false })),
  };
  const trains = trainsDuJour(e.grille, jour);
  const traits = trains
    .map(traitDe)
    .filter((t): t is Trait => t !== null)
    .sort((a, b) => a.debut - b.debut);
  if (traits.length === 0) return null;

  // Les gares DU JOUR : rien au-dessus du sommet de la grille (l'hiver, le
  // Nid d'Aigle n'est pas dessiné — même règle que le profil de la ligne).
  const rangSommet = e.grille.gares.findIndex(
    (g) => g.id === sommetDeLaGrille(e.grille, jour.date),
  );
  const gares = rangSommet < 1 ? e.grille.gares : e.grille.gares.slice(0, rangSommet + 1);
  const distances = gares.map((g) => DISTANCES_KM[g.id]);
  const depart = Math.min(...distances);
  const etendue = Math.max(...distances) - depart || 1;

  const compact = e.largeur < SEUIL_COMPACT;
  const hauteurLigne = compact ? 180 : 230;
  const largeurGares = compact ? 40 : 104;
  const haut = BANDE_HEURE + BANDE_NUMEROS;
  const pied = haut + hauteurLigne;
  const hauteur = pied + BANDE_NUMEROS + BANDE_AXE;
  const y = new Map<GareId, number>(
    gares.map((g) => [g.id, r1(pied - ((DISTANCES_KM[g.id] - depart) / etendue) * hauteurLigne)]),
  );

  const t0 = Math.floor((Math.min(...traits.map((t) => t.debut)) - 300) / 1800) * 1800;
  const t1 = Math.ceil((Math.max(...traits.map((t) => t.fin)) + 300) / 1800) * 1800;
  const largeur = Math.round(
    Math.max(e.largeur - largeurGares, ((t1 - t0) / 60) * PX_PAR_MINUTE_MIN + 2 * MARGE_X),
  );
  const x = (s: number): number => r1(MARGE_X + ((s - t0) / (t1 - t0)) * (largeur - 2 * MARGE_X));

  const nomsGares = gares
    .map(
      (g) =>
        `<text class="gj-gare" x="${largeurGares - 8}" y="${r1((y.get(g.id) ?? 0) + 4)}" text-anchor="end">${echapper(
          compact ? sigleGare(g) : g.nom,
        )}<title>${echapper(g.nom)}, km ${DISTANCES_KM[g.id].toLocaleString('fr-FR')}</title></text>`,
    )
    .join('');

  let fond = '';
  for (let s = Math.ceil(t0 / 3600) * 3600; s <= t1; s += 3600) {
    fond += `<path class="gj-heure" d="M${x(s)} ${haut}V${pied}" /><text class="gj-axe" x="${x(s)}" y="${hauteur - 5}" text-anchor="middle">${s / 3600} h</text>`;
  }
  for (const g of gares) fond += `<path class="gj-ligne" d="M0 ${y.get(g.id)}H${largeur}" />`;

  const machines = new Map(e.machines.map((m) => [m.nom, m]));
  const maintenant = e.maintenant_s;
  let traces = '';
  let numeros = '';
  /** Fin du dernier numéro écrit, par hauteur : deux numéros ne se recouvrent pas. */
  const occupe = new Map<number, number>();
  for (const { train, points, debut, fin } of traits) {
    const places = points.flatMap((p) => {
      const py = y.get(p.gare);
      return py === undefined ? [] : [{ x: x(p.s), y: py }];
    });
    const origine = places[0];
    if (!origine || places.length < 2) continue;
    const supprime = train.statut === 'supprime';
    const passe = maintenant !== null && fin < maintenant;
    const enCours = maintenant !== null && !supprime && debut <= maintenant && !passe;
    const vide = aVide.has(train.numero);
    const classes = [
      'gj-train',
      supprime ? 'supprime' : vide ? 'a-vide' : '',
      passe ? 'passe' : '',
      enCours ? 'en-cours' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const nom = libelleTrainCourt(train, trains);
    const retard = train.statut === 'retard' ? ` +${train.retard_min}` : '';
    const detail = [
      nom,
      train.rame || 'machine à attribuer',
      `${formatHeure(debut)} → ${formatHeure(fin)}`,
      supprime ? 'supprimé' : retard ? `retard ${train.retard_min} min` : '',
      vide ? 'sans voyageurs' : '',
    ]
      .filter(Boolean)
      .join(', ');

    const d = `M${places.map((p) => `${p.x} ${p.y}`).join('L')}`;
    const m = machines.get(train.rame);
    const anneau = anneauSur(m?.cercle);
    // Marguerite est BLANCHE cerclée de rouge : son trait reprend sa pastille,
    // un cœur blanc bordé de rouge. Un trait rouge plein se lirait « alerte ».
    const trait = supprime
      ? `<path class="gj-trait" d="${d}" />`
      : `<path class="gj-lisere" d="${d}" /><path class="gj-trait${anneau ? ' cercle' : ''}" d="${d}" stroke="${anneau ?? couleurSure(m?.couleur)}" />${
          anneau ? `<path class="gj-coeur" d="${d}" stroke="${couleurSure(m?.couleur)}" />` : ''
        }`;
    traces += `<g class="${classes}">${trait}<path class="gj-prise" d="${d}"><title>${echapper(detail)}</title></path></g>`;

    // Le numéro, à l'ORIGINE du train : sous la gare s'il monte, au-dessus s'il
    // descend. « T11 » s'écrit 11 ; un renfort ou un nom libre reste entier.
    const court = train.nature === 'grille' && !train.libelle ? String(train.numero) : nom;
    const py = r1(origine.y + (train.sens === 'montee' ? 16 : -8));
    const demi = ((court.length + retard.length) * 7.5) / 2;
    const px = r1(Math.max(origine.x, (occupe.get(py) ?? -Infinity) + demi + 4));
    occupe.set(py, px + demi);
    numeros += `<text class="gj-numero${supprime ? ' supprime' : ''}${passe ? ' passe' : ''}" x="${px}" y="${py}" text-anchor="middle">${echapper(
      court,
    )}${retard ? `<tspan class="gj-retard">${retard}</tspan>` : ''}</text>`;
  }

  let curseur = '';
  let etat = '';
  let xMaintenant: number | null = null;
  if (maintenant !== null) {
    etat = etatLigne(traits, avancementsTrains(e.grille, jour, maintenant).length, maintenant);
    if (maintenant >= t0 && maintenant <= t1) {
      xMaintenant = x(maintenant);
      const poses = machinesSurLaLigne(e.grille, jour, maintenant)
        .flatMap((a) => {
          const depuis = y.get(a.gare);
          const vers = a.vers === null ? depuis : y.get(a.vers);
          if (depuis === undefined || vers === undefined) return [];
          return [{ rame: a.rame, y: r1(depuis + (vers - depuis) * a.part) }];
        })
        .sort((a, b) => a.y - b.y);
      const groupes: (typeof poses)[] = [];
      for (const p of poses) {
        const dernier = groupes[groupes.length - 1];
        if (dernier?.[0] && p.y - dernier[0].y < MACHINES_ENSEMBLE) dernier.push(p);
        else groupes.push([p]);
      }
      const rang = new Map(e.machines.map((m, i) => [m.nom, i]));
      const pastilles = groupes
        .map((groupe) => {
          // Dans l'ordre des Paramètres, comme la légende : une machine ne change
          // pas de côté selon qu'elle arrive ou qu'elle repart.
          const rames = groupe
            .map((p) => p.rame)
            .sort((a, b) => (rang.get(a) ?? Infinity) - (rang.get(b) ?? Infinity) || 0);
          const milieu = r1(groupe.reduce((t, p) => t + p.y, 0) / groupe.length);
          return pastilleMachines(xMaintenant ?? 0, milieu, rames, machines);
        })
        .join('');
      // L'étiquette reste entière quand l'heure touche un bord du tracé.
      const xe = Math.min(largeur - 24, Math.max(24, xMaintenant));
      curseur = `<path class="gj-maintenant" d="M${xMaintenant} ${BANDE_HEURE - 4}V${pied}" />${pastilles}<rect class="gj-etiquette" x="${r1(
        xe - 23,
      )}" y="0" width="46" height="21" /><text class="gj-etiquette-heure" x="${xe}" y="15" text-anchor="middle">${formatHeure(maintenant)}</text>`;
    }
  }

  // Légende : les machines qui roulent ce jour-là, dans l'ordre des Paramètres,
  // puis les deux traits particuliers quand la journée en porte.
  const roulent = new Set(traits.map((t) => t.train.rame));
  const cles = e.machines
    .filter((m) => roulent.has(m.nom))
    .map((m) => {
      const anneau = anneauSur(m.cercle);
      return `<span class="gj-cle"><i class="gj-puce" style="background:${couleurSure(m.couleur)};${
        anneau ? `box-shadow:0 0 0 2px ${anneau}` : ''
      }"></i>${echapper(m.nom)}</span>`;
    });
  if (traits.some((t) => t.train.statut === 'supprime')) {
    cles.push('<span class="gj-cle"><i class="gj-echantillon supprime"></i>Supprimé</span>');
  }
  if (traits.some((t) => t.train.statut !== 'supprime' && aVide.has(t.train.numero))) {
    cles.push('<span class="gj-cle"><i class="gj-echantillon a-vide"></i>Sans voyageurs</span>');
  }

  return {
    gares: `<svg width="${largeurGares}" height="${hauteur}" aria-hidden="true">${nomsGares}</svg>`,
    trace: `<svg width="${largeur}" height="${hauteur}" role="img" aria-label="Graphique des trains de la journée : un trait par train, de gare en gare au fil des heures. Le tableau des circulations donne le détail.">${fond}${traces}${numeros}${curseur}</svg>`,
    legende: cles.join(''),
    etat,
    xMaintenant,
  };
}

const CLE_REPLI = 'tmb-graphique-replie';

/**
 * Branche le graphique sur la page et rend la fonction qui le redessine. Il se
 * redessine aussi seul : quand son cadre change de largeur (fenêtre, téléphone
 * tourné, onglet rouvert — un onglet masqué mesure 0 et ne dessine rien) et
 * toutes les dix secondes, pour que l'heure avance.
 */
export function brancheGraphique(
  racine: HTMLDetailsElement,
  lit: () => Omit<EntreeGraphique, 'largeur'> | null,
): () => void {
  const partie = (nom: string): HTMLElement => {
    const el = racine.querySelector<HTMLElement>(`[data-gj="${nom}"]`);
    if (!el) throw new Error(`graphique : partie « ${nom} » absente`);
    return el;
  };
  const cadre = partie('cadre');
  const defile = partie('trace');
  /** Ne réécrit que ce qui a changé : toutes les dix secondes, souvent rien. */
  const derniers = new Map<HTMLElement, string>();
  const ecrit = (el: HTMLElement, html: string): void => {
    if (derniers.get(el) === html) return;
    el.innerHTML = html;
    derniers.set(el, html);
  };

  // SUIVRE L'HEURE au téléphone, sans arracher le dessin des mains : on ne
  // recentre que si l'agent n'a pas fait défiler depuis notre dernier réglage.
  let dateSuivie = '';
  let reglage = 0;

  const rendre = (): void => {
    const entree = lit();
    const largeur = cadre.clientWidth;
    if (entree === null) {
      racine.hidden = true;
      return;
    }
    racine.hidden = false;
    if (largeur === 0 && racine.open) return;
    const g = graphiqueJournee({ ...entree, largeur });
    if (g === null) {
      racine.hidden = true;
      return;
    }
    partie('etat').textContent = g.etat;
    if (!racine.open) return;
    ecrit(partie('gares'), g.gares);
    ecrit(defile, g.trace);
    ecrit(partie('legende'), g.legende);

    const nouvelleDate = dateSuivie !== entree.jour.date;
    if (nouvelleDate || Math.abs(defile.scrollLeft - reglage) < 2) {
      dateSuivie = entree.jour.date;
      // Un tiers du cadre pour ce qui vient de passer, deux tiers pour la suite.
      defile.scrollLeft = g.xMaintenant === null ? 0 : g.xMaintenant - defile.clientWidth / 3;
      reglage = defile.scrollLeft;
    }
  };

  try {
    racine.open = localStorage.getItem(CLE_REPLI) !== '1';
  } catch {
    // stockage refusé : le graphique s'ouvre, comme la première fois
  }
  racine.addEventListener('toggle', () => {
    try {
      localStorage.setItem(CLE_REPLI, racine.open ? '0' : '1');
    } catch {
      // sans stockage, le choix ne survit pas au rechargement
    }
    rendre();
  });
  new ResizeObserver(rendre).observe(cadre);
  window.setInterval(rendre, 10_000);
  return rendre;
}
