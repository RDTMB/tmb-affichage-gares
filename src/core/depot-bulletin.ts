// Dépôt du bulletin VERROUILLÉ dans le SharePoint (demande de l'exploitant du
// 24/12/2026) — règles PURES : dans quel dossier, sous quel nom, et le
// bulletin y est-il déjà. Aucun accès réseau ici.
//
// Ce qui a été RELEVÉ dans le SharePoint le 24/12/2026, et non supposé :
//  - les dossiers « 1-Décembre 2026 », « 2-Janvier 2027 », « 3-Février 2027 »,
//    « 4-Mars 2027 » sont créés À LA MAIN, d'avance. Leur rang n'est pas
//    recalculé : on cherche le dossier du mois, on ne le crée jamais ;
//  - « 2026-12-23-JF-24 DECEMBRE 2026.docx » : la première date est la veille,
//    jour où le bulletin est signé.
import { strFromU8, unzipSync } from 'fflate';

import { dateEnLettres, nomFichierBulletin } from './bulletin';
import { dateHeureLongue, libelleMois } from './bulletin-dossiers';

function normalise(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('fr')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Jour de Paris (« AAAA-MM-JJ ») d'un instant. */
export function jourParis(instant: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(instant);
}

/**
 * Le dossier du mois du bulletin, parmi les noms présents. Lève s'il n'y en a
 * pas, ou s'il y en a deux : on ne devine pas où ranger un document officiel.
 */
export function dossierDuMois(noms: readonly string[], date: string): string {
  const attendu = normalise(libelleMois(date.slice(0, 7)));
  const trouves = noms.filter((n) => normalise(n).replace(/^\d+ ?- ?/, '') === attendu);
  const [premier] = trouves;
  if (premier === undefined) {
    throw new Error(`Dossier du mois introuvable (« ${libelleMois(date.slice(0, 7))} »).`);
  }
  if (trouves.length > 1) throw new Error(`Plusieurs dossiers du mois : ${trouves.join(', ')}.`);
  return premier;
}

export interface BulletinADeposer {
  date: string;
  version: number;
  redacteur: string | null;
  signe_le: string;
  signe_nom: string | null;
}

/** « NOM Prénom » → « NP », pour un bulletin sans initiales de rédacteur. */
function initialesDe(nom: string | null): string {
  return (nom ?? '')
    .split(/[\s-]+/)
    .map((m) => m.charAt(0).toLocaleUpperCase('fr'))
    .join('');
}

/** Nom du fichier déposé : jour de la SIGNATURE, initiales du rédacteur. */
export function nomDepot(b: BulletinADeposer): string {
  const initiales = b.redacteur?.trim() || initialesDe(b.signe_nom);
  return nomFichierBulletin(jourParis(new Date(b.signe_le)), initiales, b.date, b.version);
}

/** Verrouillé = signé, et journée commencée (même règle que la base). */
export function estADeposer(date: string, signeLe: string | null, maintenant: Date): boolean {
  return signeLe !== null && date <= jourParis(maintenant);
}

/**
 * Les fichiers du dossier qui portent CE jour, quel que soit le début du nom :
 * un agent a pu déposer le Word à la main, sous d'autres initiales.
 */
export function fichiersDuJour(noms: readonly string[], date: string): string[] {
  const jour = normalise(dateEnLettres(date));
  return noms.filter((n) => {
    const m = /-(\d{1,2} [a-z]+ \d{4})(?: v\d+)?(?: \(\d+\))?\.docx$/.exec(normalise(n));
    return m !== null && m[1]?.replace(/^0/, '') === jour;
  });
}

/**
 * Ce Word est-il le bulletin SIGNÉ attendu ? On lit la mention du visa (« signé
 * en ligne le 23/12/2026 à 15:59 »), pas le nom du fichier : un Word téléchargé
 * avant la signature porte le même nom.
 */
export function porteLaSignature(octets: Uint8Array, signeLe: string): boolean {
  try {
    const xml = unzipSync(octets)['word/document.xml'];
    if (!xml) return false;
    // Word peut avoir redécoupé la phrase en plusieurs morceaux : balises ôtées.
    const texte = strFromU8(xml).replace(/<[^>]+>/g, '');
    return texte.includes(`signé en ligne le ${dateHeureLongue(signeLe)}`);
  } catch {
    return false;
  }
}
