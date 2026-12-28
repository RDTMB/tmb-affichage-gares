// Export WORD du bulletin journalier — module PUR (docs/01 §2.13).
//
// Le gabarit (`src/assets/gabarit-bulletin-journalier.docx`) est dérivé du
// bulletin réel : même en-tête (« VERSION 1 », logo, « Page 1 de 2 »), même
// pied (« CEX01 »), même mise en page sur deux pages — et AUCUN nom de
// personne, métadonnées comprises. Il porte des marqueurs `{{…}}`, UN PAR
// RUN : Word découpe librement le texte d'un paragraphe en plusieurs runs, et
// un marqueur coupé en deux ne se retrouverait plus.
//
// Écriture : dézipper (fflate, déjà en dépendance — cf. ecriture-xlsx.ts),
// remplacer les marqueurs dans le XML en ÉCHAPPANT le texte, dupliquer les
// lignes modèles (rubriques A, D, F) et les paragraphes modèles (B, C, E),
// retirer les lignes E facultatives restées vides (OL, PM1/PM2), rezipper. Aucune nouvelle dépendance. Ce module n'est chargé que par la
// supervision, à la demande.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

import { enginDe, MOTIF_ENGINS } from './bulletin-engins';
import { segmentsRouge } from './bulletin-texte-rouge';
import type { Consigne, EquipeConsigne, Machine } from './types';
import { EQUIPES_CONSIGNES } from './types';

/** Tout ce que le Word imprime, déjà calculé. */
export interface DonneesWord {
  /** « DIMANCHE 13 DECEMBRE 2026 ». */
  dateTitre: string;
  /** Rubrique A, lignes dans l'ordre du bulletin. */
  equipage: { libelle: string; valeur: string }[];
  /** Rubrique B, un paragraphe par ligne. */
  b: string[];
  /** Rubrique C, « 1 : JEANNE »… */
  c: string[];
  /** Rubrique D. */
  d: { libelle: string; texte: string }[];
  /** Rubrique E : une consigne nouvelle sort EN ROUGE. */
  consignes: Partial<Record<EquipeConsigne, Consigne[]>>;
  /** Rubrique F, une ligne par train du jour. */
  f: { train: string; gare: string; texte: string }[];
  /** Responsable en FX, sinon JO, sinon OX. */
  visa: string;
}

/**
 * Visa d'un bulletin pour le Word (18/12/2026) : la version, et, s'il est
 * signé, qui a signé, quand, et l'image de sa signature (PNG en `data:`).
 */
export interface VisaWord {
  version: number;
  signe?: {
    nom: string;
    /** « 18/12/2026 à 16:52 », déjà mis en forme. */
    quand: string;
  };
  signature?: string | null;
}

const XML_RELATIONS = 'word/_rels/document.xml.rels';
const ID_SIGNATURE = 'rIdSignatureVisa';
const PREFIXE_PNG = 'data:image/png;base64,';

/** Octets d'un PNG en `data:` ; null si ce n'en est pas un (rien n'est alors posé). */
export function octetsPng(image: string): Uint8Array | null {
  if (!image.startsWith(PREFIXE_PNG)) return null;
  const base64 = image.slice(PREFIXE_PNG.length);
  if (!/^[A-Za-z0-9+/=]+$/.test(base64)) return null;
  let binaire: string;
  try {
    binaire = atob(base64);
  } catch {
    return null;
  }
  const octets = Uint8Array.from(binaire, (c) => c.charCodeAt(0));
  // Signature PNG : 89 50 4E 47.
  return octets[0] === 0x89 && octets[1] === 0x50 && octets[2] === 0x4e && octets[3] === 0x47
    ? octets
    : null;
}

/** Largeur et hauteur de la signature dans le Word, en EMU (≈ 4,8 cm × 1,5 cm). */
const SIGNATURE_EMU = { cx: 1714500, cy: 551090 };

/** Pose l'image de signature dans un paragraphe à elle, juste sous la ligne du visa. */
function poseSignature(xml: string, nom: string): string {
  const texte = `${echapperXml(nom)} — signé en ligne le `;
  const i = xml.indexOf(texte);
  if (i < 0) return xml;
  const fin = finElement(xml, i, 'p');
  if (fin < 0) return xml;
  const { cx, cy } = SIGNATURE_EMU;
  const dessin =
    `<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">` +
    `<wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="9001" name="Signature du visa" descr="Signature de ${echapperXml(nom)}"/>` +
    `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
    `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:nvPicPr><pic:cNvPr id="9001" name="signature.png"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${ID_SIGNATURE}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  return xml.slice(0, fin) + dessin + xml.slice(fin);
}

/** Rouge des consignes nouvelles (« consignes nouvelles ou particulières inscrites en rouge »). */
export const ROUGE_CONSIGNE = 'FF0000';

const XML_DOCUMENT = 'word/document.xml';

/** Échappe un texte pour un nœud `<w:t>`. */
export function echapperXml(texte: string): string {
  return texte
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Début de l'élément `<w:tag>` qui contient `index` (balise ouvrante exacte, pas `<w:tagPr>`). */
function debutElement(xml: string, index: number, tag: string): number {
  const avecAttributs = xml.lastIndexOf(`<w:${tag} `, index);
  const nu = xml.lastIndexOf(`<w:${tag}>`, index);
  return Math.max(avecAttributs, nu);
}

function finElement(xml: string, index: number, tag: string): number {
  const fin = xml.indexOf(`</w:${tag}>`, index);
  return fin < 0 ? -1 : fin + `</w:${tag}>`.length;
}

/** Portée [début, fin[ de l'élément `<w:tag>` qui contient le marqueur, ou null. */
function portee(xml: string, marqueur: string, tag: string): [number, number] | null {
  const i = xml.indexOf(marqueur);
  if (i < 0) return null;
  const debut = debutElement(xml, i, tag);
  const fin = finElement(xml, i, tag);
  return debut < 0 || fin < 0 ? null : [debut, fin];
}

/** Met le run qui porte `marqueur` dans une couleur (hexadécimal sans #), en gras si demandé. */
function colorer(xml: string, marqueur: string, hex: string, gras = false): string {
  const i = xml.indexOf(marqueur);
  if (i < 0) return xml;
  const debut = debutElement(xml, i, 'r');
  if (debut < 0) return xml;
  const run = xml.slice(debut, i);
  const style = `${gras && !/<w:b\/>/.test(run) ? '<w:b/>' : ''}<w:color w:val="${hex}"/>`;
  let nouveau: string;
  if (/<w:color\b[^>]*\/>/.test(run)) nouveau = run.replace(/<w:color\b[^>]*\/>/, style);
  else if (run.includes('</w:rPr>')) nouveau = run.replace('</w:rPr>', `${style}</w:rPr>`);
  else nouveau = run.replace(/^(<w:r\b[^>]*>)/, `$1<w:rPr>${style}</w:rPr>`);
  return xml.slice(0, debut) + nouveau + xml.slice(i);
}

/** Met le run qui porte `marqueur` en rouge. */
function rougir(xml: string, marqueur: string): string {
  return colorer(xml, marqueur, ROUGE_CONSIGNE);
}

/** Couleur d'une machine pour Word : six chiffres hexadécimaux sans #, ou null. */
export function couleurWord(couleur: string | null | undefined): string | null {
  const c = (couleur ?? '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(c)) return c.slice(0, 6).toUpperCase();
  if (/^[0-9a-fA-F]{3}$/.test(c))
    return [...c]
      .map((x) => x + x)
      .join('')
      .toUpperCase();
  return null;
}

interface Morceau {
  texte: string;
  /** Hexadécimal sans #, ou null : couleur du gabarit. */
  couleur: string | null;
  gras: boolean;
}

/**
 * Découpe un texte comme la feuille en ligne le colore : rouge de
 * l'exploitant (`[[…]]`, si `rouge`), puis noms de machines dans leur couleur
 * et en gras — mot entier, casse indifférente (rubriques C et D). Les engins
 * (MARIE57, D31, FOURGON…) sortent sous leur nom et dans leur couleur (B, C, D).
 */
export function morceauxColores(
  texte: string,
  machines: readonly Machine[],
  rouge: boolean,
): Morceau[] {
  const noms = machines
    .map((m) => ({ nom: m.nom.trim(), couleur: couleurWord(m.cercle ?? m.couleur) }))
    .filter((m): m is { nom: string; couleur: string } => m.nom !== '' && m.couleur !== null)
    .sort((x, y) => y.nom.length - x.nom.length);
  const base = rouge ? segmentsRouge(texte) : texte === '' ? [] : [{ texte, rouge: false }];
  const motif = new RegExp(
    `(?<![\\p{L}\\p{N}])(${[MOTIF_ENGINS, ...noms.map((m) => m.nom.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))].join('|')})(?![\\p{L}\\p{N}])`,
    'giu',
  );
  const sortie: Morceau[] = [];
  for (const s of base) {
    const fond = s.rouge ? ROUGE_CONSIGNE : null;
    let curseur = 0;
    for (const m of s.texte.matchAll(motif)) {
      const i = m.index ?? 0;
      if (i > curseur)
        sortie.push({ texte: s.texte.slice(curseur, i), couleur: fond, gras: false });
      const engin = enginDe(m[0]);
      if (engin) {
        sortie.push({ texte: engin.nom, couleur: engin.couleur, gras: true });
      } else {
        const machine = noms.find(
          (x) => x.nom.toLocaleLowerCase('fr') === m[0].toLocaleLowerCase('fr'),
        );
        sortie.push({ texte: m[0], couleur: machine?.couleur ?? fond, gras: true });
      }
      curseur = i + m[0].length;
    }
    if (curseur < s.texte.length)
      sortie.push({ texte: s.texte.slice(curseur), couleur: fond, gras: false });
  }
  return sortie;
}

/** Remplace un marqueur (première occurrence) par un texte échappé. */
function remplace(xml: string, marqueur: string, texte: string): string {
  const i = xml.indexOf(marqueur);
  if (i < 0) return xml;
  // Un retour à la ligne saisi (rubrique D, consignes) est un vrai saut de
  // ligne dans Word : dans un `<w:t>`, « \n » ne s'imprimerait que comme une espace.
  const contenu = texte
    .split('\n')
    .map(echapperXml)
    .join('</w:t><w:br/><w:t xml:space="preserve">');
  return xml.slice(0, i) + contenu + xml.slice(i + marqueur.length);
}

/**
 * Remplace un marqueur par un texte COLORÉ comme la feuille en ligne : rouge
 * de l'exploitant (`[[…]]`, rubriques B et D) et noms de machines (C et D).
 * Le run du marqueur est recopié une fois par morceau. Les marques ne
 * s'impriment jamais.
 */
function remplaceRiche(
  xml: string,
  marqueur: string,
  texte: string,
  machines: readonly Machine[],
  rouge: boolean,
): string {
  const morceaux = morceauxColores(texte, machines, rouge);
  const i = xml.indexOf(marqueur);
  if (i < 0) return xml;
  const brut = morceaux.map((m) => m.texte).join('');
  if (!morceaux.some((m) => m.couleur !== null || m.gras)) return remplace(xml, marqueur, brut);
  const debut = debutElement(xml, i, 'r');
  const fin = finElement(xml, i, 'r');
  if (debut < 0 || fin < 0) return remplace(xml, marqueur, brut);
  // Un morceau peut commencer ou finir par un espace : Word ne le garde
  // qu'avec `xml:space="preserve"`.
  const modele = xml
    .slice(debut, fin)
    .replace(`<w:t>${marqueur}`, `<w:t xml:space="preserve">${marqueur}`);
  const runs = morceaux.map((m) =>
    remplace(
      m.couleur !== null ? colorer(modele, marqueur, m.couleur, m.gras) : modele,
      marqueur,
      m.texte,
    ),
  );
  return xml.slice(0, debut) + runs.join('') + xml.slice(fin);
}

/**
 * Duplique l'élément modèle (`p` ou `tr`) qui porte le premier marqueur :
 * une copie par entrée, chaque marqueur remplacé par sa valeur. Aucune
 * entrée : une copie VIDE est gardée (la rubrique reste à sa place).
 */
function duplique(
  xml: string,
  tag: 'p' | 'tr',
  marqueurs: readonly string[],
  entrees: readonly { valeurs: readonly string[]; rouge?: boolean }[],
  /** Marqueurs colorés comme la feuille : `rouge` = les marques `[[…]]` y sont lues. */
  riches: Readonly<Record<string, { rouge: boolean }>> = {},
  machines: readonly Machine[] = [],
): string {
  const p = portee(xml, marqueurs[0] ?? '', tag);
  if (!p) return xml;
  const modele = xml.slice(p[0], p[1]);
  const liste = entrees.length > 0 ? entrees : [{ valeurs: marqueurs.map(() => '') }];
  const copies = liste.map((e) => {
    let copie = modele;
    marqueurs.forEach((m, k) => {
      if (e.rouge === true) copie = rougir(copie, m);
      const riche = riches[m];
      copie = riche
        ? remplaceRiche(copie, m, e.valeurs[k] ?? '', machines, riche.rouge)
        : remplace(copie, m, e.valeurs[k] ?? '');
    });
    return copie;
  });
  return xml.slice(0, p[0]) + copies.join('') + xml.slice(p[1]);
}

/**
 * Équipes de la rubrique E dont la ligne n'est imprimée que si elle porte au
 * moins une consigne : sans elles, le tableau garde ses quatre lignes
 * d'origine (Conducteurs, Chefs de bord, Caisses, Agents de gare).
 */
const EQUIPES_FACULTATIVES: ReadonlySet<EquipeConsigne> = new Set<EquipeConsigne>(['ol', 'pm']);

/** Retire l'élément (`p` ou `tr`) qui porte le marqueur, marqueur compris. */
function retire(xml: string, tag: 'p' | 'tr', marqueur: string): string {
  const p = portee(xml, marqueur, tag);
  return p ? xml.slice(0, p[0]) + xml.slice(p[1]) : xml;
}

/** Marqueurs restants dans un XML (un export ne doit en laisser AUCUN). */
export function marqueursRestants(xml: string): string[] {
  return [...xml.matchAll(/\{\{[a-z_]+\}\}/g)].map((m) => m[0]);
}

/** Remplit le document principal. Exporté pour les tests. */
export function remplirDocument(
  xml: string,
  d: DonneesWord,
  machines: readonly Machine[] = [],
): string {
  let r = xml;
  r = duplique(
    r,
    'tr',
    ['{{a_libelle}}', '{{a_valeur}}'],
    d.equipage.map((l) => ({ valeurs: [l.libelle, l.valeur] })),
  );
  r = duplique(
    r,
    'p',
    ['{{b_ligne}}'],
    d.b.map((t) => ({ valeurs: [t] })),
    // Pas de machines passées : la feuille en ligne ne les colore pas en B.
    // Les engins (MARIE57, D31…), eux, sont colorés partout, comme en ligne.
    { '{{b_ligne}}': { rouge: true } },
  );
  r = duplique(
    r,
    'p',
    ['{{c_ligne}}'],
    d.c.map((t) => ({ valeurs: [t] })),
    { '{{c_ligne}}': { rouge: false } },
    machines,
  );
  r = duplique(
    r,
    'tr',
    ['{{d_libelle}}', '{{d_texte}}'],
    d.d.map((l) => ({ valeurs: [l.libelle, l.texte] })),
    { '{{d_texte}}': { rouge: true } },
    machines,
  );
  for (const equipe of EQUIPES_CONSIGNES) {
    const consignes = (d.consignes[equipe] ?? []).filter((c) => c.texte.trim() !== '');
    if (consignes.length === 0 && EQUIPES_FACULTATIVES.has(equipe)) {
      r = retire(r, 'tr', `{{e_${equipe}}}`);
      continue;
    }
    r = duplique(
      r,
      'p',
      [`{{e_${equipe}}}`],
      consignes.map((c) => ({ valeurs: [c.texte.trim()], rouge: c.nouvelle })),
    );
  }
  r = duplique(
    r,
    'tr',
    ['{{f_train}}', '{{f_gare}}', '{{f_texte}}'],
    d.f.map((l) => ({ valeurs: [l.train, l.gare, l.texte] })),
  );
  r = remplace(r, '{{visa}}', d.visa);
  return r;
}

/**
 * Le .docx du bulletin, prêt à télécharger. Lève si le gabarit n'est pas un
 * .docx, ou si un marqueur survit au remplissage — un Word portant
 * « {{d_texte}} » ne doit jamais partir en exploitation.
 */
export function genererBulletinDocx(
  gabarit: Uint8Array,
  d: DonneesWord,
  visa?: VisaWord,
  /** Machines du parc : leurs noms sortent dans leur couleur en C et D, comme en ligne. */
  machines: readonly Machine[] = [],
): Uint8Array {
  const fichiers = unzipSync(gabarit);
  const document = fichiers[XML_DOCUMENT];
  if (!document) throw new Error('Gabarit du bulletin invalide : word/document.xml manque.');
  // Le visa SIGNÉ remplace le nom attendu au planning par celui qui a signé.
  const image = visa?.signature ? octetsPng(visa.signature) : null;
  let xml = remplirDocument(
    strFromU8(document),
    {
      ...d,
      visa: visa?.signe ? `${visa.signe.nom} — signé en ligne le ${visa.signe.quand}` : d.visa,
    },
    machines,
  );
  if (visa?.signe && image) {
    const rels = fichiers[XML_RELATIONS];
    if (!rels) throw new Error('Gabarit du bulletin invalide : relations du document absentes.');
    fichiers[XML_RELATIONS] = strToU8(
      strFromU8(rels).replace(
        '</Relationships>',
        `<Relationship Id="${ID_SIGNATURE}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/signature.png"/></Relationships>`,
      ),
    );
    fichiers['word/media/signature.png'] = new Uint8Array(image);
    xml = poseSignature(xml, visa.signe.nom);
  }
  fichiers[XML_DOCUMENT] = strToU8(xml);
  const version = Math.max(1, Math.trunc(visa?.version ?? 1) || 1);
  for (const nom of Object.keys(fichiers)) {
    if (!/^word\/(header|footer)\d*\.xml$/.test(nom)) continue;
    let partie = strFromU8(fichiers[nom] as Uint8Array);
    if (partie.includes('{{date_titre}}')) partie = remplace(partie, '{{date_titre}}', d.dateTitre);
    // L'en-tête du gabarit porte « VERSION 1 » en dur.
    if (version > 1) partie = partie.replace('VERSION 1', `VERSION ${version}`);
    fichiers[nom] = strToU8(partie);
  }
  for (const [nom, octets] of Object.entries(fichiers)) {
    if (!nom.endsWith('.xml')) continue;
    const restants = marqueursRestants(strFromU8(octets));
    if (restants.length > 0) {
      throw new Error(
        `Export interrompu : marqueur(s) non remplacé(s) dans ${nom} : ${restants.join(', ')}.`,
      );
    }
  }
  return zipSync(fichiers, { level: 6 });
}
