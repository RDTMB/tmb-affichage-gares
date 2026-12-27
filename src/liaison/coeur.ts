// CŒUR de la fonction « liaison-sharepoint » : les règles de `src/core`,
// assemblées. Compilé en UN fichier (`supabase/functions/liaison-sharepoint/
// coeur.js`) par `npm run liaison` : la fonction Deno exécute ainsi le MÊME code
// que la supervision — même Word, même lecture du planning —, sans copie.
// `src/liaison/coeur.test.ts` refuse un fichier compilé en retard.
import gabarit from '../assets/gabarit-bulletin-journalier.docx?inline';
import { genererBulletinDocx } from '../core/bulletin-docx';
import { dateHeureLongue } from '../core/bulletin-dossiers';
import { contenuSigne } from '../core/bulletin-feuille';
import {
  dossierDuMois,
  fichiersDuJour,
  nomDepot,
  porteLaSignature,
  type BulletinADeposer,
} from '../core/depot-bulletin';
import { datesEnEcart } from '../core/ecarts-planning';
import type { ClientGraph } from '../core/graph-sharepoint';
import { lireClasseur } from '../core/lecture-xlsx';
import { lirePlanningExploitation } from '../core/planning-exploitation';
import type { AffectationPlanning, Machine } from '../core/types';

export { ClientGraph } from '../core/graph-sharepoint';
export { estADeposer, jourParis } from '../core/depot-bulletin';

export interface BulletinSigne extends BulletinADeposer {
  signe_par: string | null;
  signature_image: string | null;
  signe_contenu: unknown;
}

function octetsGabarit(): Uint8Array {
  const base64 = gabarit.slice(gabarit.indexOf(',') + 1);
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

/** Le Word signé, tel que la supervision le télécharge. */
export function wordSigne(b: BulletinSigne, machines: readonly Machine[]): Uint8Array {
  const contenu = contenuSigne(b.signe_contenu);
  if (!contenu) throw new Error('Contenu signé illisible.');
  return genererBulletinDocx(
    octetsGabarit(),
    contenu,
    {
      version: b.version,
      signe: {
        nom: b.signe_nom || b.signe_par || 'Responsable d’exploitation',
        quand: dateHeureLongue(b.signe_le),
      },
      signature: b.signature_image,
    },
    machines,
  );
}

/** Range un bulletin verrouillé dans le dossier de son mois, sauf s'il y est déjà. */
export async function rangeBulletin(
  graph: ClientGraph,
  dossierBulletins: string,
  b: BulletinSigne,
  machines: readonly Machine[],
): Promise<{ statut: 'depose' | 'deja_present'; fichier: string }> {
  const dossiers = (await graph.liste(dossierBulletins)).filter((e) => e.dossier);
  const nomMois = dossierDuMois(
    dossiers.map((d) => d.nom),
    b.date,
  );
  const mois = dossiers.find((d) => d.nom === nomMois);
  if (!mois) throw new Error('Dossier du mois introuvable.');
  const fichiers = (await graph.liste(mois.id)).filter((e) => !e.dossier);
  for (const nom of fichiersDuJour(
    fichiers.map((f) => f.nom),
    b.date,
  )) {
    const f = fichiers.find((x) => x.nom === nom);
    if (f && porteLaSignature(await graph.telecharge(f.id), b.signe_le)) {
      return { statut: 'deja_present', fichier: nom };
    }
  }
  const nom = nomDepot(b);
  await graph.depose(mois.id, nom, wordSigne(b, machines));
  return { statut: 'depose', fichier: nom };
}

export interface PlanningLu {
  fichier: string;
  modifie_le: string | null;
  dates: string[];
  affectations: AffectationPlanning[];
}

/**
 * Le planning qui couvre AUJOURD'HUI, reconnu à son contenu et non à son nom :
 * le dossier porte un fichier par saison, et celui de la suivante arrive avant
 * la fin de la précédente. Aucun ou plusieurs : on lève, on ne choisit pas.
 */
export async function litPlanning(
  graph: ClientGraph,
  dossierPlannings: string,
  aujourdhui: string,
): Promise<PlanningLu> {
  const classeurs = (await graph.liste(dossierPlannings)).filter(
    (e) => !e.dossier && /\.xlsx$/i.test(e.nom) && !e.nom.startsWith('~$'),
  );
  const retenus: PlanningLu[] = [];
  for (const c of classeurs) {
    let lu;
    try {
      lu = lirePlanningExploitation(
        lireClasseur(await graph.telecharge(c.id), { italiques: true }),
        c.nom,
      );
    } catch (e) {
      // Un classeur d'un autre format ne doit pas empêcher de lire le bon ;
      // un fichier que le SharePoint refuse, si.
      if (e instanceof Error && /SharePoint|Microsoft/.test(e.message)) throw e;
      continue;
    }
    if (!lu.affectations.some((a) => a.date === aujourdhui)) continue;
    retenus.push({
      fichier: c.nom,
      modifie_le: c.modifie_le,
      dates: lu.dates,
      affectations: lu.affectations,
    });
  }
  const [premier] = retenus;
  if (!premier) throw new Error('Aucun planning du SharePoint ne couvre aujourd’hui.');
  if (retenus.length > 1) {
    throw new Error(
      `Plusieurs plannings couvrent aujourd’hui : ${retenus.map((r) => r.fichier).join(', ')}.`,
    );
  }
  return premier;
}

/** Une ligne par date en écart, avec l'équipage du SharePoint. */
export function ecartsAEcrire(
  p: PlanningLu,
  connu: readonly AffectationPlanning[],
  aujourdhui: string,
): {
  date: string;
  affectations: AffectationPlanning[];
  fichier: string;
  modifie_le: string | null;
}[] {
  return datesEnEcart(p.dates, connu, p.affectations, aujourdhui).map((date) => ({
    date,
    affectations: p.affectations.filter((a) => a.date === date),
    fichier: p.fichier,
    modifie_le: p.modifie_le,
  }));
}
