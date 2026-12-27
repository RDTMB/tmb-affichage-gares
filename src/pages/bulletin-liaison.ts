// Bulletin journalier — ce que l'onglet dit du SharePoint (24/12/2026) : le
// bulletin est-il rangé, le planning a-t-il changé. Fonctions PURES.
import { dateHeureLongue } from '../core/bulletin-dossiers';
import { ecartsEquipage } from '../core/ecarts-planning';
import type { AffectationPlanning, LiaisonSharepoint } from '../core/types';
import { echapper } from './affichage-commun';

const jourMois = (d: string): string => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** La phrase du dépôt, ou null : on garde alors la consigne de dépôt à la main. */
export function htmlDepot(l: LiaisonSharepoint | null, date: string): string | null {
  if (!l?.depots_depuis || date < l.depots_depuis) return null;
  if (!l.depot) {
    return 'Rangement au SharePoint : automatique, une fois le bulletin signé et la journée commencée.';
  }
  if (l.depot.statut === 'echec') {
    return `<span class="bj-alerte">Pas encore rangé au SharePoint : ${echapper(l.depot.message ?? 'raison inconnue')} Nouvel essai automatique ; sinon, déposez le Word à la main.</span>`;
  }
  return `Rangé au SharePoint : <strong>${echapper(l.depot.fichier ?? '')}</strong> (${l.depot.statut === 'depose' ? 'déposé' : 'déjà présent, constaté'} le ${echapper(dateHeureLongue(l.depot.le))}).`;
}

/**
 * Écarts entre le planning du SharePoint et l'équipage connu. SIGNALÉS, jamais
 * appliqués : le bouton n'apparaît que si l'agent peut modifier ce bulletin.
 * Recalculés sur l'équipage AFFICHÉ : un import fait depuis le constat compte.
 */
export function htmlEcartsPlanning(
  l: LiaisonSharepoint | null,
  date: string,
  aujourdhui: string,
  connu: readonly AffectationPlanning[],
  peutModifier: boolean,
  signe: boolean,
): string {
  if (!l) return '';
  const blocs: string[] = [];
  if (l.en_echec) {
    blocs.push(
      `<p class="note bj-avert">Contrôle du SharePoint en défaut (dernier passage le ${echapper(dateHeureLongue(l.derniere_execution))}) : le planning a pu changer sans être signalé ici.</p>`,
    );
  }
  const ici = l.ecarts.find((e) => e.date === date);
  const ecarts = ici && date >= aujourdhui ? ecartsEquipage(connu, ici.affectations) : [];
  if (ecarts.length > 0) {
    blocs.push(`<div class="note bj-alerte" id="bj-ecarts">
      <strong>Le planning du SharePoint a changé pour ce jour :</strong>
      <ul>${ecarts.map((e) => `<li>${echapper(e.libelle)} : ${echapper(e.avant)} → <strong>${echapper(e.apres)}</strong></li>`).join('')}</ul>
      ${signe ? 'Le bulletin signé n’est pas modifié. ' : ''}${
        peutModifier
          ? '<button type="button" class="leger" id="bj-ecarts-accepter">Accepter la mise à jour</button> Vos lignes écrites à la main restent.'
          : ''
      }
    </div>`);
  }
  const autres = l.ecarts.filter((e) => e.date !== date && e.date >= aujourdhui);
  if (autres.length > 0) {
    blocs.push(
      `<p class="note bj-avert">Le planning a aussi changé pour ${autres.length === 1 ? 'le' : 'les'} ${autres
        .slice(0, 8)
        .map((e) => jourMois(e.date))
        .join(', ')}${autres.length > 8 ? '…' : ''}.</p>`,
    );
  }
  return blocs.join('');
}
