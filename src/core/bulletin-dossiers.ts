// Bulletins journaliers rangés EN DOSSIERS (décision de l'exploitant du
// 18/12/2026) — module PUR.
//
// « Comme quand on va chercher un ancien document » : une saison, puis un
// mois, puis les bulletins. Les dossiers reprennent la forme de ceux du
// SharePoint (« 1-Décembre 2026 », « 2-Janvier 2027 »…).
//
// CONVENTION DE SAISON, par le MOIS et rien d'autre : de novembre à avril,
// « Hiver AAAA-AAAA+1 » ; de mai à octobre, « Été AAAA ». Les dates
// d'ouverture bougent d'une année à l'autre : s'appuyer sur elles ferait
// changer un bulletin de dossier après coup.
import type { ResumeBulletin } from './types';

const MOIS = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
];

const JOURS = ['Dim.', 'Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.'];

export interface Saison {
  /** « H2026 » (hiver 2026-2027) ou « E2026 » : triable par année puis saison. */
  cle: string;
  libelle: string;
  /** Mois de la saison, dans l'ordre : « AAAA-MM ». */
  mois: string[];
}

/** La saison d'une date ou d'un mois (« AAAA-MM-JJ » ou « AAAA-MM »). */
export function saisonDe(date: string): Saison {
  const annee = Number(date.slice(0, 4));
  const mois = Number(date.slice(5, 7));
  const cleMois = (a: number, m: number): string => `${a}-${String(m).padStart(2, '0')}`;
  if (mois >= 5 && mois <= 10) {
    return {
      cle: `E${annee}`,
      libelle: `Été ${annee}`,
      mois: [5, 6, 7, 8, 9, 10].map((m) => cleMois(annee, m)),
    };
  }
  // Novembre et décembre ouvrent l'hiver ; janvier à avril le terminent.
  const debut = mois >= 11 ? annee : annee - 1;
  return {
    cle: `H${debut}`,
    libelle: `Hiver ${debut}-${debut + 1}`,
    mois: [
      cleMois(debut, 11),
      cleMois(debut, 12),
      ...[1, 2, 3, 4].map((m) => cleMois(debut + 1, m)),
    ],
  };
}

/** Rang chronologique d'une saison : l'été AAAA précède l'hiver AAAA-AAAA+1. */
function rangSaison(cle: string): number {
  return Number(cle.slice(1)) * 2 + (cle.startsWith('H') ? 1 : 0);
}

/** « 2026-12 » → « Décembre 2026 ». */
export function libelleMois(cleMois: string): string {
  return `${MOIS[Number(cleMois.slice(5, 7)) - 1] ?? ''} ${cleMois.slice(0, 4)}`;
}

/** Premier et dernier jour d'un mois « AAAA-MM ». */
export function bornesMois(cleMois: string): { du: string; au: string } {
  const annee = Number(cleMois.slice(0, 4));
  const mois = Number(cleMois.slice(5, 7));
  const dernier = new Date(Date.UTC(annee, mois, 0)).getUTCDate();
  return { du: `${cleMois}-01`, au: `${cleMois}-${String(dernier).padStart(2, '0')}` };
}

export interface DossierMois {
  cle: string;
  /** « 1-Décembre 2026 » : le rang compte les mois qui ONT un dossier. */
  libelle: string;
  /** Bulletins enregistrés dans ce mois. */
  nombre: number;
}

export interface DossierSaison {
  cle: string;
  libelle: string;
  mois: DossierMois[];
  nombre: number;
}

/**
 * L'arborescence : une saison par saison qui a AU MOINS un bulletin, plus
 * celles de `toujours` (la date regardée, aujourd'hui) pour qu'on puisse
 * toujours y entrer. Saisons de la plus récente à la plus ancienne ; dans
 * une saison, les mois dans l'ordre du calendrier, numérotés comme sur le
 * SharePoint. Un mois vide n'a de dossier que s'il est dans `toujours`.
 */
export function arborescence(
  dates: readonly string[],
  toujours: readonly string[],
): DossierSaison[] {
  const parMois = new Map<string, number>();
  for (const d of dates) parMois.set(d.slice(0, 7), (parMois.get(d.slice(0, 7)) ?? 0) + 1);
  for (const d of toujours) if (!parMois.has(d.slice(0, 7))) parMois.set(d.slice(0, 7), 0);
  const saisons = new Map<string, Saison>();
  for (const cle of parMois.keys()) {
    const s = saisonDe(cle);
    saisons.set(s.cle, s);
  }
  return [...saisons.values()]
    .sort((a, b) => rangSaison(b.cle) - rangSaison(a.cle))
    .map((s) => {
      const mois = s.mois
        .filter((m) => parMois.has(m))
        .map((m, i) => ({
          cle: m,
          libelle: `${i + 1}-${libelleMois(m)}`,
          nombre: parMois.get(m) ?? 0,
        }));
      return {
        cle: s.cle,
        libelle: s.libelle,
        mois,
        nombre: mois.reduce((n, m) => n + m.nombre, 0),
      };
    });
}

/**
 * État d'un bulletin dans la liste. `fige` = signé ET journée commencée : verrou
 * définitif (rouge). `signe` = signé, encore modifiable sur demande (vert).
 * `a-signer` = enregistré, pas signé (orange). `manuel` = fait à la main avant
 * l'onglet et signé sur papier : le Word d'origine, verrouillé (rouge).
 */
export type EtatBulletin = 'signe' | 'fige' | 'a-signer' | 'a-preparer' | 'manuel';

export interface LigneDossier {
  date: string;
  /** « 19 déc 26 », comme les fichiers du SharePoint. */
  nom: string;
  /** « Sam. » */
  jour: string;
  etat: EtatBulletin;
  /** « Signé · version 2 », « À signer · version 1 », « À préparer ». */
  libelleEtat: string;
  signePar: string;
  /** « 18/12 06:53 », heure de Paris ; vide si jamais enregistré. */
  modifie: string;
  repere: '' | 'aujourdhui' | 'demain';
}

const MOIS_COURTS = [
  'janv',
  'févr',
  'mars',
  'avr',
  'mai',
  'juin',
  'juil',
  'août',
  'sept',
  'oct',
  'nov',
  'déc',
];

/** « 2026-12-19 » → « 19 déc 26 ». */
export function nomBulletin(date: string): string {
  return `${Number(date.slice(8, 10))} ${MOIS_COURTS[Number(date.slice(5, 7)) - 1] ?? ''} ${date.slice(2, 4)}`;
}

/** Horodatage ISO → « JJ/MM HH:MM » à Paris. */
export function dateHeureCourte(iso: string | null): string {
  if (!iso) return '';
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return '';
  const p = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(t);
  const v = (type: string): string => p.find((x) => x.type === type)?.value ?? '';
  return `${v('day')}/${v('month')} ${v('hour')}:${v('minute')}`;
}

/** « 2026-12-18T15:52:00Z » → « 18/12/2026 à 16:52 » (Paris). */
export function dateHeureLongue(iso: string): string {
  const court = dateHeureCourte(iso); // « 18/12 16:52 »
  if (court === '') return '';
  const annee = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
  }).format(new Date(iso));
  return `${court.slice(0, 5)}/${annee} à ${court.slice(6)}`;
}

/**
 * Les lignes d'un mois : les bulletins ENREGISTRÉS, plus aujourd'hui et
 * demain s'ils tombent dans le mois et n'ont pas encore de bulletin (« À
 * préparer »). Aucune autre date n'est inventée : la liste ne sait pas quels
 * jours le tramway circule.
 */
export function lignesDuMois(
  cleMois: string,
  resumes: readonly ResumeBulletin[],
  aujourdhui: string,
  demain: string,
  /** Dates des bulletins faits à la main : ils priment sur tout le reste. */
  manuels: ReadonlySet<string> = new Set(),
): LigneDossier[] {
  const parDate = new Map(
    resumes.filter((r) => r.date.startsWith(cleMois)).map((r) => [r.date, r]),
  );
  const dates = new Set(parDate.keys());
  for (const d of manuels) if (d.startsWith(cleMois)) dates.add(d);
  for (const d of [aujourdhui, demain]) if (d.startsWith(cleMois)) dates.add(d);
  return [...dates].sort().map((date) => {
    const r = parDate.get(date);
    if (manuels.has(date)) {
      return {
        date,
        nom: nomBulletin(date),
        jour: JOURS[new Date(`${date}T12:00:00Z`).getUTCDay()] ?? '',
        etat: 'manuel' as const,
        libelleEtat: 'Signé manuellement',
        signePar: '',
        modifie: '',
        repere: date === aujourdhui ? 'aujourdhui' : date === demain ? 'demain' : '',
      };
    }
    const etat: EtatBulletin = !r
      ? 'a-preparer'
      : !r.signe_le
        ? 'a-signer'
        : aujourdhui !== '' && date <= aujourdhui
          ? 'fige'
          : 'signe';
    return {
      date,
      nom: nomBulletin(date),
      jour: JOURS[new Date(`${date}T12:00:00Z`).getUTCDay()] ?? '',
      etat,
      libelleEtat:
        etat === 'a-preparer'
          ? 'À préparer'
          : `${etat === 'fige' ? 'Signé · définitif' : etat === 'signe' ? 'Signé' : 'À signer'} · version ${r?.version ?? 1}`,
      signePar: r?.signe_le ? (r.signe_nom ?? '') : '',
      modifie: dateHeureCourte(r?.maj_le ?? null),
      repere: date === aujourdhui ? 'aujourdhui' : date === demain ? 'demain' : '',
    };
  });
}

/** Préfixes de mois, sans accents : « juil » avant « juin », « mar » ≠ « mai ». */
const PREFIXES_MOIS: readonly [string, number][] = [
  ['janv', 1],
  ['fev', 2],
  ['mars', 3],
  ['avr', 4],
  ['mai', 5],
  ['juin', 6],
  ['juil', 7],
  ['aou', 8],
  ['sep', 9],
  ['oct', 10],
  ['nov', 11],
  ['dec', 12],
];

/**
 * Date d'un bulletin fait à la main, lue dans le NOM de son Word : « 12 dec
 * 26.docx », « 19 déc. 2026.docx », ou l'export de l'onglet « 2026-12-20-TM-21
 * DECEMBRE 2026.docx » (la date du bulletin est celle en toutes lettres, pas
 * celle de l'export). null si rien de sûr : on ne devine pas une date.
 */
export function dateDepuisNomFichier(nom: string): string | null {
  const texte = nom.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const m = /(?:^|[^0-9])(\d{1,2})\s+([a-z]+)\.?\s+(\d{4}|\d{2})(?![0-9])/.exec(texte);
  if (!m) return null;
  const mois = PREFIXES_MOIS.find(([p]) => m[2]!.startsWith(p))?.[1];
  if (!mois) return null;
  const jour = Number(m[1]);
  const annee = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const d = new Date(Date.UTC(annee, mois - 1, jour));
  if (d.getUTCMonth() !== mois - 1 || d.getUTCDate() !== jour) return null;
  return d.toISOString().slice(0, 10);
}
