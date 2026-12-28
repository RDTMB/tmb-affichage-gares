// Visa du bulletin — DÉMONSTRATION. Miroir du bloc « BULLETIN À RE-SIGNER » de
// `schema.sql` : une journée modifiée retire la signature du bulletin.
import type { LigneJournalBulletin } from '../core/types';
import type { EtatMock } from './mock';

/**
 * Journal des visas de démonstration : même règle que la base (une ligne par
 * geste, jamais modifiée), sans vraie empreinte — la démonstration ne prouve
 * rien.
 */
export function journaliseVisa(
  etat: EtatMock,
  qui: string | null,
  date: string,
  version: number,
  evenement: LigneJournalBulletin['evenement'],
  destinataires: string[] = [],
): void {
  etat.journal_bulletins ??= [];
  const id = etat.journal_bulletins.length + 1;
  etat.journal_bulletins.push({
    id,
    date,
    version,
    evenement,
    le: new Date().toISOString(),
    par: qui,
    nom: qui,
    empreinte_contenu: evenement === 'signature' ? 'demonstration' : null,
    empreinte: `demonstration-${id}`,
    destinataires,
  });
}

/** La signature tombe : version suivante, ligne « invalidation ». Rien le jour même. */
export function visaTombe(
  etat: EtatMock,
  qui: string | null,
  date: string,
  aujourdhui: string,
): void {
  const visa = etat.visas?.[date];
  if (!etat.visas || !visa?.signe_le || date <= aujourdhui) return;
  journaliseVisa(etat, qui, date, visa.version, 'invalidation');
  etat.visas[date] = {
    version: Math.min(visa.version + 1, 999),
    signe_le: null,
    signe_par: null,
    signe_nom: null,
    signature_image: null,
    signe_contenu: null,
  };
}

/** Champs que le bulletin imprime (mêmes listes que les déclencheurs). */
const CHAMPS: Record<string, readonly string[]> = {
  circulations: [
    'rame',
    'terminus',
    'statut',
    'facultatif',
    'facultatif_actif',
    'sans_voyageurs',
    'express',
    'nature',
    'passages',
    'libelle',
    'commanditaire',
    'acces',
  ],
  jours: [
    'machines',
    'grille_version',
    'terminus_bellevue_a_partir_du_train',
    'terminus_bascule_gare',
    'gare_debut',
    'gare_fin',
  ],
};

/** Ce changement de champ se voit-il sur le bulletin ? Un retard, non. */
export function changeLeBulletin(
  table: string,
  champ: string,
  avant: string | null,
  apres: string | null,
): boolean {
  if (CHAMPS[table]?.includes(champ) !== true) return false;
  return champ !== 'statut' || (avant === 'supprime') !== (apres === 'supprime');
}
