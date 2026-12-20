/**
 * TEXTE EN ROUGE dans les rubriques B et D du bulletin journalier (demande de
 * l'exploitant du 20/12/2026) : une phrase entière ou quelques mots.
 *
 * La saisie reste un texte simple ; le rouge y est porté par deux marques,
 * `[[` et `]]`, posées par le bouton « Rouge » sur la sélection. Les marques
 * ne s'impriment jamais : la feuille et le Word les traduisent en couleur.
 * Une marque ne franchit pas un retour à la ligne (la rubrique B imprime un
 * paragraphe par ligne), et une marque non refermée reste du texte.
 *
 * Module PUR : ni DOM ni réseau.
 */

export const ROUGE_OUVRE = '[[';
export const ROUGE_FERME = ']]';

export interface SegmentRouge {
  texte: string;
  rouge: boolean;
}

interface Signe {
  c: string;
  rouge: boolean;
}

/** Le texte, signe par signe, marques retirées ; `positions[i]` = rang du signe pour l'index i de la saisie. */
function lit(texte: string): { signes: Signe[]; positions: number[] } {
  const signes: Signe[] = [];
  const positions: number[] = [];
  let i = 0;
  let rouge = false;
  while (i < texte.length) {
    if (!rouge && texte.startsWith(ROUGE_OUVRE, i)) {
      const fin = texte.indexOf(ROUGE_FERME, i + ROUGE_OUVRE.length);
      const saut = texte.indexOf('\n', i);
      if (fin >= 0 && (saut < 0 || fin < saut)) {
        positions.push(signes.length, signes.length);
        i += ROUGE_OUVRE.length;
        rouge = true;
        continue;
      }
    }
    if (rouge && texte.startsWith(ROUGE_FERME, i)) {
      positions.push(signes.length, signes.length);
      i += ROUGE_FERME.length;
      rouge = false;
      continue;
    }
    positions.push(signes.length);
    signes.push({ c: texte.charAt(i), rouge });
    i += 1;
  }
  positions.push(signes.length);
  return { signes, positions };
}

/** Un morceau rouge ne commence ni ne finit par un espace, et ne franchit pas une ligne. */
function borne(signes: Signe[]): void {
  let k = 0;
  while (k < signes.length) {
    if (signes[k]?.rouge !== true || signes[k]?.c === '\n') {
      const s = signes[k];
      if (s) s.rouge = false;
      k += 1;
      continue;
    }
    let fin = k;
    while (fin < signes.length && signes[fin]?.rouge === true && signes[fin]?.c !== '\n') fin += 1;
    let de = k;
    let a = fin;
    while (de < a && signes[de]?.c.trim() === '') de += 1;
    while (a > de && signes[a - 1]?.c.trim() === '') a -= 1;
    for (let i = k; i < fin; i += 1) {
      const s = signes[i];
      if (s) s.rouge = i >= de && i < a;
    }
    k = fin;
  }
}

/** Réécrit la saisie ; `index[k]` = index, dans la saisie, du signe de rang k. */
function ecrit(signes: Signe[]): { texte: string; index: number[] } {
  borne(signes);
  let texte = '';
  const index: number[] = [];
  let ouvert = false;
  for (const s of signes) {
    if (ouvert && !s.rouge) {
      texte += ROUGE_FERME;
      ouvert = false;
    }
    if (!ouvert && s.rouge) {
      texte += ROUGE_OUVRE;
      ouvert = true;
    }
    index.push(texte.length);
    texte += s.c;
  }
  if (ouvert) texte += ROUGE_FERME;
  return { texte, index };
}

/** Découpe un texte en morceaux rouges ou non, marques retirées. Jamais de morceau vide. */
export function segmentsRouge(texte: string): SegmentRouge[] {
  const segments: SegmentRouge[] = [];
  for (const s of lit(texte).signes) {
    const dernier = segments[segments.length - 1];
    if (dernier && dernier.rouge === s.rouge) dernier.texte += s.c;
    else segments.push({ texte: s.c, rouge: s.rouge });
  }
  return segments;
}

/** Le texte tel qu'il se lit, sans les marques. */
export function sansRouge(texte: string): string {
  return lit(texte)
    .signes.map((s) => s.c)
    .join('');
}

/** Le texte porte-t-il au moins un morceau rouge ? */
export function aDuRouge(texte: string): boolean {
  return lit(texte).signes.some((s) => s.rouge);
}

/**
 * Le geste du bouton « Rouge » sur la sélection [debut, fin[ de la saisie :
 * tout passe en rouge, ou, si tout y est déjà rouge, tout redevient normal.
 * Rend la nouvelle saisie et la sélection à reposer ; une sélection vide (ou
 * faite seulement d'espaces) ne change rien.
 */
export function basculeRouge(
  valeur: string,
  debut: number,
  fin: number,
): { valeur: string; debut: number; fin: number } {
  const a = Math.max(0, Math.min(debut, fin, valeur.length));
  const b = Math.min(valeur.length, Math.max(debut, fin));
  const { signes, positions } = lit(valeur);
  const de = positions[a] ?? signes.length;
  const jusqua = positions[b] ?? signes.length;
  const choisis = signes.slice(de, jusqua).filter((s) => s.c.trim() !== '');
  if (choisis.length === 0) return { valeur, debut: a, fin: b };
  const versRouge = !choisis.every((s) => s.rouge);
  // Les espaces compris dans la sélection suivent, pour qu'une phrase entière
  // tienne en un seul morceau ; ceux des bords restent hors du rouge.
  let premier = de;
  let dernier = jusqua;
  while (premier < dernier && signes[premier]?.c.trim() === '') premier += 1;
  while (dernier > premier && signes[dernier - 1]?.c.trim() === '') dernier -= 1;
  for (let k = premier; k < dernier; k += 1) {
    const s = signes[k];
    if (s) s.rouge = versRouge;
  }
  const { texte, index } = ecrit(signes);
  // La sélection rendue est celle du TEXTE, marques exclues : elle finit juste
  // après le dernier signe choisi, donc avant une éventuelle marque fermante.
  const debutRendu = index[premier] ?? texte.length;
  const finRendue = dernier > premier ? (index[dernier - 1] ?? texte.length - 1) + 1 : debutRendu;
  return { valeur: texte, debut: debutRendu, fin: finRendue };
}
