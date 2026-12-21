/**
 * MARIE57 dans le bulletin journalier (demande de l'exploitant du 21/12/2026).
 *
 * « MARIE » suivi de 57 n'est pas la rame Marie : c'est MARIE57. Les
 * rédacteurs l'écrivent MARIE57, MARIE 57, Marie57 ou Marie 57 ; la feuille
 * et le Word impriment toujours « MARIE57 », en violet et en gras, dans les
 * rubriques B, C et D. Elle n'est pas au parc des machines : c'est une règle
 * fixe, qui passe avant la couleur de Marie.
 *
 * Module PUR : ni DOM ni réseau.
 */

export const MARIE57 = {
  nom: 'MARIE57',
  /** Violet standard de Word (« Violet », 7030A0). */
  css: '#7030A0',
  word: '7030A0',
} as const;

/** Source d'expression régulière (drapeaux `iu`) : « marie », espaces facultatives, « 57 ». */
export const MOTIF_MARIE57 = 'marie[ \\u00A0\\u202F]*57';

const EXACT = new RegExp(`^${MOTIF_MARIE57}$`, 'iu');

/** Ce morceau, déjà découpé en mot entier, est-il une écriture de MARIE57 ? */
export function estMarie57(mot: string): boolean {
  return EXACT.test(mot);
}

/**
 * Dans un HTML DÉJÀ ÉCHAPPÉ, remplace chaque écriture de MARIE57 (mot entier)
 * par « MARIE57 » en violet, y compris dans un passage rouge (`<span>`
 * juste devant). `&nbsp;` compte pour une espace. À appeler une seule fois
 * par texte, avant la coloration des machines.
 */
export function colorerMarie57Html(html: string): string {
  return html.replace(
    /(?<![\p{L}\p{N}])marie(?:[ \u00A0\u202F]|&nbsp;)*57(?![\p{L}\p{N}])/giu,
    () => `<b class="bj-f-machine" style="color:${MARIE57.css}">${MARIE57.nom}</b>`,
  );
}
