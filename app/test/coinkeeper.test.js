import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv } from '../public/js/csv.js';
import { splitCoinKeeper, readCoinKeeper } from '../public/js/coinkeeper.js';
import { FILE } from './coinkeeper-sample.js';
import { STARTERS, balances, totals, flow, cleanSettings } from '../public/js/core.js';

const settings = cleanSettings({});
const read = (opts = {}, coins = STARTERS, records = []) => readCoinKeeper(splitCoinKeeper(parseCsv(FILE)), opts, coins, records, settings);

test('a CoinKeeper file: kinds, balances and totals', () => {
  const out = read(), by = new Map(out.coins.map((c) => [c.id, c])), named = (n) => out.coins.find((c) => c.name === n);
  assert.equal(out.records.length, 7);
  assert.deepEqual(out.checked, { same: 5, of: 5 });
  assert.deepEqual(out.records.map((r) => flow(by.get(r.from), by.get(r.to))), ['Income', 'Expense', 'Expense', 'Expense', 'Transfer', 'Expense', 'Income']);
  const b = balances(out.coins, out.records);
  assert.deepEqual(['Purse лв', 'Purse', 'Pesos'].map((n) => b.get(named(n).id)), [0, 145000, -5000]);
  assert.equal(named('Purse').start, 50); // what CoinKeeper held before the first record
  assert.equal(named('Food').limit, 20000);
  assert.equal(named('Food лв'), undefined);
  assert.deepEqual(['Purse лв', 'Purse', 'Snacks'].map((n) => named(n).hidden), [true, false, true]);
  assert.equal(totals(out.records, by, settings).Income, 150000);
  assert.deepEqual([out.records[1].date, out.records[1].toAmount, out.records[1].tags, out.records[1].note], ['2025-02-03', 1000, ['Market', 'Shop'], 'two lines']);
  assert.equal(out.settings.rates.MXN, 0.0511292);
  assert.equal(out.aside.length, STARTERS.length);
});

test('a CoinKeeper file: join, count, and choosing it twice', () => {
  const lonely = read().lonely;
  assert.deepEqual(lonely.map((x) => x.name), ['Snacks']);
  const out = read({ join: { [lonely[0].key]: 'Food' }, count: { Purse: false } });
  assert.equal(out.coins.some((c) => c.name === 'Snacks'), false);
  assert.equal(out.lonely.length, 1);
  assert.equal(out.coins.find((c) => c.name === 'Purse').inTotal, false);
  const again = read({}, [...STARTERS, ...out.coins], out.records);
  assert.deepEqual([again.records.length, again.duplicates], [0, 7]);
  assert.equal(splitCoinKeeper(parseCsv('Date,Type,Amount\n1/2/2026,Expense,5\n')), null);
});
