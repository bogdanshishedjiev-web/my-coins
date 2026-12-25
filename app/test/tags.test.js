import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../public/js/store.js';
import { STARTERS } from '../public/js/core.js';
import { retag, suggestTags, readTags, tagList } from '../public/js/tags.js';

const rec = (id, tags, o = {}) => ({ id, date: '2026-12-24', from: 'start-cash', to: 'start-food', amount: 1000, toAmount: 1000, tags, note: 'n', ...o });
async function filled() {
  const store = await new Store('t').open();
  await store.write([...STARTERS.map((c) => ['coins', c]),
    ['records', rec('1', ['kids', 'trip'])], ['records', rec('2', ['Kids'], { to: 'start-fun', date: '2026-12-25' })], ['records', rec('3', [])],
    ['repeats', { ...rec('p', ['kids']), start: '2027-01-01', next: '2027-01-01', every: 'month' }],
    ['queries', { id: 'q', name: 'Q', sql: '', filter: JSON.stringify({ rules: [{ field: 'tag', op: 'in', value: ['kids', 'Kids'] }] }) }]]);
  return store;
}

test('renaming and joining reaches records, plans and saved filters', async () => {
  const s = await filled(), changes = retag(s, 'kids', 'Kids');
  assert.deepEqual(changes.map(([t, x]) => `${t}/${x.id}`).sort(), ['queries/q', 'records/1', 'repeats/p']);
  await s.write(changes);
  assert.deepEqual(tagList(s).map((t) => [t.name, t.records, t.plans, t.spent]), [['Kids', 2, 1, 2000], ['trip', 1, 0, 1000]]);
  assert.deepEqual(JSON.parse(s.get('queries', 'q').filter).rules[0].value, ['Kids']);
  assert.equal(s.get('records', '1').note, 'n');
});
test('deleting a tag leaves the records', async () => {
  const s = await filled();
  await s.write(retag(s, 'trip', ''));
  assert.deepEqual(s.get('records', '1').tags, ['kids']);
  assert.equal(s.all('records').length, 3);
});
test('typed tags reuse the spelling that exists, and the coin decides the order', async () => {
  const s = await filled();
  assert.deepEqual(readTags('TRIP, new one', ['trip']), ['new one', 'trip']);
  assert.equal(suggestTags(s, 'start-food')[0], 'kids');
  assert.equal(suggestTags(s, 'start-fun')[0], 'Kids');
});
