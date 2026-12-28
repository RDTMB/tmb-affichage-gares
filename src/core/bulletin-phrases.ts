/**
 * RUBRIQUE D — la PHRASE DU JOUR et ce que l'agent écrit autour (demande de
 * l'exploitant du 28/12/2026).
 *
 * « Départ sur T5 à 11h avec JEANNE. Nettoyage de MARIE » : la première
 * phrase vient des machines et des trains, la seconde est ajoutée à la main.
 * Jusque-là, la moindre frappe figeait la ligne ENTIÈRE : changer les
 * machines ne changeait plus la phrase. Désormais la ligne enregistrée garde,
 * à la place de la phrase, un REPÈRE — `{{Phrase}}`, ou `{{phrase}}` au milieu
 * d'une phrase (« Nettoyage de MARGUERITE puis départ sur T5… ») — que chaque
 * calcul remplace par la phrase du moment. L'agent, lui, ne voit que le texte.
 *
 * Il réécrit la phrase elle-même (« T1/T2 supprimés ») ? Plus de repère : son
 * texte est gardé tel quel.
 *
 * Module PUR : ni DOM ni réseau.
 */
const REPERE = /\{\{([Pp])hrase\}\}/;

/** La phrase sans son point final : le point appartient au texte autour. */
const noyau = (phrase: string): string => phrase.trim().replace(/\.$/, '');

/** Le texte enregistré suit-il la phrase du jour ? */
export function suitLaPhrase(enregistre: string): boolean {
  return REPERE.test(enregistre);
}

/** Où la phrase du jour se trouve-t-elle dans le texte (casse indifférente) ? */
function trouve(texte: string, phrase: string): { debut: number; fin: number } | null {
  const n = noyau(phrase);
  if (n === '') return null;
  const motif = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`${motif}(?![\\p{L}\\p{N}])`, 'iu').exec(texte);
  return m ? { debut: m.index, fin: m.index + m[0].length } : null;
}

/**
 * Ce que l'agent a écrit → ce qu'on enregistre. '' = la phrase du jour, seule :
 * il n'y a rien à enregistrer, la ligne redevient calculée.
 */
export function memorisePhrase(texte: string, phrase: string | null): string {
  const t = texte.trim();
  const ou = phrase === null ? null : trouve(t, phrase);
  if (!ou) return t;
  const initiale = t.charAt(ou.debut);
  const repere = initiale === initiale.toLocaleUpperCase('fr') ? '{{Phrase}}' : '{{phrase}}';
  const memo = t.slice(0, ou.debut) + repere + t.slice(ou.fin);
  return memo === '{{Phrase}}' || memo === '{{Phrase}}.' ? '' : memo;
}

/** Ce qui est enregistré → ce qui s'imprime, avec la phrase du moment. */
export function developpePhrase(enregistre: string, phrase: string | null): string {
  const t = enregistre.trim();
  const m = REPERE.exec(t);
  if (!m) return t;
  const avant = t.slice(0, m.index);
  const apres = t.slice(m.index + m[0].length);
  if (phrase !== null) {
    const n = noyau(phrase);
    const initiale = m[1] === 'p' ? n.charAt(0).toLocaleLowerCase('fr') : n.charAt(0);
    return avant + initiale + n.slice(1) + apres;
  }
  // Plus de train ou plus personne ce jour-là : il reste ce que l'agent a
  // ajouté, sans la liaison ni la ponctuation que la phrase laisse derrière.
  const reste = `${avant.replace(/(?:[\s,–-]|(?<!\p{L})(?:puis|et))+$/u, '')} ${apres.replace(/^[\s.,;–-]+/, '')}`;
  return reste.replace(/\[\[\s*\]\]/g, '').trim();
}
