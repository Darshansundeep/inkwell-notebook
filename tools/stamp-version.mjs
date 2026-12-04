// Vercel build step: stamps the deploy version into the app so installed copies get "Update now".
import fs from 'node:fs';
const sha = (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7);
const version = process.env.INKWELL_VERSION || (sha ? `beta-${sha}` : `beta-${Date.now().toString(36)}`);
for (const f of ['web/sw.js', 'web/js/version.js']) fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replaceAll('__VERSION__', version));
console.log('Stamped version', version);
