// Edge Function « prevenir-responsable » (Deno) — prévient par courriel le
// responsable d'exploitation qu'un bulletin journalier est prêt à signer
// (demande de l'exploitant du 21/12/2026).
//
// QUI EST PRÉVENU : le responsable inscrit au planning de ce jour-là (codes
// FX, puis JO, puis OX — la même règle que le visa du bulletin), s'il a un
// compte actif « responsable » dont le nom correspond. Sinon, TOUS les comptes
// actifs « responsable ». Le courriel ne porte aucun contenu du bulletin :
// seulement la date et le lien qui l'ouvre dans la supervision, derrière la
// connexion.
//
// QUI PEUT PRÉVENIR : un compte actif qui écrit le bulletin (admin,
// supervision, responsable), sur un bulletin ENREGISTRÉ. Le geste est inscrit
// au journal des visas (`public.bulletin_prevenu`), AVEC LE JETON de l'agent :
// la base revérifie le droit, et c'est elle qui date et signe la ligne.
//
// Déploiement : supabase functions deploy prevenir-responsable
// (vérification du jeton ACTIVE — jamais --no-verify-jwt). Secrets lus :
// BREVO_API_KEY et BREVO_EXPEDITEUR (posés le 21/12/2026 sur les deux projets).
import { createClient } from 'jsr:@supabase/supabase-js@2';

// Origines autorisées (CORS) : le site public et le serveur de dév local.
const ORIGINES_AUTORISEES = ['https://rdtmb.github.io', 'http://localhost:5173'];

/**
 * Adresse de la supervision que le courriel ouvre : la production pour la base
 * de production, la préversion (branche dev) pour toute autre base. Un lien
 * vers la production depuis la base de test ouvrirait un AUTRE bulletin.
 */
const REF_PRODUCTION = 'csstkdcqdzaiibfqrscv';
const SUPERVISION = (Deno.env.get('SUPABASE_URL') ?? '').includes(REF_PRODUCTION)
  ? 'https://rdtmb.github.io/tmb-affichage-gares/supervision.html'
  : 'https://rdtmb.github.io/tmb-affichage-gares/preview/supervision.html';

/** Échappement HTML du corps du courriel (le nom du planning vient d'un Excel). */
function html(texte: string): string {
  return texte
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Rôles qui écrivent le bulletin (miroir de `aLeDroit(…, 'bulletin')`). */
const ROLES_QUI_PREVIENNENT = ['admin', 'supervision', 'responsable'];

/** Ordre des codes du responsable au planning (comme `visaResponsable`). */
const CODES_RESPONSABLE = ['FX', 'JO', 'OX'];

function entetesCors(req: Request): Record<string, string> {
  const origine = req.headers.get('Origin') ?? '';
  const entetes: Record<string, string> = { 'Content-Type': 'application/json', Vary: 'Origin' };
  if (ORIGINES_AUTORISEES.includes(origine)) {
    entetes['Access-Control-Allow-Origin'] = origine;
  }
  return entetes;
}

/** « CROIZAT Jean-Marie » → {croizat, jean, marie} : casse, accents et tirets ignorés. */
function mots(nom: string): Set<string> {
  return new Set(
    nom
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((m) => m !== ''),
  );
}

/**
 * Le nom du planning désigne-t-il ce compte ? Tous les mots du planning
 * doivent se retrouver dans le nom du compte (« CROIZAT Jean » ↔ « Jean
 * CROIZAT »). Un nom d'un seul mot ne suffit pas : trop d'homonymes.
 */
function memePersonne(planning: string, compte: string): boolean {
  const p = mots(planning);
  const c = mots(compte);
  if (p.size < 2) return false;
  for (const m of p) if (!c.has(m)) return false;
  return true;
}

function dateLisible(iso: string): string {
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(`${iso}T12:00:00Z`));
}

/** Envoi Brevo. `null` = parti ; sinon une raison COURTE, jamais un corps brut. */
async function envoyer(
  destinataires: string[],
  sujet: string,
  corps: string,
  corpsHtml: string,
): Promise<string | null> {
  const cle = Deno.env.get('BREVO_API_KEY');
  const expediteur = Deno.env.get('BREVO_EXPEDITEUR');
  if (!cle || !expediteur) {
    const manquant = !cle ? 'BREVO_API_KEY' : 'BREVO_EXPEDITEUR';
    console.error(`[brevo] ${manquant} absent : courriel NON envoyé — ${sujet}`);
    return 'envoi de courriels non configuré';
  }
  try {
    const reponse = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'api-key': cle },
      body: JSON.stringify({
        sender: { name: 'Supervision TMB', email: expediteur },
        to: destinataires.map((email) => ({ email })),
        subject: sujet,
        textContent: corps,
        htmlContent: corpsHtml,
      }),
    });
    if (!reponse.ok) {
      console.error(`[brevo] refus ${reponse.status} — ${sujet}`);
      return `le service d’envoi a refusé (${reponse.status})`;
    }
    return null;
  } catch (e) {
    console.error('[brevo] envoi impossible (réseau)', e instanceof Error ? e.name : '');
    return 'service d’envoi injoignable';
  }
}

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

function reponse(statut: number, contenu: unknown, entetes: Record<string, string>): Response {
  return new Response(JSON.stringify(contenu), { status: statut, headers: entetes });
}

Deno.serve(async (req) => {
  const entetes = entetesCors(req);
  if (req.method === 'OPTIONS') {
    return new Response('ok', {
      headers: {
        ...entetes,
        'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
      },
    });
  }
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const admin = createClient(url, cleSecrete());

    const jwt = req.headers.get('Authorization')?.replace('Bearer ', '') ?? '';
    const { data: appelantAuth } = await admin.auth.getUser(jwt);
    if (!appelantAuth.user) return reponse(401, { erreur: 'Non connecté.' }, entetes);

    // Premier filtre : compte actif, avec un rôle qui écrit le bulletin. La
    // base refait ce contrôle dans `bulletin_prevenu`, avec le jeton.
    const { data: profilAppelant } = await admin
      .from('profils')
      .select('actif')
      .eq('user_id', appelantAuth.user.id)
      .maybeSingle();
    const { data: sesRoles } = await admin
      .from('profils_roles')
      .select('role')
      .eq('user_id', appelantAuth.user.id);
    const rolesAppelant = (sesRoles ?? []).map((r: { role: string }) => r.role);
    if (!profilAppelant?.actif || !rolesAppelant.some((r) => ROLES_QUI_PREVIENNENT.includes(r))) {
      return reponse(403, { erreur: 'Vous ne pouvez pas prévenir un responsable.' }, entetes);
    }

    const { date } = (await req.json()) as { date?: unknown };
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return reponse(400, { erreur: 'Date invalide.' }, entetes);
    }
    const { data: bulletin } = await admin
      .from('bulletins')
      .select('date, signe_le')
      .eq('date', date)
      .maybeSingle();
    if (!bulletin) {
      return reponse(400, { erreur: 'Enregistrez le bulletin avant de prévenir.' }, entetes);
    }
    if (bulletin.signe_le) {
      return reponse(400, { erreur: 'Ce bulletin est déjà signé.' }, entetes);
    }

    // Les responsables : comptes actifs portant le rôle, avec une adresse.
    const { data: lignesRoles } = await admin
      .from('profils_roles')
      .select('user_id')
      .eq('role', 'responsable');
    const ids = (lignesRoles ?? []).map((l: { user_id: string }) => l.user_id);
    const { data: profils } = ids.length
      ? await admin.from('profils').select('nom, email, actif').in('user_id', ids)
      : { data: [] };
    const responsables = (profils ?? []).filter(
      (p: { nom: string; email: string | null; actif: boolean }) =>
        p.actif && typeof p.email === 'string' && p.email.includes('@'),
    ) as { nom: string; email: string }[];
    if (responsables.length === 0) {
      return reponse(400, { erreur: 'Aucun compte « responsable » actif avec une adresse.' }, entetes);
    }

    // Le responsable du planning, s'il a un compte.
    const { data: planning } = await admin
      .from('planning_affectations')
      .select('nom, code, rang')
      .eq('date', date)
      .eq('section', 'responsables');
    let auPlanning: string | null = null;
    for (const code of CODES_RESPONSABLE) {
      const a = (planning ?? [])
        .filter((x: { code: string }) => x.code.trim().toUpperCase() === code)
        .sort((x: { rang: number }, y: { rang: number }) => x.rang - y.rang)[0];
      if (a) {
        auPlanning = a.nom;
        break;
      }
    }
    const designes = auPlanning
      ? responsables.filter((r) => memePersonne(auPlanning!, r.nom))
      : [];
    const cibles = designes.length > 0 ? designes : responsables;
    const tous = designes.length === 0;

    const lien = `${SUPERVISION}?bulletin=${date}`;
    const quand = dateLisible(date);
    const sujet = `Bulletin journalier du ${quand} : à signer`;
    const texte = [
      'Bonjour,',
      '',
      `Le bulletin journalier du ${quand} est prêt. Il attend la signature d’un responsable d’exploitation.`,
      '',
      `Pour le relire et le signer : ${lien}`,
      '',
      tous
        ? auPlanning
          ? `Ce message est envoyé à tous les responsables : « ${auPlanning} », inscrit au planning, n’a pas de compte à son nom.`
          : 'Ce message est envoyé à tous les responsables : aucun responsable n’est inscrit au planning ce jour-là.'
        : 'Vous recevez ce message parce que vous êtes inscrit au planning comme responsable ce jour-là.',
      '',
      'Supervision de l’affichage — Tramway du Mont-Blanc',
    ].join('\n');

    // Même texte en HTML, avec un vrai bouton : le lien brut se coupe sur deux
    // lignes dans Outlook.
    const lignesHtml = texte
      .split('\n')
      .map((l) =>
        l.startsWith('Pour le relire et le signer')
          ? `<p><a href="${html(lien)}" style="display:inline-block;padding:10px 18px;background:#1f3a5f;color:#ffffff;text-decoration:none;border-radius:4px;font-weight:bold">Ouvrir le bulletin à signer</a></p>`
          : l === ''
            ? ''
            : `<p>${html(l)}</p>`,
      )
      .join('');
    const corpsHtml = `<div style="font-family:Calibri,Arial,sans-serif;font-size:15px;color:#222">${lignesHtml}</div>`;

    const adresses = [...new Set(cibles.map((c) => c.email.trim().toLowerCase()))];
    const echec = await envoyer(adresses, sujet, texte, corpsHtml);
    if (echec) return reponse(502, { erreur: `Courriel non envoyé : ${echec}.` }, entetes);

    // Inscrit au journal AVEC LE JETON de l'agent : la base revérifie le droit.
    const appelant = createClient(url, clePubliable(), {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
    });
    const { error: erreurJournal } = await appelant.rpc('bulletin_prevenu', {
      p_date: date,
      p_destinataires: adresses,
    });
    if (erreurJournal) console.error('[journal] prévenu non inscrit :', erreurJournal.message);

    return reponse(
      200,
      {
        destinataires: cibles.map((c) => c.nom),
        tous,
        journal: !erreurJournal,
      },
      entetes,
    );
  } catch (e) {
    console.error('[prevenir] échec', e instanceof Error ? e.message : '');
    return reponse(500, { erreur: 'Échec interne : rien n’a été envoyé.' }, entetes);
  }
});
