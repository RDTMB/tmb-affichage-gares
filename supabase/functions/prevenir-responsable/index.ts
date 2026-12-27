// Edge Function « prevenir-responsable » (Deno) — prévient par courriel le
// responsable d'exploitation qu'un bulletin journalier est prêt à signer
// (demande de l'exploitant du 21/12/2026).
//
// QUI EST PRÉVENU : le responsable inscrit au planning de la VEILLE (J-1 :
// le bulletin de J se prépare et se signe la veille — règle de Thomas du
// 21/12/2026) (codes FX, puis JO, puis OX — la même règle que le visa du bulletin), s'il a un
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
// COURRIEL DE RETOUR (demande du 27/12/2026) : appelée avec `signature: true`
// par le navigateur du signataire, juste après la signature, la fonction écrit
// à qui avait prévenu. Elle ne croit que la base : le journal des visas dit
// qui a signé et qui a prévenu, et `bulletins_retours` interdit un second
// envoi pour la même signature. La signature est déjà acquise : un échec ici
// ne la touche pas.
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
 * Le nom du planning désigne-t-il ce compte ? Les mots du nom le plus COURT
 * doivent tous se retrouver dans l'autre : « CROIZAT Jean-Marie » au planning
 * désigne le compte « Jean Croizat », et l'inverse (constaté le 21/12/2026 :
 * l'exigence à sens unique envoyait le courriel à tous les responsables). Au
 * moins deux mots en commun : un nom de famille seul a trop d'homonymes.
 */
function memePersonne(planning: string, compte: string): boolean {
  const p = mots(planning);
  const c = mots(compte);
  const [court, long] = p.size <= c.size ? [p, c] : [c, p];
  if (court.size < 2) return false;
  for (const m of court) if (!long.has(m)) return false;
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

/** Racine du site servi (production ou préversion) : les images du courriel y sont. */
const SITE = SUPERVISION.replace(/supervision\.html$/, '');

/**
 * Le courriel en HTML. Mise en page en TABLEAUX et styles en ligne : c'est ce
 * qu'Outlook (moteur de Word) sait afficher ; ni flex, ni grille, ni SVG. Les
 * couleurs sont celles de la charte (marine 213B57, rouge E52A23, crème F1E5D1).
 * Le logo est une image PNG servie par le site : si le client bloque les
 * images, le texte de remplacement et le reste du courriel suffisent.
 */
function courrielHtml(c: {
  etiquette: string;
  quand: string;
  corps: string;
  lien: string;
  bouton: string;
  mention: string;
}): string {
  const lien = html(c.lien);
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:0;background:#F1E5D1">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F1E5D1"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:6px;overflow:hidden;font-family:Calibri,'Segoe UI',Arial,sans-serif;color:#213B57">
<tr><td align="center" style="padding:22px 24px 14px"><img src="${html(SITE)}logos/courriel-logo-long.png" width="240" alt="Tramway du Mont-Blanc" style="display:block;width:240px;max-width:100%;height:auto;border:0"></td></tr>
<tr><td style="height:4px;background:#E52A23;font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td style="background:#213B57;padding:18px 28px;color:#ffffff">
<div style="font-size:13px;letter-spacing:2px;text-transform:uppercase;color:#BDDCF4">Bulletin journalier · ${html(c.etiquette)}</div>
<div style="font-size:22px;font-weight:bold;margin-top:4px">${html(c.quand.charAt(0).toUpperCase() + c.quand.slice(1))}</div>
</td></tr>
<tr><td style="padding:24px 28px 8px;font-size:15px;line-height:1.5">
<p style="margin:0 0 12px">Bonjour,</p>
<p style="margin:0 0 20px">${html(c.corps)}</p>
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#E52A23;border-radius:4px">
<a href="${lien}" style="display:inline-block;padding:12px 22px;color:#ffffff;font-weight:bold;font-size:15px;text-decoration:none">${html(c.bouton)}</a>
</td></tr></table>
<p style="margin:16px 0 0;font-size:12px;color:#708DA4">Le lien ouvre la supervision, derrière votre connexion habituelle.</p>
</td></tr>
<tr><td style="padding:16px 28px 22px;font-size:13px;color:#708DA4;line-height:1.4">${html(c.mention)}</td></tr>
<tr><td style="background:#F7F1E6;border-top:1px solid #E8DCC6;padding:16px 28px;font-size:12px;line-height:1.5;color:#213B57">
<strong>Supervision de l’affichage voyageurs</strong><br>
Tramway du Mont-Blanc — Régie Départementale, Haute-Savoie<br>
<span style="color:#708DA4">Message automatique : merci de ne pas y répondre.</span>
</td></tr>
</table>
</td></tr></table>
</body></html>`;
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

// >>> RÈGLE DU RETOUR — copie de src/core/retour-signature.ts
/** Ce que la règle lit du journal des visas. */
interface LigneVisa {
  id: number;
  evenement: string;
  par: string | null;
}

/**
 * Qui avertir de la DERNIÈRE signature : les comptes qui ont prévenu le
 * responsable depuis la signature d'avant. Une re-signature sans nouvel appel
 * ne prévient donc personne deux fois. Le signataire ne s'écrit pas à
 * lui-même. `null` : aucune signature au journal.
 */
function aAvertir(
  journal: readonly LigneVisa[],
): { signature: number; par: string; adresses: string[] } | null {
  const lignes = [...journal].sort((a, b) => a.id - b.id);
  const signatures = lignes.filter((l) => l.evenement === 'signature');
  const derniere = signatures[signatures.length - 1];
  if (!derniere) return null;
  const avant = signatures[signatures.length - 2]?.id ?? -Infinity;
  const adresse = (l: LigneVisa): string => (l.par ?? '').trim().toLowerCase();
  const par = adresse(derniere);
  const adresses = lignes
    .filter((l) => l.evenement === 'prevenu' && l.id > avant && l.id < derniere.id)
    .map(adresse)
    .filter((a) => a !== '' && a !== par);
  return { signature: derniere.id, par, adresses: [...new Set(adresses)] };
}
// <<< RÈGLE DU RETOUR

/** « 27/12/2026 à 11:46 », heure de Paris. */
function dateHeure(iso: string): string {
  const d = new Date(iso);
  const jour = d.toLocaleDateString('fr-FR', {
    timeZone: 'Europe/Paris',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  const heure = d.toLocaleTimeString('fr-FR', {
    timeZone: 'Europe/Paris',
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${jour} à ${heure}`;
}

/** Le courriel « votre bulletin est signé ». */
function courrielRetour(c: { date: string; signataire: string; le: string; version: number }): {
  sujet: string;
  texte: string;
  html: string;
} {
  const quand = dateLisible(c.date);
  const lien = `${SUPERVISION}?bulletin=${c.date}`;
  const corps = `Le bulletin journalier du ${quand} a été signé par ${c.signataire} le ${dateHeure(c.le)} (version ${c.version}).`;
  const mention =
    'Vous recevez ce message parce que vous avez prévenu le responsable que ce bulletin était prêt.';
  return {
    sujet: `Bulletin journalier du ${quand} : signé`,
    texte: [
      'Bonjour,',
      '',
      corps,
      '',
      `Pour le voir : ${lien}`,
      '',
      mention,
      '',
      'Supervision de l’affichage — Tramway du Mont-Blanc',
    ].join('\n'),
    html: courrielHtml({ etiquette: 'signé', quand, corps, lien, bouton: 'Voir le bulletin', mention }),
  };
}

/** Écrit à qui avait prévenu, une seule fois par signature. */
async function retourSignature(
  admin: ReturnType<typeof createClient>,
  date: string,
  appelant: string,
  entetes: Record<string, string>,
): Promise<Response> {
  const { data: bulletin, error: erreurBulletin } = await admin
    .from('bulletins')
    .select('signe_le, signe_par, signe_nom, version')
    .eq('date', date)
    .maybeSingle();
  if (erreurBulletin) throw new Error(erreurBulletin.message);
  if (!bulletin?.signe_le) return reponse(400, { erreur: 'Ce bulletin n’est pas signé.' }, entetes);

  const { data: journal, error: erreurJournal } = await admin
    .from('bulletins_journal')
    .select('id, evenement, par')
    .eq('date', date)
    .order('id');
  if (erreurJournal) throw new Error(erreurJournal.message);
  const retour = aAvertir((journal ?? []) as LigneVisa[]);
  if (!retour || retour.par !== appelant) {
    return reponse(403, { erreur: 'Seul le signataire déclenche ce courriel.' }, entetes);
  }

  // Seuls les comptes ENCORE actifs : une adresse du journal ne suffit pas.
  const { data: profils, error: erreurProfils } = await admin
    .from('profils')
    .select('nom, email')
    .eq('actif', true);
  if (erreurProfils) throw new Error(erreurProfils.message);
  const cibles = ((profils ?? []) as { nom: string; email: string | null }[]).filter((p) =>
    retour.adresses.includes((p.email ?? '').trim().toLowerCase()),
  );
  if (cibles.length === 0) return reponse(200, { destinataires: [] }, entetes);
  const adresses = [...new Set(cibles.map((c) => c.email!.trim().toLowerCase()))];

  // La ligne AVANT l'envoi : deux appels simultanés ne peuvent pas la poser
  // tous les deux. Sans elle (table absente, base refusée), rien ne part.
  const { error: dejaPose } = await admin
    .from('bulletins_retours')
    .insert({ signature_id: retour.signature, destinataires: adresses });
  if (dejaPose?.code === '23505') return reponse(200, { destinataires: [] }, entetes);
  if (dejaPose) throw new Error(dejaPose.message);

  const c = courrielRetour({
    date,
    signataire: bulletin.signe_nom || bulletin.signe_par || 'un responsable d’exploitation',
    le: bulletin.signe_le,
    version: bulletin.version,
  });
  const echec = await envoyer(adresses, c.sujet, c.texte, c.html);
  if (echec) {
    await admin.from('bulletins_retours').update({ echec }).eq('signature_id', retour.signature);
    return reponse(502, { erreur: `Courriel non envoyé : ${echec}.` }, entetes);
  }
  return reponse(200, { destinataires: cibles.map((p) => p.nom) }, entetes);
}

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

    const { date, signature } = (await req.json()) as { date?: unknown; signature?: unknown };
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return reponse(400, { erreur: 'Date invalide.' }, entetes);
    }
    if (signature === true) {
      const adresse = (appelantAuth.user.email ?? '').trim().toLowerCase();
      return await retourSignature(admin, date, adresse, entetes);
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

    // Le responsable du planning de la VEILLE, s'il a un compte : le bulletin
    // du jour J est préparé et signé à J-1.
    const veille = new Date(`${date}T12:00:00Z`);
    veille.setUTCDate(veille.getUTCDate() - 1);
    const { data: planning } = await admin
      .from('planning_affectations')
      .select('nom, code, rang')
      .eq('date', veille.toISOString().slice(0, 10))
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
    const mention = tous
      ? auPlanning
        ? `Ce message est envoyé à tous les responsables : « ${auPlanning} », inscrit au planning, n’a pas de compte à son nom.`
        : 'Ce message est envoyé à tous les responsables : aucun responsable n’est inscrit au planning la veille.'
      : 'Vous recevez ce message parce que vous êtes inscrit au planning comme responsable la veille de ce bulletin.';
    const texte = [
      'Bonjour,',
      '',
      `Le bulletin journalier du ${quand} est prêt. Il attend la signature d’un responsable d’exploitation.`,
      '',
      `Pour le relire et le signer : ${lien}`,
      '',
      mention,
      '',
      'Supervision de l’affichage — Tramway du Mont-Blanc',
    ].join('\n');

    const corpsHtml = courrielHtml({
      etiquette: 'à signer',
      quand,
      corps:
        'Le bulletin journalier est prêt. Il attend la signature d’un responsable d’exploitation.',
      lien,
      bouton: 'Relire et signer le bulletin',
      mention,
    });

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
