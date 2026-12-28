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
import type { Machine } from './types';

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

// ---------------------------------------------------------------------------
// Phrases courantes
// ---------------------------------------------------------------------------

/** Où va une phrase courante : à la place de la première, ou à la suite. */
export type PlacePhrase = 'jour' | 'debut' | 'suite';

export interface PhraseCourante {
  place: PlacePhrase;
  texte: string;
}

/**
 * Phrases proposées pour une ligne de D. Relevées dans les bulletins de
 * décembre 2026, écriture unifiée ; aucune n'est inventée.
 */
export function phrasesCourantes(e: {
  libelle: string;
  /** Phrase du jour, ou null si l'affichage n'en donne pas. */
  phrase: string | null;
  /** Premier train du roulement (« T1/T2 supprimés »), s'il est pris à la montée. */
  premierTrain: number | null;
  machines: readonly Machine[];
}): PhraseCourante[] {
  const noms = e.machines.filter((m) => m.en_service).map((m) => m.nom.toLocaleUpperCase('fr'));
  const suite = (textes: string[]): PhraseCourante[] =>
    textes.map((texte) => ({ place: 'suite', texte }));
  if (e.libelle === 'OL') {
    return [
      ...[
        'Ouverture de ligne avec MARIE57 + FOURGON',
        'Ouverture de ligne avec D31 + ETRAVE',
        'Ouverture de ligne avec D31 + BEILHACK',
        'Déneigement avec D31 + BEILHACK',
      ].map((texte): PhraseCourante => ({ place: 'debut', texte })),
      ...suite(noms.map((n) => `7 jours de ${n}.`)),
    ];
  }
  if (e.libelle === 'PM1/PM2') {
    return suite([
      ...noms.map((n) => `7 jours de ${n}.`),
      'Graissage hebdomadaire MARIE57.',
      'Rangement de l’atelier.',
    ]);
  }
  if (!e.libelle.includes('-CB') && !e.libelle.includes('R5') && !e.libelle.includes('R6'))
    return [];
  return [
    ...(e.phrase !== null ? [{ place: 'jour' as const, texte: e.phrase }] : []),
    ...(e.premierTrain !== null
      ? [
          {
            place: 'debut' as const,
            texte: `T${e.premierTrain}/T${e.premierTrain + 1} supprimés.`,
          },
        ]
      : []),
    ...suite([
      ...noms.map((n) => `Nettoyage de ${n}.`),
      'Nettoyage des communs vapeur.',
      'Vidage des poubelles.',
    ]),
  ];
}

/** « a » puis « b », avec le point qui manque entre les deux. */
function enchaine(a: string, b: string): string {
  const x = a.trim();
  const y = b.trim();
  if (x === '' || x === '/') return y;
  if (y === '' || y === '/') return x;
  return `${x}${/[.!?…:](?:\]\])?$/.test(x) ? '' : '.'} ${y}`;
}

/** Première opération de l'OL, jusqu'à ce que l'agent y a ajouté. */
const OUVERTURE = /^(?:ouverture de ligne|d[ée]neigement)(?:(?!\.|\n|:|,| puis | et | jusqu).)*/iu;

/**
 * Pose une phrase courante dans le texte de la case. Ce que l'agent a ajouté
 * autour n'est jamais effacé.
 */
export function posePhrase(texte: string, choix: PhraseCourante, phrase: string | null): string {
  const t = texte.trim();
  if (choix.place === 'suite') return enchaine(t, choix.texte);

  const ou = phrase === null ? null : trouve(t, phrase);
  if (choix.place === 'jour') {
    if (ou) return t;
    // La phrase du jour revient à la place de l'annonce de suppression.
    return enchaine(choix.texte, t.replace(/^(?:\[\[)?T\d+\/T\d+ supprimés?\.?(?:\]\])?\s*/iu, ''));
  }

  const ouverture = OUVERTURE.exec(t);
  if (ouverture) return choix.texte + t.slice(ouverture[0].trimEnd().length);
  const numero = /^T(\d+)\//.exec(choix.texte)?.[1];
  // T1 supprimé dans Circulations : la phrase du jour parle déjà du train
  // suivant, elle reste. Sinon elle annonce le train supprimé : elle s'en va.
  if (ou && numero && new RegExp(`T${numero}(?!\\d)`).test(t.slice(ou.debut, ou.fin))) {
    return enchaine(
      enchaine(t.slice(0, ou.debut).replace(/(?:\s|puis|,)+$/u, ''), choix.texte),
      t.slice(ou.fin).replace(/^[.\s]+/, ''),
    );
  }
  return t.includes(choix.texte.replace(/\.$/, '')) ? t : enchaine(choix.texte, t);
}
