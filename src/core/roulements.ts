// Table « roulement → train(s) » : libellés fixes par service et valeurs
// initiales — DONNÉES PURES, sans dépendance (docs/01 §2.13).
//
// Module à part pour une seule raison : le mock (src/data/mock.ts), qui entre
// dans les bundles des écrans, charge ces valeurs À LA DEMANDE. Elles ne
// doivent tirer derrière elles ni le module du bulletin, ni le lecteur Excel.
import type { Roulement, ServiceBulletin } from './types';

/**
 * Libellés FIXES des roulements, par service (décision de l'exploitant du
 * 13/12/2026) : la rubrique D les écrit dans cet ordre. AT = moitié
 * atelier, moitié conduite.
 */
export const LIBELLES_ROULEMENTS: Record<ServiceBulletin, readonly string[]> = {
  hiver: ['OL', 'R1-CB1', 'R2-CB2', 'R3-CB3', 'PM1/PM2', 'RV'],
  'petit-service': ['OL', 'R1-CB1', 'R2-CB2', 'R3-CB3', 'R4-CB4', 'AT R5-CB5', 'AT R6-CB6', 'Voie'],
  'grand-service': ['OL', 'R1-CB1', 'R2-CB2', 'R3-CB3', 'R4-CB4', 'AT R5-CB5', 'AT R6-CB6', 'Voie'],
};

export const LIBELLE_SERVICE: Record<ServiceBulletin, string> = {
  hiver: 'Hiver',
  'petit-service': 'Petit service',
  'grand-service': 'Grand service',
};

/**
 * VALEURS INITIALES de la table `roulements`, posées par la migration
 * 2026-12-bulletin-journalier.sql (même contenu : src/data/securite.test.ts
 * compare). Hiver : R1-CB1 → T1, R2-CB2 → T3, R3-CB3 → T5, et OL → T20 à la
 * DESCENTE (le TRAIN 20 du samedi est assuré par l'ouverture de ligne,
 * départ Col de Voza). Petit et grand service : libellés seuls, AUCUN train
 * — à remplir par l'exploitation, aucune valeur d'été n'est inventée.
 */
export const ROULEMENTS_INITIAUX: readonly Roulement[] = (
  Object.entries(LIBELLES_ROULEMENTS) as [ServiceBulletin, readonly string[]][]
).flatMap(([service, libelles]) =>
  libelles.map((libelle, ordre) => ({
    service,
    libelle,
    ordre: ordre + 1,
    trains:
      service !== 'hiver'
        ? []
        : libelle === 'OL'
          ? [{ numero: 20, sens: 'descente' as const }]
          : libelle === 'R1-CB1'
            ? [{ numero: 1, sens: 'montee' as const }]
            : libelle === 'R2-CB2'
              ? [{ numero: 3, sens: 'montee' as const }]
              : libelle === 'R3-CB3'
                ? [{ numero: 5, sens: 'montee' as const }]
                : [],
  })),
);
