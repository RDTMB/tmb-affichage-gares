// Bulletin journalier — DOSSIERS, FEUILLE et VISA (décisions de l'exploitant
// du 18/12/2026, docs/01 §2.13).
//
// Trois choses que l'onglet n'avait pas, et qui expliquaient qu'on continue à
// faire le bulletin dans Word :
//  1. retrouver un bulletin « comme dans des dossiers » : saison › mois ;
//  2. le voir COMME LA FEUILLE papier (même mise en page que le Word) ;
//  3. le faire SIGNER en ligne par un responsable d'exploitation.
//
// Ce module ne compose rien : il reçoit de l'onglet ce que la feuille
// imprime (`DonneesWord`) et ne fait que le montrer, le ranger et le viser.
// Les fonctions `html…` sont PURES (testées sans navigateur) ; `initAnnexe`
// les branche sur la page.
import {
  arborescence,
  bornesMois,
  dateDepuisNomFichier,
  dateHeureCourte,
  lignesDuMois,
  nomBulletin,
  saisonDe,
  type DossierSaison,
  type LigneDossier,
} from '../core/bulletin-dossiers';
import type { DonneesWord } from '../core/bulletin-docx';
import {
  contenuSigne,
  htmlFeuille,
  memeContenu,
  type EditionFeuille,
} from '../core/bulletin-feuille';
import { aLeDroit } from '../core/roles';
import {
  codeSaisi,
  DOUBLE_AUTH_ACTIVE,
  etapeAvantVisa,
  qrSur,
  type InscriptionDoubleAuth,
} from '../core/double-auth';
import type {
  BulletinManuel,
  LigneJournalBulletin,
  Machine,
  ResumeBulletin,
  Role,
  VisaBulletin,
} from '../core/types';
import type { DataProvider } from '../data/provider';
import { echapper } from './affichage-commun';

/** Taille maximale de l'image de signature (contrainte de la table `signatures`). */
export const TAILLE_MAX_SIGNATURE = 300_000;

const PREFIXE_PNG = 'data:image/png;base64,';

/** Une image de signature affichable : un PNG en `data:`, rien d'autre. */
export function imageSignatureSure(image: string | null): string | null {
  return image &&
    image.startsWith(PREFIXE_PNG) &&
    /^[A-Za-z0-9+/=]+$/.test(image.slice(PREFIXE_PNG.length))
    ? image
    : null;
}

// ---------------------------------------------------------------------------
// HTML pur
// ---------------------------------------------------------------------------

/** Cadenas, fermé ou ouvert (SVG en ligne : aucune image, aucune police d'icônes). */
function cadenas(ouvert: boolean): string {
  return `<svg class="bj-cadenas" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="${ouvert ? 'M8 11V8a4 4 0 0 1 7.5-2' : 'M8 11V8a4 4 0 0 1 8 0v3'}"/></svg>`;
}

/** Flèche de téléchargement (même principe : SVG en ligne). */
export function iconeTelecharger(): string {
  return '<svg class="bj-icone-telecharger" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>';
}

export interface VueDossiers {
  arbre: readonly DossierSaison[];
  /** Saisons dépliées. */
  ouvertes: ReadonlySet<string>;
  /** Mois affiché à droite (« AAAA-MM »). */
  mois: string;
  lignes: readonly LigneDossier[];
  /** Date du bulletin ouvert dessous. */
  date: string;
  /** Le compte peut verser des bulletins faits à la main (droit `bulletin`). */
  peutVerser?: boolean;
}

const CLASSE_ETAT: Record<LigneDossier['etat'], string> = {
  signe: 'bj-etat-signe',
  fige: 'bj-etat-fige',
  'a-signer': 'bj-etat-a-signer',
  'a-preparer': 'bj-etat-a-preparer',
  manuel: 'bj-etat-fige',
};

/** Le cadenas de la liste : le même code couleur que le verrou du haut. */
function cadenasEtat(etat: LigneDossier['etat']): string {
  return etat === 'a-preparer' ? '' : cadenas(etat === 'a-signer');
}

/** La carte des dossiers : arborescence à gauche, bulletins du mois à droite. */
export function htmlDossiers(v: VueDossiers): string {
  const saison = v.arbre.find((s) => s.mois.some((m) => m.cle === v.mois));
  const mois = saison?.mois.find((m) => m.cle === v.mois);
  const arbre = v.arbre
    .map((s) => {
      const ouverte = v.ouvertes.has(s.cle);
      return `<li>
        <button type="button" class="bj-dos-saison" data-saison="${echapper(s.cle)}" aria-expanded="${ouverte}">
          <span class="bj-dos-fleche" aria-hidden="true">${ouverte ? '▾' : '▸'}</span>
          <span class="bj-dos-icone" aria-hidden="true"></span>
          <span class="bj-dos-nom">${echapper(s.libelle)}</span>
          <span class="bj-dos-nombre">${s.nombre}</span>
        </button>
        ${
          ouverte
            ? `<ul>${s.mois
                .map(
                  (
                    m,
                  ) => `<li><button type="button" class="bj-dos-mois${m.cle === v.mois ? ' on' : ''}" data-mois="${echapper(m.cle)}"${m.cle === v.mois ? ' aria-current="true"' : ''}>
                    <span class="bj-dos-icone" aria-hidden="true"></span>
                    <span class="bj-dos-nom">${echapper(m.libelle)}</span>
                    <span class="bj-dos-nombre">${m.nombre}</span>
                  </button></li>`,
                )
                .join('')}</ul>`
            : ''
        }
      </li>`;
    })
    .join('');
  const lignes =
    v.lignes.length === 0
      ? '<tr><td colspan="5" class="bj-dos-vide">Aucun bulletin dans ce dossier.</td></tr>'
      : v.lignes
          .map(
            (
              l,
            ) => `<tr class="${l.date === v.date ? 'on' : ''}${l.repere ? ` bj-dos-${l.repere}` : ''}">
              <th scope="row">
                <button type="button" class="bj-dos-fichier" data-date="${echapper(l.date)}">${echapper(l.nom)}</button>
                <span class="sous">${echapper(l.jour)}</span>
                ${l.repere ? `<span class="bj-dos-repere">${l.repere === 'aujourdhui' ? 'aujourd’hui' : 'demain'}</span>` : ''}
              </th>
              <td><span class="bj-etat ${CLASSE_ETAT[l.etat]}">${cadenasEtat(l.etat)}${echapper(l.libelleEtat)}</span></td>
              <td>${echapper(l.signePar || '—')}</td>
              <td>${echapper(l.modifie || '—')}</td>
              <td>${
                l.etat === 'a-preparer'
                  ? ''
                  : `<button type="button" class="bj-dos-telecharger" data-telecharge="${echapper(l.date)}" aria-label="Télécharger le Word du ${echapper(l.nom)}" title="Télécharger le Word">${iconeTelecharger()}</button>`
              }</td>
            </tr>`,
          )
          .join('');
  return `<div class="carte bj-dossiers">
    <h2>Tous les bulletins <span class="sous">rangés par saison et par mois, comme sur le SharePoint</span></h2>
    <p class="bj-dos-fil">Bulletins${saison ? ` › ${echapper(saison.libelle)}` : ''}${mois ? ` › <strong>${echapper(mois.libelle)}</strong>` : ''}</p>
    <div class="bj-dos-corps">
      <ul class="bj-dos-arbre" aria-label="Dossiers">${arbre}</ul>
      <div class="bj-dos-liste">
        <table class="bj-table">
          <thead><tr><th scope="col">Nom</th><th scope="col">État</th><th scope="col">Signé par</th><th scope="col">Modifié le</th><th scope="col">Word</th></tr></thead>
          <tbody>${lignes}</tbody>
        </table>
        ${
          v.peutVerser
            ? `<p class="bj-dos-verser"><label>Verser des bulletins faits à la main (Word, plusieurs à la fois, date lue dans le nom : « 12 dec 26.docx ») <input type="file" id="bj-manuels-fichiers" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" multiple /></label></p>`
            : ''
        }
      </div>
    </div>
  </div>`;
}

/** Octets → base64, par morceaux (un bulletin pèse ~190 Ko). */
function base64Depuis(octets: Uint8Array): string {
  let binaire = '';
  for (let i = 0; i < octets.length; i += 0x8000) {
    binaire += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  }
  return btoa(binaire);
}

export interface VueVisa {
  visa: VisaBulletin | null;
  /** Le compte connecté porte `bulletin.signer`. */
  peutSigner: boolean;
  /** Raison qui empêche de signer maintenant (machines non publiées…) ; '' = rien. */
  blocage: string;
  /** La feuille d'aujourd'hui diffère de celle qui a été signée. */
  changeDepuisSignature: boolean;
  /** Image de signature enregistrée sur le compte connecté. */
  maSignature: string | null;
  /** Le panneau « ma signature » est ouvert. */
  padOuvert: boolean;
  /** Nom du planning de la VEILLE (FX, sinon JO, sinon OX) : qui est attendu au visa. */
  attendu: string;
  /** Bulletin signé en cours de modification : la signature va tomber. */
  enModification?: boolean;
  /** Journée commencée, bulletin signé : plus aucun geste sur le visa. */
  fige?: boolean;
  /** Journal des visas de la date ; null = illisible (base pas encore migrée). */
  journal?: LigneJournalBulletin[] | null;
  /** Le compte peut prévenir le responsable (droit `bulletin`) ; prévenir enregistre d'abord. */
  peutPrevenir?: boolean;
}

const LIBELLE_EVENEMENT: Record<LigneJournalBulletin['evenement'], string> = {
  signature: 'Signé',
  retrait: 'Signature retirée',
  invalidation: 'Modifié après signature : signature tombée',
  prevenu: 'Responsable prévenu',
};

/** Historique du visa : chaque geste, gardé à vie, avec l'empreinte de ce qui a été signé. */
export function htmlJournalVisa(
  journal: readonly LigneJournalBulletin[] | null | undefined,
): string {
  if (!journal || journal.length === 0) return '';
  const lignes = journal
    .map((l) => {
      const qui = l.nom || l.par || '';
      const detail =
        l.evenement === 'prevenu'
          ? l.destinataires.length > 0
            ? ` → ${l.destinataires.join(', ')}`
            : ''
          : '';
      const empreinte =
        l.evenement === 'signature' && l.empreinte_contenu
          ? ` <span class="bj-journal-empreinte" title="Empreinte SHA-256 de la feuille signée : ${echapper(l.empreinte_contenu)}">empreinte ${echapper(l.empreinte_contenu.slice(0, 12))}…</span>`
          : '';
      return `<li><span class="bj-journal-quand">${echapper(dateHeureLongue(l.le))}</span> · v${l.version} · ${echapper(LIBELLE_EVENEMENT[l.evenement])}${qui ? ` par ${echapper(qui)}` : ''}${echapper(detail)}${empreinte}</li>`;
    })
    .join('');
  return `<details class="bj-journal"><summary>Historique du visa (${journal.length})</summary><ul>${lignes}</ul>
    <p class="bj-visa-note">Chaque ligne est conservée à vie et ne peut être ni modifiée ni supprimée.</p></details>`;
}

/**
 * Panneau de DOUBLE AUTHENTIFICATION, avant le visa (préparé le 21/12/2026,
 * inactif tant que `DOUBLE_AUTH_ACTIVE` est faux). `inscription` = première
 * fois : le QR code à scanner ; sinon, seulement le code.
 */
export function htmlDoubleAuth(inscription: InscriptionDoubleAuth | null): string {
  const qr = inscription ? qrSur(inscription.qr) : null;
  const premiere = inscription
    ? `<p class="bj-visa-note">Première signature : ouvrez votre application d’authentification (Microsoft Authenticator, Google Authenticator…) et scannez ce code.</p>
      ${qr ? `<img class="bj-da-qr" src="${echapper(qr)}" alt="QR code à scanner" />` : ''}
      <p class="bj-visa-note">Sans appareil photo, saisissez cette clé dans l’application : <code>${echapper(inscription.secret)}</code></p>`
    : '<p class="bj-visa-note">Pour signer, saisissez le code à six chiffres affiché par votre application d’authentification.</p>';
  return `<div class="bj-pad bj-da">
    ${premiere}
    <div class="bj-visa-actions">
      <input type="text" id="bj-da-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123456" aria-label="Code à six chiffres" />
      <button type="button" class="principal" id="bj-da-valider">Valider et signer</button>
      <button type="button" id="bj-da-annuler">Annuler</button>
    </div>
  </div>`;
}

/** Bouton « Prévenir le responsable », et le dernier envoi s'il y en a un. */
function htmlPrevenir(v: VueVisa): string {
  if (!v.peutPrevenir || v.fige) return '';
  const dernier = [...(v.journal ?? [])].reverse().find((l) => l.evenement === 'prevenu');
  const note = dernier
    ? `<p class="bj-visa-note">Responsable prévenu le ${echapper(dateHeureLongue(dernier.le))}${dernier.nom || dernier.par ? ` par ${echapper(dernier.nom || dernier.par || '')}` : ''}.</p>`
    : '';
  return `${note}<div class="bj-visa-actions"><button type="button" id="bj-prevenir">${dernier ? 'Prévenir de nouveau' : 'Prévenir le responsable'}</button></div>`;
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
 * Le bulletin a été signé, puis modifié : la ligne « invalidation » du journal
 * si c'est le DERNIER geste de visa, null sinon (jamais signé, signature
 * retirée par le responsable, ou signé depuis).
 */
export function invalidationEnCours(
  journal: readonly LigneJournalBulletin[] | null | undefined,
): LigneJournalBulletin | null {
  const dernier = [...(journal ?? [])].reverse().find((l) => l.evenement !== 'prevenu');
  return dernier?.evenement === 'invalidation' ? dernier : null;
}

/** « Signé en version 1, puis modifié le … par …. » */
export function texteAResigner(l: LigneJournalBulletin): string {
  const qui = l.nom || l.par;
  return `Signé en version ${l.version}, puis modifié le ${dateHeureLongue(l.le)}${qui ? ` par ${qui}` : ''}.`;
}

/** Le bloc « Visa responsable d'exploitation », en bas de la feuille, suivi de son historique. */
export function htmlVisa(v: VueVisa): string {
  return corpsVisa(v) + htmlJournalVisa(v.journal);
}

function corpsVisa(v: VueVisa): string {
  const version = v.visa?.version ?? 1;
  const titre = '<div class="bj-visa-titre">VISA RESPONSABLE D’EXPLOITATION</div>';
  if (v.visa?.signe_le && v.enModification) {
    return `<div class="bj-visa">
      ${titre}
      <p class="bj-visa-note bj-visa-alerte">Bulletin en cours de modification : la signature de la version ${version} sera retirée à l’enregistrement, et la nouvelle version sera à signer.</p>
    </div>`;
  }
  if (v.visa?.signe_le) {
    const image = imageSignatureSure(v.visa.signature_image);
    const nom = v.visa.signe_nom || v.visa.signe_par || 'Responsable d’exploitation';
    return `<div class="bj-visa bj-visa-signe">
      ${titre}
      <div class="bj-visa-ligne">
        ${image ? `<img class="bj-visa-image" src="${image}" alt="Signature de ${echapper(nom)}" />` : ''}
        <div>
          <div class="bj-visa-nom">${echapper(nom)}</div>
          <div class="bj-visa-date">Signé en ligne le ${echapper(dateHeureLongue(v.visa.signe_le))} · version ${version}</div>
        </div>
      </div>
      ${
        v.changeDepuisSignature
          ? `<p class="bj-visa-note bj-visa-alerte">La journée a changé depuis la signature (machines, trains ou planning). La feuille montre ce qui a été signé.${v.peutSigner ? '' : ' Un responsable d’exploitation doit la signer de nouveau.'}</p>`
          : ''
      }
      ${v.fige ? '<p class="bj-visa-note">Journée commencée : bulletin et signature définitivement verrouillés.</p>' : ''}
      ${
        v.peutSigner && !v.fige
          ? `<div class="bj-visa-actions">
              ${v.changeDepuisSignature ? `<button type="button" class="principal" id="bj-signer"${v.blocage ? ' disabled' : ''}>Signer la nouvelle version</button>` : ''}
              <button type="button" id="bj-retirer-visa">Retirer la signature</button>
            </div><div id="bj-da-place"></div>${v.changeDepuisSignature && v.blocage ? `<p class="bj-visa-note bj-visa-alerte">${echapper(v.blocage)}</p>` : ''}`
          : ''
      }
    </div>`;
  }
  const attendu = v.attendu ? ` Attendu au visa : ${echapper(v.attendu)}.` : '';
  const tombee = invalidationEnCours(v.journal);
  const aResigner = tombee
    ? `<p class="bj-visa-note bj-visa-alerte">${echapper(texteAResigner(tombee))} Il est à signer de nouveau.</p>`
    : '';
  if (!v.peutSigner) {
    return `<div class="bj-visa">
      ${titre}
      ${aResigner}
      <p class="bj-visa-note">Pas encore signé (version ${version}).${attendu} Seul un responsable d’exploitation peut signer.</p>
      ${htmlPrevenir(v)}
    </div>`;
  }
  const mienne = imageSignatureSure(v.maSignature);
  return `<div class="bj-visa">
    ${titre}
    ${aResigner}
    <p class="bj-visa-note">Pas encore signé (version ${version}).${attendu}</p>
    <p class="bj-visa-note">Signer inscrit votre nom, la date et l’heure${mienne ? ', pose votre signature enregistrée' : ''}, et verrouille cette version. Toute modification ensuite retire la signature : il faudra signer de nouveau.</p>
    ${v.blocage ? `<p class="bj-visa-note bj-visa-alerte">${echapper(v.blocage)}</p>` : ''}
    <div class="bj-visa-actions">
      <button type="button" class="principal" id="bj-signer"${v.blocage ? ' disabled' : ''}>Signer le bulletin</button>
      <button type="button" id="bj-ma-signature" aria-expanded="${v.padOuvert}">${mienne ? 'Ma signature : la modifier' : 'Ma signature : la dessiner ou l’importer'}</button>
    </div>
    <div id="bj-pad-place"></div>
    <div id="bj-da-place"></div>
    ${htmlPrevenir(v)}
  </div>`;
}

export interface VueVerrou {
  signe: boolean;
  /** Journée commencée (dès minuit) : verrou DÉFINITIF, tenu par la base. */
  definitif: boolean;
  /** Le verrou a été levé volontairement pour cette date. */
  deverrouille: boolean;
  /** L'avertissement « déjà signé, à re-signer » est affiché. */
  confirmation: boolean;
  /** Le compte a le droit d'écrire le bulletin. */
  peutEcrire: boolean;
  /** Signé puis modifié : ce qui s'est passé, en une phrase. */
  aResigner?: string;
  /** Bulletin fait à la main, signé sur papier : seul le Word d'origine fait foi. */
  manuel?: boolean;
}

/**
 * Le VERROU, en haut de l'onglet à côté de la date, en TROIS COULEURS
 * (décision de l'exploitant du 18/12/2026) :
 *  - ORANGE, cadenas ouvert : à signer (ou déverrouillé pour modification) ;
 *  - VERT, cadenas fermé : signé, encore modifiable sur demande ;
 *  - ROUGE, cadenas fermé : signé et journée commencée, verrou définitif.
 */
export function htmlVerrou(v: VueVerrou): string {
  if (v.manuel) {
    return `<div class="bj-verrou bj-verrou-rouge"><span class="bj-verrou-etat">${cadenas(false)} Signé manuellement · verrouillé</span>
      <span class="bj-verrou-texte">Bulletin fait à la main avant l’onglet : le Word d’origine fait foi.</span></div>`;
  }
  if (!v.signe && v.aResigner) {
    return `<div class="bj-verrou bj-verrou-orange"><span class="bj-verrou-etat">${cadenas(true)} À signer de nouveau</span>
      <span class="bj-verrou-texte">${echapper(v.aResigner)}</span></div>`;
  }
  if (!v.signe) {
    return `<div class="bj-verrou bj-verrou-orange"><span class="bj-verrou-etat">${cadenas(true)} À signer</span></div>`;
  }
  if (v.definitif) {
    return `<div class="bj-verrou bj-verrou-rouge"><span class="bj-verrou-etat">${cadenas(false)} Signé · verrouillé définitivement</span>
      <span class="bj-verrou-texte">Journée commencée : ce bulletin ne se modifie plus.</span></div>`;
  }
  if (v.deverrouille) {
    return `<div class="bj-verrou bj-verrou-orange"><span class="bj-verrou-etat">${cadenas(true)} Déverrouillé</span>
      <span class="bj-verrou-texte">Dès votre première modification, la signature sera retirée et il faudra le faire signer de nouveau.</span></div>`;
  }
  if (v.confirmation && v.peutEcrire) {
    return `<div class="bj-verrou bj-verrou-orange bj-verrou-question"><span class="bj-verrou-etat">${cadenas(false)} Ce bulletin est déjà signé.</span>
      <span class="bj-verrou-texte">Si vous le modifiez, la signature sera retirée, une nouvelle version sera créée et il faudra la faire signer de nouveau par un responsable d’exploitation.</span>
      <button type="button" class="principal" id="bj-verrou-confirmer">Modifier quand même</button>
      <button type="button" id="bj-verrou-annuler">Annuler</button></div>`;
  }
  return `<div class="bj-verrou bj-verrou-vert"><span class="bj-verrou-etat">${cadenas(false)} Signé · encore modifiable</span>
    ${v.peutEcrire ? '<button type="button" id="bj-deverrouiller">Modifier le bulletin…</button>' : ''}</div>`;
}

// ---------------------------------------------------------------------------
// Branchement sur la page
// ---------------------------------------------------------------------------

export interface ContexteAnnexe {
  provider: DataProvider;
  zoneDossiers: HTMLElement;
  zoneFeuille: HTMLElement;
  roles: () => readonly Role[];
  aujourdhui: () => string;
  demain: () => string;
  toast: (texte: string) => void;
  erreurVersToast: (erreur: unknown) => void;
  /** Ouvre le bulletin d'une date (clic sur une ligne d'un dossier). */
  allerA: (date: string) => void;
  /** Enregistre la saisie en attente : on ne signe qu'un bulletin enregistré. */
  enregistrer: () => Promise<void>;
  /**
   * Avant de signer ou de prévenir, relit la date : la feuille affichée est-elle toujours la bonne ? false =
   * un autre poste l'a changée ; l'écran est remis à jour, le geste s'arrête.
   */
  verifieAJour?: () => Promise<boolean>;
  /** Logo de l'en-tête de la feuille. */
  logo?: string;
  /**
   * Le visa de la date affichée vient de changer (signé, signature retirée
   * ou tombée après une modification) : l'onglet verrouille ou déverrouille.
   */
  surVisa?: (signe: boolean) => void;
  /** Une carte vient d'être redessinée : l'onglet y remet ses replis. */
  apresRendu?: () => void;
  /** Télécharge le Word du bulletin d'une date (icône de la liste des dossiers). */
  telecharger?: (date: string) => void;
}

/**
 * Clé de stockage des sections repliées (confort du poste, rien de partagé).
 * « v2 » (20/12/2026) : les sections sont pliées par défaut sauf la feuille,
 * et l'on retient l'état CHOISI de chaque section, plié ou non. L'ancienne
 * liste « sections repliées » n'est pas relue : tout le monde repart du
 * nouveau défaut.
 */
export const CLE_REPLIS = 'tmb-bulletin-replis-v2';

/** Nom d'une section d'après son titre : « A — Équipages du jour », « La feuille »… */
export function cleSection(titre: string): string {
  return titre.replace(/\s+/g, ' ').trim().slice(0, 60);
}

/** La section est-elle la feuille (la seule ouverte par défaut) ? */
export function estSectionFeuille(cle: string): boolean {
  return cle.toLocaleLowerCase('fr').startsWith('la feuille');
}

/** Lit l'état choisi des sections (section → repliée) ; tout autre contenu vaut « aucun choix ». */
export function replisDepuisTexte(texte: string | null): Map<string, boolean> {
  if (!texte) return new Map();
  try {
    const v: unknown = JSON.parse(texte);
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return new Map();
    return new Map(
      Object.entries(v).filter((e): e is [string, boolean] => typeof e[1] === 'boolean'),
    );
  } catch {
    return new Map();
  }
}

export interface EntreesRendu {
  date: string;
  donnees: DonneesWord;
  /** Cases de la feuille modifiables ; absent = lecture seule. */
  edition?: EditionFeuille;
  machines: readonly Machine[];
  /** C et D calculées sur des machines NON PUBLIÉES : on ne signe pas ça. */
  enAttente: boolean;
  /** Bulletin signé d'une journée commencée : verrou définitif. */
  fige?: boolean;
  /**
   * Bulletin signé mais DÉVERROUILLÉ pour être modifié : la feuille montre ce
   * qu'on est en train d'écrire, plus ce qui a été signé.
   */
  enModification?: boolean;
}

export interface Annexe {
  /** Relit la liste des bulletins et le visa de `date`. */
  charge(date: string): Promise<void>;
  rend(e: EntreesRendu): void;
  /** La feuille seule, à chaque frappe : elle suit la saisie sans attendre l'enregistrement. */
  rendFeuille(e: EntreesRendu): void;
  /** La saisie vient d'être enregistrée : un visa a pu tomber. */
  apresEnregistrement(date: string): Promise<void>;
  /** Le bulletin de cette date est-il signé (d'après la dernière lecture) ? */
  estSigne(date: string): boolean;
  /** Signé puis modifié : la phrase à afficher ; '' sinon. */
  aResigner(date: string): string;
  /** Une signature, un envoi ou un tracé est en cours : ne pas redessiner. */
  occupe(): boolean;
  /** Le visa lu pour cette date, ou null. */
  visaDe(date: string): VisaBulletin | null;
  /** Bulletin fait à la main, signé manuellement (d'après la dernière lecture) ? */
  estManuel(date: string): boolean;
  /** Télécharge le Word d'origine d'un bulletin manuel. */
  telechargeManuel(date: string): Promise<void>;
}

/** Le Word d'origine d'un bulletin manuel : base64 → fichier téléchargé, sous son nom. */
function telechargeBase64(base64: string, nom: string): void {
  const binaire = atob(base64);
  const octets = new Uint8Array(binaire.length);
  for (let i = 0; i < binaire.length; i++) octets[i] = binaire.charCodeAt(i);
  const lien = document.createElement('a');
  lien.href = URL.createObjectURL(
    new Blob([octets], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    }),
  );
  lien.download = nom;
  document.body.appendChild(lien);
  lien.click();
  lien.remove();
  window.setTimeout(() => URL.revokeObjectURL(lien.href), 10_000);
}

/** La carte d'un bulletin manuel, à la place de la feuille calculée. */
export function htmlFeuilleManuelle(m: BulletinManuel): string {
  return `<div class="carte bj-feuille-carte">
    <h2>La feuille <span class="sous">bulletin fait à la main, signé manuellement</span></h2>
    <p class="note">Ce bulletin a été préparé et signé à la main, avant la mise en service de l’onglet. Seul le Word d’origine fait foi ; la supervision ne le recalcule pas.</p>
    <div class="bj-visa-actions"><button type="button" id="bj-manuel-telecharger">Télécharger le Word d’origine (${echapper(m.fichier)})</button></div>
  </div>`;
}

const TOUTES_DATES = { du: '2000-01-01', au: '2999-12-31' };

export function initAnnexe(ctx: ContexteAnnexe): Annexe {
  let resumes: ResumeBulletin[] = [];
  /** Bulletins faits à la main ; vide si la table manque (base pas encore migrée). */
  let manuels: BulletinManuel[] = [];
  let visa: VisaBulletin | null = null;
  let dateVisa = '';
  /** Journal des visas de `dateVisa` ; null = illisible (base pas encore migrée). */
  let journal: LigneJournalBulletin[] | null = null;
  let maSignature: string | null = null;
  let signatureLue = false;
  let moisAffiche = '';
  const ouvertes = new Set<string>();
  let padOuvert = false;
  /** Double authentification demandée avant le visa ; `inscription` = QR à montrer. */
  let doubleAuth: { inscription: InscriptionDoubleAuth | null } | null = null;
  let pad: HTMLElement | null = null;
  let dernier: EntreesRendu | null = null;
  let occupe = false;

  const peutSigner = (): boolean => aLeDroit(ctx.roles(), 'bulletin.signer');

  /**
   * Lecture en échec (base pas encore migrée, réseau…) : le bulletin lui-même
   * reste utilisable, seuls les dossiers et le visa disent qu'ils manquent.
   */
  let erreurLecture = '';

  async function charge(date: string): Promise<void> {
    try {
      await lit(date);
      erreurLecture = '';
    } catch (erreur) {
      visa = null;
      dateVisa = date;
      erreurLecture = erreur instanceof Error ? erreur.message : String(erreur);
    }
    // Le dossier affiché suit le bulletin ouvert.
    if (moisAffiche !== date.slice(0, 7)) {
      moisAffiche = date.slice(0, 7);
      ouvertes.add(saisonDe(date).cle);
      padOuvert = false;
    }
  }

  async function lit(date: string): Promise<void> {
    const [liste, v] = await Promise.all([
      ctx.provider.listResumesBulletins(TOUTES_DATES.du, TOUTES_DATES.au),
      ctx.provider.getVisaBulletin(date),
    ]);
    resumes = liste;
    // Un PLUS, comme le journal : illisible, il se tait sans emporter le reste.
    manuels = await ctx.provider.listBulletinsManuels().catch(() => []);
    visa = v;
    dateVisa = date;
    // Le journal est un PLUS : illisible (base pas encore migrée), il se tait
    // sans emporter le visa.
    journal = await ctx.provider.getJournalBulletin(date).catch(() => null);
    if (peutSigner() && !signatureLue) {
      maSignature = await ctx.provider.getMaSignature();
      signatureLue = true;
    }
  }

  function rendDossiers(date: string): void {
    const datesManuelles = new Set(manuels.map((m) => m.date));
    const arbre = arborescence(
      [...new Set([...resumes.map((r) => r.date), ...datesManuelles])],
      [date, ctx.aujourdhui(), `${moisAffiche}-01`],
    );
    const { du, au } = bornesMois(moisAffiche);
    ctx.zoneDossiers.innerHTML = htmlDossiers({
      arbre,
      ouvertes,
      mois: moisAffiche,
      lignes: lignesDuMois(
        moisAffiche,
        resumes.filter((r) => r.date >= du && r.date <= au),
        ctx.aujourdhui(),
        ctx.demain(),
        datesManuelles,
      ),
      date,
      peutVerser: aLeDroit(ctx.roles(), 'bulletin'),
    });
    ctx.zoneDossiers
      .querySelector<HTMLInputElement>('#bj-manuels-fichiers')
      ?.addEventListener('change', (ev) => {
        const champ = ev.target as HTMLInputElement;
        void verse([...(champ.files ?? [])], date);
        champ.value = '';
      });
    ctx.apresRendu?.();
    ctx.zoneDossiers.querySelectorAll<HTMLElement>('[data-saison]').forEach((b) =>
      b.addEventListener('click', () => {
        const cle = b.dataset.saison ?? '';
        if (ouvertes.has(cle)) ouvertes.delete(cle);
        else ouvertes.add(cle);
        rendDossiers(date);
      }),
    );
    ctx.zoneDossiers.querySelectorAll<HTMLElement>('[data-mois]').forEach((b) =>
      b.addEventListener('click', () => {
        moisAffiche = b.dataset.mois ?? moisAffiche;
        rendDossiers(date);
      }),
    );
    ctx.zoneDossiers.querySelectorAll<HTMLElement>('[data-telecharge]').forEach((b) =>
      b.addEventListener('click', () => {
        const d = b.dataset.telecharge ?? '';
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
        if (datesManuelles.has(d)) void telechargeManuel(d);
        else ctx.telecharger?.(d);
      }),
    );
    ctx.zoneDossiers.querySelectorAll<HTMLElement>('[data-date]').forEach((b) =>
      b.addEventListener('click', () => {
        const d = b.dataset.date ?? '';
        if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d !== date) ctx.allerA(d);
      }),
    );
  }

  function rend(e: EntreesRendu): void {
    dernier = e;
    if (moisAffiche === '') moisAffiche = e.date.slice(0, 7);
    if (erreurLecture !== '') {
      ctx.zoneDossiers.innerHTML = `<div class="carte"><p class="note bj-alerte">Dossiers et signature indisponibles : ${echapper(erreurLecture)}</p></div>`;
      ctx.zoneFeuille.innerHTML = `<div class="carte bj-feuille-carte">
        <h2>La feuille <span class="sous">ce qui s’imprime, à la mise en page du bulletin papier</span></h2>
        <div class="bj-feuille-cadre">${htmlFeuille(e.donnees, { version: 1, logo: ctx.logo, machines: e.machines })}</div>
      </div>`;
      return;
    }
    rendDossiers(e.date);
    rendFeuille(e);
  }

  function rendFeuille(e: EntreesRendu): void {
    dernier = e;
    if (erreurLecture !== '') return;
    const manuel = manuels.find((m) => m.date === e.date);
    if (manuel) {
      ctx.zoneFeuille.innerHTML = htmlFeuilleManuelle(manuel);
      ctx.apresRendu?.();
      ctx.zoneFeuille
        .querySelector('#bj-manuel-telecharger')
        ?.addEventListener('click', () => void telechargeManuel(e.date));
      return;
    }
    // Le visa lu vaut pour UNE date : pendant un changement de date, on
    // n'affiche pas la signature d'un autre jour.
    const v = dateVisa === e.date ? visa : null;
    const signe = v?.signe_le && !e.enModification ? contenuSigne(v.signe_contenu) : null;
    const change = signe !== null && !memeContenu(signe, e.donnees);
    ctx.zoneFeuille.innerHTML = `<div class="carte bj-feuille-carte">
      <h2>La feuille <span class="sous">${signe ? 'telle qu’elle a été signée' : 'ce qui s’imprime, à la mise en page du bulletin papier'}</span></h2>
      ${change && !e.fige ? '<p class="bj-visa-note bj-visa-alerte">La journée a changé depuis la signature. Cette feuille est l’ancienne version : elle est à signer de nouveau (en bas de la feuille).</p>' : ''}
      <div class="bj-feuille-cadre">${htmlFeuille(signe ?? e.donnees, {
        version: v?.version ?? 1,
        logo: ctx.logo,
        machines: e.machines,
        // On n'écrit jamais sur une feuille SIGNÉE : elle montre ce qui l'a été.
        edition: signe ? undefined : e.edition,
        visaHtml: htmlVisa({
          visa: v,
          peutSigner: peutSigner(),
          blocage: e.enAttente
            ? 'Le choix des machines n’est pas publié : publiez-le avant de signer, la feuille signée doit dire ce que les écrans montrent.'
            : '',
          changeDepuisSignature: change,
          enModification: e.enModification === true && v?.signe_le != null,
          fige: e.fige === true,
          journal: dateVisa === e.date ? journal : null,
          peutPrevenir:
            aLeDroit(ctx.roles(), 'bulletin') &&
            // Pas besoin d'un bulletin déjà enregistré : prévenir enregistre
            // d'abord la feuille affichée, comme signer.
            journal !== null &&
            !e.enModification,
          maSignature,
          padOuvert,
          attendu: e.donnees.visa,
        }),
      })}</div>
    </div>`;
    const z = ctx.zoneFeuille;
    ctx.apresRendu?.();
    z.querySelector('#bj-signer')?.addEventListener('click', () => void signe_(e));
    z.querySelector('#bj-retirer-visa')?.addEventListener('click', () => void retire(e));
    z.querySelector('#bj-prevenir')?.addEventListener('click', () => void previent(e));
    z.querySelector('#bj-ma-signature')?.addEventListener('click', () => {
      padOuvert = !padOuvert;
      rendFeuille(e);
    });
    const placeDa = z.querySelector<HTMLElement>('#bj-da-place');
    if (placeDa && doubleAuth) {
      placeDa.innerHTML = htmlDoubleAuth(doubleAuth.inscription);
      const champ = placeDa.querySelector<HTMLInputElement>('#bj-da-code');
      champ?.focus();
      const valide = (): void => void valideCode(e, champ?.value ?? '');
      placeDa.querySelector('#bj-da-valider')?.addEventListener('click', valide);
      champ?.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') valide();
      });
      placeDa.querySelector('#bj-da-annuler')?.addEventListener('click', () => {
        doubleAuth = null;
        rendFeuille(e);
      });
    }
    const place = z.querySelector<HTMLElement>('#bj-pad-place');
    if (place && padOuvert) {
      // Le MÊME panneau d'un rendu à l'autre : un tracé en cours n'est pas
      // effacé parce que le reste de l'onglet s'est redessiné.
      pad ??= creePad();
      place.appendChild(pad);
    }
  }

  /**
   * Double authentification avant le visa. true = on peut signer ; false = le
   * panneau du code est ouvert, la signature attend sa validation.
   */
  async function doubleAuthPrete(e: EntreesRendu): Promise<boolean> {
    if (!DOUBLE_AUTH_ACTIVE) return true;
    const etat = await ctx.provider.getDoubleAuth();
    const etape = etapeAvantVisa(true, etat);
    if (etape === 'signer') return true;
    doubleAuth = {
      inscription: etape === 'inscription' ? await ctx.provider.inscrireDoubleAuth() : null,
    };
    rendFeuille(e);
    return false;
  }

  async function valideCode(e: EntreesRendu, texte: string): Promise<void> {
    const code = codeSaisi(texte);
    if (!code) {
      ctx.toast('Saisissez les six chiffres affichés par l’application.');
      return;
    }
    if (occupe || !doubleAuth) return;
    occupe = true;
    try {
      const facteur =
        doubleAuth.inscription?.facteur ?? (await ctx.provider.getDoubleAuth()).facteur;
      if (!facteur) throw new Error('Aucune application enregistrée : recommencez.');
      await ctx.provider.verifierDoubleAuth(facteur, code);
      doubleAuth = null;
    } catch (erreur) {
      ctx.erreurVersToast(erreur);
      return;
    } finally {
      occupe = false;
    }
    await signe_(e);
  }

  async function signe_(e: EntreesRendu): Promise<void> {
    if (occupe) return;
    occupe = true;
    try {
      if (!(await doubleAuthPrete(e))) return;
      // On signe ce qu'on VOIT : un autre poste a pu changer la journée ou le
      // bulletin depuis l'affichage (constaté le 28/12/2026).
      if (ctx.verifieAJour && !(await ctx.verifieAJour())) return;
      await ctx.enregistrer();
      await ctx.provider.signerBulletin(e.date, e.donnees);
      await charge(e.date);
      if (erreurLecture === '') {
        ctx.toast(messageSigne());
      }
      if (dernier) rend(dernier);
      ctx.surVisa?.(estSigne(e.date));
      // Sans attendre : la signature est acquise, le courriel vient après.
      void avertit(e.date);
    } catch (erreur) {
      ctx.erreurVersToast(erreur);
    } finally {
      occupe = false;
    }
  }

  const messageSigne = (): string =>
    `Bulletin signé (version ${visa?.version ?? 1}). Pensez à télécharger le Word pour le ranger au SharePoint.`;

  /** Courriel de retour à qui avait prévenu. Un échec se dit, sans rien bloquer. */
  async function avertit(date: string): Promise<void> {
    if (!journal?.some((l) => l.evenement === 'prevenu')) return;
    const signe = messageSigne();
    try {
      const noms = await ctx.provider.avertirSignature(date);
      if (noms.length > 0) ctx.toast(`${signe} Courriel envoyé à ${noms.join(', ')}.`);
    } catch {
      ctx.toast(`${signe} Le courriel à la personne qui a prévenu n’est pas parti.`);
    }
  }

  async function previent(e: EntreesRendu): Promise<void> {
    if (occupe) return;
    occupe = true;
    try {
      // On prévient pour la feuille qu'on voit : relue, puis enregistrée.
      if (ctx.verifieAJour && !(await ctx.verifieAJour())) return;
      await ctx.enregistrer();
      const r = await ctx.provider.prevenirResponsable(e.date);
      await charge(e.date);
      const qui = r.destinataires.join(', ');
      ctx.toast(
        r.tous
          ? `Courriel envoyé à tous les responsables (${qui}) : personne au planning n’a de compte à son nom.`
          : `Courriel envoyé à ${qui}.`,
      );
      if (dernier) rend(dernier);
    } catch (erreur) {
      ctx.erreurVersToast(erreur);
    } finally {
      occupe = false;
    }
  }

  async function retire(e: EntreesRendu): Promise<void> {
    if (occupe) return;
    occupe = true;
    try {
      await ctx.provider.retirerSignatureBulletin(e.date);
      await charge(e.date);
      ctx.toast('Signature retirée.');
      if (dernier) rend(dernier);
      ctx.surVisa?.(estSigne(e.date));
    } catch (erreur) {
      ctx.erreurVersToast(erreur);
    } finally {
      occupe = false;
    }
  }

  /** Panneau « ma signature » : dessiner à la souris ou au doigt, ou importer une image. */
  function creePad(): HTMLElement {
    const el = document.createElement('div');
    el.className = 'bj-pad';
    el.innerHTML = `<p class="bj-visa-note">Dessinez votre signature dans le cadre, ou importez une image. Elle est enregistrée une fois, liée à votre compte, et vous seul la voyez ici.</p>
      <canvas class="bj-pad-toile" width="560" height="180" aria-label="Zone de signature"></canvas>
      <div class="bj-visa-actions">
        <button type="button" data-pad="effacer">Effacer</button>
        <label class="bj-pad-import">Importer une image<input type="file" accept="image/png,image/jpeg" data-pad="fichier" /></label>
        <button type="button" class="principal" data-pad="enregistrer">Enregistrer ma signature</button>
        <button type="button" data-pad="supprimer">Supprimer ma signature</button>
      </div>`;
    const toile = el.querySelector('canvas') as HTMLCanvasElement;
    const c = toile.getContext('2d');
    let trace = false;
    let rempli = false;
    const point = (ev: PointerEvent): [number, number] => {
      const r = toile.getBoundingClientRect();
      return [
        ((ev.clientX - r.left) * toile.width) / r.width,
        ((ev.clientY - r.top) * toile.height) / r.height,
      ];
    };
    const efface = (): void => {
      c?.clearRect(0, 0, toile.width, toile.height);
      rempli = false;
    };
    if (c) {
      c.lineWidth = 2.6;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.strokeStyle = '#1a2f6b';
    }
    toile.addEventListener('pointerdown', (ev) => {
      if (!c) return;
      ev.preventDefault();
      toile.setPointerCapture(ev.pointerId);
      trace = true;
      rempli = true;
      const [x, y] = point(ev);
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + 0.1, y + 0.1);
      c.stroke();
    });
    toile.addEventListener('pointermove', (ev) => {
      if (!c || !trace) return;
      const [x, y] = point(ev);
      c.lineTo(x, y);
      c.stroke();
    });
    const leve = (): void => {
      trace = false;
    };
    toile.addEventListener('pointerup', leve);
    toile.addEventListener('pointercancel', leve);
    el.querySelector('[data-pad="effacer"]')?.addEventListener('click', efface);
    el.querySelector<HTMLInputElement>('[data-pad="fichier"]')?.addEventListener('change', (ev) => {
      const champ = ev.target as HTMLInputElement;
      const f = champ.files?.[0];
      champ.value = '';
      if (!f || !c) return;
      const lecteur = new FileReader();
      lecteur.onload = () => {
        const img = new Image();
        img.onload = () => {
          // Redessinée dans la toile : l'image enregistrée est TOUJOURS un PNG
          // que ce code a produit, jamais le fichier d'origine.
          efface();
          const k = Math.min(toile.width / img.width, toile.height / img.height);
          const l = img.width * k;
          const h = img.height * k;
          c.drawImage(img, (toile.width - l) / 2, (toile.height - h) / 2, l, h);
          rempli = true;
        };
        img.onerror = () => ctx.toast('Image illisible : choisissez un fichier PNG ou JPEG.');
        img.src = String(lecteur.result);
      };
      lecteur.readAsDataURL(f);
    });
    const enregistre = async (image: string | null): Promise<void> => {
      try {
        await ctx.provider.saveMaSignature(image);
        maSignature = image;
        padOuvert = false;
        ctx.toast(image ? 'Signature enregistrée.' : 'Signature supprimée.');
        if (dernier) rend(dernier);
      } catch (erreur) {
        ctx.erreurVersToast(erreur);
      }
    };
    el.querySelector('[data-pad="enregistrer"]')?.addEventListener('click', () => {
      if (!rempli) {
        ctx.toast('Dessinez ou importez d’abord votre signature.');
        return;
      }
      const image = toile.toDataURL('image/png');
      if (image.length > TAILLE_MAX_SIGNATURE) {
        ctx.toast('Signature trop lourde : effacez et recommencez avec un tracé plus simple.');
        return;
      }
      void enregistre(image);
    });
    el.querySelector('[data-pad="supprimer"]')?.addEventListener(
      'click',
      () => void enregistre(null),
    );
    return el;
  }

  async function apresEnregistrement(date: string): Promise<void> {
    // Un bulletin signé qu'on modifie perd sa signature et change de version
    // (déclencheur `bulletin_visa`) : on relit, sinon la feuille mentirait.
    const etaitSigne = dateVisa === date && visa?.signe_le != null;
    const inconnu = !resumes.some((r) => r.date === date);
    if (!etaitSigne && !inconnu) return;
    await charge(date);
    if (dernier && dernier.date === date) rend(dernier);
    if (etaitSigne && !estSigne(date)) {
      ctx.toast('Bulletin modifié : la signature est retirée, il est à signer de nouveau.');
    }
    ctx.surVisa?.(estSigne(date));
  }

  const estManuel = (date: string): boolean => manuels.some((m) => m.date === date);

  /** Manuel = signé (sur papier) : l'onglet le verrouille comme un bulletin signé. */
  const estSigne = (date: string): boolean =>
    estManuel(date) || (dateVisa === date && visa?.signe_le != null);

  /**
   * Verse des Word faits à la main : la date vient du NOM du fichier ; un nom
   * illisible ou une date déjà versée est écarté et dit, jamais deviné.
   */
  async function verse(fichiers: File[], date: string): Promise<void> {
    if (occupe || fichiers.length === 0) return;
    occupe = true;
    const verses: string[] = [];
    const ecartes: string[] = [];
    try {
      for (const f of fichiers) {
        const d = dateDepuisNomFichier(f.name);
        if (!d) {
          ecartes.push(`${f.name} (date illisible dans le nom)`);
          continue;
        }
        if (manuels.some((m) => m.date === d)) {
          ecartes.push(`${f.name} (déjà versé)`);
          continue;
        }
        if (resumes.some((r) => r.date === d && r.signe_le)) {
          ecartes.push(`${f.name} (bulletin déjà signé en ligne)`);
          continue;
        }
        try {
          const contenu = base64Depuis(new Uint8Array(await f.arrayBuffer()));
          await ctx.provider.verserBulletinManuel({ date: d, fichier: f.name }, contenu);
          verses.push(nomBulletin(d));
        } catch (erreur) {
          ecartes.push(`${f.name} (${erreur instanceof Error ? erreur.message : String(erreur)})`);
        }
      }
    } finally {
      occupe = false;
    }
    ctx.toast(
      [
        verses.length > 0 ? `Versés, signés manuellement : ${verses.join(', ')}.` : '',
        ecartes.length > 0 ? `Écartés : ${ecartes.join(' ; ')}.` : '',
      ]
        .filter((t) => t !== '')
        .join(' '),
    );
    if (verses.length > 0) {
      await charge(date);
      if (dernier) rend(dernier);
      ctx.surVisa?.(estSigne(date));
    }
  }

  async function telechargeManuel(date: string): Promise<void> {
    try {
      const m = manuels.find((x) => x.date === date);
      const contenu = m ? await ctx.provider.getContenuBulletinManuel(date) : null;
      if (!m || !contenu) throw new Error('Word d’origine introuvable pour cette date.');
      telechargeBase64(contenu, m.fichier);
    } catch (erreur) {
      ctx.erreurVersToast(erreur);
    }
  }

  const visaDe = (date: string): VisaBulletin | null => (dateVisa === date ? visa : null);

  return {
    charge,
    rend,
    rendFeuille,
    apresEnregistrement,
    estSigne,
    occupe: () => occupe || padOuvert || doubleAuth !== null,
    aResigner: (date) => {
      const l = dateVisa === date && !estSigne(date) ? invalidationEnCours(journal) : null;
      return l ? texteAResigner(l) : '';
    },
    visaDe,
    estManuel,
    telechargeManuel,
  };
}
