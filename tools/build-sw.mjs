// Writes the file list and a content hash into sw.js. Run `npm run build` after changing any app file:
// a new hash is what makes installed phones notice an update. A unit test fails if this was forgotten.
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const walk = (d) => readdirSync(join(root, d)).sort().flatMap((f) => { const p = `${d}/${f}`; return statSync(join(root, p)).isDirectory() ? walk(p) : [p]; });
// The opening images are fetched by iOS itself when the app is added to the home screen.
export function manifest() {
  const files = ['index.html', 'manifest.webmanifest', ...walk('css'), ...walk('js'), ...walk('icons').filter((f) => f.endsWith('.png') && !f.includes('/splash/'))];
  const h = createHash('sha256');
  for (const f of files) h.update(f).update('\0').update(readFileSync(join(root, f))).update('\0');
  return { version: h.digest('hex').slice(0, 12), files };
}
export function apply(src) {
  const { version, files } = manifest();
  return src.replace(/const VERSION = .*;/, `const VERSION = '${version}';`).replace(/const FILES = \[[^\]]*\];/, `const FILES = [\n${files.map((f) => `  './${f}',`).join('\n')}\n];`);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const p = join(root, 'sw.js');
  writeFileSync(p, apply(readFileSync(p, 'utf8')));
  console.log(`sw.js version ${manifest().version}`);
}
