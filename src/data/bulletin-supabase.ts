// Bulletin journalier — accès Supabase (docs/01 §2.13).
//
// Module à part, chargé À LA DEMANDE par SupabaseProvider : la classe du
// fournisseur entre dans les bundles des écrans de gare, ces fonctions non.
// Les trois tables sont FERMÉES à `anon` : seule la supervision connectée
// les lit (droit `bulletin.lire`), `bulletin` écrit.
import type { SupabaseClient } from '@supabase/supabase-js';

import type { AffectationPlanning, Roulement, SaisieBulletin, TrainRoulement } from '../core/types';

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
