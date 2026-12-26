// Compile `src/liaison/coeur.ts` en un seul fichier pour l'Edge Function
// « liaison-sharepoint ». À relancer (`npm run liaison`) après toute modification
// de src/core qui la concerne ; src/liaison/coeur.test.ts le rappelle.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const racine = fileURLToPath(new URL('..', import.meta.url));

export async function construit() {
  const sorties = await build({
    root: racine,
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    assetsInclude: ['**/*.docx'],
    build: {
      write: false,
      target: 'es2022',
      minify: false,
      lib: { entry: `${racine}src/liaison/coeur.ts`, formats: ['es'], fileName: 'coeur' },
    },
  });
  const sortie = Array.isArray(sorties) ? sorties[0] : sorties;
  const code = sortie.output[0].code;
  return `// FICHIER GÉNÉRÉ par « npm run liaison » — ne pas modifier à la main.\n${code}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(`${racine}supabase/functions/liaison-sharepoint/coeur.js`, await construit());
}
