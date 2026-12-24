// Makes a copy with made-up data for trying the app as a claude.ai page: node scripts/trial.js <new folder>
// Such a page allows no downloads and no offline copy, and has its own security rules.
import { cpSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
const out = process.argv[2], from = new URL('../public/', import.meta.url);
cpSync(from, out, { recursive: true, errorOnExist: true, force: false });
rmSync(`${out}/sw.js`);
rmSync(`${out}/manifest.webmanifest`);
const page = readFileSync(`${out}/index.html`, 'utf8')
  .replace('<html lang="en">', '<html lang="en" data-mode="demo">')
  .replace(/<meta http-equiv="Content-Security-Policy".*>\n/, '')
  .replace(/<link rel="(manifest|icon|apple-touch-icon)".*>\n/g, '')
  .replace('<title>My Coins</title>', '<title>My Coins trial</title>\n<meta name="claude:search" content="A trial of a money tracker app with made-up data. Drag round coins between income, accounts and expenses to record money, see limits, reports, and ask questions with filters or SQL. Similar to CoinKeeper.">');
writeFileSync(`${out}/index.html`, page);
