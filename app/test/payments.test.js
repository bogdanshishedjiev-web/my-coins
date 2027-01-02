import test from 'node:test';
import assert from 'node:assert/strict';
import { readPayment } from '../public/js/payments.js';

// Made-up sentences. The real wording of each bank is still to be seen.
test('reads amount, currency and place from a notification', () => {
  const read = (l) => { const { amount, currency, place, bank } = readPayment(l, '2026-12-31'); return [bank, amount, currency, place]; };
  assert.deepEqual(read('Revolut | Lidl | Paid €4.20'), ['Revolut', 420, 'EUR', 'Lidl']);
  assert.deepEqual(read('Revolut | Revolut | You paid €1,234.50 at Big Shop'), ['Revolut', 123450, 'EUR', 'Big Shop']);
  assert.deepEqual(read('Fibank | Fibank | Плащане с карта 12,50 EUR при Пекарна Слънце'), ['Fibank', 1250, 'EUR', 'Пекарна Слънце']);
  assert.deepEqual(read('Fibank | 1 234,56 лв. | покупка'), ['Fibank', 123456, 'BGN', '']);
  assert.deepEqual(read('something without a sum'), ['', 0, '', '']);
  assert.equal(readPayment('something without a sum').text, 'something without a sum');
});

test('reads Fibank card payments and leaves advertisements out', () => {
  // The shape is Fibank's, the shop, card and sums are made up.
  const a = readPayment('My Fibank | My Fibank | Плащане на ПОС - сума: 12.34 EUR от карта **0000 - адрес: EXAMPLE SHOP-12 SOFIA BG. Разполагаема сума 100.00 EUR.');
  assert.deepEqual([a.amount, a.currency, a.place, a.other], [1234, 'EUR', 'EXAMPLE SHOP-12', false]);
  assert.doesNotMatch(a.text, /0000|100\.00/);
  const b = readPayment('My Fibank | My Fibank | Плащане на ПОС - сума: 5.60 EUR от карта **0000 - адрес: SAMPLE-2000 EOOD I.PRIMERNA 1 SOFIA BG. Разполагаема сума 1 100.00 EUR.');
  assert.deepEqual([b.amount, b.place], [560, 'SAMPLE-2000']);
  assert.equal(readPayment('Revolut | You are great | Sending money to friends pays off. Claim 2 months, on us. T&Cs apply').other, true);
  assert.equal(readPayment('Revolut | Get €20 | Invite a friend today').other, true);
  assert.equal(readPayment('Revolut | Lidl | Paid €4.20').other, false);
});

test('tells money that comes in from money that goes out', () => {
  // Made-up sentences: the banks' own words for this are not known yet.
  const a = readPayment('Revolut | Anna Example | Anna Example sent you €25');
  assert.deepEqual([a.income, a.amount, a.place, a.other], [true, 2500, 'Anna Example', false]);
  const r = readPayment('Revolut | Anna Maria Example | Sent you €1. Tap to say thank you 💰'); // Revolut's own words, with a made-up name
  assert.deepEqual([r.income, r.amount, r.currency, r.place, r.other], [true, 100, 'EUR', 'Anna Maria Example', false]);
  const b = readPayment('Revolut | Money received | You received €40.50 from Ivan Example');
  assert.deepEqual([b.income, b.amount, b.place], [true, 4050, 'Ivan Example']);
  const c = readPayment('My Fibank | My Fibank | Получен превод - сума: 300.00 EUR от ПРИМЕР ООД. Сметка BG00FINV00000000000000. Разполагаема сума 999.00 EUR.');
  assert.deepEqual([c.income, c.amount, c.place, c.other], [true, 30000, 'ПРИМЕР ООД', false]);
  assert.doesNotMatch(c.text, /FINV|999/);
  assert.equal(readPayment('Revolut | Anna | Anna sent you €25. Claim it now').other, false);
  assert.equal(readPayment('Revolut | Bonus | You received an offer. T&Cs apply').other, true);
  assert.equal(readPayment('My Fibank | My Fibank | Плащане на ПОС - сума: 12.34 EUR от карта **0000 - адрес: EXAMPLE SHOP-12 SOFIA BG.').income, false);
});
