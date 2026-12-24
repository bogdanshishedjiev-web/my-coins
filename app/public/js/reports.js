// Where the money goes: totals, categories, tags and a chart over time.
import { h, button, chips, disc, iconButton, empty, panel, field } from './ui.js';
import { icon } from './icons.js';
import { flow, money, period, periodName, shiftPeriod, within, today, totals, baseValue, isDate, toDate } from './core.js';
import { recordRow } from './records.js';

const COUNT = { week: 8, month: 12, year: 5 };

export function reportsPage(app) {
  const { store } = app, S = store.settings;
  const s = (app.view.reports ??= { unit: 'month', type: 'Expense', by: 'coin', p: period('month', today(), S.monthStart), table: false });
  const set = (o) => { Object.assign(s, o); app.draw(); };
  const records = store.all('records'), now = within(records, s.p), t = totals(now, store.byId, S);

  const dates = (key, label) => field(label, h('input', { type: 'date', value: s.p[key], onchange: (e) => {
    const p = { ...s.p, [key]: e.target.value };
    if (isDate(p[key]) && p.start <= p.end) set({ p });
  } }));

  const rows = now.filter((r) => flow(store.byId.get(r.from), store.byId.get(r.to)) === s.type);
  const groups = new Map();
  for (const r of rows) {
    const v = baseValue(r, store.byId, S) ?? 0;
    const keys = s.by === 'tag' ? (r.tags.length ? r.tags.map((x) => `#${x}`) : ['No tag']) : [s.type === 'Expense' ? r.to : r.from];
    for (const k of keys) { const g = groups.get(k) ?? { sum: 0, list: [] }; g.sum += v; g.list.push(r); groups.set(k, g); }
  }
  const sorted = [...groups].sort((a, b) => b[1].sum - a[1].sum), top = Math.max(1, ...sorted.map(([, g]) => g.sum)), all = t[s.type];
  const manyTags = s.by === 'tag' && rows.some((r) => r.tags.length > 1);

  return h('div', {},
    h('div', { className: 'bar' }, h('h1', {}, 'Reports')),
    chips([['week', 'Week'], ['month', 'Month'], ['year', 'Year'], ['custom', 'Any dates']], s.unit, (u) => set({ unit: u, p: u === 'custom' ? s.p : period(u, s.p.end < today() ? s.p.end : today(), S.monthStart) })),
    s.unit === 'custom' ? h('div', { className: 'two' }, dates('start', 'From'), dates('end', 'Until'))
      : h('div', { className: 'nav' }, iconButton('left', 'Earlier', () => set({ p: shiftPeriod(s.unit, s.p, -1, S.monthStart) })), h('b', {}, periodName(s.unit, s.p)), iconButton('right', 'Later', () => set({ p: shiftPeriod(s.unit, s.p, 1, S.monthStart) }))),
    h('div', { className: 'top card' }, [['Spent', t.Expense], ['Received', t.Income], ['Left over', t.Income - t.Expense]].map(([l, v]) => h('div', {}, h('small', {}, l), h('b', {}, money(v, S.currency, { short: true }))))),
    t.missing ? button(`${t.missing} records are left out because an exchange rate is missing. Tap to set it.`, app.openSettings, 'notice') : null,
    s.unit !== 'custom' && trend(app, s, records, set),
    h('section', { className: 'card' },
      h('div', { className: 'switches' }, chips([['Expense', 'Spent'], ['Income', 'Received']], s.type, (type) => set({ type })), chips([['coin', s.type === 'Expense' ? 'By category' : 'By source'], ['tag', 'By tag']], s.by, (by) => set({ by }))),
      sorted.length ? sorted.map(([k, g]) => {
        const c = store.byId.get(k), name = c?.name ?? k;
        return h('button', { type: 'button', className: 'share', onclick: () => detail(app, `${name}, ${periodName(s.unit === 'custom' ? 'week' : s.unit, s.p)}`, g.list) },
          c ? disc({ ...c, limit: 0 }, { size: 34 }) : null,
          h('span', { className: 'share-main' }, h('span', {}, h('b', {}, name), h('b', {}, money(g.sum, S.currency))), h('span', { className: 'track' }, h('i', { style: { width: `${(g.sum / top) * 100}%` } })), h('small', {}, `${all ? Math.round((g.sum / all) * 100) : 0}% · ${g.list.length} ${g.list.length === 1 ? 'record' : 'records'}`)),
          icon('right', 18));
      }) : empty(s.type === 'Expense' ? 'Nothing spent in this time.' : 'Nothing received in this time.'),
      manyTags && h('p', { className: 'hint' }, 'A record with two tags counts under both, so these can add up to more than the total.')));
}

function detail(app, title, list) {
  let shown = 60;
  const ids = new Set(list.map((r) => r.id));
  const p = panel(title, () => {
    const now = app.store.all('records').filter((r) => ids.has(r.id)).sort((a, b) => b.date.localeCompare(a.date));
    return [h('div', { className: 'list' }, now.slice(0, shown).map((r) => recordRow(app, r, { dated: true }))), now.length > shown && button('Show more', () => { shown += 100; p.draw(); })];
  });
  const redraw = () => p.refresh();
  app.store.addEventListener('change', redraw);
  p.onclose = () => app.store.removeEventListener('change', redraw);
}

function trend(app, s, records, set) {
  const { store } = app, S = store.settings, n = COUNT[s.unit];
  const bars = Array.from({ length: n }, (_, i) => shiftPeriod(s.unit, s.p, i - n + 1, S.monthStart)).map((p) => ({ p, ...totals(within(records, p), store.byId, S) }));
  const max = Math.max(...bars.flatMap((b) => [b.Income, b.Expense]));
  if (!max) return null;
  const short = (p) => (s.unit === 'year' ? p.start.slice(0, 4) : toDate(p.start).toLocaleDateString('en-GB', s.unit === 'week' ? { day: 'numeric', month: 'numeric' } : { month: n > 8 ? 'narrow' : 'short' }));
  const say = (b) => `${periodName(s.unit, b.p)}: received ${money(b.Income, S.currency)}, spent ${money(b.Expense, S.currency)}`;
  const tip = h('p', { className: 'hint tip', 'aria-live': 'polite' }, say(bars.at(-1)));
  return h('section', { className: 'card' },
    h('div', { className: 'legend' }, h('span', { className: 'k in' }, 'Received'), h('span', { className: 'k out' }, 'Spent'), button(s.table ? 'Chart' : 'Table', () => set({ table: !s.table }), 'link')),
    s.table ? h('table', {}, h('thead', {}, h('tr', {}, ['', 'Received', 'Spent', 'Left over'].map((x) => h('th', { scope: 'col' }, x)))), h('tbody', {}, bars.map((b) => h('tr', {}, h('th', { scope: 'row' }, periodName(s.unit, b.p)), [b.Income, b.Expense, b.Income - b.Expense].map((v) => h('td', {}, money(v, S.currency, { short: true })))))))
      : [h('div', { className: 'chart' }, h('span', { className: 'max' }, money(max, S.currency, { short: true })), bars.map((b, i) => h('button', { type: 'button', 'aria-label': say(b), className: i === n - 1 ? 'on' : '', onpointerenter: () => { tip.textContent = say(b); }, onfocus: () => { tip.textContent = say(b); }, onclick: () => { if (i < n - 1) set({ p: b.p }); } },
        h('span', { className: 'cols' }, h('i', { className: 'in', style: { height: `${(b.Income / max) * 100}%` } }), h('i', { className: 'out', style: { height: `${(b.Expense / max) * 100}%` } })), h('small', {}, short(b.p))))), tip]);
}
