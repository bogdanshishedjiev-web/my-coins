// Writes the list of app files and a version made from their contents into sw.js.
// Phones fetch a new version only when this changes, so run it after every edit ("npm test" checks).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
const root = new URL('../public/', import.meta.url);
const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && f.name !== 'sw.js' && !f.name.startsWith('.'))
  .map((f) => `${f.parentPath}/${f.name}`.replace(/\/+/g, '/').slice(root.pathname.length)).sort();
const hash = createHash('sha256');
for (const f of files) hash.update(f).update(readFileSync(new URL(f, root)));
const sw = new URL('sw.js', root), old = readFileSync(sw, 'utf8');
const next = old.replace(/^const VERSION = .*$/m, `const VERSION = '${hash.digest('hex').slice(0, 12)}';`).replace(/^const FILES = .*$/m, `const FILES = ${JSON.stringify(['./', ...files.filter((f) => f !== 'index.html')])};`);
if (process.argv.includes('--check')) { if (next !== old) { console.error('sw.js is out of date. Run: npm run stamp'); process.exit(1); } } else writeFileSync(sw, next);
