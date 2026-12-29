import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv } from '../public/js/csv.js';
import { splitCoinKeeper, readCoinKeeper, correctCoinKeeper } from '../public/js/coinkeeper.js';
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

test('a CoinKeeper file: old categories kept apart, in leva', () => {
  const out = read({ apart: true }), named = (n) => out.coins.find((c) => c.name === n), by = new Map(out.coins.map((c) => [c.id, c]));
  assert.deepEqual([named('Food лв').currency, named('Food лв').hidden, named('Food').currency, named('Food').hidden], ['BGN', true, 'EUR', false]);
  assert.deepEqual([out.records[1].amount, out.records[1].toAmount, out.lonely.length], [1956, 1956, 0]);
  assert.deepEqual(balances(out.coins.filter((c) => c.kind === 'account'), out.records), balances(read().coins.filter((c) => c.kind === 'account'), read().records));
  assert.equal(totals(out.records, by, out.settings).Income, 150000);
});

test('a CoinKeeper file: correcting an earlier import', () => {
  const file = splitCoinKeeper(parseCsv(FILE)), key = read().lonely[0].key;
  for (const join of [{}, { [key]: 'Food' }]) {
    const was = read({ join }), want = read({ apart: true }), id = (n) => was.coins.find((c) => c.name === n)?.id, lev = want.coins.find((c) => c.name === 'Food лв').id;
    const own = { id: 'mine', date: '2026-12-29', from: id('Purse'), to: id('Food'), amount: 700, toAmount: 700, tags: [], note: 'since' };
    const records = [...was.records.map((r) => ({ ...r })), own];
    records[1].note = 'my own words';
    Object.assign(records[2], { amount: 3912, toAmount: 2000 }); // the amount was edited since
    records.splice(4, 1); // and one record was deleted
    const fix = correctCoinKeeper(file, was.coins, records, [], settings), at = new Map(fix.changed.map((r) => [r.id, r]));
    assert.deepEqual([fix.changed.length, fix.missing], [4, 1]);
    assert.deepEqual(at.get(records[1].id), { ...records[1], to: lev, toAmount: 1956 });
    assert.deepEqual(at.get(records[2].id), { ...records[2], to: lev, toAmount: 3912 });
    assert.deepEqual(at.get(records[3].id), want.records[3]);
    assert.equal(at.has('mine'), false);
    assert.deepEqual(fix.empty.map((c) => c.name).sort(), join[key] ? [] : ['Snacks']);
    const gone = new Set(fix.empty.map((c) => c.id)), coins = [...was.coins.filter((c) => !gone.has(c.id)), ...fix.coins], all = records.map((r) => at.get(r.id) ?? r);
    assert.equal(correctCoinKeeper(file, coins, all, [], settings).changed.length, 0);
    assert.equal(read({ apart: true }, coins, all).records.length, 1);
    const mine = { ...want.coins.find((c) => c.name === 'Food лв'), id: 'made-by-hand' }, reuse = correctCoinKeeper(file, [...was.coins, mine], records, [], settings);
    assert.equal(reuse.changed.find((r) => r.id === records[1].id).to, 'made-by-hand');
    assert.equal(reuse.coins.some((c) => c.name === 'Food лв'), false);
    const ids = new Set(coins.map((c) => c.id));
    assert.ok(all.every((r) => ids.has(r.from) && ids.has(r.to)));
  }
});
