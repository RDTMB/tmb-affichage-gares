// Le graphique de la journée (supervision). Ce que ces tests protègent : le
// dessin suit les heures RÉELLES (retard compris) et n'en invente aucune ; il
// montre à l'exploitation ce que les écrans taisent (courses à vide, trains
// supprimés) sans rien changer aux écrans ; l'heure n'apparaît qu'aujourd'hui ;
// et la page dit que la position est estimée.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import grandServiceJson from '../../docs/grilles-historique/2026-ete-grand-service.json';
import { generationJour, heureVersSecondes, trainsDuJour } from '../core/horaires';
import { ORDRE_GARES } from '../core/types';
import type { Circulation, Grille, Jour, Machine } from '../core/types';
import { DISTANCES_KM, graphiqueJournee, type Graphique } from './graphique-journee';

const GRAND = grandServiceJson as unknown as Grille;
const h = heureVersSecondes;
const MACHINES: Machine[] = [
  { nom: 'Marie', couleur: '#2E74B5', en_service: true },
  { nom: 'Anne', couleur: '#7FA51E', en_service: true },
  { nom: 'Jeanne', couleur: '#C2447A', en_service: true },
  { nom: 'Marguerite', couleur: '#FFFFFF', cercle: '#E52A23', en_service: true },
];

function jourGrand(modifs: Record<number, Partial<Circulation>> = {}): Jour {
  const jour = generationJour(GRAND, '2026-07-15');
  for (const c of jour.circulations) Object.assign(c, modifs[c.numero] ?? {});
  return jour;
}

function dessine(
  jour: Jour,
  maintenant: string | null = null,
  largeur = 1400,
  grille = GRAND,
): Graphique {
  const g = graphiqueJournee({
    grille,
    jour,
    machines: MACHINES,
    maintenant_s: maintenant === null ? null : h(maintenant),
    largeur,
  });
  if (!g) throw new Error('aucun graphique');
  return g;
}

/** Le groupe d'un train, retrouvé par le nom de sa bulle (« T11, … »). */
function groupe(g: Graphique, nom: string): string {
  const trouve = g.trace
    .split('<g ')
    .slice(1)
    .find((x) => x.includes(`<title>${nom},`));
  if (!trouve) throw new Error(`${nom} absent du graphique`);
  return trouve;
}
const departX = (g: Graphique, nom: string): number =>
  Number(/ d="M([\d.]+) /.exec(groupe(g, nom))?.[1]);

describe('graphiqueJournee — les trains', () => {
  it('un trait par train en circulation, ni plus ni moins', () => {
    const jour = jourGrand();
    const g = dessine(jour);
    expect(g.trace.match(/<g class="gj-train/g)).toHaveLength(trainsDuJour(GRAND, jour).length);
  });

  it('un retard déclaré décale le trait d’autant, et s’écrit à côté du numéro', () => {
    const normal = dessine(jourGrand());
    const retard = dessine(jourGrand({ 11: { statut: 'retard', retard_min: 30 } }));
    // T11 part à 11:00, T13 à 12:00 : l'écart des deux donne l'échelle.
    const heure = departX(normal, 'T13') - departX(normal, 'T11');
    expect(departX(retard, 'T11') - departX(normal, 'T11')).toBeCloseTo(heure / 2, 0);
    expect(groupe(retard, 'T11')).toContain('retard 30 min');
    expect(retard.trace).toContain('>11<tspan class="gj-retard"> +30</tspan>');
  });

  it('un train supprimé reste dessiné, à part, et la légende l’explique', () => {
    const g = dessine(jourGrand({ 11: { statut: 'supprime' } }));
    expect(groupe(g, 'T11')).toMatch(/^class="gj-train supprime"/);
    expect(g.legende).toContain('Supprimé');
    expect(dessine(jourGrand()).legende).not.toContain('Supprimé');
  });

  it('une course à vide est dessinée ici, sans revenir sur les écrans', () => {
    const jour = jourGrand({ 11: { sans_voyageurs: true } });
    expect(groupe(dessine(jour), 'T11')).toMatch(/^class="gj-train a-vide"/);
    expect(trainsDuJour(GRAND, jour).some((t) => t.numero === 11)).toBe(false);
    expect(jour.circulations.find((c) => c.numero === 11)?.sans_voyageurs).toBe(true);
  });

  it('au-dessus du sommet de la grille, aucune gare n’est dessinée (hiver)', () => {
    const hiver: Grille = {
      ...GRAND,
      montees: GRAND.montees
        .filter((t) => !t.express)
        .map((t) => ({ ...t, passages: t.passages.filter((p) => p.gare !== 'nid-daigle') })),
      descentes: [],
    };
    expect(dessine(jourGrand()).gares).toContain('>Nid d');
    expect(dessine(jourGrand(), null, 1400, hiver).gares).not.toContain('>Nid d');
  });

  it('une journée sans aucun train ne dessine rien', () => {
    const vide: Grille = { ...GRAND, montees: [], descentes: [] };
    const jour = { ...jourGrand(), circulations: [] };
    expect(
      graphiqueJournee({
        grille: vide,
        jour,
        machines: MACHINES,
        maintenant_s: null,
        largeur: 1400,
      }),
    ).toBeNull();
  });

  it('un nom libre est échappé', () => {
    const g = dessine(jourGrand({ 11: { libelle: '<img src=x>' } }));
    expect(g.trace).not.toContain('<img');
    expect(g.trace).toContain('&lt;img');
  });
});

describe('graphiqueJournee — l’heure', () => {
  it('un autre jour : ni heure, ni machine, ni train atténué', () => {
    const g = dessine(jourGrand());
    expect(g.xMaintenant).toBeNull();
    expect(g.etat).toBe('');
    expect(g.trace).not.toMatch(/gj-maintenant|gj-machine|passe|en-cours/);
  });

  it('l’heure avance vers la droite, les trains arrivés s’atténuent', () => {
    const matin = dessine(jourGrand(), '08:30');
    const midi = dessine(jourGrand(), '12:00');
    expect(midi.xMaintenant ?? 0).toBeGreaterThan(matin.xMaintenant ?? Infinity);
    expect(groupe(matin, 'T1')).toContain('passe');
    expect(groupe(matin, 'T11')).not.toContain('passe');
    expect(groupe(midi, 'T11')).toContain('en-cours');
  });

  it('la machine d’un train en route est posée SUR son trait', () => {
    const g = dessine(jourGrand(), '07:05');
    const machine = /class="gj-machine" cx="([\d.]+)" cy="([\d.]+)"/.exec(g.trace);
    const [mx, my] = [Number(machine?.[1]), Number(machine?.[2])];
    // Le Fayet 07:00 → Saint-Gervais 07:10 : à 07:05, le milieu du segment.
    const [, x1, y1, x2, y2] = (
      / d="M([\d.]+) ([\d.]+)L([\d.]+) ([\d.]+)/.exec(groupe(g, 'T1')) ?? []
    ).map(Number);
    expect(mx).toBeCloseTo(((x1 ?? 0) + (x2 ?? 0)) / 2, 0);
    expect(my).toBeCloseTo(((y1 ?? 0) + (y2 ?? 0)) / 2, 0);
  });

  it('deux machines ne se cachent jamais l’une l’autre, de toute la journée', () => {
    const jour = jourGrand();
    for (let s = h('06:50'); s <= h('18:40'); s += 60) {
      const g = graphiqueJournee({
        grille: GRAND,
        jour,
        machines: MACHINES,
        maintenant_s: s,
        largeur: 1400,
      });
      const poses = [
        ...(g?.trace.matchAll(/class="gj-machine" cx="([\d.]+)" cy="([\d.]+)"/g) ?? []),
      ].map((m) => [Number(m[1]), Number(m[2])] as const);
      poses.forEach((a, i) =>
        poses.slice(i + 1).forEach((b) => {
          expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThanOrEqual(9.9);
        }),
      );
    }
  });

  it('dit où en est la journée', () => {
    expect(dessine(jourGrand(), '05:00').etat).toBe('Premier départ à 07:00');
    expect(dessine(jourGrand(), '07:05').etat).toBe('1 train en ligne');
    expect(dessine(jourGrand(), '22:00').etat).toBe('Service terminé');
  });
});

describe('graphiqueJournee — l’espacement des gares', () => {
  const hauteurs = (g: Graphique): number[] =>
    [...g.gares.matchAll(/class="gj-gare" x="[\d.]+" y="([\d.]+)"/g)].map((m) => Number(m[1]));

  it('les distances suivent l’ordre de la ligne', () => {
    const km = ORDRE_GARES.map((g) => DISTANCES_KM[g]);
    expect(km).toEqual([...km].sort((a, b) => a - b));
    expect(new Set(km).size).toBe(km.length);
  });

  it('l’écart entre deux gares suit la distance, pas l’altitude', () => {
    const ys = hauteurs(dessine(jourGrand()));
    const bas = ys[0] ?? 0;
    const total = bas - (ys[ys.length - 1] ?? 0);
    GRAND.gares.forEach((g, i) => {
      const part = DISTANCES_KM[g.id] / DISTANCES_KM['nid-daigle'];
      expect((bas - (ys[i] ?? 0)) / total).toBeCloseTo(part, 2);
    });
    // Témoin : des altitudes fausses ne déplacent rien.
    const plate = { ...GRAND, gares: GRAND.gares.map((g) => ({ ...g, altitude_m: 0 })) };
    expect(hauteurs(dessine(jourGrand(), null, 1400, plate))).toEqual(ys);
  });

  it('même au téléphone et avec Mont Lachat, les noms ne se touchent pas', () => {
    const avec: Grille = {
      ...GRAND,
      gares: GRAND.gares.flatMap((g) =>
        g.id === 'nid-daigle'
          ? [{ id: 'mont-lachat' as const, nom: 'Mont Lachat', altitude_m: 2074 }, g]
          : [g],
      ),
    };
    const ys = hauteurs(dessine(jourGrand(), null, 350, avec));
    expect(ys).toHaveLength(7);
    ys.slice(1).forEach((y, i) => expect((ys[i] ?? 0) - y).toBeGreaterThanOrEqual(16));
  });
});

describe('graphiqueJournee — la place', () => {
  it('au téléphone, le tracé garde son échelle (il défile) et les gares sont en sigles', () => {
    const largeurTrace = (g: Graphique): number => Number(/<svg width="(\d+)"/.exec(g.trace)?.[1]);
    const tel = dessine(jourGrand(), '10:52', 350);
    expect(largeurTrace(tel)).toBeGreaterThan(1000);
    expect(tel.gares).toContain('>NDA<');
    // Au bureau, il tient dans le cadre : 1400 moins la colonne des gares.
    expect(largeurTrace(dessine(jourGrand(), '10:52', 1400))).toBe(1400 - 104);
  });

  it('la page dit que les positions sont estimées', () => {
    const html = readFileSync(
      fileURLToPath(new URL('../../supervision.html', import.meta.url)),
      'utf-8',
    );
    expect(html).toMatch(/Positions <b>estimées<\/b> d'après l'horaire et les retards déclarés/);
  });
});
