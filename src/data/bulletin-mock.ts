// Bulletin journalier — implémentation de DÉMONSTRATION (docs/01 §2.13).
//
// Module à part, chargé À LA DEMANDE par MockProvider : le mock entre dans
// les bundles des écrans, ce code non. Il refuse ce que la base refuserait :
// lecture `bulletin.lire`, écriture `bulletin` (politiques « roles: planning
// / bulletins / roulements »).
import { ROULEMENTS_INITIAUX } from '../core/roulements';
import { aAvertir } from '../core/retour-signature';
import { aLeDroit } from '../core/roles';
import type {
  AffectationPlanning,
  ResumeBulletin,
  BulletinManuel,
  Role,
  Roulement,
  SaisieBulletin,
  TrainRoulement,
  VisaBulletin,
  LigneJournalBulletin,
  ResultatPrevenir,
} from '../core/types';
import type { EtatMock } from './mock';
import { journaliseVisa, visaTombe } from './visa-mock';

export interface OutilsMock {
  litEtat: () => EtatMock;
  ecritEtat: (etat: EtatMock) => void;
  emailSession: () => string | null;
  roles: () => Role[];
  /** « AAAA-MM-JJ » du jour (Paris) : le verrou définitif en dépend. */
  aujourdhui: () => string;
}

export interface AccesBulletinMock {
  listAffectationsPlanning(du: string, au: string): Promise<AffectationPlanning[]>;
  remplacerAffectationsPlanning(dates: string[], lignes: AffectationPlanning[]): Promise<void>;
  getBulletin(date: string): Promise<SaisieBulletin | null>;
  getBulletinPrecedent(date: string): Promise<SaisieBulletin | null>;
  saveBulletin(b: SaisieBulletin): Promise<void>;
  listResumesBulletins(du: string, au: string): Promise<ResumeBulletin[]>;
  listBulletinsManuels(): Promise<BulletinManuel[]>;
  verserBulletinManuel(m: BulletinManuel, contenu: string): Promise<void>;
  getContenuBulletinManuel(date: string): Promise<string | null>;
  getVisaBulletin(date: string): Promise<VisaBulletin | null>;
  signerBulletin(date: string, contenu: object): Promise<void>;
  retirerSignatureBulletin(date: string): Promise<void>;
  getJournalBulletin(date: string): Promise<LigneJournalBulletin[]>;
  prevenirResponsable(date: string): Promise<ResultatPrevenir>;
  avertirSignature(date: string): Promise<string[]>;
  getMaSignature(): Promise<string | null>;
  saveMaSignature(image: string | null): Promise<void>;
  listRoulements(): Promise<Roulement[]>;
  saveRoulement(
    service: Roulement['service'],
    libelle: string,
    trains: TrainRoulement[],
  ): Promise<void>;
}

const visaVierge = (): VisaBulletin => ({
  version: 1,
  signe_le: null,
  signe_par: null,
  signe_nom: null,
  signature_image: null,
  signe_contenu: null,
});

/** Ce qui compte comme « contenu » pour le visa (miroir de `bulletin_visa`). */
const contenu = (b: SaisieBulletin): string =>
  JSON.stringify([b.service, b.consignes, b.notes_trains, b.lignes_d, b.equipage, b.texte_b]);

export function accesBulletinMock(o: OutilsMock): AccesBulletinMock {
  const exige = (ecriture: boolean): void => {
    if (!aLeDroit(o.roles(), ecriture ? 'bulletin' : 'bulletin.lire')) {
      throw new Error(
        ecriture
          ? 'Droit « bulletin » requis (admin ou supervision).'
          : 'Droit « bulletin.lire » requis.',
      );
    }
  };
  /** Miroir du verrou définitif de `bulletin_visa` : signé + journée commencée (dès minuit). */
  const exigeNonFige = (visa: VisaBulletin, date: string, change: boolean): void => {
    if (change && visa.signe_le && date <= o.aujourdhui()) {
      throw new Error('Bulletin signé d’une journée commencée : il est définitivement verrouillé.');
    }
  };
  const journalise = (
    etat: EtatMock,
    date: string,
    version: number,
    evenement: LigneJournalBulletin['evenement'],
    destinataires: string[] = [],
  ): void => journaliseVisa(etat, o.emailSession(), date, version, evenement, destinataires);
  const exigeSignataire = (): void => {
    if (!aLeDroit(o.roles(), 'bulletin.signer')) {
      throw new Error('Seul un responsable d’exploitation peut signer le bulletin.');
    }
  };
  const roulements = (): Roulement[] =>
    o.litEtat().roulements ?? ROULEMENTS_INITIAUX.map((r) => ({ ...r, trains: [...r.trains] }));

  return {
    async listAffectationsPlanning(du, au) {
      exige(false);
      return (o.litEtat().planning ?? [])
        .filter((a) => a.date >= du && a.date <= au)
        .sort((a, b) => a.date.localeCompare(b.date) || a.rang - b.rang);
    },

    async remplacerAffectationsPlanning(dates, lignes) {
      exige(true);
      const etat = o.litEtat();
      const visees = new Set(dates);
      const importe_le = new Date().toISOString();
      // Miroir de `planning_empreinte` : réimporter le même planning ne retire
      // aucune signature.
      const empreinte = (date: string): string =>
        JSON.stringify(
          (etat.planning ?? [])
            .filter((a) => a.date === date)
            .sort((a, b) => a.rang - b.rang || a.nom.localeCompare(b.nom))
            .map((a) => [a.nom, a.section, a.code, a.formation]),
        );
      const avant = new Map([...visees].map((d) => [d, empreinte(d)]));
      etat.planning = [
        ...(etat.planning ?? []).filter((a) => !visees.has(a.date)),
        ...lignes
          .filter((l) => visees.has(l.date))
          .map((l) => ({ ...l, importe_le, importe_par: o.emailSession() })),
      ];
      for (const d of new Set(lignes.map((l) => l.date))) {
        if (visees.has(d) && avant.get(d) !== empreinte(d)) {
          visaTombe(etat, o.emailSession(), d, o.aujourdhui());
        }
      }
      o.ecritEtat(etat);
    },

    async getBulletin(date) {
      exige(false);
      return o.litEtat().bulletins?.[date] ?? null;
    },

    async getBulletinPrecedent(date) {
      exige(false);
      const bulletins = o.litEtat().bulletins ?? {};
      const derniere = Object.keys(bulletins)
        .filter((d) => d < date)
        .sort()
        .pop();
      return derniere ? (bulletins[derniere] ?? null) : null;
    },

    async saveBulletin(b) {
      exige(true);
      const etat = o.litEtat();
      etat.bulletins ??= {};
      const avant = etat.bulletins[b.date];
      const qui = o.emailSession();
      // Même règle que le déclencheur `bulletin_visa` : modifier le contenu
      // d'un bulletin signé retire la signature et fait monter la version.
      etat.visas ??= {};
      const visa = etat.visas[b.date] ?? visaVierge();
      exigeNonFige(visa, b.date, !!avant && contenu(avant) !== contenu(b));
      if (visa.signe_le && avant && contenu(avant) !== contenu(b)) {
        journalise(etat, b.date, visa.version, 'invalidation');
        etat.visas[b.date] = { ...visaVierge(), version: Math.min(visa.version + 1, 999) };
      } else etat.visas[b.date] = visa;
      etat.bulletins[b.date] = {
        ...b,
        maj_le: new Date().toISOString(),
        maj_par: qui,
        // Même règle que le déclencheur `bulletin_signe`.
        exporte_par:
          b.exporte_le === null
            ? null
            : b.exporte_le !== avant?.exporte_le
              ? qui
              : (avant?.exporte_par ?? null),
      };
      o.ecritEtat(etat);
    },

    async listResumesBulletins(du, au) {
      exige(false);
      const etat = o.litEtat();
      return Object.values(etat.bulletins ?? {})
        .filter((b) => b.date >= du && b.date <= au)
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((b) => {
          const visa = etat.visas?.[b.date] ?? visaVierge();
          return {
            date: b.date,
            version: visa.version,
            signe_le: visa.signe_le,
            signe_nom: visa.signe_nom,
            maj_le: b.maj_le ?? null,
            maj_par: b.maj_par ?? null,
          };
        });
    },

    async listBulletinsManuels() {
      exige(false);
      return Object.keys(o.litEtat().bulletinsManuels ?? {})
        .sort()
        .map((date) => ({ date, fichier: o.litEtat().bulletinsManuels?.[date]?.fichier ?? '' }));
    },

    async verserBulletinManuel(m, contenu) {
      exige(true);
      const etat = o.litEtat();
      if (etat.bulletinsManuels?.[m.date]) {
        throw new Error(`Un bulletin manuel est déjà versé pour le ${m.date}.`);
      }
      etat.bulletinsManuels = {
        ...etat.bulletinsManuels,
        [m.date]: { fichier: m.fichier, contenu },
      };
      o.ecritEtat(etat);
    },

    async getContenuBulletinManuel(date) {
      exige(false);
      return o.litEtat().bulletinsManuels?.[date]?.contenu ?? null;
    },

    async getVisaBulletin(date) {
      exige(false);
      const etat = o.litEtat();
      if (!etat.bulletins?.[date]) return null;
      return etat.visas?.[date] ?? visaVierge();
    },

    async signerBulletin(date, contenuSigne) {
      exigeSignataire();
      const etat = o.litEtat();
      if (!etat.bulletins?.[date]) throw new Error('Bulletin jamais enregistré.');
      exigeNonFige(etat.visas?.[date] ?? visaVierge(), date, true);
      const qui = o.emailSession();
      etat.visas ??= {};
      etat.visas[date] = {
        version: etat.visas[date]?.version ?? 1,
        signe_le: new Date().toISOString(),
        signe_par: qui,
        signe_nom: qui,
        signature_image: (qui && etat.signatures?.[qui]) || null,
        signe_contenu: contenuSigne,
      };
      journalise(etat, date, etat.visas[date].version, 'signature');
      o.ecritEtat(etat);
    },

    async retirerSignatureBulletin(date) {
      exigeSignataire();
      const etat = o.litEtat();
      const visa = etat.visas?.[date];
      if (!visa) return;
      exigeNonFige(visa, date, true);
      if (visa.signe_le) journalise(etat, date, visa.version, 'retrait');
      etat.visas = { ...etat.visas, [date]: { ...visaVierge(), version: visa.version } };
      o.ecritEtat(etat);
    },

    async getJournalBulletin(date) {
      exige(false);
      return (o.litEtat().journal_bulletins ?? []).filter((l) => l.date === date);
    },

    async prevenirResponsable(date) {
      exige(true);
      const etat = o.litEtat();
      if (!etat.bulletins?.[date]) throw new Error('Enregistrez le bulletin avant de prévenir.');
      const visa = etat.visas?.[date] ?? visaVierge();
      if (visa.signe_le) throw new Error('Ce bulletin est déjà signé.');
      // Démonstration : aucun courriel ne part, le geste est seulement inscrit.
      journalise(etat, date, visa.version, 'prevenu', ['responsable@demonstration']);
      o.ecritEtat(etat);
      return { destinataires: ['Responsable (démonstration)'], tous: true };
    },

    async avertirSignature(date) {
      exigeSignataire();
      // Démonstration : aucun courriel ne part.
      const journal = (o.litEtat().journal_bulletins ?? []).filter((l) => l.date === date);
      return aAvertir(journal)?.adresses ?? [];
    },

    async getMaSignature() {
      exige(false);
      const qui = o.emailSession();
      return (qui && o.litEtat().signatures?.[qui]) || null;
    },

    async saveMaSignature(image) {
      exigeSignataire();
      const qui = o.emailSession();
      if (!qui) throw new Error('Session expirée : reconnectez-vous.');
      const etat = o.litEtat();
      etat.signatures ??= {};
      if (image === null) delete etat.signatures[qui];
      else etat.signatures[qui] = image;
      o.ecritEtat(etat);
    },

    async listRoulements() {
      exige(false);
      return roulements();
    },

    async saveRoulement(service, libelle, trains) {
      exige(true);
      const liste = roulements();
      const cible = liste.find((r) => r.service === service && r.libelle === libelle);
      if (!cible) throw new Error(`Roulement « ${libelle} » inconnu pour ce service.`);
      cible.trains = trains;
      cible.maj_le = new Date().toISOString();
      cible.maj_par = o.emailSession();
      const etat = o.litEtat();
      etat.roulements = liste;
      o.ecritEtat(etat);
    },
  };
}
