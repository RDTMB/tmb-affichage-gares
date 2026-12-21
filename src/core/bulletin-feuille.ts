// Le bulletin journalier affiché COMME LA FEUILLE (décision de l'exploitant du
// 18/12/2026) — module PUR : des données d'impression vers du HTML.
//
// Les superviseurs ne se servaient pas de l'onglet parce que sa mise en page
// n'avait rien du bulletin papier. La feuille reprend celle du Word : même
// en-tête (version, logo, titre, date), mêmes rubriques A à F, même pied.
// Elle part de `DonneesWord` — exactement ce que le Word imprime —, si bien
// que feuille, Word et contenu signé ne peuvent pas diverger.
import type { DonneesWord } from './bulletin-docx';
import { colorerMarie57Html } from './bulletin-marie57';
import { segmentsRouge } from './bulletin-texte-rouge';
import type { Consigne, EquipeConsigne, Machine } from './types';
import { EQUIPES_CONSIGNES } from './types';

/** Échappement HTML (le module est pur : il ne dépend pas de `src/pages`). */
function ech(texte: string): string {
  return texte
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const LIBELLE_EQUIPE: Record<EquipeConsigne, string> = {
  ol: 'OL',
  conducteurs: 'Conducteurs',
  chefs_de_bord: 'Chefs de bord',
  caisses: 'Caisses',
  agents_de_gare: 'Agents de gare',
  pm: 'PM1/PM2',
};

/** Équipes imprimées seulement si elles portent une consigne (comme le Word). */
const EQUIPES_FACULTATIVES: ReadonlySet<EquipeConsigne> = new Set(['ol', 'pm']);

const estTexte = (v: unknown): v is string => typeof v === 'string';
const estObjet = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Valide un contenu signé relu en base. La colonne est du JSON libre : rien
 * ne garantit sa forme, et la feuille l'affiche. Tout champ qui n'a pas la
 * forme attendue fait rendre null — on n'affiche pas un visa sur un contenu
 * qu'on ne sait pas lire.
 */
export function contenuSigne(v: unknown): DonneesWord | null {
  if (!estObjet(v)) return null;
  const lignes = (x: unknown, cles: readonly string[]): boolean =>
    Array.isArray(x) && x.every((l) => estObjet(l) && cles.every((c) => estTexte(l[c])));
  const textes = (x: unknown): boolean => Array.isArray(x) && x.every(estTexte);
  if (!estTexte(v.dateTitre) || !estTexte(v.visa)) return null;
  if (!lignes(v.equipage, ['libelle', 'valeur'])) return null;
  if (!textes(v.b) || !textes(v.c)) return null;
  if (!lignes(v.d, ['libelle', 'texte'])) return null;
  if (!lignes(v.f, ['train', 'gare', 'texte'])) return null;
  if (!estObjet(v.consignes)) return null;
  const consignes: Partial<Record<EquipeConsigne, Consigne[]>> = {};
  for (const q of EQUIPES_CONSIGNES) {
    const liste = v.consignes[q];
    if (liste === undefined) continue;
    if (
      !Array.isArray(liste) ||
      !liste.every((c) => estObjet(c) && estTexte(c.texte) && typeof c.nouvelle === 'boolean')
    ) {
      return null;
    }
    consignes[q] = liste.map((c) => ({
      texte: c.texte as string,
      nouvelle: c.nouvelle as boolean,
    }));
  }
  return {
    dateTitre: v.dateTitre,
    equipage: (v.equipage as { libelle: string; valeur: string }[]).map((l) => ({
      libelle: l.libelle,
      valeur: l.valeur,
    })),
    b: [...(v.b as string[])],
    c: [...(v.c as string[])],
    d: (v.d as { libelle: string; texte: string }[]).map((l) => ({
      libelle: l.libelle,
      texte: l.texte,
    })),
    consignes,
    f: (v.f as { train: string; gare: string; texte: string }[]).map((l) => ({
      train: l.train,
      gare: l.gare,
      texte: l.texte,
    })),
    visa: v.visa,
  };
}

/**
 * Deux contenus impriment-ils la même feuille ? Sert à dire « la journée a
 * changé depuis la signature ». Comparaison sur la forme NORMALISÉE par
 * `contenuSigne` : l'ordre des clés du JSON relu en base ne compte pas.
 */
export function memeContenu(a: DonneesWord, b: DonneesWord): boolean {
  const forme = (d: DonneesWord): string => JSON.stringify(contenuSigne(d));
  return forme(a) === forme(b);
}

/** Couleur CSS sûre : un hexadécimal, rien d'autre (elle part dans un `style`). */
function couleurSure(couleur: string): string | null {
  return /^#[0-9a-fA-F]{3,8}$/.test(couleur) ? couleur : null;
}

/**
 * Colore les noms de machines dans un texte DÉJÀ ÉCHAPPÉ (rubriques C et D),
 * comme sur le bulletin papier. Mot entier, casse indifférente ; le texte
 * n'est pas modifié, seulement enveloppé — sauf MARIE57, écrite « MARIE57 »
 * en violet quelle que soit la saisie, et AVANT Marie.
 */
export function colorerMachines(html: string, machines: readonly Machine[]): string {
  let sortie = colorerMarie57Html(html);
  for (const m of machines) {
    // Marguerite est BLANCHE cerclée de rouge : sur du papier blanc, c'est
    // son cercle qui se lit.
    const couleur = couleurSure(m.cercle ?? m.couleur);
    const nom = ech(m.nom).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!couleur || nom === '') continue;
    sortie = sortie.replace(
      new RegExp(`(^|[^\\p{L}\\p{N}>])(${nom})(?![\\p{L}\\p{N}])`, 'giu'),
      (_tout, avant: string, mot: string) =>
        `${avant}<b class="bj-f-machine" style="color:${couleur}">${mot}</b>`,
    );
  }
  return sortie;
}

export interface OptionsFeuille {
  version: number;
  /** Logo de l'en-tête (`data:` inliné au build) ; absent = pas de logo. */
  logo?: string;
  machines?: readonly Machine[];
  /** HTML du bloc de visa, fourni par la page (boutons, signature). */
  visaHtml?: string;
}

function tableau(entetes: [string, string], lignes: [string, string][], classe: string): string {
  return `<table class="bj-f-table ${classe}">
    <thead><tr><th scope="col">${ech(entetes[0])}</th><th scope="col">${ech(entetes[1])}</th></tr></thead>
    <tbody>${lignes.map(([a, b]) => `<tr><th scope="row">${ech(a)}</th><td>${b}</td></tr>`).join('')}</tbody>
  </table>`;
}

/** La feuille du bulletin, en HTML. Tout texte est échappé ici. */
export function htmlFeuille(d: DonneesWord, o: OptionsFeuille): string {
  const machines = o.machines ?? [];
  const lignesTexte = (t: string): string => ech(t === '' ? '/' : t).replace(/\n/g, '<br>');
  /** Rubriques B et D : les morceaux `[[…]]` sortent en rouge, sans leurs marques. */
  const texteRouge = (t: string): string =>
    t === ''
      ? '/'
      : segmentsRouge(t)
          .map((s) => {
            const html = ech(s.texte).replace(/\n/g, '<br>');
            return s.rouge ? `<span class="bj-f-rouge">${html}</span>` : html;
          })
          .join('');
  const consignes: [string, string][] = EQUIPES_CONSIGNES.filter(
    (q) => !EQUIPES_FACULTATIVES.has(q) || (d.consignes[q] ?? []).length > 0,
  ).map((q) => {
    const liste = (d.consignes[q] ?? []).filter((c) => c.texte.trim() !== '');
    return [
      LIBELLE_EQUIPE[q],
      liste.length === 0
        ? '/'
        : liste
            .map(
              (c) =>
                `<div${c.nouvelle ? ' class="bj-f-nouvelle"' : ''}>${ech(c.texte).replace(/\n/g, '<br>')}</div>`,
            )
            .join(''),
    ];
  });
  return `<div class="bj-feuille">
    <div class="bj-f-tete"><span class="bj-f-version">VERSION ${Math.max(1, Math.trunc(o.version) || 1)}</span></div>
    <div class="bj-f-titre">
      ${o.logo ? `<img class="bj-f-logo" src="${ech(o.logo)}" alt="Tramway du Mont-Blanc" />` : ''}
      <div><h3>BULLETIN JOURNALIER</h3><div class="bj-f-date">${ech(d.dateTitre)}</div></div>
    </div>
    <h4>A- ÉQUIPAGES DU JOUR</h4>
    ${tableau(
      ['Affectation', 'Nom-Prénom'],
      d.equipage.map((l) => [l.libelle, lignesTexte(l.valeur)]),
      'bj-f-a',
    )}
    <h4>B- GRAPHIQUE D’EXPLOITATION</h4>
    <div class="bj-f-texte">${d.b.length > 0 ? d.b.map((l) => `<div>${colorerMarie57Html(texteRouge(l))}</div>`).join('') : '/'}</div>
    <h4>C- MACHINES AU ROULEMENT</h4>
    <div class="bj-f-texte">${d.c.length > 0 ? d.c.map((l) => `<div>${colorerMachines(ech(l), machines)}</div>`).join('') : '/'}</div>
    <h4>D- AFFECTATIONS DU JOUR</h4>
    ${tableau(
      ['Roulement', 'Opérations à réaliser'],
      d.d.map((l) => [l.libelle, colorerMachines(texteRouge(l.texte), machines)]),
      'bj-f-d',
    )}
    <h4>E- CONSIGNES PARTICULIERES</h4>
    ${tableau(['Équipes', 'Consignes'], consignes, 'bj-f-e')}
    <h4>F- GROUPES ET CIRCULATIONS SPECIALES</h4>
    <table class="bj-f-table bj-f-f">
      <thead><tr><th scope="col">Train</th><th scope="col">Gare</th><th scope="col">Groupe et nombre de personnes</th></tr></thead>
      <tbody>${
        d.f.length > 0
          ? d.f
              .map(
                (l) =>
                  `<tr><th scope="row">${ech(l.train)}</th><td>${ech(l.gare)}</td><td>${ech(l.texte).replace(/\n/g, '<br>')}</td></tr>`,
              )
              .join('')
          : '<tr><th scope="row">/</th><td></td><td></td></tr>'
      }</tbody>
    </table>
    <p class="bj-f-diffusion"><strong>DIFFUSION POUR INFORMATION :</strong> Ensemble du personnel RTMB</p>
    ${o.visaHtml ?? `<p class="bj-f-diffusion"><strong>VISA RESPONSABLE D’EXPLOITATION :</strong> ${ech(d.visa)}</p>`}
    <div class="bj-f-pied">CEX01</div>
  </div>`;
}
