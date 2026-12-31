// The list of records, with search, plans, and swipe to delete.
import { h, button, chips, toast, attempt, disc, iconButton, empty, panel } from './ui.js';
import { TYPES, flow, money, dayName, planned, advance, today, EVERY, baseValue, within, period, periodName, shiftPeriod } from './core.js';
import { openEntry } from './entry.js';
import { openTags, tagList } from './tags.js';

/** Tags and the note, on lines of their own so they can be read. */
const extras = (r) => [r.tags.length ? h('span', { className: 'pills' }, r.tags.map((t) => h('i', {}, `#${t}`))) : null, r.note ? h('small', { className: 'note' }, r.note) : null];

const SIGN = { Income: '+', Expense: '−' };

/** Records under one clear heading for each day. `sums`: day to [amount, currency], shown beside the date. */
export function byDay(app, list, sums = new Map()) {
  const out = [];
  let day = null;
  for (const r of list) {
    if (r.date !== day) { day = r.date; out.push(h('h2', { className: 'day' }, h('span', {}, dayName(day)), sums.has(day) && h('span', {}, money(...sums.get(day), { sign: true })))); }
    out.push(recordRow(app, r));
  }
  return out;
}

function recordRow(app, r) {
  const { store } = app, a = store.byId.get(r.from), b = store.byId.get(r.to), type = flow(a, b);
  const main = type === 'Income' ? a : b, other = type === 'Income' ? b : a;
  const right = type === 'Expense' || type === 'Income' ? r[type === 'Income' ? 'toAmount' : 'amount'] : r.amount;
  const cur = (type === 'Income' ? b : a)?.currency;
  const details = `${type === 'Income' ? 'to' : 'from'} ${other?.name}`;
  const row = h('button', { type: 'button', className: 'row', onclick: () => { if (!row.swiped) openEntry(app, { record: r }); } },
    main ? disc({ ...main, limit: 0 }, { size: 38 }) : null, h('span', { className: 'what' }, h('b', {}, main?.name ?? '?'), h('small', {}, details), extras(r)),
    h('b', { className: `sum ${type === 'Income' ? 'in' : ''}` }, (SIGN[type] ?? '') + money(right, cur)));
  const wrap = h('div', { className: 'swipe' }, button('Delete', () => removeRecord(app, r), 'under', { tabIndex: -1, 'aria-hidden': 'true' }), row);
  swipe(row, { left: 88 });
  return wrap;
}

async function removeRecord(app, r) {
  if (await attempt(() => app.store.write([['records', r.id, null]]))) toast('Deleted.', ['Undo', () => attempt(() => app.store.put('records', r))]);
}

/** Moves a row sideways under the finger. Left keeps the button behind it open; right does something at once. */
function swipe(row, { left = 0, right }) {
  let x0 = null, y0, base = 0, x = 0;
  const move = (v, smooth) => { x = v; row.style.transition = smooth ? 'transform .18s' : 'none'; row.style.transform = v ? `translateX(${v}px)` : ''; };
  row.addEventListener('pointerdown', (e) => { if (e.button) return; x0 = e.clientX; y0 = e.clientY; base = x; row.swiped = false; });
  row.addEventListener('pointermove', (e) => {
    if (x0 === null) return;
    const dx = e.clientX - x0;
    if (!row.swiped) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(e.clientY - y0)) return;
      row.swiped = true;
      row.setPointerCapture(e.pointerId);
    }
    move(Math.max(-left * 1.3, Math.min(right ? 140 : 0, base + dx)));
  });
  const end = (e) => {
    if (x0 === null) return;
    x0 = null;
    if (!row.swiped) { if (x) { move(0, true); row.swiped = true; setTimeout(() => { row.swiped = false; }, 50); } return; }
    setTimeout(() => { row.swiped = false; }, 50);
    if (right && x > 90 && e.type === 'pointerup') { move(0, true); return right(); }
    move(x < -left / 2 ? -left : 0, true);
  };
  row.addEventListener('pointerup', end);
  row.addEventListener('pointercancel', end);
}

// ---------- plans ----------

async function settle(app, plan, add) {
  const next = advance(plan), changes = [next ? ['repeats', next] : ['repeats', plan.id, null]];
  // The ID comes from the plan and its date, so two phones adding the same one still make one record.
  const id = `${plan.id}-${plan.next}`;
  if (add) changes.push(['records', { ...plan, id, date: plan.next < today() ? plan.next : today() }]);
  if (await attempt(() => app.store.write(changes))) toast(add ? 'Added to your records.' : 'Skipped this time.', ['Undo', () => attempt(() => app.store.write([['repeats', plan], ...(add ? [['records', id, null]] : [])]))]);
}

function planRow(app, r, act) {
  const { store } = app, a = store.byId.get(r.from), b = store.byId.get(r.to), main = a?.kind === 'income' ? a : b;
  const late = r.next < today();
  const row = h('div', { className: 'row plan' },
    h('button', { type: 'button', className: 'row-main', onclick: () => { if (!row.swiped) openEntry(app, { plan: r }); } }, main ? disc({ ...main, limit: 0 }, { size: 38 }) : null, h('span', { className: 'what' }, h('b', {}, main?.name ?? '?'), h('small', {}, `${late ? 'was due ' : ''}${dayName(r.next)} · ${EVERY[r.every].toLowerCase()}${r.until ? ` until ${dayName(r.until)}` : ''}`), extras(r)), h('b', { className: 'sum' }, money(r.amount, a?.currency))),
    act && h('span', { className: 'plan-acts' }, button('Skip', () => settle(app, r, false)), button('Add', () => settle(app, r, true), 'primary')));
  if (act) swipe(row, { right: () => settle(app, r, true) });
  return row;
}

function allPlans(app) {
  const p = panel('Planned and repeating', () => {
    const list = [...app.store.all('repeats')].sort((a, b) => a.next.localeCompare(b.next));
    return list.length ? h('div', { className: 'list' }, list.map((r) => planRow(app, r, false))) : empty('Nothing is planned. Choose a repeat, or a day in the future, when you add a record.');
  });
  const redraw = () => p.refresh();
  app.store.addEventListener('change', redraw);
  p.onclose = () => app.store.removeEventListener('change', redraw);
}

// ---------- the page ----------

export function matches(app, r, words) {
  if (!words.length) return true;
  const { byId } = app.store;
  const text = `${byId.get(r.from)?.name} ${byId.get(r.to)?.name} ${r.note} ${r.tags.map((t) => `#${t}`).join(' ')} ${r.date} ${(r.amount / 100).toFixed(2)} ${(r.amount / 100).toFixed(2).replace('.', ',')}`.toLowerCase();
  return words.every((w) => text.includes(w));
}

export function recordsPage(app) {
  const { store } = app, s = (app.view.records ??= { text: '', type: 'All', shown: 60, month: null, tag: '' });
  const tags = tagList(store).filter((t) => t.records).map((t) => t.name);
  if (s.tag && !tags.includes(s.tag)) s.tag = '';
  const list = h('div');
  const search = h('input', { type: 'search', placeholder: 'Search name, tag, note or amount', value: s.text, 'aria-label': 'Search records', oninput: () => { s.text = search.value; s.shown = 60; fill(); } });

  function fill() {
    const words = s.text.toLowerCase().split(/\s+/).filter(Boolean);
    let found = store.all('records').filter((r) => (s.type === 'All' || flow(store.byId.get(r.from), store.byId.get(r.to)) === s.type) && (!s.tag || r.tags.includes(s.tag)) && matches(app, r, words));
    if (s.month) found = within(found, s.month);
    found.sort((a, b) => b.date.localeCompare(a.date) || (a.id < b.id ? 1 : -1));
    const S = store.settings, perDay = new Map();
    for (const r of found) {
      const type = flow(store.byId.get(r.from), store.byId.get(r.to));
      if (type === 'Expense' || type === 'Income') perDay.set(r.date, (perDay.get(r.date) ?? 0) + (baseValue(r, store.byId, S) ?? 0) * (type === 'Expense' ? -1 : 1));
    }
    const out = byDay(app, found.slice(0, s.shown), new Map([...perDay].map(([d, v]) => [d, [v, S.currency]])));
    if (found.length > s.shown) out.push(button('Show more', () => { s.shown += 100; fill(); }));
    if (!found.length) out.push(store.all('records').length ? empty('No records match.') : empty('No records yet. On Coins, drag an account onto an expense.', button('Go to Coins', () => app.go('coins'), 'primary')));
    list.replaceChildren(...out);
  }
  fill();

  const plans = planned(store.all('repeats'));
  const step = (n) => () => { s.month = shiftPeriod('month', s.month, n, store.settings.monthStart); app.draw(); };
  return h('div', {},
    h('div', { className: 'bar' }, h('h1', {}, 'Records'), iconButton('tag', 'Tags', () => openTags(app)), iconButton('repeat', 'Planned and repeating', () => allPlans(app))),
    search,
    chips([['All', 'All'], ...TYPES.map((t) => [t, t])], s.type, (v) => { s.type = v; app.draw(); }),
    tags.length ? h('div', { className: 'tags' }, chips([['', 'Any tag'], ...[...new Set([s.tag, ...tags])].filter(Boolean).map((t) => [t, `#${t}`])], s.tag, (v) => { s.tag = v; s.shown = 60; app.draw(); })) : null,
    h('div', { className: 'nav' }, s.month && iconButton('left', 'Earlier', step(-1)), h('b', {}, s.month ? periodName('month', s.month) : 'All dates'), s.month && iconButton('right', 'Later', step(1)), button(s.month ? 'All dates' : 'By month', () => { s.month = s.month ? null : period('month', today(), store.settings.monthStart); app.draw(); }, 'link')),
    plans.length ? h('section', { className: 'plans' }, h('h2', { className: 'day' }, h('span', {}, 'Planned')), plans.map((r) => planRow(app, r, true)), h('p', { className: 'hint' }, 'Swipe right or tap Add when it has happened.')) : null,
    list);
}
