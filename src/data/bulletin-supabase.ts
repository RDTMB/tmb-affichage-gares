// Bulletin journalier — accès Supabase (docs/01 §2.13).
//
// Module à part, chargé À LA DEMANDE par SupabaseProvider : la classe du
// fournisseur entre dans les bundles des écrans de gare, ces fonctions non.
// Les trois tables sont FERMÉES à `anon` : seule la supervision connectée
// les lit (droit `bulletin.lire`), `bulletin` écrit.
import type { SupabaseClient } from '@supabase/supabase-js';

import type {
  AffectationPlanning,
  ResumeBulletin,
  BulletinManuel,
  Roulement,
  SaisieBulletin,
  TrainRoulement,
  VisaBulletin,
  LigneJournalBulletin,
  LiaisonSharepoint,
  ResultatPrevenir,
} from '../core/types';

function verifie(erreur: { message: string } | null): void {
  if (erreur) throw new Error(erreur.message);
}

/** Ligne de `bulletins` → saisie, objets JSON assainis (une colonne nulle vaut vide). */
function saisieDepuisLigne(l: Record<string, unknown>): SaisieBulletin {
  const objet = <T>(v: unknown): T =>
    (v !== null && typeof v === 'object' && !Array.isArray(v) ? v : {}) as T;
  return {
    date: String(l.date),
    service: (l.service as SaisieBulletin['service']) ?? null,
    consignes: objet(l.consignes),
    notes_trains: objet(l.notes_trains),
    lignes_d: objet(l.lignes_d),
    equipage: objet(l.equipage),
    texte_b: (l.texte_b as string | null) ?? null,
    redacteur: (l.redacteur as string | null) ?? null,
    exporte_le: (l.exporte_le as string | null) ?? null,
    exporte_par: (l.exporte_par as string | null) ?? null,
    export_instantane: Array.isArray(l.export_instantane)
      ? (l.export_instantane as SaisieBulletin['export_instantane'])
      : null,
    maj_le: (l.maj_le as string | undefined) ?? undefined,
    maj_par: (l.maj_par as string | null) ?? null,
  };
}

export async function listAffectationsPlanning(
  client: SupabaseClient,
  du: string,
  au: string,
): Promise<AffectationPlanning[]> {
  const { data, error } = await client
    .from('planning_affectations')
    .select('date, nom, section, code, formation, rang, source, importe_le, importe_par')
    .gte('date', du)
    .lte('date', au)
    .order('date')
    .order('rang');
  verifie(error);
  return (data ?? []) as AffectationPlanning[];
}

export async function remplacerAffectationsPlanning(
  client: SupabaseClient,
  dates: string[],
  lignes: AffectationPlanning[],
): Promise<void> {
  if (dates.length === 0) return;
  // Pas de fonction RPC (aucune fonction `public` hors liste, cf.
  // securite.test.ts) : relire, supprimer, insérer — et RESTAURER ce qu'on
  // a relu si l'insertion échoue, pour qu'une coupure ne vide jamais des
  // dates sans leur rendre leurs lignes.
  const table = client.from('planning_affectations');
  const colonnes = 'date, nom, section, code, formation, rang, source';
  const avant = await table.select(colonnes).in('date', dates);
  verifie(avant.error);
  const suppression = await client.from('planning_affectations').delete().in('date', dates);
  verifie(suppression.error);
  const aEcrire = lignes.map(({ date, nom, section, code, formation, rang, source }) => ({
    date,
    nom,
    section,
    code,
    formation,
    rang,
    source: source ?? null,
  }));
  const insertion =
    aEcrire.length > 0
      ? await client.from('planning_affectations').insert(aEcrire)
      : { error: null };
  if (insertion.error) {
    if ((avant.data ?? []).length > 0) {
      await client.from('planning_affectations').insert(avant.data ?? []);
    }
    verifie(insertion.error);
  }
  // RLS FILTRE sans lever : une suppression refusée « réussit » sur zéro
  // ligne. On relit donc ce qui est en base pour ne jamais annoncer un
  // import qui n'a pas eu lieu.
  const apres = await client
    .from('planning_affectations')
    .select('date', { count: 'exact', head: true })
    .in('date', dates);
  verifie(apres.error);
  if ((apres.count ?? 0) !== aEcrire.length) {
    throw new Error(
      `Import incomplet : ${apres.count ?? 0} affectation(s) en base pour ${aEcrire.length} lue(s). Droits insuffisants ?`,
    );
  }
}

export async function getBulletin(
  client: SupabaseClient,
  date: string,
): Promise<SaisieBulletin | null> {
  const { data, error } = await client.from('bulletins').select('*').eq('date', date).maybeSingle();
  verifie(error);
  return data ? saisieDepuisLigne(data as Record<string, unknown>) : null;
}

export async function getBulletinPrecedent(
  client: SupabaseClient,
  date: string,
): Promise<SaisieBulletin | null> {
  const { data, error } = await client
    .from('bulletins')
    .select('*')
    .lt('date', date)
    .order('date', { ascending: false })
    .limit(1)
    .maybeSingle();
  verifie(error);
  return data ? saisieDepuisLigne(data as Record<string, unknown>) : null;
}

export async function saveBulletin(client: SupabaseClient, b: SaisieBulletin): Promise<void> {
  // Les signatures (maj_par, exporte_par) ne sont PAS envoyées : le
  // déclencheur les pose depuis le jeton, et elles ne nous sont pas
  // accordées en écriture.
  const { data, error } = await client
    .from('bulletins')
    .upsert(
      {
        date: b.date,
        service: b.service,
        consignes: b.consignes,
        notes_trains: b.notes_trains,
        lignes_d: b.lignes_d,
        equipage: b.equipage,
        texte_b: b.texte_b,
        redacteur: b.redacteur,
        exporte_le: b.exporte_le,
        export_instantane: b.export_instantane,
      },
      { onConflict: 'date' },
    )
    .select('date');
  verifie(error);
  if (!data || data.length === 0) throw new Error('Bulletin non enregistré : droits insuffisants.');
}

export async function listRoulements(client: SupabaseClient): Promise<Roulement[]> {
  const { data, error } = await client
    .from('roulements')
    .select('service, libelle, ordre, trains, maj_le, maj_par')
    .order('service')
    .order('ordre');
  verifie(error);
  return (data ?? []) as Roulement[];
}

export async function saveRoulement(
  client: SupabaseClient,
  service: Roulement['service'],
  libelle: string,
  trains: TrainRoulement[],
): Promise<void> {
  const { data, error } = await client
    .from('roulements')
    .update({ trains })
    .eq('service', service)
    .eq('libelle', libelle)
    .select('libelle');
  verifie(error);
  if (!data || data.length === 0) {
    throw new Error(
      `Roulement « ${libelle} » non enregistré : droits insuffisants ou libellé inconnu.`,
    );
  }
}

// --- Dossiers et visa (18/12/2026) ----------------------------------------

const texteOuNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);

export async function listResumesBulletins(
  client: SupabaseClient,
  du: string,
  au: string,
): Promise<ResumeBulletin[]> {
  const { data, error } = await client
    .from('bulletins')
    .select('date,version,signe_le,signe_nom,maj_le,maj_par')
    .gte('date', du)
    .lte('date', au)
    .order('date');
  verifie(error);
  return ((data ?? []) as Record<string, unknown>[]).map((l) => ({
    date: String(l.date),
    version: Number(l.version) || 1,
    signe_le: texteOuNull(l.signe_le),
    signe_nom: texteOuNull(l.signe_nom),
    maj_le: texteOuNull(l.maj_le),
    maj_par: texteOuNull(l.maj_par),
  }));
}

export async function listBulletinsManuels(client: SupabaseClient): Promise<BulletinManuel[]> {
  const { data, error } = await client
    .from('bulletins_manuels')
    .select('date,fichier')
    .order('date');
  verifie(error);
  return ((data ?? []) as Record<string, unknown>[]).map((l) => ({
    date: String(l.date),
    fichier: String(l.fichier),
  }));
}

export async function verserBulletinManuel(
  client: SupabaseClient,
  m: BulletinManuel,
  contenu: string,
): Promise<void> {
  const { error } = await client
    .from('bulletins_manuels')
    .insert({ date: m.date, fichier: m.fichier, contenu });
  if (error?.code === '23505') {
    throw new Error(`Un bulletin manuel est déjà versé pour le ${m.date}.`);
  }
  verifie(error);
}

export async function getContenuBulletinManuel(
  client: SupabaseClient,
  date: string,
): Promise<string | null> {
  const { data, error } = await client
    .from('bulletins_manuels')
    .select('contenu')
    .eq('date', date)
    .maybeSingle();
  verifie(error);
  return texteOuNull((data as Record<string, unknown> | null)?.contenu);
}

export async function getVisaBulletin(
  client: SupabaseClient,
  date: string,
): Promise<VisaBulletin | null> {
  const { data, error } = await client
    .from('bulletins')
    .select('version,signe_le,signe_par,signe_nom,signature_image,signe_contenu')
    .eq('date', date)
    .maybeSingle();
  verifie(error);
  if (!data) return null;
  const l = data as Record<string, unknown>;
  return {
    version: Number(l.version) || 1,
    signe_le: texteOuNull(l.signe_le),
    signe_par: texteOuNull(l.signe_par),
    signe_nom: texteOuNull(l.signe_nom),
    signature_image: texteOuNull(l.signature_image),
    signe_contenu: l.signe_contenu ?? null,
  };
}

export async function signerBulletin(
  client: SupabaseClient,
  date: string,
  contenu: object,
): Promise<void> {
  // `signe_le` n'est qu'une DEMANDE : le déclencheur `bulletin_visa` vérifie
  // le rôle, remplace l'heure par celle de la base et pose le signataire.
  const { data, error } = await client
    .from('bulletins')
    .update({ signe_le: new Date().toISOString(), signe_contenu: contenu })
    .eq('date', date)
    .select('date');
  verifie(error);
  if (!data || data.length === 0) {
    throw new Error('Bulletin non signé : droits insuffisants, ou bulletin jamais enregistré.');
  }
}

export async function retirerSignatureBulletin(
  client: SupabaseClient,
  date: string,
): Promise<void> {
  const { data, error } = await client
    .from('bulletins')
    .update({ signe_le: null })
    .eq('date', date)
    .select('date');
  verifie(error);
  if (!data || data.length === 0) throw new Error('Signature non retirée : droits insuffisants.');
}

/** Journal des visas d'une date (21/12/2026), du plus ancien au plus récent. */
export async function getJournalBulletin(
  client: SupabaseClient,
  date: string,
): Promise<LigneJournalBulletin[]> {
  const { data, error } = await client
    .from('bulletins_journal')
    .select('id,date,version,evenement,le,par,nom,empreinte_contenu,empreinte,contenu')
    .eq('date', date)
    .order('id');
  verifie(error);
  return ((data ?? []) as Record<string, unknown>[]).map(ligneJournal);
}

const EVENEMENTS = ['signature', 'retrait', 'invalidation', 'prevenu'] as const;

/** Une ligne lue → le type du front. Le contenu signé n'est pas gardé : seuls les destinataires. */
export function ligneJournal(l: Record<string, unknown>): LigneJournalBulletin {
  const evenement = EVENEMENTS.find((e) => e === l.evenement) ?? 'signature';
  const contenu = l.contenu as { destinataires?: unknown } | null;
  const destinataires =
    evenement === 'prevenu' && Array.isArray(contenu?.destinataires)
      ? contenu.destinataires.filter((d): d is string => typeof d === 'string')
      : [];
  return {
    id: Number(l.id),
    date: String(l.date),
    version: Number(l.version) || 1,
    evenement,
    le: String(l.le),
    par: texteOuNull(l.par),
    nom: texteOuNull(l.nom),
    empreinte_contenu: texteOuNull(l.empreinte_contenu),
    empreinte: String(l.empreinte ?? ''),
    destinataires,
  };
}

/** Courriel « bulletin prêt à signer » (Edge Function `prevenir-responsable`). */
export async function prevenirResponsable(
  client: SupabaseClient,
  date: string,
): Promise<ResultatPrevenir> {
  const { data, error } = await client.functions.invoke('prevenir-responsable', {
    body: { date },
  });
  if (error) {
    // La fonction répond `{ erreur }` en clair : c'est ce message qu'on montre.
    let message = error.message;
    const reponse = (error as { context?: unknown }).context;
    if (reponse instanceof Response) {
      try {
        const corps = (await reponse.json()) as { erreur?: unknown };
        if (typeof corps.erreur === 'string') message = corps.erreur;
      } catch {
        /* corps illisible : le message générique reste */
      }
    }
    throw new Error(message);
  }
  const r = data as { destinataires?: unknown; tous?: unknown };
  return {
    destinataires: Array.isArray(r?.destinataires)
      ? r.destinataires.filter((d): d is string => typeof d === 'string')
      : [],
    tous: r?.tous === true,
  };
}

/** Constat de `liaison-sharepoint` ; `null` si jamais passée, absente ou illisible. */
export async function getLiaisonSharepoint(
  client: SupabaseClient,
  date: string,
): Promise<LiaisonSharepoint | null> {
  const [etat, depot, ecarts] = await Promise.all([
    client
      .from('liaison_sharepoint_etat')
      .select('derniere_execution,dernier_resultat,depots_depuis')
      .maybeSingle(),
    client
      .from('bulletins_depots')
      .select('statut,fichier,message,le')
      .eq('date', date)
      .maybeSingle(),
    client.from('planning_ecarts').select('date,affectations,fichier').order('date'),
  ]);
  if (etat.error || depot.error || ecarts.error) return null;
  if (!etat.data?.derniere_execution) return null;
  return {
    derniere_execution: String(etat.data.derniere_execution),
    // Une tâche planifiée à l'arrêt ressemble à un planning sans changement :
    // au-delà d'une heure (quatre passages manqués), le contrôle est en défaut.
    en_echec:
      String(etat.data.dernier_resultat ?? '').startsWith('ÉCHEC') ||
      Date.now() - Date.parse(String(etat.data.derniere_execution)) > 3_600_000,
    depots_depuis: texteOuNull(etat.data.depots_depuis),
    depot: (depot.data as LiaisonSharepoint['depot']) ?? null,
    ecarts: (ecarts.data ?? []) as LiaisonSharepoint['ecarts'],
  };
}

async function idSession(client: SupabaseClient): Promise<string> {
  const { data } = await client.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new Error('Session expirée : reconnectez-vous.');
  return id;
}

export async function getMaSignature(client: SupabaseClient): Promise<string | null> {
  // RLS ne rend que la ligne du compte ; le filtre le dit aussi en clair.
  const { data, error } = await client
    .from('signatures')
    .select('image')
    .eq('user_id', await idSession(client))
    .maybeSingle();
  verifie(error);
  return data ? texteOuNull((data as Record<string, unknown>).image) : null;
}

export async function saveMaSignature(client: SupabaseClient, image: string | null): Promise<void> {
  const id = await idSession(client);
  if (image === null) {
    const { error } = await client.from('signatures').delete().eq('user_id', id);
    verifie(error);
    return;
  }
  const { data, error } = await client
    .from('signatures')
    .upsert({ user_id: id, image }, { onConflict: 'user_id' })
    .select('user_id');
  verifie(error);
  if (!data || data.length === 0) {
    throw new Error('Signature non enregistrée : réservé aux responsables d’exploitation.');
  }
}
