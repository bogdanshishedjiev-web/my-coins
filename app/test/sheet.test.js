import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../public/js/store.js';
import { SheetSync } from '../public/js/sheet.js';
import { STARTERS, cleanCoin } from '../public/js/core.js';
import { FakeGoogle } from './fake-google.js';

async function device(g) {
  const store = await new Store('t').open();
  await store.write(STARTERS.map((c) => ['coins', c]), { dirty: false });
  return { store, sync: new SheetSync(store, g.request) };
}
const rec = (id, o = {}) => ({ id, date: '2026-12-24', from: 'start-cash', to: 'start-food', amount: 1250, toAmount: 1250, tags: ['x'], note: '', ...o });
async function two() {
  const g = new FakeGoogle(), a = await device(g), b = await device(g);
  await a.store.put('records', rec('r1'));
  await a.sync.connect();
  await b.sync.connect();
  return { g, a, b };
}
const same = (a, b) => { for (const t of ['coins', 'records', 'repeats', 'queries', 'settings']) assert.deepEqual([...a.store.all(t)].sort((x, y) => (x.id < y.id ? -1 : 1)), [...b.store.all(t)].sort((x, y) => (x.id < y.id ? -1 : 1)), t); };

test('first device fills the Sheet, second one finds it', async () => {
  const { g, a, b } = await two();
  assert.equal(g.files.size, 1);
  same(a, b);
  assert.equal(a.store.waiting, 0);
  assert.equal(g.tab('Coins').rows.length, 1 + STARTERS.length);
  assert.deepEqual(g.tab('Records').rows[1].slice(0, 9), [46380, 'Expense', 'Cash', 'Food', 12.5, 'EUR', 12.5, 'EUR', 'x']);
  assert.equal([...g.files.get('sheet1').tabs.values()].some((t) => t.title === 'Sheet1'), false);
});

test('everything travels: settings, repeats, queries, edits, deletions', async () => {
  const { a, b } = await two();
  await a.store.put('settings', { currency: 'EUR', monthStart: 5, rates: { USD: 0.91 } });
  await a.store.put('repeats', { ...rec('p1'), start: '2026-12-31', next: '2027-01-31', every: 'month', until: '2027-06-30' });
  await a.store.put('queries', { id: 'q', name: 'Q', sql: "SELECT '=1'", filter: '{"rules":[]}' });
  await a.store.put('records', rec('r2', { note: '=1+1', amount: 999, toAmount: 999 }));
  await a.sync.sync(); await b.sync.sync();
  same(a, b);
  assert.equal(b.store.settings.monthStart, 5);
  await b.store.put('records', rec('r1', { amount: 700, toAmount: 700 }));
  await b.store.write([['records', 'r2', null]]);
  await b.sync.sync(); await a.sync.sync();
  same(a, b);
  assert.equal(a.store.all('records').length, 1);
  await a.store.put('records', rec('r3')); // added after an emptied row
  await a.sync.sync(); await b.sync.sync();
  same(a, b);
  const quiet = (await a.sync.sync());
  assert.deepEqual([quiet.taken, quiet.sent], [0, 0]);
});

test('changes by hand in the Sheet', async () => {
  const { g, a } = await two();
  g.type('Records', 'r1', 'Amount', 20);
  g.type('Records', 'r1', 'To', 'Transport');
  g.tab('Records').rows.push([46381, '', 'Bank card', 'Food', 3, '', '', '', '', 'by hand']);
  await a.sync.sync();
  const r = a.store.get('records', 'r1');
  assert.deepEqual([r.amount, r.toAmount, r.to], [2000, 2000, 'start-transport']);
  const hand = a.store.all('records').find((x) => x.note === 'by hand');
  assert.equal(hand.from, 'start-bankcard');
  assert.equal(g.tab('Records').rows[2].at(-1), hand.id); // the new row got its ID
  assert.equal(a.store.waiting, 0);
});

test('a row that can not be read is reported and left alone', async () => {
  const { g, a } = await two();
  g.type('Records', 'r1', 'Date', 'soon');
  const out = await a.sync.sync();
  assert.match(out.problems[0], /Records, row 2: the date/);
  assert.equal(a.store.get('records', 'r1').amount, 1250);
  await a.store.put('records', rec('r1', { amount: 1, toAmount: 1 }));
  await a.sync.sync();
  assert.equal(g.tab('Records').rows[1][0], 'soon');
});

test('extra and moved columns stay as they are', async () => {
  const { g, a } = await two();
  const t = g.tab('Records');
  t.rows = t.rows.map((r, i) => [i ? 'mine' : 'My column', r[12], ...r.slice(0, 12)]);
  await a.store.put('records', rec('r1', { amount: 100, toAmount: 100 }));
  await a.store.put('records', rec('r9'));
  await a.sync.sync();
  assert.equal(g.tab('Records').rows[1][0], 'mine');
  assert.equal(g.tab('Records').rows[1][6], 1);
  assert.equal(a.store.waiting, 0);
  assert.equal((await a.sync.sync()).taken, 0);
});

test('a lost answer does not save twice', async () => {
  const { g, a, b } = await two();
  await a.store.put('records', rec('r2'));
  g.fail = 'after';
  await assert.rejects(a.sync.sync());
  g.fail = null;
  assert.equal(a.store.waiting, 1);
  await a.sync.sync(); await b.sync.sync();
  same(a, b);
  assert.equal(g.tab('Records').rows.length, 3);
});

test('typing during a sync is kept', async () => {
  const { g, a, b } = await two();
  await a.store.put('records', rec('r1', { amount: 1, toAmount: 1 }));
  g.before = async (m, p) => { if (m === 'POST' && p.endsWith(':batchUpdate')) { g.before = null; await a.store.put('records', rec('r1', { amount: 2, toAmount: 2 })); } };
  await a.sync.sync();
  assert.equal(a.store.get('records', 'r1').amount, 2);
  assert.equal(a.store.waiting, 1);
  await a.sync.sync(); await b.sync.sync();
  assert.equal(b.store.get('records', 'r1').amount, 2);
});

test('a sudden big loss stops and asks', async () => {
  const { g, a } = await two();
  await a.store.write(Array.from({ length: 40 }, (_, i) => ['records', rec(`m${i}`)]));
  await a.sync.sync();
  g.tab('Records').rows.length = 5;
  await assert.rejects(a.sync.sync(), (e) => e.lost === 37);
  assert.equal(a.store.all('records').length, 41);
  await a.sync.sync({ putBack: true });
  assert.equal(g.tab('Records').rows.length, 42);
  g.tab('Records').rows.length = 5;
  await a.sync.sync({ acceptLoss: true });
  assert.equal(a.store.all('records').length, 4);
});

test('a removed coin that records still use comes back', async () => {
  const { g, a } = await two();
  const t = g.tab('Coins'), at = t.rows.findIndex((r) => r.includes('start-food'));
  t.rows[at] = [];
  await a.sync.sync();
  assert.ok(a.store.get('coins', 'start-food'));
  assert.ok(g.tab('Coins').rows.some((r) => r.includes('start-food')));
});

test('a first sync that breaks halfway still saves the starting coins', async () => {
  const g = new FakeGoogle(), a = await device(g);
  let n = 0;
  g.before = async (m, p) => { if (p.endsWith('values:batchGet') && !n++) throw new Error('offline'); };
  await assert.rejects(a.sync.connect());
  await a.sync.sync();
  assert.equal(a.store.coins.length, STARTERS.length);
  assert.equal(g.tab('Coins').rows.length, 1 + STARTERS.length);
});

test('renaming a coin renames it in every record of the Sheet', async () => {
  const { g, a, b } = await two();
  const food = cleanCoin({ ...a.store.get('coins', 'start-food'), name: 'Groceries' });
  await a.store.write([['coins', food], ...a.store.all('records').map((r) => ['records', r])]);
  await a.sync.sync(); await b.sync.sync();
  same(a, b);
  assert.equal(g.tab('Records').rows[1][3], 'Groceries');
});

test('backup and restore', async () => {
  const { a } = await two();
  const file = JSON.parse(JSON.stringify(a.store.backup()));
  await a.store.write([['records', 'r1', null]]);
  assert.equal(await a.store.restore(file), 1);
  assert.equal(a.store.get('records', 'r1').amount, 1250);
  await assert.rejects(a.store.restore({}), /not a My Coins backup/);
});

test('years of records go in parts, and a line that breaks halfway goes on where it stopped', async () => {
  const { g, a, b } = await two();
  await a.store.write(Array.from({ length: 4000 }, (_, i) => ['records', rec(`big${i}`, { note: `n${i}` })]));
  let posts = 0;
  g.before = (method) => { if (method === 'POST' && ++posts === 3) g.fail = 'after'; }; // the third part arrives, but its answer is lost
  await assert.rejects(a.sync.sync());
  assert.equal(a.store.waiting, 1000);
  g.fail = null; g.before = null;
  await a.sync.sync(); await b.sync.sync();
  assert.equal(a.store.waiting, 0);
  assert.equal(g.tab('Records').rows.length, 1 + 4001);
  same(a, b);
  await a.store.write(Array.from({ length: 4000 }, (_, i) => ['records', `big${i}`, null])); // Undo of the import
  await a.sync.sync();
  assert.equal(a.store.all('records').length, 1);
  await b.sync.sync({ acceptLoss: true });
  same(a, b);
});

test('a coin is emptied and deleted at once: records reach the Sheet, and no device brings the coin back', async () => {
  const { a, b } = await two();
  const [old, fresh] = [cleanCoin({ id: 'old', kind: 'expense', name: 'Old', currency: 'EUR' }), cleanCoin({ id: 'new', kind: 'expense', name: 'New', currency: 'EUR' })];
  await a.store.write([['coins', old], ['records', rec('r2', { to: 'old' })], ['records', rec('r3', { to: 'old' })]]);
  await a.sync.sync(); await b.sync.sync();
  await a.store.write([['coins', fresh], ['records', rec('r2', { to: 'new' })], ['records', rec('r3', { to: 'new' })], ['coins', 'old', null]]);
  const sent = await a.sync.sync();
  assert.deepEqual([sent.problems, a.store.waiting], [[], 0]);
  await b.sync.sync(); await a.sync.sync();
  same(a, b);
  assert.equal(b.store.get('coins', 'old'), undefined);
  assert.equal(b.store.get('records', 'r3').to, 'new');
});
