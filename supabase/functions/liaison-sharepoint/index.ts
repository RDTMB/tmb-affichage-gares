// Edge Function « liaison-sharepoint » (Deno) — la supervision et le SharePoint
// (demande de l'exploitant du 24/12/2026). À chaque passage :
//   1. elle RANGE les bulletins signés et verrouillés dans le dossier du mois ;
//   2. elle RELIT le planning d'exploitation et SIGNALE les écarts d'équipage.
//      Elle ne modifie jamais une affectation : l'agent accepte, ou non.
//
// QUI L'APPELLE. `pg_cron`, toutes les quinze minutes, par `pg_net` (migration
// `2026-12-liaison-sharepoint.sql`). Déployée SANS vérification de jeton, comme
// `alerte-ecrans` : la base n'a pas de session. Son seul verrou est le secret
// partagé CLE_LIAISON, comparé avant toute lecture.
//
// LES RÈGLES sont dans `coeur.js`, compilé depuis src/liaison (« npm run
// liaison ») : elle se déploie donc par la ligne de commande, pas en collant un
// fichier dans le tableau de bord.
//
// Secrets : CLE_LIAISON, M365_LOCATAIRE, M365_APPLICATION, M365_SECRET,
// M365_DRIVE, M365_DOSSIER_BULLETINS, M365_DOSSIER_PLANNINGS.
import { createClient } from 'jsr:@supabase/supabase-js@2';

import {
  ClientGraph,
  ecartsAEcrire,
  estADeposer,
  jourParis,
  litPlanning,
  rangeBulletin,
} from './coeur.js';

// ─── Clés d'API — BLOC IDENTIQUE dans les trois fonctions (début) ────────────
// Recopié tel quel dans `inviter-utilisateur`, `supprimer-utilisateur` et
// `traduire`. La duplication est VOULUE : le tableau de bord déploie une
// fonction en collant UN fichier, et un module partagé `_shared/` ne s'y colle
// pas. Elle est vérifiée plutôt que promise — `src/data/cles-edge-functions.test.ts`
// compare les trois copies caractère par caractère, puis exécute celle-ci.
// C'est justement une divergence entre les trois qui avait produit l'état de
// septembre : deux fonctions portaient un repli de clé publiable, la troisième
// non. `traduire` n'utilise pas `clePubliable()` et garde pourtant le bloc
// entier, pour que les trois copies restent comparables d'un simple égal.
//
// Supabase injecte les clés dans deux variables au PLURIEL, qui contiennent un
// objet JSON indexé par NOM de clé :
//   SUPABASE_SECRET_KEYS       → {"default":"sb_secret_…"}
//   SUPABASE_PUBLISHABLE_KEYS  → {"default":"sb_publishable_…"}
//
// PLUS AUCUN REPLI sur SUPABASE_SERVICE_ROLE_KEY ni SUPABASE_ANON_KEY. Les clés
// « legacy » ont été désactivées en production le 07/09/2026, et la recette a
// confirmé que les trois fonctions lisent bien le trousseau — aucune ligne
// `[cles]` dans leurs journaux. Ces deux variables existent toujours dans
// l'environnement, mais elles gardent un JWT périmé que Supabase refuse
// (« Legacy API keys are disabled ») : un repli sur elles ne protégerait plus
// rien et MASQUERAIT une régression. Si le trousseau cessait d'être lu, la
// fonction replierait en silence sur une clé morte, et l'échec surviendrait au
// premier appel au lieu du démarrage — la panne muette qu'on refuse partout
// ailleurs. Refuser franchement vaut mieux.

/** Nom de la clé lue dans le trousseau : renommer la clé côté Supabase casse tout. */
const NOM_CLE = 'default';

/**
 * Clé d'API lue dans le trousseau JSON, ou refus EXPLICITE.
 *
 * Refuse au lieu de renvoyer `undefined`, qui produirait trois appels plus loin
 * une erreur d'authentification que personne ne sait relier à un réglage
 * manquant. Journalise TOUJOURS avant de lever : l'appelant a le droit de
 * transformer l'échec en réponse neutre — c'est le cas de `traduire` — et la
 * trace doit rester dans les journaux de la fonction. Rien vaut mieux que faux,
 * et une panne muette se répète.
 */
function cleApi(nomTrousseau: string): string {
  const trousseau = Deno.env.get(nomTrousseau);
  if (!trousseau) {
    console.error(`[cles] ${nomTrousseau} est absent de l’environnement de la fonction.`);
    throw new Error(`Configuration incomplète : ${nomTrousseau} absent.`);
  }
  let clefs: Record<string, unknown> | null = null;
  try {
    clefs = JSON.parse(trousseau) as Record<string, unknown> | null;
  } catch {
    console.error(`[cles] ${nomTrousseau} n’est pas du JSON valide.`);
    throw new Error(`Configuration incomplète : ${nomTrousseau} illisible.`);
  }
  const cle = clefs?.[NOM_CLE];
  if (typeof cle === 'string' && cle !== '') return cle;
  // Dire les noms réellement présents est la seule information qui permette de
  // corriger le réglage. `Object.keys(null)` lève : d'où le garde.
  const noms =
    clefs && typeof clefs === 'object' ? Object.keys(clefs).join(', ') || '(aucun)' : '(pas un objet)';
  console.error(`[cles] ${nomTrousseau} n’a pas de clé « ${NOM_CLE} » ; noms présents : ${noms}.`);
  throw new Error(`Configuration incomplète : clé « ${NOM_CLE} » absente de ${nomTrousseau}.`);
}

/** Clé SECRÈTE (ex-`service_role`) : contourne RLS, ne sort jamais de la fonction. */
function cleSecrete(): string {
  return cleApi('SUPABASE_SECRET_KEYS');
}

/** Clé PUBLIABLE (ex-`anon`) : le client qui agit AU NOM de l'agent, sous RLS. */
function clePubliable(): string {
  return cleApi('SUPABASE_PUBLISHABLE_KEYS');
}
// ─── Clés d'API — BLOC IDENTIQUE dans les trois fonctions (fin) ──────────────

// `clePubliable` n'est pas appelée ici : la fonction n'agit au nom de personne.
void clePubliable;

/** Un secret, ou un refus qui le NOMME. */
function secret(nom: string): string {
  const v = Deno.env.get(nom);
  if (!v) throw new Error(`${nom} absent`);
  return v;
}

/** Lit la réponse de la base : une lecture refusée n'est jamais « rien à faire ». */
function lu<T>(quoi: string, r: { data: T | null; error: { message: string } | null }): T | null {
  if (r.error) {
    console.error(`[liaison] ${quoi} :`, r.error.message);
    throw new Error(`${quoi} illisible ou refusé en base`);
  }
  return r.data;
}

const message = (e: unknown): string => (e instanceof Error ? e.message : 'erreur inconnue');

Deno.serve(async (req) => {
  const attendu = Deno.env.get('CLE_LIAISON');
  if (!attendu) {
    console.error('[liaison] CLE_LIAISON absent : la fonction refuse tout appel.');
    return new Response('Configuration incomplète', { status: 500 });
  }
  if (req.headers.get('x-cle-liaison') !== attendu) {
    return new Response('Non autorisé', { status: 401 });
  }

  let admin;
  try {
    admin = createClient(Deno.env.get('SUPABASE_URL')!, cleSecrete());
  } catch {
    return new Response('Configuration incomplète : clé d’API Supabase absente.', { status: 500 });
  }

  const maintenant = new Date();
  const aujourdhui = jourParis(maintenant);
  const bilan: string[] = [];
  let echec = false;

  try {
    const graph = new ClientGraph(
      {
        locataire: secret('M365_LOCATAIRE'),
        application: secret('M365_APPLICATION'),
        secret: secret('M365_SECRET'),
        drive: secret('M365_DRIVE'),
      },
      fetch,
    );

    // --- 1. Bulletins verrouillés -------------------------------------------
    try {
      const etat = lu(
        'réglage de la liaison',
        await admin.from('liaison_sharepoint_etat').select('depots_depuis').maybeSingle(),
      );
      const depuis = etat?.depots_depuis ?? null;
      if (depuis === null) {
        bilan.push('dépôt des bulletins non activé');
      } else {
        const signes =
          lu(
            'bulletins',
            await admin
              .from('bulletins')
              .select(
                'date,version,redacteur,signe_le,signe_par,signe_nom,signature_image,signe_contenu',
              )
              .gte('date', depuis)
              .lte('date', aujourdhui)
              .not('signe_le', 'is', null)
              .order('date'),
          ) ?? [];
        const faits = new Set(
          (
            lu(
              'dépôts',
              await admin
                .from('bulletins_depots')
                .select('date')
                .gte('date', depuis)
                .neq('statut', 'echec'),
            ) ?? []
          ).map((d: { date: string }) => d.date),
        );
        const reste = signes.filter(
          (b: { date: string; signe_le: string }) =>
            !faits.has(b.date) && estADeposer(b.date, b.signe_le, maintenant),
        );
        const machines = reste.length
          ? (lu('machines', await admin.from('machines').select('*').order('nom')) ?? [])
          : [];
        let ranges = 0;
        for (const b of reste) {
          let ligne;
          try {
            const r = await rangeBulletin(graph, secret('M365_DOSSIER_BULLETINS'), b, machines);
            ligne = { statut: r.statut, fichier: r.fichier, message: null };
            ranges++;
          } catch (e) {
            echec = true;
            ligne = { statut: 'echec', fichier: null, message: message(e).slice(0, 300) };
            bilan.push(`bulletin du ${b.date} : ${message(e)}`);
          }
          lu(
            'suivi du dépôt',
            await admin
              .from('bulletins_depots')
              .upsert({ date: b.date, version: b.version, le: maintenant.toISOString(), ...ligne }),
          );
        }
        bilan.push(`${ranges} bulletin(s) rangé(s)`);
      }
    } catch (e) {
      echec = true;
      bilan.push(`dépôt : ${message(e)}`);
    }

    // --- 2. Planning ----------------------------------------------------------
    try {
      const planning = await litPlanning(graph, secret('M365_DOSSIER_PLANNINGS'), aujourdhui);
      // Par pages : l'API rend au plus 1 000 lignes, et une saison en compte
      // davantage. Une lecture tronquée inventerait des écarts.
      const connu = [];
      for (let de = 0; ; de += 1000) {
        const page =
          lu(
            'planning connu',
            await admin
              .from('planning_affectations')
              .select('date,nom,section,code,formation,rang')
              .gte('date', aujourdhui)
              .order('date')
              .order('rang')
              .order('nom')
              .order('code')
              .range(de, de + 999),
          ) ?? [];
        connu.push(...page);
        if (page.length < 1000) break;
      }
      const ecarts = ecartsAEcrire(planning, connu, aujourdhui);
      if (ecarts.length > 0) {
        lu(
          'écarts',
          await admin
            .from('planning_ecarts')
            .upsert(ecarts.map((e: object) => ({ ...e, constate_le: maintenant.toISOString() }))),
        );
      }
      // Les écarts d'un passage précédent, disparus depuis.
      lu(
        'écarts résolus',
        await admin.from('planning_ecarts').delete().lt('constate_le', maintenant.toISOString()),
      );
      bilan.push(`${ecarts.length} date(s) en écart`);
    } catch (e) {
      echec = true;
      bilan.push(`planning : ${message(e)}`);
    }
  } catch (e) {
    echec = true;
    bilan.push(message(e));
  }

  const resultat = `${echec ? 'ÉCHEC — ' : ''}${bilan.join(' ; ')}`.slice(0, 500);
  const { error } = await admin
    .from('liaison_sharepoint_etat')
    .update({ derniere_execution: maintenant.toISOString(), dernier_resultat: resultat })
    .eq('id', true);
  if (error) console.error('[liaison] état non écrit :', error.message);
  if (echec) console.error('[liaison]', resultat);
  return new Response(JSON.stringify({ resultat }), {
    status: echec || error ? 500 : 200,
    headers: { 'Content-Type': 'application/json' },
  });
});
