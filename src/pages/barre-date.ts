// BARRE DE DATE — jour précédent / champ date / jour suivant, puis
// « Aujourd'hui » et « Demain ».
//
// Circulations et Places la portent en HTML statique (supervision.html),
// câblée par `brancheBarreDate` sur l'unique date de la supervision. Le
// bulletin journalier, rendu en chaîne, a SA date (indépendante, choix de
// l'exploitant) mais les MÊMES gestes et le même aspect : il prend ici le même
// gabarit — mêmes classes (`nav-date`, `chips`, `chip-btn`), mêmes flèches —
// et la même arithmétique de date que Circulations (`decaleDate`).
import { echapper } from './affichage-commun';

/**
 * « AAAA-MM-JJ » décalé de `jours` jours. Arithmétique en UTC pur (midi) :
 * insensible au fuseau et aux changements d'heure, contrairement à
 * `new Date('…T12:00:00')`. PUR.
 */
export function decaleDate(date: string, jours: number): string {
  const [a = 0, m = 1, j = 1] = date.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, j + jours, 12)).toISOString().slice(0, 10);
}

/** Identifiants des cinq commandes d'une barre. */
export interface IdsBarreDate {
  precedent: string;
  champ: string;
  suivant: string;
  aujourdhui: string;
  demain: string;
}

/**
 * La barre, en HTML, identique à celle de Circulations. `aujourdhui` et
 * `demain` (dates Europe/Paris) allument la puce qui correspond à `date`.
 * `data-apercu="lecture"` : naviguer reste permis dans l'aperçu « voir
 * comme », comme dans Circulations.
 */
export function htmlBarreDate(
  ids: IdsBarreDate,
  date: string,
  aujourdhui: string,
  demain: string,
  libelleChamp: string,
): string {
  const on = (d: string): string => (date === d ? ' on' : '');
  return `<div class="nav-date">
    <button class="leger" id="${ids.precedent}" data-apercu="lecture" title="Jour précédent" aria-label="Jour précédent">◀</button>
    <input type="date" id="${ids.champ}" data-apercu="lecture" value="${echapper(date)}" aria-label="${echapper(libelleChamp)}" />
    <button class="leger" id="${ids.suivant}" data-apercu="lecture" title="Jour suivant" aria-label="Jour suivant">▶</button>
  </div>
  <div class="chips">
    <button class="chip-btn${on(aujourdhui)}" id="${ids.aujourdhui}" data-apercu="lecture">Aujourd'hui</button>
    <button class="chip-btn${on(demain)}" id="${ids.demain}" data-apercu="lecture">Demain</button>
  </div>`;
}
