// L'appli Android lit `appli/version.json` et installe l'APK qu'il nomme. Un
// oubli (empreinte, numéro, fichier) ne se verrait que sur les téléphones,
// par une mise à jour qui échoue ou qui se repropose sans fin.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const DOSSIER = new URL('../../public/appli/', import.meta.url);
const gradle = readFileSync(new URL('../../android/app/build.gradle', import.meta.url), 'utf8');
const publiee = JSON.parse(readFileSync(new URL('version.json', DOSSIER), 'utf8')) as {
  versionCode: number;
  versionName: string;
  apk: string;
  sha256: string;
};

describe('mise à jour de l’appli Android : public/appli/', () => {
  it('annonce la version compilée par android/app/build.gradle', () => {
    expect(publiee.versionCode).toBe(Number(/versionCode (\d+)/.exec(gradle)?.[1]));
    expect(publiee.versionName).toBe(/versionName '([^']+)'/.exec(gradle)?.[1]);
  });

  it('nomme la seule APK du dossier, d’un nom que l’appli accepte', () => {
    expect(publiee.apk).toBe(`TMB-Supervision-${publiee.versionName}.apk`);
    expect(publiee.apk).toMatch(/^[A-Za-z0-9._-]+\.apk$/);
    expect(readdirSync(DOSSIER).filter((f) => f.endsWith('.apk'))).toEqual([publiee.apk]);
  });

  it('porte l’empreinte de cette APK', () => {
    const octets = readFileSync(new URL(publiee.apk, DOSSIER));
    expect(publiee.sha256).toBe(createHash('sha256').update(octets).digest('hex'));
  });
});
