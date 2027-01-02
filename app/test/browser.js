// Uses the app like a person would, in a real browser with real touch events. Needs Playwright.
// Run: npm run test:browser          Pictures: SHOTS=/some/folder npm run test:browser
import { createRequire } from 'node:module';
import { AsyncLocalStorage } from 'node:async_hooks';
import assert from 'node:assert/strict';
import { server } from '../scripts/serve.js';
import { FakeGoogle } from './fake-google.js';
import { FILE } from './coinkeeper-sample.js';
import { parseCsv } from '../public/js/csv.js';
import { splitCoinKeeper, readCoinKeeper } from '../public/js/coinkeeper.js';
import { STARTERS, cleanSettings } from '../public/js/core.js';
const { chromium } = createRequire(import.meta.url)('playwright');

await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const URL_ = `http://localhost:${server.address().port}/`, shots = process.env.SHOTS;
const browser = await chromium.launch();
const only = process.argv[2];
let failed = 0;

const jobs = [];
const errorsNow = new AsyncLocalStorage();

async function open({ query = '', phone = true, context, setup } = {}) {
  context ??= await browser.newContext(phone ? { viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, locale: 'en-GB' } : { viewport: { width: 1280, height: 800 }, locale: 'en-GB' });
  const page = await context.newPage(), errors = errorsNow.getStore();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  if (setup) await setup(page);
  await page.goto(URL_ + query);
  await page.waitForSelector('.coin');
  const cdp = await context.newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const at = async (sel) => { const b = await page.locator(sel).first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const finger = async (a, b, { hold = 0, steps = 8 } = {}) => {
    await touch('touchStart', ...a);
    if (hold) await page.waitForTimeout(hold);
    for (let i = 1; i <= steps; i++) { await touch('touchMove', a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps); await page.waitForTimeout(12); }
    await touch('touchEnd');
    await page.waitForTimeout(120);
  };
  return { page, context, at, finger, touch, disc: (name) => at(`.coin[aria-label^="${name},"] .disc`), shot: async (n) => shots && page.screenshot({ path: `${shots}/${n}.png` }), keys: async (s) => { for (const c of s) await page.click(`.entry .keys button[aria-label="${c === ',' ? 'Decimal comma' : c}"]`); }, tab: (n) => page.click(`#tabs [data-page=${n}]`), text: (s) => page.locator(s).first().innerText() };
}
function test(name, job) { if (!only || name.includes(only)) jobs.push([name, job]); }
async function run([name, job]) {
  const errors = [];
  try { await errorsNow.run(errors, () => job(errors)); assert.deepEqual(errors, []); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n    ', [e.message, e.stack.match(/browser\.js:\d+/g)?.at(-1), ...errors].join('\n').split('\n').slice(0, 14).join('\n     ')); }
}

test('drag by touch, amount, limit ring, edit, swipe, undo', async () => {
  const a = await open();
  await a.finger(await a.disc('Bank card'), await a.disc('Food'));
  assert.match(await a.text('.entry h2'), /New record/);
  await a.keys('24,50');
  assert.match(await a.text('.amount'), /24\.50|24,50/);
  await a.page.click('.entry .actions .primary');
  await a.page.waitForSelector('.entry', { state: 'detached' });
  assert.match(await a.text('.coin[aria-label^="Food,"] b'), /€24\.50/);
  assert.match(await a.text('.coin[aria-label^="Bank card,"] b'), /−€24\.50/);
  // Income can't go onto an expense.
  await a.page.click('[data-low=income]');
  await a.finger(await a.disc('Cash'), await a.disc('Salary'));
  assert.match(await a.text('.toast'), /can't go from Cash to Salary/);
  await a.finger(await a.disc('Salary'), await a.disc('Cash'));
  await a.keys('100'); await a.page.click('.entry .actions .primary');
  await a.tab('records');
  assert.equal(await a.page.locator('.swipe').count(), 2);
  await a.page.locator('.row', { hasText: 'Food' }).tap();
  await a.keys('30'); await a.page.click('.entry .actions .primary');
  await a.page.waitForSelector('.row:has-text("€30.00")');
  const r = await a.at('.row:has-text("Food")');
  await a.finger(r, [r[0] - 130, r[1]]);
  await a.page.waitForTimeout(250);
  await a.page.mouse.click(350, r[1]);
  await a.page.waitForFunction(() => document.querySelectorAll('.swipe').length === 1);
  await a.page.click('.toast button');
  await a.page.waitForFunction(() => document.querySelectorAll('.swipe').length === 2);
  await a.page.reload(); await a.page.waitForSelector('.coin');
  assert.match(await a.text('.coin[aria-label^="Food,"] b'), /€30/);
  await a.context.close();
});

test('hold and move changes the order, a move up over expenses does nothing', async () => {
  const a = await open();
  await a.finger(await a.disc('Food'), await a.disc('Home'), { hold: 600 });
  const names = await a.page.locator('.coin.expense .name').allInnerTexts();
  assert.deepEqual(names.slice(0, 3), ['Transport', 'Home', 'Food']);
  assert.equal(await a.page.locator('dialog').count(), 0);
  const s = await a.disc('Shopping');
  await a.finger(s, [s[0], s[1] - 250], { steps: 20 });
  assert.equal(await a.page.locator('.ghost, dialog').count(), 0);
  await a.context.close();
});

test('coins: new, limit, rename, no lost limit, delete or hide', async () => {
  const a = await open();
  await a.page.click('[aria-label="Change expenses"]'); await a.page.click('button:text-is("Add expense category")');
  await a.page.fill('#coin-name', '<b>Pets</b>'); await a.page.fill('#coin-limit', '50');
  await a.page.click('dialog:last-of-type .primary');
  await a.page.locator('.panel header button').last().click(); await a.page.click('[aria-label="Next expenses"]');
  await a.page.waitForSelector('.coin[aria-label^="<b>Pets</b>"]');
  await a.finger(await a.disc('Cash'), await a.disc('<b>Pets</b>'));
  await a.keys('60'); await a.page.click('.entry .actions .primary');
  await a.page.locator('.coin[aria-label^="<b>Pets</b>"]').tap();
  assert.match(await a.text('.coin-head small'), /€10\.00 over the limit/);
  await a.page.click('.panel .actions button:has-text("Edit")');
  assert.equal(await a.page.inputValue('#coin-limit'), '50');
  await a.page.fill('#coin-name', 'Pets');
  await a.page.click('dialog:last-of-type .primary');
  await a.page.waitForFunction(() => document.querySelector('.panel h2')?.textContent === 'Pets');
  await a.page.click('.panel .actions button:has-text("Edit")');
  await a.page.click('.danger:has-text("Hide")');
  await a.page.waitForFunction(() => !document.querySelector('.coin[aria-label^="Pets"]'));
  await a.page.click('[aria-label=Settings]');
  assert.match(await a.page.locator('.pick').innerText(), /Pets/);
  await a.context.close();
});

test('plans: a future day waits, adding moves it on', async () => {
  const a = await open({ query: '?demo' });
  await a.shot('coins');
  assert.match(await a.page.locator('.notice').first().innerText(), /1 planned/);
  await a.tab('records'); await a.shot('records');
  assert.equal(await a.page.locator('.plan').count(), 2);
  await a.page.click('.plan:has-text("Music") .primary');
  await a.page.waitForFunction(() => document.querySelectorAll('.plan').length === 1);
  await a.page.fill('input[type=search]', 'music');
  await a.page.waitForFunction(() => document.querySelectorAll('.swipe').length === 1);
  await a.context.close();
});

test('reports, filters, SQL and saved queries', async () => {
  const a = await open({ query: '?demo' });
  await a.page.locator('.coin[aria-label^="Food"]').tap(); await a.page.waitForTimeout(250); await a.shot('coin'); await a.page.click('.panel header button');
  await a.finger(await a.disc('Bank card'), await a.disc('Food')); await a.page.waitForTimeout(250); await a.keys('24,50'); await a.shot('amount'); await a.page.click('.entry header button');
  await a.tab('reports'); await a.shot('reports');
  assert.equal(await a.page.locator('.chart button').count(), 12);
  for (const u of ['Week', 'Year', 'Any dates', 'Month']) await a.page.click(`.chip:text-is("${u}")`);
  await a.page.click('.link:has-text("Table")');
  assert.equal(await a.page.locator('tbody tr').count(), 12);
  await a.page.click('.chip:text-is("By tag")');
  assert.match(await a.page.locator('.share').first().innerText(), /#|No tag/);
  await a.tab('queries');
  await a.page.waitForSelector('tbody tr'); await a.shot('queries');
  assert.match(await a.page.locator('tbody').innerText(), /Food\s+€/);
  await a.page.click('.chip:text-is("SQL")');
  const ask = async (sql) => { await a.page.fill('#sql', sql); await a.page.click('.actions .primary'); await a.page.waitForTimeout(400); return a.page.locator('[aria-live=polite]').last().innerText(); };
  assert.match(await ask("SELECT month, SUM(amount) FROM records WHERE type = 'Expense' AND category IN ('Food','Shopping') AND amount > 20 GROUP BY month"), /12 rows[\s\S]*€/);
  assert.match(await ask('DELETE FROM records'), /readonly|read.?only/i);
  assert.match(await ask('SELEC 1'), /syntax/);
  assert.match(await ask("SELECT COUNT(*) FROM records"), /1 row/);
  await a.page.click('button:text-is("Save query")'); await a.page.fill('#query-name', 'My count'); await a.page.click('.panel .primary');
  await a.page.click('.chip:text-is("Saved")');
  assert.equal(await a.page.locator('.saved').count(), 3);
  await a.page.click('.saved button:has-text("Food by month")');
  await a.page.waitForSelector('tbody tr');
  assert.equal(await a.page.locator('tbody tr').count(), 12);
  await a.context.close();
});

test('a question that never ends is stopped', async () => {
  const a = await open({ query: '?demo' });
  await a.tab('queries'); await a.page.click('.chip:text-is("SQL")');
  await a.page.fill('#sql', 'WITH RECURSIVE x(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM x) SELECT MAX(n) FROM x'); await a.page.click('.actions .primary');
  await a.page.waitForSelector('text=stopped', { timeout: 14000 });
  await a.page.fill('#sql', 'SELECT 41+1 AS answer'); await a.page.click('.actions .primary');
  await a.page.waitForSelector('td:text-is("42")');
  await a.context.close();
});

test('import with preview, undo, backup and restore', async () => {
  const a = await open();
  const settings = () => a.page.click('[aria-label=Settings]');
  await settings(); await a.page.click('button:has-text("Import a file")');
  const csv = 'Date,Type,Account,Category,Amount,Currency\n01/12/2026,Income,Cash,Salary,1000,EUR\n02/12/2026,Expense,Cash,Rent,"19,56",BGN\n31/02/2026,Expense,Cash,Rent,5,EUR\n03/12/2026,Expense,Dollars,Food,10,USD\n';
  await a.page.setInputFiles('#import-file', { name: 'fake.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await a.page.waitForSelector('text=2 new records');
  await a.page.fill('input[placeholder^="For example"]', '0,9'); await a.page.keyboard.press('Tab');
  await a.page.waitForSelector('text=3 new records'); await a.shot('import');
  await a.page.click('button:text-is("Import 3")');
  await a.page.waitForSelector('text=3 records imported');
  const file = async (label) => { const [d] = await Promise.all([a.page.waitForEvent('download'), a.page.click(`button:has-text("${label}")`)]); const s = await d.createReadStream(); let t = ''; for await (const c of s) t += c; return t; };
  const backup = await file('Save a full backup');
  assert.equal(JSON.parse(backup).records.length, 3);
  assert.match(await file('Download records as a table'), /2026-12-02,Expense,Cash,Rent,10,EUR/);
  await a.page.click('.panel header button');
  assert.match(await a.text('.coin[aria-label^="Cash,"] b'), /€990/);
  await a.tab('records');
  await a.page.locator('.row:has-text("Rent")').tap(); await a.page.click('.entry .danger');
  await a.page.waitForFunction(() => document.querySelectorAll('.swipe').length === 2);
  await a.tab('coins'); await settings();
  await a.page.setInputFiles('#restore-file', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(backup) });
  await a.page.click('button:text-is("Restore")');
  await a.page.waitForSelector('text=1 things put back');
  await a.context.close();
});

test('a full CoinKeeper file: preview, choices, undo', async () => {
  const a = await open();
  await a.page.click('[aria-label=Settings]'); await a.page.click('button:has-text("Import a file")');
  await a.page.setInputFiles('#import-file', { name: 'fake.csv', mimeType: 'text/csv', buffer: Buffer.from(FILE) });
  await a.page.waitForSelector('text=7 new records');
  await a.page.waitForSelector("text=match CoinKeeper's own");
  const purse = a.page.locator('label.line:has-text("Purse") input');
  await purse.uncheck(); await purse.check();
  await a.page.waitForSelector('text=Food лв'); await a.shot('coinkeeper');
  await a.page.click('button:text-is("Import 7")');
  await a.page.waitForSelector('text=7 records imported');
  await a.page.click('.toast button'); await a.page.click('.panel header button');
  await a.page.waitForSelector('.coin[aria-label^="Cash,"]');
  assert.equal(await a.page.locator('.coin[aria-label^="Purse"]').count(), 0);
  await a.page.click('[aria-label=Settings]'); await a.page.click('button:has-text("Import a file")');
  await a.page.setInputFiles('#import-file', { name: 'fake.csv', mimeType: 'text/csv', buffer: Buffer.from(FILE) });
  await a.page.click('button:text-is("Import 7")'); await a.page.waitForSelector('text=7 records imported');
  await a.page.click('.panel header button');
  assert.match(await a.text('.coin[aria-label^="Purse,"] b'), /€1,450/);
  assert.equal(await a.page.locator('.coin[aria-label^="Cash,"]').count(), 0);
  await a.context.close();
});

test('old categories go back to leva, with undo', async () => {
  const a = await open(), was = readCoinKeeper(splitCoinKeeper(parseCsv(FILE)), {}, STARTERS, [], cleanSettings({}));
  await a.page.click('[aria-label=Settings]');
  const backup = { app: 'my-coins', version: 1, made: '2026-12-28', coins: [...was.coins, ...was.aside], records: was.records, repeats: [], queries: [], settings: [was.settings] };
  await a.page.setInputFiles('#restore-file', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await a.page.click('button:text-is("Restore")'); await a.page.waitForSelector('text=things put back');
  const again = async () => { await a.page.click('button:has-text("Import a file")'); await a.page.setInputFiles('#import-file', { name: 'fake.csv', mimeType: 'text/csv', buffer: Buffer.from(FILE) }); };
  const hidden = (name) => a.page.locator('.pick button', { hasText: new RegExp(`${name}$`) }).count();
  await again(); await a.page.waitForSelector('text=Put old categories back in leva'); await a.shot('correct');
  await a.page.click('button:text-is("Correct 4")'); await a.page.waitForSelector('text=4 records corrected');
  assert.deepEqual([await hidden('Food лв'), await hidden('Snacks')], [1, 0]);
  await a.page.click('.toast button'); await a.page.waitForFunction(() => ![...document.querySelectorAll('.pick button')].some((x) => x.textContent.endsWith('Food лв')));
  assert.equal(await hidden('Snacks'), 1);
  await again(); await a.page.click('button:text-is("Correct 4")'); await a.page.waitForSelector('text=4 records corrected');
  await again(); await a.page.waitForSelector('text=0 new records');
  await a.context.close();
});

test('two parts that turn by themselves, both in sight, and an order without dragging', async () => {
  for (const [width, height] of [[360, 640], [390, 800], [800, 1200]]) {
    const a = await open({ context: await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, locale: 'en-GB' }) });
    const make = (kind, n, name) => Array.from({ length: n }, (_, i) => ({ id: `${kind}${i}`, kind, name: `${name} ${i + 1}`, currency: 'EUR', icon: kind === 'account' ? 'wallet' : 'bag', start: kind === 'account' ? 10000 * (i + 1) : 0, order: 20 + i }));
    const day = await a.page.evaluate(() => new Date().toISOString().slice(0, 10));
    const coins = [...make('account', 19, 'Account'), ...make('expense', 14, 'Category')];
    const records = [1, 2].map((i) => ({ id: `r${i}`, date: day, from: 'account17', to: 'expense12', amount: 100, toAmount: 100, tags: [], note: '' }));
    await a.page.click('[aria-label=Settings]');
    await a.page.setInputFiles('#restore-file', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'my-coins', version: 1, coins, records, repeats: [], queries: [], settings: [] })) });
    await a.page.click('button:text-is("Restore")'); await a.page.waitForSelector('text=things put back'); await a.page.click('.panel header button');
    const names = (kind) => a.page.locator(`.coin.${kind}:visible .name`).allInnerTexts(), total = await a.text('.top .mid b');
    await a.page.waitForSelector('.toast', { state: 'detached' });
    assert.ok(await a.page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1), `${width}: no scrolling`);
    const [accounts, expenses] = [await names('account'), await names('expense')];
    assert.ok(accounts.length >= 4 && expenses.length >= 4, `${width}: both in sight`);
    await a.shot(`parts-${width}`);
    // One part turns, the other stays. Turning on from the last part comes back to the first.
    if (width === 800) { assert.deepEqual([accounts.length, expenses.length], [21, 22]); await a.context.close(); continue; } // a tablet has room for all
    const low = (await a.at('.kinds'))[1];
    await a.page.tap('[aria-label="Next accounts"]');
    assert.notDeepEqual(await names('account'), accounts); assert.deepEqual(await names('expense'), expenses);
    const parts = +(await a.text('[data-kind=account] .count')).split(' of ')[1];
    for (let i = 1; i < parts; i++) { assert.equal((await a.at('.kinds'))[1], low, 'the lower part stays in place'); await a.page.tap('[aria-label="Next accounts"]'); }
    assert.deepEqual(await names('account'), accounts); assert.equal((await a.at('.kinds'))[1], low);
    if (width === 390) {
      // A swipe over the expenses turns them.
      const [x, y] = await a.disc('Food');
      await a.finger([x + 200, y], [x + 20, y]);
      assert.notDeepEqual(await names('expense'), expenses); assert.equal(await a.page.locator('dialog, .ghost').count(), 0);
      await a.finger([x + 20, y], [x + 200, y]); assert.deepEqual(await names('expense'), expenses);
      // Holding a coin on the arrow turns the part, then it can be dropped there.
      const from = await a.disc('Cash'), next = await a.at('[aria-label="Next expenses"]');
      await a.touch('touchStart', ...from); await a.touch('touchMove', from[0] + 20, from[1] + 20); await a.touch('touchMove', ...next);
      await a.page.waitForTimeout(800);
      const there = await a.page.locator('.coin.expense:visible .disc').first().boundingBox();
      await a.touch('touchMove', there.x + 20, there.y + 20); await a.touch('touchEnd');
      await a.page.waitForSelector('.entry'); assert.match(await a.text('.entry'), /Cash/); await a.page.keyboard.press('Escape'); await a.page.waitForSelector('.entry', { state: 'detached' });
      // Order: most used first with undo, and arrows.
      await a.page.tap('[aria-label="Change accounts"]'); await a.page.waitForTimeout(400); await a.shot('order');
      const list = () => a.page.locator('.order-name').allInnerTexts(), before = await list();
      await a.page.tap('button:text-is("Most used first")'); assert.equal((await list())[0], 'Account 18');
      await a.page.tap('.toast button'); assert.deepEqual(await list(), before);
      await a.page.tap('[aria-label="Move Bank card up"]'); assert.deepEqual((await list()).slice(0, 2), ['Bank card', 'Cash']);
      await a.page.click('.panel header button');
      assert.equal((await names('account'))[0], 'Bank card');
    }
    assert.equal(await a.text('.top .mid b'), total);
    await a.context.close();
  }
});

test('PIN locks, a wrong one does not open', async () => {
  const a = await open();
  await a.page.click('[aria-label=Settings]'); await a.page.click('button:has-text("Set a PIN")');
  await a.page.fill('#pin-a', '4821'); await a.page.fill('#pin-b', '4821'); await a.page.click('dialog:last-of-type .primary');
  await a.page.waitForSelector('text=Remove PIN');
  await a.page.reload(); await a.page.waitForSelector('.lock'); await a.shot('lock');
  const type = async (p) => { for (const c of p) await a.page.click(`.lock [aria-label="${c}"]`); await a.page.click('.lock [aria-label=Open]'); };
  await type('1111'); await a.page.waitForSelector('text=Wrong PIN');
  await a.page.keyboard.press('Escape'); await a.page.keyboard.press('Escape');
  await a.page.waitForTimeout(200);
  assert.equal(await a.page.locator('.lock[open]').count(), 1);
  await type('4821'); await a.page.waitForSelector('.lock', { state: 'detached' });
  await a.context.close();
});

test('two devices share one Sheet, with sign-in, offline and expiry', async (errors) => {
  const g = new FakeGoogle(), rows = async (n) => { for (let i = 0; i < 80 && g.tab('Records').rows.length !== n; i++) await new Promise((ok) => setTimeout(ok, 100)); assert.equal(g.tab('Records').rows.length, n); };
  let expired = false;
  const setup = async (page) => {
    await page.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const GOOGLE_CLIENT_ID = 'test', GOOGLE_RETURN = '';" }));
    await page.route('https://accounts.google.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: "window.google={accounts:{oauth2:{initTokenClient:(o)=>({requestAccessToken(){setTimeout(()=>o.callback({access_token:'t',expires_in:'3599',scope:o.scope}),20)}}),hasGrantedAllScopes:()=>true}}};" }));
    await page.route(/googleapis\.com/, async (r) => {
      const q = r.request();
      if (expired) return r.fulfill({ status: 401, json: { error: { message: 'expired' } }, headers: { 'access-control-allow-origin': '*' } });
      try { await r.fulfill({ json: await g.request(q.url(), q.postDataJSON(), q.method()), headers: { 'access-control-allow-origin': '*' } }); } catch (e) { errors.push(`fake google: ${e.message}`); await r.fulfill({ status: 400, json: { error: { message: e.message } }, headers: { 'access-control-allow-origin': '*' } }); }
    });
  };
  // The offline copy of the app would skip the replaced config, so it is left out here.
  const context = () => browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true, serviceWorkers: 'block', locale: 'en-GB' });
  const a = await open({ setup, context: await context() });
  await a.page.click('[aria-label=Settings]'); await a.page.click('button:has-text("Connect to Google")');
  await a.page.waitForSelector('text=Everything is in your Sheet'); await a.page.click('.panel header button');
  await a.finger(await a.disc('Bank card'), await a.disc('Food')); await a.keys('12'); await a.page.click('.entry .actions .primary');
  await a.page.waitForSelector('.cloud.ok', { timeout: 8000 });
  await rows(2);
  const b = await open({ setup, context: await context() });
  await b.page.click('[aria-label=Settings]'); await b.page.click('button:has-text("Connect to Google")');
  await b.page.waitForSelector('text=Everything is in your Sheet'); await b.page.click('.panel header button');
  assert.match(await b.text('.coin[aria-label^="Food,"] b'), /€12/);
  assert.equal(g.files.size, 1);
  await a.context.setOffline(true);
  await a.finger(await a.disc('Bank card'), await a.disc('Food')); await a.keys('3'); await a.page.click('.entry .actions .primary');
  await a.page.waitForSelector('.cloud.wait:has-text("1")');
  await a.context.setOffline(false);
  await a.page.waitForSelector('.cloud.ok', { timeout: 8000 });
  await rows(3);
  expired = true;
  await a.finger(await a.disc('Bank card'), await a.disc('Food')); await a.keys('4'); await a.page.click('.entry .actions .primary');
  await a.page.waitForSelector('.cloud.tap', { timeout: 8000 });
  errors.length = 0; // the browser notes the refused request
  expired = false;
  await a.page.click('.cloud.tap');
  await a.page.waitForSelector('.cloud.ok', { timeout: 8000 });
  await rows(4);
  await a.context.close(); await b.context.close();
});

test('opens without internet once visited', async () => {
  const a = await open();
  await a.page.evaluate(() => navigator.serviceWorker.ready);
  await a.page.reload(); await a.page.waitForSelector('.coin');
  await a.context.setOffline(true);
  await a.page.reload(); await a.page.waitForSelector('.coin');
  await a.tab('queries'); await a.page.waitForSelector('text=rows');
  await a.context.close();
});

test('a new version opens by itself, and a mix of old and new files never does', async (errors) => {
  // The app as it is, and the same app one version later.
  const { createServer } = await import('node:http'), { createHash } = await import('node:crypto');
  const get = async (f) => (await fetch(URL_ + f)).text();
  const oldSw = await get('sw.js'), oldNumber = await get('js/version.js'), newNumber = oldNumber.replace(/VERSION = \d+/, 'VERSION = 9999');
  const sum = (t) => createHash('sha256').update(t).digest('base64');
  const swap = { sw: oldSw, number: oldNumber };
  const s = createServer(async (q, r) => {
    const path = q.url.split('?')[0], own = { '/sw.js': swap.sw, '/js/version.js': swap.number }[path];
    const b = await fetch(URL_ + q.url.slice(1));
    r.writeHead(b.status, { 'Content-Type': b.headers.get('content-type') ?? 'text/plain' }).end(own ?? Buffer.from(await b.arrayBuffer()));
  });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const context = await browser.newContext(), page = await context.newPage();
  page.setDefaultTimeout(8000);
  const version = async () => { await page.click('[aria-label=Settings]'); const t = await page.locator('text=My Coins, version').innerText(); await page.click('.panel header button'); return t; };
  await page.goto(`http://localhost:${s.address().port}/`); await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); await page.waitForSelector('.coin');
  const before = await version();
  swap.sw = oldSw.replace(/const VERSION = '\w+'/, "const VERSION = 'later'").replace(sum(oldNumber), sum(newNumber));
  assert.notEqual(swap.sw, oldSw);
  await page.reload(); await page.waitForSelector('.coin'); await page.waitForTimeout(1500);
  await page.reload(); await page.waitForSelector('.coin');
  assert.equal(await version(), before); // the number file was still the old one
  swap.number = newNumber;
  // The app has been open for a while, so it does not open again by itself. The first page then says it clearly.
  await page.evaluate(() => { const real = performance.now.bind(performance); performance.now = () => real() + 60000; });
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
  await page.waitForFunction(async () => (await caches.keys()).join() === 'my-coins-later');
  await page.click('.new-version'); await page.waitForTimeout(300); await page.waitForSelector('.coin');
  assert.match(await version(), /version 9999/);
  await context.close(); s.close();
});

test('computer size, mouse and keyboard', async () => {
  const a = await open({ query: '?demo', phone: false });
  await a.shot('desktop');
  const [x, y] = await a.disc('Cash'), [u, v] = await a.disc('Food');
  await a.page.mouse.move(x, y); await a.page.mouse.down(); await a.page.mouse.move(u, v, { steps: 6 }); await a.shot('desktop-drag'); await a.page.mouse.up();
  await a.page.keyboard.type('7.25'); await a.page.keyboard.press('Enter');
  await a.page.waitForSelector('text=€7.25 saved');
  await a.context.close();
});

test('tags and notes: add, find, rename, delete', async () => {
  const a = await open();
  const spend = async (coin, amount) => { await a.finger(await a.disc('Bank card'), await a.disc(coin)); await a.keys(amount); };
  await spend('Food', '10');
  await a.page.fill('[aria-label="New tag"]', 'holiday');
  await a.page.click('[aria-label="Add this tag"]');
  await a.page.waitForSelector('.entry .chip[aria-pressed=true]:text-is("#holiday")');
  await a.page.fill('[aria-label="New tag"]', 'kids'); // left in the box: one tap on Done still keeps it
  await a.page.fill('[aria-label="Note"]', 'Lunch by the sea, with a long note that needs more than one line');
  await a.shot('entry-tags');
  await a.page.tap('.entry .actions .primary');
  await a.page.waitForSelector('.entry', { state: 'detached' });
  await spend('Fun', '7');
  await a.page.fill('[aria-label="New tag"]', 'hol');
  await a.page.tap('.entry .chip:text-is("#holiday")');
  await a.page.tap('.entry .actions .primary');
  await a.page.waitForSelector('.entry', { state: 'detached' });
  await a.tab('records');
  assert.deepEqual(await a.page.locator('.row', { hasText: 'Food' }).locator('.pills i').allInnerTexts(), ['#holiday', '#kids']);
  assert.match(await a.text('.row .note'), /Lunch by the sea/);
  await a.shot('records-tags');
  await a.page.tap('.tags .chip:text-is("#kids")');
  assert.equal(await a.page.locator('.swipe').count(), 1);
  await a.page.tap('.tags .chip:text-is("Any tag")');
  await a.page.click('[aria-label="Tags"]');
  assert.match(await a.text('.tag-row'), /#holiday\s+2 records\s+€17/);
  await a.shot('tags');
  await a.page.tap('.tag-row:has-text("#kids")');
  await a.page.fill('#tag-name', 'Holiday');
  await a.page.tap('.small .primary');
  await a.page.click('.small .primary:text-is("Join")');
  await a.page.waitForFunction(() => document.querySelectorAll('.tag-row').length === 1);
  await a.page.click('.toast button');
  await a.page.waitForFunction(() => document.querySelectorAll('.tag-row').length === 2);
  await a.page.tap('.tag-row:has-text("#holiday")');
  await a.page.tap('text="Show its records"');
  await a.page.waitForFunction(() => !document.querySelector('dialog[open]') && document.querySelectorAll('.swipe').length === 2);
  await a.page.reload(); await a.page.waitForSelector('.coin');
  await a.page.click('[aria-label="Settings"]'); await a.page.click('.stack button:text-is("Tags")');
  await a.page.tap('.tag-row:has-text("#kids")');
  await a.page.tap('.small .danger'); await a.page.click('.small .danger:text-is("Delete") >> nth=-1');
  await a.page.waitForFunction(() => document.querySelectorAll('.tag-row').length === 1);
  await a.context.close();
});

test('what is being typed survives closing the app, and a wrong tap', async () => {
  const a = await open(), field = () => a.page.locator('.entry .amount').first().innerText();
  await a.finger(await a.disc('Bank card'), await a.disc('Food'));
  await a.keys('24,5'); await a.page.fill('[aria-label="Note"]', 'half done');
  await a.context.setOffline(true); await a.page.close({ runBeforeUnload: false });
  await a.context.setOffline(false);
  const b = await open({ context: a.context });
  await b.page.waitForSelector('.entry');
  assert.match(await b.text('.entry .amount'), /24\.5/);
  assert.equal(await b.page.inputValue('[aria-label="Note"]'), 'half done');
  await b.page.click('.entry header button'); // closed by mistake
  await b.page.click('.toast button:text-is("Bring it back")');
  assert.match(await b.text('.entry .amount'), /24\.5/);
  await b.page.click('.entry .actions .primary'); await b.page.waitForSelector('.entry', { state: 'detached' });
  await b.page.reload(); await b.page.waitForSelector('.coin'); await b.page.waitForTimeout(300);
  assert.equal(await b.page.locator('.entry').count(), 0);
  assert.match(await b.text('.coin[aria-label^="Food,"] b'), /€24\.50/);
  await a.context.close();
});

test('all tags can be chosen, and each day has a clear heading in one category', async () => {
  const a = await open();
  await a.page.evaluate(() => new Promise((ok) => { const q = indexedDB.open('my-coins'); q.onsuccess = () => { const t = q.result.transaction('entries', 'readwrite'), s = t.objectStore('entries'), g = s.getAll();
    g.onsuccess = () => { const id = (n) => g.result.find((e) => e.data?.name === n).id; for (let i = 0; i < 30; i++) s.put({ key: `records/t${i}`, table: 'records', id: `t${i}`, rev: 1, dirty: true, deleted: false, synced: false, data: { id: `t${i}`, date: `2025-03-${String(1 + (i >> 1)).padStart(2, '0')}`, from: id('Bank card'), to: id('Food'), amount: 100, toAmount: 100, tags: [`tag${String(i).padStart(2, '0')}`], note: '' } }); }; t.oncomplete = ok; }; }));
  await a.page.reload(); await a.page.waitForSelector('.coin');
  await a.finger(await a.disc('Bank card'), await a.disc('Food')); await a.keys('5');
  await a.page.tap('.every-tag');
  assert.equal(await a.page.locator('.tag-pick button').count(), 30);
  await a.shot('all-tags');
  await a.page.tap('.tag-pick button:has-text("#tag00")');
  await a.page.fill('[aria-label="Find or type a tag"]', 'garden');
  await a.page.tap('.tag-pick .new');
  await a.page.tap('.all-tags .actions .primary'); await a.page.waitForSelector('.all-tags', { state: 'detached' });
  assert.deepEqual((await a.page.locator('.entry .chip[aria-pressed=true]').allInnerTexts()).filter((x) => x[0] === '#').sort(), ['#garden', '#tag00']);
  await a.shot('entry-all-tags');
  await a.page.tap('.entry .actions .primary'); await a.page.waitForSelector('.entry', { state: 'detached' });
  await a.page.tap('.coin[aria-label^="Food,"]'); await a.page.click('.panel .link:text-is("All time")');
  assert.equal(await a.page.locator('.panel .day').first().innerText().then((x) => x.split('\n')[0]), 'Today');
  assert.match(await a.page.locator('.panel .day').nth(1).innerText(), /15 Mar 2025/);
  await a.shot('category-days');
  await a.context.close();
});

test('renews the connection to Google by itself, never in a circle', async (errors) => {
  const g = new FakeGoogle(), asked = [];
  let answer = 'yes';
  const setup = async (page) => {
    await page.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `export const GOOGLE_CLIENT_ID = 'test', GOOGLE_RETURN = '${URL_}';` }));
    await page.route('https://accounts.google.com/gsi/**', (r) => r.fulfill({ contentType: 'text/javascript', body: "window.google={accounts:{oauth2:{initTokenClient:(o)=>({requestAccessToken(){setTimeout(()=>o.callback({access_token:'t',expires_in:'3599',scope:o.scope}),20)}}),hasGrantedAllScopes:()=>true}}};" }));
    await page.route('https://accounts.google.com/o/oauth2/**', (r) => {
      const q = new URL(r.request().url()).searchParams;
      asked.push(q);
      const back = answer === 'yes' ? { access_token: 'new', expires_in: '3599', scope: q.get('scope'), state: q.get('state') } : { error: 'interaction_required', state: q.get('state') };
      return r.fulfill({ contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(`${q.get('redirect_uri')}#${new URLSearchParams(back)}`)})</script>` });
    });
    await page.route(/^https:\/\/\w+\.googleapis\.com/, async (r) => { const q = r.request(); try { await r.fulfill({ json: q.url().includes('/about') ? { user: { emailAddress: 'someone@example.com' } } : await g.request(q.url(), q.postDataJSON(), q.method()), headers: { 'access-control-allow-origin': '*' } }); } catch (e) { errors.push(`fake google: ${e.message}`); await r.abort(); } });
  };
  const context = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true, serviceWorkers: 'block', locale: 'en-GB' });
  const a = await open({ setup, context }), old = () => a.page.evaluate(() => { const t = JSON.parse(localStorage['my-coins-google']); localStorage['my-coins-google'] = JSON.stringify({ ...t, until: 1 }); });
  await a.page.click('[aria-label=Settings]'); await a.page.click('button:has-text("Connect to Google")');
  await a.page.waitForSelector('text=Everything is in your Sheet'); await a.page.click('.panel header button');
  await a.page.waitForFunction(() => localStorage['my-coins-google-who']);
  // The hour is over and a record waits. Opening the app is enough.
  await old();
  await a.finger(await a.disc('Bank card'), await a.disc('Food')); await a.keys('12'); await a.page.click('.entry .actions .primary');
  await a.page.waitForSelector('text=€12.00 saved on this device');
  assert.equal(asked.length, 0); // not while someone is busy
  await a.page.reload(); await a.page.waitForSelector('.cloud.ok');
  assert.equal(g.tab('Records').rows.length, 2);
  assert.equal(asked.length, 1);
  assert.equal(asked[0].get('prompt'), 'none'); assert.equal(asked[0].get('login_hint'), 'someone@example.com');
  assert.equal(new URL(a.page.url()).hash, '');
  // Google wants a tap: the app stays, and does not go back again and again.
  answer = 'no'; await old();
  await a.page.reload(); await a.page.waitForSelector('.cloud.tap');
  await a.page.waitForFunction(() => JSON.parse(localStorage['my-coins-google-try'] ?? '{}').next > Date.now() + 3600000);
  await a.page.reload(); await a.page.waitForSelector('.cloud.tap'); await a.page.waitForTimeout(6000);
  assert.equal(asked.length, 2);
  await a.page.click('.cloud.tap'); await a.page.waitForSelector('.cloud.ok');
  // An answer nobody asked for is thrown away.
  await a.page.goto('about:blank'); await a.page.goto(`${URL_}#access_token=bad&expires_in=3599&scope=x&state=y`); await a.page.waitForSelector('.coin');
  assert.equal(await a.page.evaluate(() => JSON.parse(localStorage['my-coins-google']).token), 't');
  // The network is on but nothing answers: the app stays open.
  answer = 'yes'; await old();
  await a.page.route('https://accounts.google.com/gsi/**', (r) => r.abort());
  await a.page.reload(); await a.page.waitForSelector('.cloud.tap'); await a.page.waitForTimeout(500);
  assert.equal(asked.length, 2); assert.equal(await a.page.locator('.coin').count() > 0, true);
  errors.splice(0, errors.length, ...errors.filter((e) => !/ERR_FAILED/.test(e)));
  await context.close();
});

test('the tables of SQL are shown, their names are right and go in with a tap', async () => {
  const a = await open({ query: '?demo' });
  await a.tab('queries'); await a.page.click('.chip:text-is("SQL")');
  await a.page.click('.actions button:text-is("Tables")'); await a.page.waitForTimeout(400); await a.shot('scheme');
  const scheme = await a.page.locator('.scheme').evaluateAll((l) => l.map((x) => [...x.querySelectorAll('b')].map((b) => b.textContent)));
  await a.page.fill('#sql', '').catch(() => {});
  await a.page.click('.scheme button:has(b:text-is("weekday"))');
  assert.match(await a.page.inputValue('#sql'), /weekday/);
  await a.page.click('.panel header button');
  for (const [table, ...columns] of scheme) {
    await a.page.fill('#sql', `SELECT ${columns.map((c) => `"${table}"."${c}"`).join(', ')}, 'done' AS last_one FROM ${table} LIMIT 1`); await a.page.click('.actions .primary');
    await a.page.waitForSelector('th:text-is("last one")');
    assert.equal(await a.page.locator('th').count(), columns.length + 1);
    await a.page.fill('#sql', `SELECT * FROM ${table} LIMIT 1`); await a.page.click('.actions .primary');
    await a.page.waitForFunction((n) => document.querySelectorAll('th').length === n, columns.length);
  }
  await a.context.close();
});

test('payments from the bank wait in a list and leave it when added', async () => {
  const d = new Date().toLocaleDateString('sv');
  const lines = [`{v=payments}${d} 10:00 | Revolut | Lidl | Paid €4.20`, `${d} 18:30 | Revolut | Lidl | Paid €4.20`, `${d} 09:15 | Fibank | My Fibank | Плащане 12,50 EUR при Пекарна & Ко #1`, `${d} 09:20 | Fibank | My Fibank | <img src=x onerror=alert(1)>`].join(';;;');
  const a = await open({ query: `#pay=${encodeURIComponent(lines)}` });
  await a.page.waitForSelector('.payments'); await a.page.waitForTimeout(350);
  assert.equal(await a.page.locator('.payment').count(), 3);
  assert.equal(new URL(a.page.url()).hash, '');
  assert.equal(await a.page.locator('.payment img').count(), 0);
  await a.shot('payments');
  await a.page.click('.payments .every-tag'); assert.equal(await a.page.locator('.payment').count(), 4); assert.equal(await a.page.locator('.payment img').count(), 0);
  const pay = (t) => a.page.locator('.payment', { hasText: t }).first();
  await pay('Lidl').locator('.primary').click();
  assert.match(await a.text('.entry .amount'), /4\.20/);
  assert.equal(await a.page.inputValue('[aria-label="Note"]'), 'Lidl');
  assert.match(await a.text('.entry .side >> nth=0'), /Choose/); await a.page.click('.entry .side >> nth=0'); await a.page.click('.pick button:has-text("Bank card")');
  await a.page.click('.entry .side >> nth=1'); await a.page.click('.pick button:has-text("Food")'); await a.page.click('.entry .actions .primary');
  await a.page.waitForFunction(() => document.querySelectorAll('.payment').length === 3);
  await pay('Lidl').locator('.primary').click(); // the second time the category is known
  assert.match(await a.text('.entry .side >> nth=1'), /Food/);
  await a.page.click('.entry .actions .primary'); await a.page.waitForFunction(() => document.querySelectorAll('.payment').length === 2);
  await pay('img').locator('button:text-is("Not needed")').click(); await a.page.waitForFunction(() => document.querySelectorAll('.payment').length === 1);
  await a.page.click('.payments header button');
  assert.match(await a.text('.new-version'), /1 payment is waiting/);
  await a.shot('payments-notice');
  await a.page.evaluate((h) => { location.hash = h; }, `pay=${encodeURIComponent(lines)}`); await a.page.waitForTimeout(400); // the same ones again
  assert.match(await a.text('.new-version'), /1 payment is waiting/);
  await a.page.reload(); await a.page.waitForSelector('.coin');
  await a.page.click('.new-version'); assert.match(await a.text('.payment'), /Пекарна & Ко #1/);
  await a.page.click('.payments header button');
  assert.match(await a.text('.coin[aria-label^="Food,"] b'), /€8\.40/);
  await a.context.close();
});

test('a payment from the bank takes the account used for that card before', async () => {
  const d = new Date().toLocaleDateString('sv'), line = (n, card) => `${d} 10:0${n} | My Fibank | My Fibank | Плащане на ПОС - сума: ${n}.00 EUR от карта **${card} - адрес: SHOP-${n} SOFIA BG.`;
  const a = await open({ query: `#pay=${encodeURIComponent([line(1, '0001'), line(2, '0002'), line(3, '0001'), line(4, '0002')].join(';;;'))}` });
  await a.page.waitForSelector('.payments');
  const pay = (n) => a.page.locator('.payment', { hasText: `SHOP-${n}` }).first(), from = () => a.text('.entry .side >> nth=0');
  const add = async (n, account) => {
    await pay(n).locator('.primary').click(); const was = await from();
    if (account) { await a.page.click('.entry .side >> nth=0'); await a.page.locator('.pick button', { hasText: account }).first().click(); }
    await a.page.click('.entry .side >> nth=1'); await a.page.click('.pick button:has-text("Food")'); await a.page.click('.entry .actions .primary');
    await pay(n).waitFor({ state: 'detached' }); return was;
  };
  const names = await a.page.evaluate(() => [...document.querySelectorAll('.coin')].map((x) => x.getAttribute('aria-label')));
  assert.match(await add(1, 'Bank card'), /Choose/, names.join());
  await add(2, 'Cash');
  assert.match(await add(3), /Bank card/);
  assert.match(await add(4), /Cash/);
  await a.context.close();
});

test('money from the bank that comes in is added as income', async () => {
  const d = new Date().toLocaleDateString('sv');
  const a = await open({ query: `#pay=${encodeURIComponent(`${d} 10:00 | Revolut | Anna | Anna sent you €25;;;${d} 11:00 | Revolut | Ivan | Transfer €30`)}` });
  await a.page.waitForSelector('.payments'); await a.page.waitForTimeout(350); await a.shot('payments-income');
  const pay = (t) => a.page.locator('.payment', { hasText: t });
  for (const [who, press] of [['Anna', '.primary'], ['Ivan', '.swap']]) {
    await pay(who).locator(press).click(); await a.page.click('.entry .side >> nth=0'); await a.page.click('.pick button:has-text("Salary")');
    if (who === 'Anna') { await a.page.click('.entry .side >> nth=1'); await a.page.click('.pick button:has-text("Bank card")'); }
    await a.page.click('.entry .actions .primary'); await pay(who).waitFor({ state: 'detached' });
  }
  const got = await a.page.evaluate(() => new Promise((ok) => setTimeout(() => ok(document.querySelector('#app, main, body').innerText), 400)));
  assert.match(got, /Received\s*€55/i);
  await a.context.close();
});

test('nothing is wider than a small phone', async () => {
  const context = await browser.newContext({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true, locale: 'en-GB' });
  const a = await open({ query: '?demo', context });
  for (const t of ['coins', 'records', 'reports', 'queries']) { await a.tab(t); await a.page.waitForTimeout(200); assert.ok(await a.page.evaluate(() => document.documentElement.scrollWidth) <= 320, t); }
  await context.close();
});

// Three at a time: each has its own browser window and storage.
await Promise.all([0, 1, 2].map(async () => { while (jobs.length) await run(jobs.shift()); }));
await browser.close();
server.close();
console.log(failed ? `${failed} failed` : 'All passed');
process.exit(failed ? 1 : 0);
