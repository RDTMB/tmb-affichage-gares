/**
 * Les ENGINS nommés dans le bulletin journalier : MARIE57 (demande de
 * l'exploitant du 21/12/2026), puis D31, FOURGON, BEILHACK et ETRAVE (demande
 * du 28/12/2026).
 *
 * Ils ne sont pas au parc des machines : ce sont des règles fixes, dans les
 * rubriques B, C et D, qui passent avant la couleur des machines. « MARIE »
 * suivi de 57 n'est pas la rame Marie : c'est MARIE57. Chaque engin s'imprime
 * en gras, dans sa couleur, et sous UNE écriture — en majuscules — quelle que
 * soit la saisie (« MARIE 57 », « d31 », « Étrave »). Le texte enregistré,
 * lui, n'est pas modifié.
 *
 * Module PUR : ni DOM ni réseau.
 */

interface Engin {
  /** Ce qui s'imprime. */
  nom: string;
  /** Couleur : six chiffres hexadécimaux, sans #. */
  couleur: string;
  /** Écritures reconnues (expression régulière, drapeaux `iu`, sans groupe capturant). */
  motif: string;
  /** Le pluriel est reconnu, et gardé. */
  pluriel?: boolean;
}

/** Violet standard de Word. */
const VIOLET = '7030A0';
const NOIR = '000000';
/** Marron de la palette de Word (orange très foncé) : ne se confond pas avec le rouge. */
const MARRON = '833C0B';

/** Espaces facultatives ; `&nbsp;` compte pour une, dans un HTML échappé. */
const ESPACES = '(?:[ \\u00A0\\u202F]|&nbsp;)*';

const ENGINS: readonly Engin[] = [
  { nom: 'MARIE57', couleur: VIOLET, motif: `marie${ESPACES}57` },
  { nom: 'D31', couleur: NOIR, motif: `d${ESPACES}31` },
  { nom: 'FOURGON', couleur: MARRON, motif: 'fourgon', pluriel: true },
  { nom: 'BEILHACK', couleur: MARRON, motif: 'beilhack' },
  { nom: 'ETRAVE', couleur: MARRON, motif: '(?:é|e\\u0301?)trave', pluriel: true },
];

const source = (e: Engin): string => `${e.motif}${e.pluriel ? 's?' : ''}`;

/** Tous les engins, pour une expression régulière `iu` (sans groupe capturant). */
export const MOTIF_ENGINS = ENGINS.map(source).join('|');

const EXACTS = ENGINS.map((e) => ({ engin: e, exact: new RegExp(`^(?:${source(e)})$`, 'iu') }));

/** L'engin que désigne ce morceau, déjà découpé en mot entier ; `null` sinon. */
export function enginDe(mot: string): { nom: string; couleur: string } | null {
  const engin = EXACTS.find((x) => x.exact.test(mot))?.engin;
  if (!engin) return null;
  const pluriel = engin.pluriel === true && /s$/i.test(mot);
  return { nom: engin.nom + (pluriel ? 'S' : ''), couleur: engin.couleur };
}

/**
 * Dans un HTML DÉJÀ ÉCHAPPÉ, remplace chaque engin (mot entier) par son nom,
 * en gras et dans sa couleur, y compris dans un passage rouge (`<span>` juste
 * devant). À appeler une seule fois par texte, avant la coloration des
 * machines.
 */
export function colorerEnginsHtml(html: string): string {
  return html.replace(
    new RegExp(`(?<![\\p{L}\\p{N}])(?:${MOTIF_ENGINS})(?![\\p{L}\\p{N}])`, 'giu'),
    (mot) => {
      const e = enginDe(mot);
      return e ? `<b class="bj-f-machine" style="color:#${e.couleur}">${e.nom}</b>` : mot;
    },
  );
}
