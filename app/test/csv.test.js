import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanSettings, cleanCoin } from '../public/js/core.js';
import * as f from '../public/js/csv.js';

const S = cleanSettings({});
/** Reads a file the way the import screen does when nothing is changed by hand. */
function load(text, extra = {}, coins = [], records = [], settings = S) {
  const all = f.parseCsv(text), h = f.findHeader(all), rows = all.slice(h + 1), map = f.guessColumns(all[h]);
  const col = (k) => rows.map((r) => r[map[k]] ?? '');
  const types = Object.fromEntries([...new Set(col('type'))].map((w) => [w, f.guessType(w)]));
  const opts = { map, decimal: f.guessDecimal(col('amount')), monthFirst: f.guessMonthFirst(col('date')), types, noType: 'Expense', fileCurrency: 'EUR', ...extra };
  const out = f.readRows(rows, opts, coins, records, settings);
  const by = new Map([...coins, ...out.coins].map((c) => [c.id, c]));
  return { ...out, lines: out.records.map((r) => `${r.date} ${by.get(r.from).kind}:${by.get(r.from).name}>${by.get(r.to).kind}:${by.get(r.to).name} ${r.amount} ${r.toAmount}`) };
}

test('an expenses-only list stays expenses', () => {
  const t = 'Date,Category,Account,Amount\n01/12/2026,Food,Cash,12.50\n';
  assert.deepEqual(load(t).lines, ['2026-12-01 account:Cash>expense:Food 1250 1250']);
  assert.deepEqual(load(t, { noType: 'sign' }).lines, ['2026-12-01 income:Food>account:Cash 1250 1250']);
});

test('income with account and category columns goes into the account', () => {
  const t = 'Date,Type,Account,Category,Amount\n01/12/2026,Income,Cash,Salary,1000\n02/12/2026,Expense,Cash,Food,-5\n';
  assert.deepEqual(load(t).lines, ['2026-12-01 income:Salary>account:Cash 100000 100000', '2026-12-02 account:Cash>expense:Food 500 500']);
});

test('impossible dates and unknown types are reported, not guessed', () => {
  const r = load('Date,Type,From,To,Amount\n31/02/2026,Expense,Cash,Food,5\n01/12/2026,Blah,Cash,Food,5\n');
  assert.equal(r.records.length, 0);
  assert.deepEqual(r.skipped.map((s) => s.why), ['no valid date', 'type "Blah" not chosen']);
});

test('decimal signs', () => {
  assert.equal(f.guessDecimal(['1.250', '3,50']), ',');
  assert.equal(f.guessDecimal(['1,250.00']), '.');
  assert.equal(f.guessDecimal(['12.50', '3']), '.');
  assert.equal(f.readAmount('1.234,56', ','), 123456);
  assert.equal(f.readAmount('1 234.5 €', '.'), 123450);
  assert.equal(f.readAmount('(12.00)', '.'), -1200);
  assert.equal(f.readAmount('−12.00', '.'), -1200);
  assert.equal(f.readAmount('abc', '.'), null);
});

test('month first is noticed', () => {
  assert.equal(load('Date,From,To,Amount\n12/24/2026,Cash,Food,1.00\n').lines[0].slice(0, 10), '2026-12-24');
});

test('lev converts at the fixed rate, other currencies need a rate', () => {
  const t = 'Date,Type,From,To,Amount,Currency\n01.12.2024,Expense,Cash,Food,19.56,BGN\n01.12.2024,Expense,Dollar card,Food,10.00,USD\n';
  const a = load(t);
  assert.equal(a.records[0].amount, 1000);
  assert.deepEqual(a.rates, ['USD']);
  const b = load(t, {}, [], [], cleanSettings({ rates: { USD: 0.9 } }));
  assert.equal(b.lines[1], '2024-12-01 account:Dollar card>expense:Food 1000 900');
});

test('known coins are reused and the same file twice adds nothing', () => {
  const t = 'Date,Type,From,To,Amount\n01.12.2026,Expense,cash,Food,5.00\n01.12.2026,Expense,cash,Food,5.00\n';
  const cash = cleanCoin({ id: 'c', kind: 'account', name: 'Cash' });
  const a = load(t, {}, [cash]);
  assert.equal(a.records.length, 2); // two equal lines in one file are two purchases
  assert.equal(a.coins.length, 1);
  const b = load(t, {}, [cash, ...a.coins], a.records);
  assert.equal(b.records.length, 0);
  assert.equal(b.duplicates, 2);
});

test('the old My Coins download and Cyrillic files', () => {
  assert.equal(load('Date,Type,From,To,Amount,Currency,Note\n"2026-12-24","Expense","Bank card","Food","85.50","EUR","\'=fake"\n').records[0].note, '=fake');
  assert.deepEqual(load('Дата;Тип;Сметка;Категория;Сума\n24.12.2026;Разход;Каса;Храна;12,30\n').lines, ['2026-12-24 account:Каса>expense:Храна 1230 1230']);
  assert.equal(f.decode(Uint8Array.from([0xd5, 0xf0, 0xe0, 0xed, 0xe0])), 'Храна');
});

test('writing files', () => {
  assert.equal(f.toCsv([['a,b', '=1+1', -5, 'x"y']]), '\uFEFF"a,b",\'=1+1,-5,"x""y"\r\n');
});
