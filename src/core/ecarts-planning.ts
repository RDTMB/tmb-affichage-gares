// Contrôle du planning du SharePoint contre l'équipage connu de la supervision
// (demande de l'exploitant du 24/12/2026) — module PUR.
//
// DÉCISION DE L'EXPLOITANT : « toujours signaler, ne rien changer ». Rien ici
// n'écrit une affectation ; un agent accepte la mise à jour d'un bouton.
//
// On compare les LIGNES DE LA RUBRIQUE A, pas les cases de l'Excel : un congé
// ou une réunion ajoutés au planning ne changent pas le bulletin, et un
// avertissement pour rien finit par ne plus être lu.
import { LIBELLE_LIGNE_EQUIPAGE, rubriqueA } from './planning-exploitation';
import type { AffectationPlanning } from './types';
import { LIGNES_EQUIPAGE } from './types';

export interface EcartEquipage {
  libelle: string;
  /** Ce que la supervision connaît. */
  avant: string;
  /** Ce que dit le planning du SharePoint. */
  apres: string;
}

export function ecartsEquipage(
  connu: readonly AffectationPlanning[],
  sharepoint: readonly AffectationPlanning[],
): EcartEquipage[] {
  const avant = rubriqueA(connu);
  const apres = rubriqueA(sharepoint);
  return LIGNES_EQUIPAGE.filter((l) => avant[l] !== apres[l]).map((l) => ({
    libelle: LIBELLE_LIGNE_EQUIPAGE[l],
    avant: avant[l],
    apres: apres[l],
  }));
}

/** Les dates du fichier, à partir d'aujourd'hui, dont l'équipage diffère. */
export function datesEnEcart(
  dates: readonly string[],
  connu: readonly AffectationPlanning[],
  sharepoint: readonly AffectationPlanning[],
  aujourdhui: string,
): string[] {
  const du = (liste: readonly AffectationPlanning[], d: string): AffectationPlanning[] =>
    liste.filter((a) => a.date === d);
  return dates.filter(
    (d) => d >= aujourdhui && ecartsEquipage(du(connu, d), du(sharepoint, d)).length > 0,
  );
}
