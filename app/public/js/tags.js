// Tags: finding, renaming, joining and deleting them. A tag lives on the records that carry it.
import { h, button, panel, field, toast, attempt, ask, empty } from './ui.js';
import { icon } from './icons.js';
import { flow, money, baseValue, cleanTags } from './core.js';

/** Every tag in use, the most used first. */
export function tagList(store) {
  const all = new Map();
  for (const table of ['records', 'repeats']) for (const r of store.all(table)) for (const t of r.tags) {
    const g = all.get(t) ?? { name: t, records: 0, plans: 0, spent: 0, received: 0 };
    all.set(t, g);
    if (table === 'repeats') { g.plans++; continue; }
    g.records++;
    const type = flow(store.byId.get(r.from), store.byId.get(r.to)), v = baseValue(r, store.byId, store.settings) ?? 0;
    if (type === 'Expense') g.spent += v;
    else if (type === 'Income') g.received += v;
  }
  return [...all.values()].sort((a, b) => b.records - a.records || a.name.localeCompare(b.name));
}

/** Tags to offer for a record: first those used with the same coin, then the ones used last. */
export function suggestTags(store, coinId) {
  const seen = new Map();
  for (const r of store.all('records')) for (const t of r.tags) {
    const g = seen.get(t) ?? { here: 0, last: '' };
    seen.set(t, g);
    if (r.from === coinId || r.to === coinId) g.here++;
    if (r.date > g.last) g.last = r.date;
  }
  return [...seen].sort(([, a], [, b]) => b.here - a.here || b.last.localeCompare(a.last)).map(([t]) => t);
}

/** Typed tags. "food" becomes "Food" when that one exists already, so one tag never turns into two. */
export function readTags(text, known) {
  const have = new Map(known.map((t) => [t.toLowerCase(), t]));
  return cleanTags(cleanTags(text).map((t) => have.get(t.toLowerCase()) ?? t));
}

/** What must change to give a tag another name, or to take it off everywhere (to = ''). */
export function retag(store, from, to) {
  const changes = [];
  const swap = (tags) => cleanTags(tags.flatMap((t) => (t === from ? (to ? [to] : []) : [t])));
  for (const table of ['records', 'repeats']) for (const r of store.all(table)) if (r.tags.includes(from)) changes.push([table, { ...r, tags: swap(r.tags) }]);
  // Saved filters follow a new name. After a deletion they simply find nothing.
  if (to) for (const q of store.all('queries')) {
    try {
      const f = JSON.parse(q.filter);
      let hit = false;
      for (const rule of f.rules) if (rule.field === 'tag' && rule.value.includes(from)) { rule.value = swap(rule.value); hit = true; }
      if (hit) changes.push(['queries', { ...q, filter: JSON.stringify(f) }]);
    } catch { /* an SQL query, or one that can't be read */ }
  }
  return changes;
}

const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function openTags(app) {
  const { store } = app;
  const p = panel('Tags', () => {
    const list = tagList(store);
    if (!list.length) return empty('No tags yet. Add them on the amount screen, for example "holiday" or "kids". They group records across categories.');
    return list.map((t) => h('button', { type: 'button', className: 'row tag-row', onclick: () => editTag(app, t.name, p) },
      icon('tag', 22),
      h('span', { className: 'what' }, h('b', {}, `#${t.name}`), h('small', {}, [many(t.records, 'record'), t.plans && many(t.plans, 'plan')].filter(Boolean).join(' · '))),
      h('span', { className: 'sum' }, t.spent ? h('b', {}, money(t.spent, store.settings.currency)) : t.received ? h('b', { className: 'in' }, money(t.received, store.settings.currency, { sign: true })) : null)));
  });
  const redraw = () => p.refresh();
  store.addEventListener('change', redraw);
  p.onclose = () => store.removeEventListener('change', redraw);
}

function editTag(app, name, parent) {
  const { store } = app;
  let to = name;
  const p = panel(`#${name}`, () => [
    field('Name', h('input', { value: to, maxLength: 40, id: 'tag-name', oninput: (e) => { to = e.target.value; }, onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); rename(); } } })),
    h('div', { className: 'stack' }, button('Show its records', show)),
    h('div', { className: 'actions' }, button('Delete', remove, 'danger'), button('Save', rename, 'primary')),
  ], { cls: 'small' });

  function show() {
    app.view.records = { text: '', type: 'All', shown: 60, month: null, tag: name };
    p.close();
    parent.close();
    document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    app.go('records');
  }
  async function apply(next, message) {
    const changes = retag(store, name, next), before = changes.map(([table, x]) => [table, store.get(table, x.id)]);
    if (!(await attempt(() => store.write(changes)))) return;
    if (app.view.records?.tag === name) { app.view.records.tag = next; app.draw(); }
    p.close();
    toast(message, ['Undo', () => attempt(() => store.write(before))]);
  }
  async function rename() {
    const [next, ...more] = cleanTags(to);
    if (!next) return toast('Type a name first.');
    if (more.length) return toast('A tag can not have a comma or # in its name.');
    if (next === name) return p.close();
    const other = tagList(store).find((t) => t.name !== name && t.name.toLowerCase() === next.toLowerCase());
    if (other) {
      if (await ask(`Join with #${other.name}?`, `Everything tagged #${name} gets #${other.name} instead.`, 'Join')) await apply(other.name, `Joined with #${other.name}.`);
      return;
    }
    await apply(next, `Now called #${next}.`);
  }
  async function remove() {
    const t = tagList(store).find((x) => x.name === name);
    if (await ask(`Delete #${name}?`, `It comes off ${many((t?.records ?? 0) + (t?.plans ?? 0), 'record')}. The records themselves stay.`, 'Delete', { danger: true })) await apply('', 'Tag deleted.');
  }
}
