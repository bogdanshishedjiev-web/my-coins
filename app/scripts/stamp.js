// Writes the list of app files and a version made from their contents into sw.js.
// Phones fetch a new version only when this changes, so run it after every edit ("npm test" checks).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
const root = new URL('../public/', import.meta.url);
const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && f.name !== 'sw.js' && !f.name.startsWith('.'))
  .map((f) => `${f.parentPath}/${f.name}`.replace(/\/+/g, '/').slice(root.pathname.length)).sort();
const NUMBER = 'js/version.js', check = process.argv.includes('--check');
const hash = createHash('sha256');
for (const f of files) if (f !== NUMBER) hash.update(f).update(readFileSync(new URL(f, root)));
const mark = hash.digest('hex').slice(0, 12);
const sw = new URL('sw.js', root), old = readFileSync(sw, 'utf8');
// The number people can read out goes up with every change.
if (!check && !old.includes(`const VERSION = '${mark}'`)) {
  const at = new URL(NUMBER, root);
  writeFileSync(at, readFileSync(at, 'utf8').replace(/VERSION = (\d+)/, (_, n) => `VERSION = ${+n + 1}`));
}
const next = old.replace(/^const VERSION = .*$/m, `const VERSION = '${mark}';`).replace(/^const FILES = .*$/m, `const FILES = ${JSON.stringify(Object.fromEntries(files.map((f) => [f === 'index.html' ? './' : f, createHash('sha256').update(readFileSync(new URL(f, root))).digest('base64')])))};`);
if (check) { if (next !== old) { console.error('sw.js is out of date. Run: npm run stamp'); process.exit(1); } } else writeFileSync(sw, next);
