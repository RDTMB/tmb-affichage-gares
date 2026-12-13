// Bulletin journalier — implémentation de DÉMONSTRATION (docs/01 §2.13).
//
// Module à part, chargé À LA DEMANDE par MockProvider : le mock entre dans
// les bundles des écrans, ce code non. Il refuse ce que la base refuserait :
// lecture `bulletin.lire`, écriture `bulletin` (politiques « roles: planning
// / bulletins / roulements »).
import { ROULEMENTS_INITIAUX } from '../core/roulements';
import { aLeDroit } from '../core/roles';
import type {
  AffectationPlanning,
  Role,
  Roulement,
  SaisieBulletin,
  TrainRoulement,
} from '../core/types';
import type { EtatMock } from './mock';

export interface OutilsMock {
  litEtat: () => EtatMock;
  ecritEtat: (etat: EtatMock) => void;
  emailSession: () => string | null;
  roles: () => Role[];
}

export interface AccesBulletinMock {
  listAffectationsPlanning(du: string, au: string): Promise<AffectationPlanning[]>;
  remplacerAffectationsPlanning(dates: string[], lignes: AffectationPlanning[]): Promise<void>;
  getBulletin(date: string): Promise<SaisieBulletin | null>;
  getBulletinPrecedent(date: string): Promise<SaisieBulletin | null>;
  saveBulletin(b: SaisieBulletin): Promise<void>;
  listRoulements(): Promise<Roulement[]>;
  saveRoulement(
    service: Roulement['service'],
    libelle: string,
    trains: TrainRoulement[],
  ): Promise<void>;
}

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
      etat.planning = [
        ...(etat.planning ?? []).filter((a) => !visees.has(a.date)),
        ...lignes
          .filter((l) => visees.has(l.date))
          .map((l) => ({ ...l, importe_le, importe_par: o.emailSession() })),
      ];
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
