import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../public/js/core.js';

const S = c.cleanSettings({ currency: 'EUR', rates: { USD: 0.9 } });
const coin = (id, kind, o = {}) => c.cleanCoin({ id, kind, name: id, ...o });

test('typed amounts', () => {
  for (const [t, v] of [['24,50', 2450], ['24.5', 2450], ['1 000', 100000], ['0,1', 10], ['.5', 50], ['-3', -300], ['19.99', 1999]]) assert.equal(c.typedCents(t), v, t);
  for (const t of ['', 'abc', '1,234.50', '1.250', '--1', '.']) assert.equal(c.typedCents(t), null, t);
});

test('money moves only where it makes sense', () => {
  const k = Object.fromEntries(c.KINDS.map((x) => [x, coin(x, x)]));
  assert.equal(c.flow(k.account, k.expense), 'Expense');
  assert.equal(c.flow(k.income, k.account), 'Income');
  assert.equal(c.flow(k.income, k.expense), null);
  assert.equal(c.flow(k.expense, k.account), null);
  assert.equal(c.flow(k.account, k.account), null);
  assert.equal(c.flow(k.account, coin('b', 'account')), 'Transfer');
});

test('dates', () => {
  assert.equal(c.isDate('2026-02-31'), false);
  assert.equal(c.isDate('2028-02-29'), true);
  assert.equal(c.addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(c.addDays('2026-03-28', 2), '2026-03-30'); // clocks change in between
  assert.equal(c.addDays('2026-10-24', 2), '2026-10-26');
});

test('periods', () => {
  assert.deepEqual(c.period('month', '2026-12-24'), { start: '2026-12-01', end: '2026-12-31' });
  assert.deepEqual(c.period('month', '2026-12-04', 5), { start: '2026-11-05', end: '2026-12-04' });
  assert.deepEqual(c.period('week', '2026-12-27'), { start: '2026-12-21', end: '2026-12-27' });
  assert.deepEqual(c.period('year', '2026-01-03', 5), { start: '2025-01-05', end: '2026-01-04' });
  assert.deepEqual(c.shiftPeriod('month', c.period('month', '2026-01-10'), -1), { start: '2025-12-01', end: '2025-12-31' });
});

test('repeats keep their day and never stand still', () => {
  assert.equal(c.nextDate('month', '2026-01-31', '2026-01-31'), '2026-02-28');
  assert.equal(c.nextDate('month', '2026-01-31', '2026-02-28'), '2026-03-31');
  assert.equal(c.nextDate('week', '2026-10-20', '2026-10-20'), '2026-10-27');
  assert.equal(c.nextDate('2weeks', '2026-01-01', '2026-01-20'), '2026-01-29');
  assert.equal(c.nextDate('year', '2028-02-29', '2028-02-29'), '2029-02-28');
  assert.equal(c.nextDate('once', '2026-01-31', '2026-01-31'), null);
  const plan = { every: 'month', start: '2026-01-31', next: '2026-02-28', until: '2026-03-30' };
  assert.equal(c.advance(plan), null);
  assert.equal(c.advance({ ...plan, until: '' }).next, '2026-03-31');
  for (const every of Object.keys(c.EVERY).filter((e) => e !== 'once')) {
    let d = '2026-01-31';
    for (let i = 0; i < 40; i++) { const n = c.nextDate(every, '2026-01-31', d); assert.ok(n > d); d = n; }
  }
});

test('balances and totals', () => {
  const coins = [coin('sal', 'income'), coin('card', 'account', { start: 1000 }), coin('usd', 'account', { currency: 'USD' }), coin('food', 'expense'), coin('trip', 'goal', { start: 0 })];
  const byId = new Map(coins.map((x) => [x.id, x]));
  const rec = (from, to, amount, toAmount) => c.cleanRecord({ id: from + to, date: '2026-12-01', from, to, amount, toAmount });
  const R = [rec('sal', 'card', 100000), rec('card', 'food', 2550), rec('card', 'usd', 900, 1000), rec('usd', 'food', 500, 450), rec('card', 'trip', 10000)];
  const b = c.balances(coins, R);
  assert.equal(b.get('card'), 1000 + 100000 - 2550 - 900 - 10000);
  assert.equal(b.get('usd'), 500);
  assert.equal(b.get('trip'), 10000);
  assert.deepEqual(c.totals(R, byId, S), { Income: 100000, Expense: 3000, missing: 0 });
  assert.equal(c.totalBalance(coins, R, S).sum, 87550 + 450);
  assert.equal(c.totalBalance(coins, R, c.cleanSettings({})).missing, 1);
});

test('clean copies are stable', () => {
  const r = c.cleanRecord({ id: 'a', date: '2026-12-01', from: 'x', to: 'y', amount: 100, tags: '#b, a,a', note: ' hi ' });
  assert.deepEqual(r.tags, ['a', 'b']);
  assert.deepEqual(c.cleanRecord(r), r);
  assert.equal(c.limitState(80, 100), 'near');
  assert.equal(c.limitState(100, 100), 'near');
  assert.equal(c.limitState(101, 100), 'over');
});
