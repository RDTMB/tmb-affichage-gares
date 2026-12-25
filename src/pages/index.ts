// Portail de test : liens vers les écrans des 6 gares + la grille + la supervision.
import { initBandeau } from './commun';
import { poseFavicon } from './favicon';
import { poseMarquePreversion } from './preversion';
import { GARES_ORDINAIRES, type GareId } from '../core/types';
// Après ./commun (qui charge base.css) : la feuille du portail l'emporte par la cascade.
import '../styles/index.css';

// Marque de préversion (cadre rouge) : posée UNIQUEMENT dans le build de
// `/preview/`, jamais dans celui de la production. Avant tout le reste :
// si la page échoue plus bas, elle doit déjà dire qu'elle n'est pas la gare.
poseMarquePreversion();
initBandeau();
poseFavicon();

// Noms et altitudes officiels (identiques aux grilles JSON, dupliqués ici pour
// éviter de charger une grille complète sur le portail).
const GARES: Partial<Record<GareId, { nom: string; altitude_m: number }>> = {
  'le-fayet': { nom: 'Le Fayet', altitude_m: 580 },
  'saint-gervais': { nom: 'Saint-Gervais', altitude_m: 786 },
  motivon: { nom: 'Motivon', altitude_m: 1375 },
  'col-de-voza': { nom: 'Col de Voza', altitude_m: 1653 },
  bellevue: { nom: 'Bellevue', altitude_m: 1794 },
  'nid-daigle': { nom: "Nid d'Aigle", altitude_m: 2412 },
};

const liste = document.getElementById('liste-gares');
if (liste) {
  for (const id of GARES_ORDINAIRES) {
    const gare = GARES[id];
    if (!gare) continue;
    const li = document.createElement('li');

    const nom = document.createElement('span');
    nom.className = 'nom-gare';
    nom.textContent = gare.nom;

    const altitude = document.createElement('span');
    altitude.className = 'altitude';
    altitude.textContent = `${gare.altitude_m} m`;

    // `demo=1` : sans configuration Supabase, les pages d'affichage montrent
    // désormais l'écran neutre plutôt que des horaires de démonstration
    // (C-02). Le portail de test demande donc la démonstration EXPLICITEMENT ;
    // quand la configuration est présente, elle l'emporte et les liens
    // ouvrent les vraies données.
    const lienEcran = document.createElement('a');
    lienEcran.href = `ecran.html?gare=${id}&demo=1`; // relatif : compatible base GitHub Pages
    lienEcran.textContent = 'Écran';

    const lienGrille = document.createElement('a');
    lienGrille.href = `grille.html?gare=${id}&demo=1`;
    lienGrille.textContent = 'Grille';

    li.append(nom, altitude, lienEcran, lienGrille);
    liste.append(li);
  }
}
