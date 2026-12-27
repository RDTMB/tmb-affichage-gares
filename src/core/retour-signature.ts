// Courriel de retour du bulletin (demande de l'exploitant du 27/12/2026) :
// quand il est signé, qui avait prévenu le responsable ? PUR.
//
// La fonction Edge `prevenir-responsable` porte une copie de cette règle, entre
// les marqueurs « RÈGLE DU RETOUR » (elle se déploie en un seul fichier) :
// `src/data/bulletin-retour.test.ts` exécute les deux et les compare.

/** Ce que la règle lit du journal des visas. */
export interface LigneVisa {
  id: number;
  evenement: string;
  par: string | null;
}

/**
 * Qui avertir de la DERNIÈRE signature : les comptes qui ont prévenu le
 * responsable depuis la signature d'avant. Une re-signature sans nouvel appel
 * ne prévient donc personne deux fois. Le signataire ne s'écrit pas à
 * lui-même. `null` : aucune signature au journal.
 */
export function aAvertir(
  journal: readonly LigneVisa[],
): { signature: number; par: string; adresses: string[] } | null {
  const lignes = [...journal].sort((a, b) => a.id - b.id);
  const signatures = lignes.filter((l) => l.evenement === 'signature');
  const derniere = signatures[signatures.length - 1];
  if (!derniere) return null;
  const avant = signatures[signatures.length - 2]?.id ?? -Infinity;
  const adresse = (l: LigneVisa): string => (l.par ?? '').trim().toLowerCase();
  const par = adresse(derniere);
  const adresses = lignes
    .filter((l) => l.evenement === 'prevenu' && l.id > avant && l.id < derniere.id)
    .map(adresse)
    .filter((a) => a !== '' && a !== par);
  return { signature: derniere.id, par, adresses: [...new Set(adresses)] };
}
