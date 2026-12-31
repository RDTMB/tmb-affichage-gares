// Écarts réels avec l'état de référence, PUR et testable sans DOM.
//
// Pourquoi : le compteur de la barre de publication comptait les CLICS
// (`modifs += 1` à chaque action). Ramener une température de 12 à 8
// annonçait donc « 2 modifications » alors que plus rien ne différait de
// l'état publié. On compare désormais un INSTANTANÉ de l'état publiable à
// une référence prise au chargement de la page et après chaque publication.
//
// Une valeur posée puis retirée ne laisse ici aucune trace — c'est voulu —
// mais les écrans l'ont bel et bien affichée : la trace permanente de chaque
// écriture vit dans le journal d'exploitation (table `journal_exploitation`,
// alimentée par déclencheurs Postgres), pas dans ce compteur.
import type {
  Circulation,
  EcranInfo,
  Jour,
  JourSansExploitation,
  Machine,
  Media,
  Message,
  ModeleMessage,
  Motif,
  Ciel,
  Params,
} from '../core/types';
import { horsGrille } from '../core/types';

/** État publiable aplati : une clé stable par CHAMP, valeur normalisée. */
export type Instantane = Record<string, string>;

export interface Ecart {
  /** Clé technique, stable entre deux instantanés. */
  cle: string;
  /** Formulation lisible pour le résumé de publication (« TRAIN 5 statut »). */
  libelle: string;
  avant: string;
  apres: string;
}

/**
 * Normalisation : aucune différence purement cosmétique ne doit compter.
 * Les nombres sont comparés en VALEUR (8, « 8 », « 8.0 » identiques), les
 * textes après trim, les booléens en oui/non, l'absence en chaîne vide.
 */
export function normalise(valeur: unknown): string {
  if (valeur === null || valeur === undefined) return '';
  if (typeof valeur === 'boolean') return valeur ? 'oui' : 'non';
  if (typeof valeur === 'number') return Number.isFinite(valeur) ? String(valeur) : '';
  const texte = String(valeur).trim();
  if (texte === '') return '';
  // « 8 », « 8.0 » et 8 doivent se valoir ; « 21:00 » ou « 2026-08-29 » non.
  const nombre = Number(texte);
  return Number.isFinite(nombre) && /^[+-]?\d+(\.\d+)?$/.test(texte) ? String(nombre) : texte;
}

/**
 * Une journée à comparer. Il y en a plusieurs : celle qui est affichée, et
 * toutes celles qui portent des modifications en attente — « Publier »
 * publie TOUTES les dates du brouillon, le compteur doit donc les voir
 * toutes, sans quoi une modification posée sur une date puis quittée
 * griserait le bouton et deviendrait impubliable.
 */
export interface JourPubliable {
  date: string;
  jour: Jour | null;
}

/** Tout ce qui compose l'état publiable, tel que la supervision le connaît. */
export interface EntreesPubliables {
  /** Journée affichée + toutes celles qui ont des modifications en attente. */
  jours: JourPubliable[];
  messages: Message[];
  medias: Media[];
  params: Params | null;
  ecrans: EcranInfo[];
  machines: Machine[];
  motifs: Motif[];
  ciels: Ciel[];
  modeles: ModeleMessage[];
}

/** Champs d'une circulation qui font une différence pour les voyageurs. */
const CHAMPS_CIRCULATION = [
  'statut',
  'retard_min',
  'motif',
  'rame',
  'terminus',
  'facultatif_actif',
  'sans_voyageurs',
] as const satisfies readonly (keyof Circulation)[];

const CHAMPS_MESSAGE = [
  'texte_fr',
  'texte_en',
  'cible_type',
  'train_numero',
  'priorite',
  'actif',
  'expire_at',
] as const satisfies readonly (keyof Message)[];

/**
 * Partie DATÉE de l'instantané (circulations et bascule Terminus). Elle est
 * recalculée à chaque comparaison plutôt que figée dans la référence : les
 * clés portent la date, une référence figée sur la date précédente ferait
 * compter toute une journée comme supprimée et toute la nouvelle comme
 * ajoutée (252 « modifications » observées le 29/08/2026).
 */
export function instantaneJours(jours: JourPubliable[]): Instantane {
  const instantane: Instantane = {};
  for (const { date, jour } of jours) {
    for (const c of jour?.circulations ?? []) {
      if (horsGrille(c)) {
        // UNE seule clé pour un train supplémentaire : sa création ou sa
        // suppression compte pour UNE modification par train, pas une par
        // champ (huit champs feraient annoncer « 16 modifications » pour la
        // création d'une simple rotation). Les passages sont sérialisés de
        // façon STABLE — gare, arrivée, départ dans cet ordre — pour qu'un
        // réordonnancement de clés JSON ne compte pas.
        const passages = (c.passages ?? [])
          .map((p) => `${p.gare}@${p.a ?? ''}>${p.d ?? ''}`)
          .join(';');
        instantane[`circulation|${date}|${c.numero}|sup`] =
          `${c.sens} ${c.rame} ${c.terminus} ${c.statut} +${c.retard_min} ${c.motif ?? ''} ${
            c.sans_voyageurs ? 'à vide' : ''
          } ${passages}`
            .replace(/\s+/g, ' ')
            .trim();
        // Le DÉPART RÉEL a sa propre clé : il s'écrit hors brouillon (voir
        // `confirmeDepartSup()`), et sans elle la correction n'apparaîtrait
        // dans aucun journal d'écarts.
        instantane[`circulation|${date}|${c.numero}|depart_reel`] = normalise(c.depart_reel);
        continue;
      }
      for (const champ of CHAMPS_CIRCULATION) {
        instantane[`circulation|${date}|${c.numero}|${champ}`] = normalise(c[champ]);
      }
    }
    const flag = jour?.terminus_bellevue;
    // Bellevue garde sa forme d'avant (« 9 ») ; une autre gare s'ajoute
    // (« 9 col-de-voza ») : changer la seule GARE est une modification.
    instantane[`jour|${date}|terminus_bellevue`] = normalise(
      flag === false || !flag
        ? ''
        : flag.gare === 'col-de-voza'
          ? `${flag.a_partir_du_train} col-de-voza`
          : flag.a_partir_du_train,
    );
    // SECTION EXPLOITÉE : restreindre la ligne retire des trains de tous les
    // écrans, c'est une modification au moins aussi lourde qu'un retard —
    // elle doit compter dans la barre de publication.
    instantane[`jour|${date}|gare_debut`] = normalise(jour?.gare_debut);
    instantane[`jour|${date}|gare_fin`] = normalise(jour?.gare_fin);
    instantane[`jour|${date}|message_troncon_fr`] = normalise(jour?.message_troncon_fr);
    instantane[`jour|${date}|message_troncon_en`] = normalise(jour?.message_troncon_en);
    // MACHINES DU JOUR : la liste ORDONNÉE compte pour UNE modification ; les
    // rames qu'elle recalcule comptent chacune la leur (clés `rame`).
    instantane[`jour|${date}|machines`] = normalise((jour?.machines ?? []).join(', '));
  }
  return instantane;
}

export function instantanePubliable(e: EntreesPubliables): Instantane {
  const instantane: Instantane = { ...instantaneJours(e.jours) };
  const pose = (cle: string, valeur: unknown): void => {
    instantane[cle] = normalise(valeur);
  };

  // --- Messages voyageurs ---
  for (const m of e.messages) {
    for (const champ of CHAMPS_MESSAGE) pose(`message|${m.id}|${champ}`, m[champ]);
    pose(`message|${m.id}|gares`, [...(m.gares ?? [])].sort().join(','));
  }

  // --- Médias ---
  for (const m of e.medias) {
    pose(`media|${m.id}|actif`, m.actif);
    pose(`media|${m.id}|duree_s`, m.duree_s);
    pose(`media|${m.id}|ordre`, m.ordre);
    pose(`media|${m.id}|gares`, [...(m.gares ?? [])].sort().join(','));
    pose(`media|${m.id}|expire_at`, m.expire_at);
  }

  // --- Paramètres d'affichage ---
  if (e.params) {
    pose('params|meteo|t', e.params.meteo_sommet.t);
    pose('params|meteo|ciel_fr', e.params.meteo_sommet.ciel_fr);
    pose('params|meteo|ciel_en', e.params.meteo_sommet.ciel_en);
    pose('params|meteo|lieu', e.params.meteo_sommet.lieu ?? 'nid-daigle');
    // heure_releve est VOLONTAIREMENT absente : c'est une métadonnée qui
    // accompagne la température, pas une décision d'exploitation. La compter
    // ferait annoncer « 2 modifications » pour un simple changement de
    // température, et « 1 » après un retour à la valeur d'origine.
    // Une clé pour TOUTES les journées sans train : allonger une fermeture d'un
    // jour est UNE modification.
    pose(
      'params|jours_sans_exploitation',
      e.params.jours_sans_exploitation.map(phraseSansTrain).join(', '),
    );
    pose('params|vitesse_ticker_px_s', e.params.vitesse_ticker_px_s);
    pose('params|duree_horaires_s', e.params.duree_horaires_s);
    pose('params|mode_medias', e.params.mode_medias);
    pose('params|veille|debut', e.params.veille_nuit.debut);
    pose('params|veille|fin', e.params.veille_nuit.fin);
  }

  // --- Veille propre à chaque écran ---
  for (const ecran of e.ecrans) {
    pose(`ecran|${ecran.id}|veille_debut`, ecran.veille_debut?.slice(0, 5));
    pose(`ecran|${ecran.id}|veille_fin`, ecran.veille_fin?.slice(0, 5));
  }

  // --- Machines, motifs, bibliothèque de modèles ---
  for (const m of e.machines) {
    pose(`machine|${m.nom}|couleur`, m.couleur);
    pose(`machine|${m.nom}|cercle`, m.cercle);
    pose(`machine|${m.nom}|en_service`, m.en_service);
  }
  for (const m of e.motifs) pose(`motif|${m.fr}|en`, m.en);
  for (const c of e.ciels) {
    pose(`ciel|${c.fr}|en`, c.en);
    pose(`ciel|${c.fr}|ordre`, c.ordre);
  }
  for (const m of e.modeles) {
    pose(`modele|${m.id}|titre`, m.titre);
    pose(`modele|${m.id}|texte_fr`, m.texte_fr);
    pose(`modele|${m.id}|texte_en`, m.texte_en);
    pose(`modele|${m.id}|actif`, m.actif);
    pose(`modele|${m.id}|ordre`, m.ordre);
  }

  return instantane;
}

/** Formulation lisible d'une clé, pour le résumé consigné à la publication. */
export function libelleDeCle(cle: string): string {
  const [type = '', a = '', b = '', c = ''] = cle.split('|');
  switch (type) {
    case 'circulation':
      return c === 'sup'
        ? `train supplémentaire ${b}`
        : c === 'depart_reel'
          ? `TRAIN ${b} départ réel`
          : `TRAIN ${b} ${c}`;
    case 'jour':
      switch (b) {
        case 'gare_debut':
          return 'ligne exploitée (début)';
        case 'gare_fin':
          return 'ligne exploitée (fin)';
        case 'message_troncon_fr':
          return 'message gares fermées (FR)';
        case 'message_troncon_en':
          return 'message gares fermées (EN)';
        case 'machines':
          return 'machines du jour';
        default:
          return 'bascule de terminus';
      }
    case 'message':
      return `message ${b}`;
    case 'media':
      return `média ${b}`;
    case 'params':
      return a === 'meteo' ? `météo ${b}` : a === 'veille' ? `veille ${b}` : a.replace(/_/g, ' ');
    case 'ecran':
      return `veille ${a} ${b.replace('veille_', '')}`;
    case 'machine':
      return `rame ${a} ${b}`;
    case 'motif':
      return `motif ${a}`;
    case 'ciel':
      return `ciel ${a} ${b}`;
    case 'modele':
      return `modèle ${b}`;
    default:
      return cle;
  }
}

/**
 * Champs dont la valeur diffère de la référence. Une clé absente d'un côté
 * compte aussi : un message supprimé ou un écran nouvellement déclaré est un
 * écart réel, pas un non-événement.
 */
export function ecarts(reference: Instantane, courant: Instantane): Ecart[] {
  const cles = new Set([...Object.keys(reference), ...Object.keys(courant)]);
  const liste: Ecart[] = [];
  for (const cle of [...cles].sort()) {
    const avant = reference[cle] ?? '';
    const apres = courant[cle] ?? '';
    if (avant === apres) continue;
    liste.push({ cle, libelle: libelleDeCle(cle), avant, apres });
  }
  return liste;
}

/** Une clé porte-t-elle une date (circulation, bascule du jour) ? */
export function estCleDatee(cle: string): boolean {
  return cle.startsWith('circulation|') || cle.startsWith('jour|');
}

/**
 * Écarts entre l'état PUBLIÉ et l'état effectif.
 *
 * La partie DATÉE est reconstruite des deux côtés à chaque appel, depuis les
 * journées telles qu'elles sont en base : seule la partie non datée vient de
 * la référence figée. C'est ce qui permet de changer de date sans que
 * l'ancienne journée compte comme supprimée et la nouvelle comme ajoutée.
 */
export function ecartsPublies(
  referenceFigee: Instantane,
  joursDeReference: JourPubliable[],
  courant: EntreesPubliables,
): Ecart[] {
  const reference: Instantane = instantaneJours(joursDeReference);
  for (const [cle, valeur] of Object.entries(referenceFigee)) {
    if (!estCleDatee(cle)) reference[cle] = valeur;
  }
  return ecarts(reference, instantanePubliable(courant));
}

/** Gare d'une valeur d'instantané de bascule (« 9 » ou « 9 col-de-voza »). */
function nomBascule(v: string): string {
  return v.split(' ')[1] === 'col-de-voza' ? 'Col de Voza' : 'Bellevue';
}

/** « 01/01/2027 » ou « 01/01/2027 au 03/01/2027 », avec le texte affiché s'il y en a un. */
function phraseSansTrain(e: JourSansExploitation): string {
  const court = (d: string): string => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
  const dates = e.du === e.au ? court(e.du) : `${court(e.du)} au ${court(e.au)}`;
  const texte = [e.fr, e.en].filter(Boolean).join(' / ');
  return texte ? `${dates} (${texte})` : dates;
}

/** « oui » → true, tout le reste → false (valeurs normalisées). */
function vrai(v: string): boolean {
  return v === 'oui';
}

/**
 * UN ÉCART, dit dans la langue de l'exploitation.
 *
 * Le résumé affichait jusqu'ici des noms de COLONNES bruts —
 * « TRAIN 5 retard_min 0 → 5 » — dans une ligne que lit un agent de caisse
 * sous pression. `retard_min`, `facultatif_actif` et `sans_voyageurs` sont
 * des noms de base de données ; personne ne les emploie en gare.
 *
 * Deux règles de rédaction :
 *  - dire l'ÉTAT ATTEINT, pas la transition, quand la valeur d'avant n'aide
 *    pas à comprendre (« motif Météo », et non « motif — → Météo ») ;
 *  - garder les deux valeurs quand le changement se lit mieux ainsi (une rame
 *    remplacée par une autre, une heure corrigée).
 *
 * Le repli final reste lisible : il n'invente rien pour les clés rares, il
 * met simplement en forme ce qu'il a.
 */
export function phraseEcart(e: Ecart): string {
  const [type = '', a = '', b = '', c = ''] = e.cle.split('|');
  const de = e.avant;
  const vers = e.apres;

  if (type === 'circulation') {
    const train = c === 'sup' ? `train supplémentaire ${b}` : `TRAIN ${b}`;
    switch (c) {
      case 'sup':
        // La clé « sup » condense toute la rotation : on ne détaille pas.
        return !de ? `${train} — créé` : !vers ? `${train} — supprimé` : `${train} — modifié`;
      case 'retard_min':
        return !vers || vers === '0'
          ? `${train} — retard levé`
          : !de || de === '0'
            ? `${train} — retard +${vers} min`
            : `${train} — retard ramené à ${vers} min`;
      case 'statut':
        return vers === 'supprime'
          ? `${train} — supprimé`
          : vers === 'retard'
            ? `${train} — signalé en retard`
            : `${train} — remis à l’heure`;
      case 'motif':
        return vers ? `${train} — motif ${vers}` : `${train} — motif retiré`;
      case 'rame':
        return de && vers ? `${train} — rame ${de} → ${vers}` : `${train} — rame ${vers || '—'}`;
      case 'terminus':
        return `${train} — terminus ${vers}`;
      case 'facultatif_actif':
        return vrai(vers) ? `${train} — facultatif activé` : `${train} — facultatif désactivé`;
      case 'sans_voyageurs':
        return vrai(vers) ? `${train} — sans voyageurs` : `${train} — rouvert aux voyageurs`;
      case 'depart_reel':
        return vers ? `${train} — départ réel ${vers}` : `${train} — départ réel effacé`;
      default:
        break;
    }
  }

  if (type === 'jour') {
    switch (b) {
      case 'terminus_bellevue':
        return vers
          ? `terminus ${nomBascule(vers)} à partir du TRAIN ${vers.split(' ')[0] ?? ''}`
          : `terminus ${nomBascule(de)} levé`;
      case 'gare_debut':
        return `ligne exploitée — début ${vers}`;
      case 'gare_fin':
        return `ligne exploitée — fin ${vers}`;
      case 'message_troncon_fr':
        return vers ? 'message gares fermées (FR) modifié' : 'message gares fermées (FR) retiré';
      case 'message_troncon_en':
        return vers ? 'message gares fermées (EN) modifié' : 'message gares fermées (EN) retiré';
      case 'machines':
        return vers ? `machines du jour : ${vers}` : 'machines du jour retirées';
      default:
        break;
    }
  }

  // Objets qu'on AJOUTE, MODIFIE ou RETIRE : l'identifiant technique n'apprend
  // rien à personne, seul le geste compte.
  const objets: Record<string, string> = {
    message: 'message',
    media: 'média',
    modele: 'modèle de message',
  };
  if (objets[type]) {
    const nom = objets[type];
    if (c === 'actif' || b === 'actif') {
      return vrai(vers) ? `${nom} activé` : `${nom} retiré de l’affichage`;
    }
    return !de ? `${nom} ajouté` : !vers ? `${nom} supprimé` : `${nom} modifié`;
  }

  if (type === 'ecran') {
    const bout = b.replace('veille_', '');
    return vers ? `écran ${a} — veille ${bout} ${vers}` : `écran ${a} — veille ${bout} retirée`;
  }
  if (type === 'machine') {
    return b === 'en_service'
      ? vrai(vers)
        ? `rame ${a} — remise en service`
        : `rame ${a} — retirée du service`
      : `rame ${a} — couleur modifiée`;
  }
  if (type === 'motif') return `motif ${a} — traduction modifiée`;
  if (type === 'ciel') {
    return b === 'ordre' ? `ciel ${a} — rang modifié` : `ciel ${a} — traduction modifiée`;
  }
  if (type === 'params') {
    if (a === 'meteo') {
      return b === 't' ? `météo sommet ${vers} °C` : `météo sommet — ciel ${vers}`;
    }
    if (a === 'jours_sans_exploitation')
      return vers ? `aucun train : ${vers}` : 'journées sans train retirées';
    if (a === 'veille') return `veille de nuit ${b} ${vers}`;
    return `${a.replace(/_/g, ' ')} ${vers}`;
  }

  // Repli : la formulation d'origine, qui reste compréhensible.
  return `${e.libelle} ${de || '—'} → ${vers || '—'}`;
}

/**
 * Résumé consigné à la publication, construit sur les ÉCARTS RÉELS : une
 * température revenue à sa valeur d'origine n'y figure pas.
 *
 * Il ne répète PLUS le compte : la barre l'annonce déjà juste au-dessus
 * (« 2 modifications pas encore sur les écrans »), et le consigner deux fois
 * dans la même phrase n'apprenait rien.
 */
export function resumeEcarts(liste: Ecart[], max = 10): string {
  if (liste.length === 0) return 'publication sans modification';
  const details = liste.slice(0, max).map(phraseEcart).join(' · ');
  const reste = liste.length > max ? ` · +${liste.length - max} autre(s)` : '';
  return `${details}${reste}`;
}

// ---------------------------------------------------------------------------
// Journal d'exploitation — mise en forme (pure, testable sans DOM)
// ---------------------------------------------------------------------------

/** Noms de tables → libellés d'exploitation. */
export const OBJETS_JOURNAL: Record<string, string> = {
  circulations: 'Circulation',
  jours: 'Journée',
  messages: 'Message',
  medias: 'Média',
  params: 'Paramètre',
  machines: 'Rame',
  motifs: 'Motif',
  ciels: 'État du ciel',
  modeles_messages: 'Modèle',
  ecrans: 'Écran',
  grilles: 'Grille horaire',
  profils: 'Compte',
  profils_roles: 'Rôle',
  roles: 'Catalogue des rôles',
  bulletins: 'Bulletin',
  sessions: 'Session',
};

export function libelleObjet(table: string): string {
  return OBJETS_JOURNAL[table] ?? table;
}

/** « 2026-08-29T07:19:42Z » → « 29/08 09:19:42 » (heure de Paris). */
export function horodatageJournal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'Europe/Paris',
  }).format(d);
}

/**
 * Export CSV du journal. Séparateur point-virgule et BOM : Excel francophone
 * ouvre le fichier sans passer par l'assistant d'importation.
 */
export function journalVersCsv(entrees: EntreeJournalCsv[]): string {
  const echappe = (v: string | null): string => `"${(v ?? '').replace(/"/g, '""')}"`;
  const lignes = [
    ['quand', 'qui', 'objet', 'cle', 'champ', 'avant', 'apres', 'date_service'].join(';'),
    ...entrees.map((e) =>
      [
        e.quand,
        echappe(e.qui),
        libelleObjet(e.table_cible),
        echappe(e.cle),
        echappe(e.champ),
        echappe(e.avant),
        echappe(e.apres),
        e.date_service ?? '',
      ].join(';'),
    ),
  ];
  return `﻿${lignes.join('\r\n')}`;
}

export interface EntreeJournalCsv {
  quand: string;
  qui: string | null;
  table_cible: string;
  cle: string;
  champ: string;
  avant: string | null;
  apres: string | null;
  date_service: string | null;
}
