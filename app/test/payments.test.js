import test from 'node:test';
import assert from 'node:assert/strict';
import { readPayment } from '../public/js/payments.js';

// Made-up sentences. The real wording of each bank is still to be seen.
test('reads amount, currency and place from a notification', () => {
  const read = (l) => { const { amount, currency, place, bank } = readPayment(l, '2026-12-31'); return [bank, amount, currency, place]; };
  assert.deepEqual(read('Revolut | Lidl | Paid €4.20'), ['Revolut', 420, 'EUR', 'Lidl']);
  assert.deepEqual(read('Revolut | Revolut | You paid €1,234.50 at Big Shop'), ['Revolut', 123450, 'EUR', 'Big Shop']);
  assert.deepEqual(read('Fibank | My Fibank | Плащане с карта 12,50 EUR при Пекарна Слънце'), ['Fibank', 1250, 'EUR', 'Пекарна Слънце']);
  assert.deepEqual(read('Fibank | 1 234,56 лв. | покупка'), ['Fibank', 123456, 'BGN', '']);
  assert.deepEqual(read('something without a sum'), ['', 0, '', '']);
  assert.equal(readPayment('something without a sum').text, 'something without a sum');
});
