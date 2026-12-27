// Garde de session du POSTE PARTAGÉ (24/12/2026).
//
// Le poste de supervision sert à plusieurs personnes dans la journée : chacune
// doit y agir — et signer — sous son propre nom.
//
// Deux règles, sur ordinateur seulement :
//  - sans activité pendant `INACTIVITE_MAX_MS`, la session est fermée ;
//  - navigateur fermé (plus aucun onglet de supervision vivant) pendant
//    `ABSENCE_MAX_MS`, le mot de passe est redemandé à l'ouverture suivante.
//
// CE QUE CETTE GARDE NE VAUT PAS : elle vit dans le navigateur. Elle protège
// d'un collègue qui s'assoit au poste, pas de quelqu'un qui connaît le mot de
// passe ni d'un poste trafiqué. La limite imposée par le SERVEUR est la
// fermeture des sessions de plus de sept jours
// (supabase/migrations/2026-12-fermeture-sessions.sql).
//
// Ce module ne touche ni au DOM ni au réseau : le temps, le stockage et les
// écouteurs sont injectés, pour l'éprouver sans attendre une heure.

/** Sans clavier ni souris pendant ce temps, la session se ferme. */
export const INACTIVITE_MAX_MS = 60 * 60_000;
/** L'avertissement s'affiche ce temps-là avant la fermeture. */
export const PREAVIS_MS = 2 * 60_000;
/**
 * Plus aucun onglet vivant pendant ce temps : le navigateur a été fermé.
 * Trois minutes et non zéro : un onglet en arrière-plan ne bat plus qu'une
 * fois par minute (les navigateurs brident ses minuteries), et un
 * rechargement de page ne doit pas redemander le mot de passe.
 */
export const ABSENCE_MAX_MS = 3 * 60_000;
/** Cadence du battement et de la vérification. */
export const BATTEMENT_MS = 10_000;
/** Une activité continue (souris qui bouge) n'écrit pas plus souvent que cela. */
const ECRITURE_ACTIVITE_MIN_MS = 5_000;

/** Partagées par tous les onglets du poste (`localStorage`). */
export const CLE_ACTIVITE = 'tmb.session.activite';
export const CLE_BATTEMENT = 'tmb.session.battement';

/** Ce qui compte comme « quelqu'un est devant le poste ». */
export const SIGNES_ACTIVITE = [
  'pointerdown',
  'pointermove',
  'keydown',
  'wheel',
  'touchstart',
] as const;

export type MotifFermeture = 'inactivite' | 'navigateur-ferme';

/**
 * true sur un ORDINATEUR. L'appli Android (`TMBSupervision/…` dans
 * l'agent utilisateur, posé par MainActivity.java) et le navigateur d'un
 * téléphone en sont exclus : l'appareil est personnel, verrouillé par son
 * propriétaire, et un téléphone décharge ses pages en arrière-plan — la règle
 * du navigateur fermé y redemanderait le mot de passe à tout bout de champ.
 * Eux gardent la connexion jusqu'à la durée maximale imposée par le serveur.
 */
export function posteGarde(agentUtilisateur: string): boolean {
  return !/TMBSupervision\/|Android|iPhone|iPad|iPod|Mobile/i.test(agentUtilisateur);
}

/**
 * true pour un compte qui ne porte QUE le rôle caisse. Ces comptes sont, pour
 * la plupart, des comptes de POSTE (« Caisse Saint-Gervais ») : partagés par
 * nature, ils ne disent pas qui agit, et le guichet reste des heures sans
 * toucher l'écran entre deux trains. La garde n'y protégerait le nom de
 * personne et ferait retaper le mot de passe plusieurs fois par jour. Ils
 * gardent la limite imposée par le serveur.
 */
export function compteDePoste(roles: readonly string[]): boolean {
  return roles.length > 0 && roles.every((r) => r === 'caisse');
}

function horodatage(brut: string | null): number | null {
  if (brut === null) return null;
  const n = Number(brut);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Faut-il redemander le mot de passe à l'OUVERTURE de la page ? `null` : non.
 *
 * Une valeur absente ou illisible vaut « fermé » : c'est le cas d'un poste qui
 * n'a jamais connu cette garde, ou dont le stockage a été vidé. Une horloge
 * reculée (valeur dans le futur) aussi : on ne prolonge pas une session sur
 * la foi d'une date impossible.
 */
export function motifAuDemarrage(
  maintenant: number,
  activite: string | null,
  battement: string | null,
): MotifFermeture | null {
  const vu = horodatage(battement);
  if (vu === null || vu > maintenant || maintenant - vu > ABSENCE_MAX_MS) return 'navigateur-ferme';
  const agi = horodatage(activite);
  if (agi === null || agi > maintenant || maintenant - agi >= INACTIVITE_MAX_MS) {
    return 'inactivite';
  }
  return null;
}

export type EtatInactivite = 'actif' | 'preavis' | 'ferme';

/** Où en est le poste, d'après la dernière activité connue de TOUS ses onglets. */
export function etatInactivite(maintenant: number, activite: string | null): EtatInactivite {
  const agi = horodatage(activite);
  if (agi === null || agi > maintenant) return 'ferme';
  const silence = maintenant - agi;
  if (silence >= INACTIVITE_MAX_MS) return 'ferme';
  if (silence >= INACTIVITE_MAX_MS - PREAVIS_MS) return 'preavis';
  return 'actif';
}

/** Les textes montrés à l'agent : un seul endroit, éprouvé. */
export function messageFermeture(motif: MotifFermeture | 'session-fermee'): string {
  if (motif === 'inactivite') {
    return 'Session fermée après une heure sans activité. Reconnectez-vous.';
  }
  if (motif === 'navigateur-ferme') {
    return 'Le navigateur a été fermé : reconnectez-vous.';
  }
  return 'Votre session a été fermée. Reconnectez-vous.';
}

interface Stockage {
  getItem(cle: string): string | null;
  setItem(cle: string, valeur: string): void;
}

interface Ecoutable {
  addEventListener(nom: string, fn: () => void, options?: { passive?: boolean }): void;
  removeEventListener(nom: string, fn: () => void): void;
}

export interface OptionsGarde {
  stockage: Stockage;
  maintenant: () => number;
  /** Là où arrivent clavier et souris (la fenêtre). */
  cible: Ecoutable;
  /** Le document, pour le retour au premier plan (`visibilitychange`). */
  page: Ecoutable;
  chaque: (fn: () => void, ms: number) => () => void;
  /** true : avertir que la fermeture approche ; false : retirer l'avertissement. */
  surPreavis: (visible: boolean) => void;
  /** Le délai est écoulé : à l'appelant de fermer la session. */
  surFermeture: () => void;
}

export interface Garde {
  /** À l'entrée dans la supervision : compte comme une activité. */
  demarre(): void;
  /** À la sortie ou au verrouillage : plus d'écoute, plus de battement. */
  arrete(): void;
  /**
   * Une connexion vient de réussir : c'est une activité. À appeler quand la
   * page va se RECHARGER juste après — sans cela, la page neuve lirait les
   * repères de l'ancienne session et refermerait celle qu'on vient d'ouvrir.
   */
  marque(): void;
}

export function creeGarde(o: OptionsGarde): Garde {
  let arreter: (() => void) | null = null;
  let derniereEcriture = 0;
  let preavis = false;

  // Un stockage plein ou interdit ne doit jamais casser la page : la garde
  // devient alors plus stricte (valeur absente = fermé), jamais plus laxiste.
  const ecrit = (cle: string, valeur: number): void => {
    try {
      o.stockage.setItem(cle, String(valeur));
    } catch {
      /* stockage indisponible */
    }
  };
  const lit = (cle: string): string | null => {
    try {
      return o.stockage.getItem(cle);
    } catch {
      return null;
    }
  };

  const verifie = (): void => {
    const maintenant = o.maintenant();
    const etat = etatInactivite(maintenant, lit(CLE_ACTIVITE));
    if (etat === 'ferme') {
      o.surFermeture();
      return;
    }
    ecrit(CLE_BATTEMENT, maintenant);
    if ((etat === 'preavis') !== preavis) {
      preavis = etat === 'preavis';
      o.surPreavis(preavis);
    }
  };

  const activite = (): void => {
    const maintenant = o.maintenant();
    if (maintenant - derniereEcriture < ECRITURE_ACTIVITE_MIN_MS) return;
    // Le délai a pu s'écouler pendant une veille de l'ordinateur : le premier
    // geste au réveil ne doit pas ressusciter une session échue.
    if (etatInactivite(maintenant, lit(CLE_ACTIVITE)) === 'ferme') {
      o.surFermeture();
      return;
    }
    derniereEcriture = maintenant;
    ecrit(CLE_ACTIVITE, maintenant);
    if (preavis) {
      preavis = false;
      o.surPreavis(false);
    }
  };

  const marque = (): void => {
    const maintenant = o.maintenant();
    derniereEcriture = maintenant;
    ecrit(CLE_ACTIVITE, maintenant);
    ecrit(CLE_BATTEMENT, maintenant);
  };

  return {
    marque,
    demarre() {
      if (arreter) return;
      preavis = false;
      marque();
      for (const nom of SIGNES_ACTIVITE) o.cible.addEventListener(nom, activite, { passive: true });
      o.page.addEventListener('visibilitychange', verifie);
      const stop = o.chaque(verifie, BATTEMENT_MS);
      arreter = () => {
        stop();
        for (const nom of SIGNES_ACTIVITE) o.cible.removeEventListener(nom, activite);
        o.page.removeEventListener('visibilitychange', verifie);
      };
    },
    arrete() {
      arreter?.();
      arreter = null;
      if (preavis) {
        preavis = false;
        o.surPreavis(false);
      }
    },
  };
}
