// Made-up records for trying the app. The same every time, so tests can count on them.
import { STARTERS, today, addDays, addMonths, cleanCoin } from './core.js';

export function demoData() {
  const now = today(), coins = new Map(STARTERS.map((c) => [c.name, { ...c }]));
  const add = (kind, name, icon, o = {}) => coins.set(name, cleanCoin({ id: `demo-${name.toLowerCase().replace(/\W/g, '')}`, kind, name, icon, order: coins.size, ...o }));
  Object.assign(coins.get('Cash'), { start: 12000 });
  Object.assign(coins.get('Bank card'), { start: 85000 });
  add('account', 'Savings', 'safe', { start: 150000 });
  add('account', 'Dollar card', 'bank', { start: 20000, currency: 'USD' });
  add('goal', 'Holiday', 'trip', { limit: 90000 });
  add('debt', 'Friend', 'people');
  for (const [n, l] of [['Food', 30000], ['Transport', 8000], ['Home', 45000], ['Bills', 14000], ['Shopping', 9000], ['Hobby', 8000]]) coins.get(n).limit = l;
  let seed = 7;
  const rnd = (a, b) => { seed = (seed * 16807) % 2147483647; return a + Math.floor((seed / 2147483647) * (b - a + 1)); };
  const records = [];
  const rec = (date, from, to, amount, tags = [], note = '', toAmount = amount) => { if (date <= now) records.push({ id: `demo-${records.length}`, date, from: coins.get(from).id, to: coins.get(to).id, amount, toAmount, tags, note }); };
  const first = `${addMonths(now, -11).slice(0, 7)}-01`;
  for (let m = 0; m < 12; m++) {
    const d = (n) => addDays(addMonths(first, m), n);
    rec(d(0), 'Salary', 'Bank card', 180000);
    rec(d(1), 'Bank card', 'Home', 38000, ['rent']);
    rec(d(2), 'Bank card', 'Cash', 12000);
    rec(d(4), 'Bank card', 'Bills', rnd(7000, 11500), ['electricity']);
    rec(d(5), 'Bank card', 'Holiday', 5000);
    for (const n of [1, 4, 8, 11, 15, 19, 22, 25]) rec(d(n), rnd(0, 2) ? 'Bank card' : 'Cash', 'Food', rnd(850, 4200), ['groceries']);
    for (const n of [3, 10, 17, 23]) rec(d(n), 'Cash', 'Transport', rnd(200, 1500));
    rec(d(12), 'Bank card', 'Shopping', rnd(2500, 9900), m % 3 ? [] : ['gifts']);
    rec(d(14), 'Other income', 'Bank card', rnd(4000, 16000), [], '3D prints');
    rec(d(16), 'Bank card', 'Hobby', rnd(1500, 6000), ['filament'], 'Filament');
    if (m % 4 === 1) rec(d(20), 'Bank card', 'Health', rnd(1500, 6000));
  }
  rec(addDays(now, -9), 'Bank card', 'Dollar card', 4600, [], '', 5000);
  rec(addDays(now, -6), 'Dollar card', 'Fun', 1500, ['games'], '', 1380);
  rec(addDays(now, -12), 'Cash', 'Friend', 3000, [], 'Lunch money');
  const plan = (id, from, to, amount, next, every, note) => ({ id, from: coins.get(from).id, to: coins.get(to).id, amount, toAmount: amount, tags: [], note, start: next, next, every, until: '' });
  return [
    ['settings', { id: 'settings', currency: 'EUR', monthStart: 1, rates: { USD: 0.92 } }],
    ...[...coins.values()].map((c) => ['coins', c]),
    ...records.map((r) => ['records', r]),
    ['repeats', plan('demo-p1', 'Bank card', 'Fun', 999, now, 'month', 'Music')],
    ['repeats', plan('demo-p2', 'Bank card', 'Bills', 2500, addDays(now, 3), 'month', 'Internet')],
    ['queries', { id: 'demo-q1', name: 'Food by month', sql: '', filter: JSON.stringify({ rules: [{ field: 'category', op: 'in', value: ['Food'] }], group: 'month', measure: 'SUM(amount)' }) }],
    ['queries', { id: 'demo-q2', name: 'Ten biggest purchases', sql: "SELECT date, category, amount, note\nFROM records\nWHERE type = 'Expense'\nORDER BY amount DESC\nLIMIT 10", filter: '' }],
  ];
}
