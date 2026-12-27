// MONT LACHAT — halte de service, sauf dans une grille dont il est le terminus.
//
// Deux promesses :
//  1. INVISIBLE tant qu'aucune grille ne le dessert, y compris avec le document
//     d'exploitation d'aujourd'hui, qui porte déjà ses heures ;
//  2. COMPLET dès qu'une grille s'y arrête : écran, grille du jour, embed,
//     profil, graphique, bulletin, export, sans aucun réglage de plus.
//
// La grille d'essai est le vrai petit service 2026, lignes du Nid d'Aigle
// retirées : les heures à Mont Lachat sont celles du document.
import { describe, expect, it } from 'vitest';

import cellulesJson from '../core/__fixtures__/2026-ete-exploit-v1.cellules.json';
import petitServiceJson from '../../docs/grilles-historique/2026-ete-petit-service.json';
import { texteB } from '../core/bulletin';
import {
  seTermineABellevue,
  seTermineAMontLachat,
  validationEdition,
} from '../core/edition-grille';
import { cellulesGrille } from '../core/export-grille';
import { contenuGrilleValide } from '../core/grilles';
import {
  etatTronconFerme,
  fermetureGare,
  garesDeBasculeProposees,
  generationJour,
  heureVersSecondes,
  passagesPourGare,
  sommetDeLaGrille,
  terminusPossiblesSup,
  terminusProposes,
  trainsDuJour,
  valeurTerminus,
} from '../core/horaires';
import { parseFeuille, type FeuilleCellules } from '../core/import-grille';
import { garesDesGrilles, GARES_ORDINAIRES, type GareId, type Grille } from '../core/types';
import { ongletsGares } from './embed-logique';
import { graphiqueJournee } from './graphique-journee';
import { tableHtml, titresDesSens } from './grille-tableau';
import { profilSvg } from './profil-ligne';
import { avertissementTerminusCourse, bandeauSection } from './supervision-logique';

const PETIT = petitServiceJson as unknown as Grille;
const DATE = '2026-06-20';
const MATIN = heureVersSecondes('06:00:00');

function feuillePetitService(): FeuilleCellules {
  const f = (cellulesJson.feuilles as FeuilleCellules[]).find((x) => x.nom === 'Petit service');
  if (!f) throw new Error('feuille absente');
  return structuredClone(f);
}

/** Le document, lignes du Nid d'Aigle remplacées par `remplace` (ou supprimées). */
function sansNidDaigle(remplace?: string): FeuilleCellules {
  const f = feuillePetitService();
  let gare = '';
  f.lignes = f.lignes.flatMap((l) => {
    const estGare = ['A', 'D'].includes(String(l[1] ?? '').trim());
    if (!estGare) return [l];
    if (l[0]) gare = String(l[0]);
    if (!/aigle/i.test(gare)) return [l];
    return remplace === undefined
      ? []
      : [l.map((v, i) => (i < 2 || v === null || v === '' ? v : remplace))];
  });
  return f;
}

const lue = parseFeuille(sansNidDaigle());
if (!lue.grille) throw new Error('grille absente');
const LACHAT: Grille = { ...lue.grille, periodes: PETIT.periodes };
const JOUR = generationJour(LACHAT, DATE);
const nom = (g: GareId): string => LACHAT.gares.find((x) => x.id === g)?.nom ?? g;

describe('invisible tant qu’aucune grille ne le dessert', () => {
  const ordinaire = parseFeuille(feuillePetitService());
  const jour = generationJour(PETIT, DATE);

  it('le document actuel, qui porte ses heures, est lu exactement comme avant', () => {
    expect(ordinaire.erreurs).toEqual([]);
    expect(ordinaire.avertissements).toEqual([]);
    expect(ordinaire.grille?.gares).toEqual(PETIT.gares);
    expect(ordinaire.grille?.regles).toHaveProperty('mont-lachat');
    expect(JSON.stringify([ordinaire.grille?.montees, ordinaire.grille?.descentes])).not.toContain(
      'lachat',
    );
  });

  it('aucune liste, aucun dessin, aucun texte ne le nomme', () => {
    expect(garesDesGrilles(PETIT, null)).toEqual([...GARES_ORDINAIRES]);
    expect(garesDesGrilles()).not.toContain('mont-lachat');
    const ctx = { grille: PETIT, jour, gare: null, machines: [], affluence: [] };
    const rendu = JSON.stringify([
      ongletsGares(PETIT, jour, MATIN),
      titresDesSens(PETIT, jour, (g) => g),
      tableHtml(ctx, 'montee', MATIN, new Map()),
      profilSvg({ gares: PETIT.gares, sommet: 'nid-daigle' }),
      graphiqueJournee({ grille: PETIT, jour, machines: [], maintenant_s: MATIN, largeur: 900 }),
      terminusProposes(PETIT, jour),
      terminusPossiblesSup(jour, PETIT),
      terminusPossiblesSup(jour),
      texteB(PETIT, { ...jour, gare_fin: 'bellevue' }, []),
      bandeauSection({ gare_debut: 'le-fayet', gare_fin: 'bellevue' }, (g) => g),
    ]);
    expect(rendu).not.toMatch(/lachat/i);
  });

  it('une grille arrêtée à Bellevue ne le fait pas apparaître non plus', () => {
    const f = sansNidDaigle();
    let gare = '';
    f.lignes = f.lignes.filter((l) => {
      if (!['A', 'D'].includes(String(l[1] ?? '').trim())) return true;
      if (l[0]) gare = String(l[0]);
      return !/lachat/i.test(gare);
    });
    const g = parseFeuille(f).grille;
    expect(g?.gares.map((x) => x.id)).toEqual([...GARES_ORDINAIRES]);
    expect(g && seTermineABellevue(g)).toBe(true);
  });

  it('un passage à Mont Lachat dans une grille qui ne le compte pas est refusé', () => {
    expect(contenuGrilleValide(LACHAT)).toBe(true);
    expect(contenuGrilleValide({ ...LACHAT, gares: PETIT.gares })).toBe(false);
  });
});

describe('une grille qui s’y arrête l’affiche partout', () => {
  it('l’import le lit comme terminus, sans erreur, et prévient l’agent', () => {
    expect(lue.erreurs).toEqual([]);
    expect(lue.avertissements.map((a) => a.message).join()).toMatch(/Mont Lachat est lu comme/);
    expect(LACHAT.gares.map((g) => g.id)).toEqual([
      'le-fayet',
      'saint-gervais',
      'motivon',
      'col-de-voza',
      'bellevue',
      'mont-lachat',
      'nid-daigle',
    ]);
    expect(sommetDeLaGrille(LACHAT, DATE)).toBe('mont-lachat');
    expect(
      LACHAT.montees.every((t) => t.passages[t.passages.length - 1]?.gare === 'mont-lachat'),
    ).toBe(true);
    expect(LACHAT.descentes.every((t) => t.passages[0]?.gare === 'mont-lachat')).toBe(true);
    expect(LACHAT.regles).not.toHaveProperty('mont-lachat');
    expect(validationEdition(LACHAT).erreurs).toEqual([]);
    expect(seTermineAMontLachat(LACHAT)).toBe(true);
    expect(seTermineABellevue(LACHAT)).toBe(false);
  });

  it('des tirets au Nid d’Aigle valent son absence', () => {
    const r = parseFeuille(sansNidDaigle('-'));
    expect(r.erreurs).toEqual([]);
    expect(r.grille?.montees).toEqual(LACHAT.montees);
  });

  it('les autres gares gardent leurs heures', () => {
    for (const [i, t] of LACHAT.montees.entries()) {
      const avant = PETIT.montees[i]?.passages.filter((p) => p.gare !== 'nid-daigle');
      expect(t.passages.filter((p) => p.gare !== 'mont-lachat')).toEqual(avant);
    }
  });

  it('les écrans : destination Mont Lachat, sans « exceptionnel », et ses propres départs', () => {
    const aBellevue = passagesPourGare(LACHAT, JOUR, 'bellevue', MATIN);
    expect(aBellevue.some((p) => p.destination === 'mont-lachat')).toBe(true);
    expect(trainsDuJour(LACHAT, JOUR).some((t) => t.terminusExceptionnel)).toBe(false);
    const auLachat = passagesPourGare(LACHAT, JOUR, 'mont-lachat', MATIN);
    expect(auLachat.filter((p) => p.depart_s !== null)).toHaveLength(
      LACHAT.descentes.filter((t) => !t.facultatif).length,
    );
  });

  it('grille du jour, embed, profil et graphique vont jusqu’à lui et pas plus haut', () => {
    expect(titresDesSens(LACHAT, JOUR, nom).montee).toContain('Le Fayet → Mont Lachat');
    const ctx = { grille: LACHAT, jour: JOUR, gare: null, machines: [], affluence: [] };
    const table = tableHtml(ctx, 'montee', MATIN, new Map());
    expect(table).toContain('Mont Lachat');
    expect(table).not.toContain('Aigle');
    const onglets = ongletsGares(LACHAT, JOUR, MATIN);
    expect(onglets.find((o) => o.id === 'mont-lachat')?.inactif).toBeNull();
    expect(onglets.find((o) => o.id === 'nid-daigle')?.inactif).not.toBeNull();
    const profil = profilSvg({ gares: LACHAT.gares, sommet: sommetDeLaGrille(LACHAT, DATE) });
    expect(profil).toContain('Mont Lachat');
    expect(profil).not.toContain('Aigle');
    const g = graphiqueJournee({
      grille: LACHAT,
      jour: JOUR,
      machines: [],
      maintenant_s: null,
      largeur: 900,
    });
    expect(g?.gares).toContain('Mont Lachat');
    expect(g?.gares).not.toContain('Aigle');
  });

  it('la supervision : terminus proposés, limitation à Bellevue, valeurs acceptées par la base', () => {
    expect(terminusProposes(LACHAT, JOUR)).toEqual(['mont-lachat', 'bellevue', 'col-de-voza']);
    expect(garesDeBasculeProposees(LACHAT, JOUR)).toEqual(['bellevue', 'col-de-voza']);
    expect(valeurTerminus('mont-lachat', 'mont-lachat')).toBe('nid-daigle');
    expect(terminusPossiblesSup(JOUR, LACHAT).slice(-1)).toEqual(['mont-lachat']);
    const limite = { ...JOUR, terminus_bellevue: { a_partir_du_train: 1 } };
    const jour = {
      ...limite,
      circulations: limite.circulations.map((c) =>
        c.sens === 'montee' ? { ...c, terminus: 'bellevue' as const } : c,
      ),
    };
    expect(etatTronconFerme(LACHAT, jour, 'mont-lachat', MATIN)).toBe(true);
    expect(fermetureGare(jour, 'mont-lachat', nom, 'mont-lachat')?.titre_fr).toBe(
      'Tronçon Bellevue – Mont Lachat fermé',
    );
    const gares = garesDesGrilles(LACHAT);
    expect(bandeauSection({ gare_debut: 'le-fayet', gare_fin: 'bellevue' }, nom, gares)).toContain(
      'Mont Lachat',
    );
    expect(
      avertissementTerminusCourse({
        terminus: 'mont-lachat',
        gareDebut: 'le-fayet',
        gareFin: 'nid-daigle',
        gareBascule: 'bellevue',
        nomGare: nom,
        gares,
      }),
    ).toContain('Mont Lachat');
  });

  it('bulletin et document exporté le nomment, et le document se relit à l’identique', () => {
    expect(texteB(LACHAT, { ...JOUR, gare_fin: 'bellevue' }, []).join(' ')).toContain(
      'Mont Lachat fermée',
    );
    const f = cellulesGrille(LACHAT);
    const texte = JSON.stringify(f.lignes);
    expect(texte).toContain('LE FAYET <> MONT LACHAT');
    expect(texte).not.toContain('Halte de service');
    const relue = parseFeuille(f);
    expect(relue.erreurs).toEqual([]);
    expect(relue.grille?.montees).toEqual(LACHAT.montees);
    expect(relue.grille?.descentes).toEqual(LACHAT.descentes);
  });
});
