/**
 * DOUBLE AUTHENTIFICATION des responsables d'exploitation (préparée le
 * 21/12/2026, PAS ENCORE EN SERVICE : décision de l'exploitant).
 *
 * Le visa du bulletin est l'acte qui engage : c'est lui, et lui seul, qui
 * demandera un code à six chiffres d'une application d'authentification
 * (Microsoft Authenticator, Google Authenticator…), en plus du mot de passe.
 * La connexion elle-même ne change pas : le code n'est demandé qu'au moment de
 * signer, une fois par session.
 *
 * POUR LA METTRE EN SERVICE :
 *  1. Supabase → Authentication → Multi-Factor : TOTP activé (« Enabled »).
 *  2. Passer `DOUBLE_AUTH_ACTIVE` à true ci-dessous (une PR, mise en ligne).
 *  3. Chaque responsable signe une fois : il enregistre alors son application
 *     (QR code), puis donne son code.
 *  4. SEULEMENT ENSUITE, exécuter
 *     supabase/migrations/2026-12-double-auth-responsables.sql : la base
 *     refusera alors tout visa sans double authentification, même si le
 *     navigateur était contourné.
 *
 * Module PUR : ni DOM ni réseau.
 */

/** Interrupteur unique. false = rien ne change pour personne. */
export const DOUBLE_AUTH_ACTIVE = false;

/** Niveau de la session : aal1 = mot de passe ; aal2 = mot de passe + code. */
export type NiveauAuth = 'aal1' | 'aal2';

export interface EtatDoubleAuth {
  niveau: NiveauAuth;
  /** Application déjà enregistrée et vérifiée sur ce compte ; null = aucune. */
  facteur: string | null;
}

/** Ce qu'une inscription renvoie : de quoi afficher le QR code. */
export interface InscriptionDoubleAuth {
  facteur: string;
  /** Image du QR code (SVG en `data:`), à scanner avec l'application. */
  qr: string;
  /** Clé à saisir à la main si le QR code ne peut pas être scanné. */
  secret: string;
}

/** Ce que le visa doit faire avant de signer. */
export type EtapeDoubleAuth = 'signer' | 'code' | 'inscription';

export function etapeAvantVisa(actif: boolean, etat: EtatDoubleAuth): EtapeDoubleAuth {
  if (!actif || etat.niveau === 'aal2') return 'signer';
  return etat.facteur ? 'code' : 'inscription';
}

/** Un code saisi : six chiffres, espaces tolérés (« 123 456 »). null = invalide. */
export function codeSaisi(texte: string): string | null {
  const c = texte.replace(/\s+/g, '');
  return /^\d{6}$/.test(c) ? c : null;
}

/** QR code sûr à mettre dans un `src` : une image SVG ou PNG en `data:`, rien d'autre. */
export function qrSur(qr: string): string | null {
  return /^data:image\/(svg\+xml|png)[;,]/.test(qr) ? qr : null;
}
