// The Queries screen: filters by tapping, SQL by hand, and saved questions.
import { h, button, chips, select, toast, attempt, empty, iconButton, panel, field, download, ask } from './ui.js';
import { FIELDS, OPS, GROUPS, MEASURES, DAYS, toSql } from './query.js';
import { TYPES, uid, money } from './core.js';
import { toCsv } from './csv.js';

const MONEY = /^(amount|total|average|largest|balance|limit_amount|sum\(amount\)|avg\(amount\)|max\(amount\)|min\(amount\))$/i;

const SCHEME = [
  ['records', 'One row for each transaction', [['id', 'number of the record'], ['date', '2026-12-31'], ['year', '2026'], ['month', '2026-12'], ['weekday', DAYS[0]], ['type', TYPES.join(', ')], ['category', 'name of the category'], ['account', 'name of the account'], ['from_coin', 'where the money left'], ['to_coin', 'where it arrived'], ['amount', 'in CUR'], ['original_amount', 'in its own currency'], ['original_currency', 'EUR, BGN, …'], ['tags', 'all its tags, in one text'], ['note', 'your note']]],
  ['record_tags', 'One row for each tag of a record', [['record_id', '= records.id'], ['tag', 'the tag, without #']]],
  ['coins', 'Your accounts and categories', [['name', '= records.category or records.account'], ['kind', 'account, income, expense, goal, debt'], ['currency', 'EUR, BGN, …'], ['balance', 'money in it now'], ['limit_amount', 'monthly limit or goal'], ['hidden', '1 = hidden, 0 = shown']]],
];

/** The tables with their attributes. A tap on a name puts it into the SQL text. */
function openTables(store, put) {
  const add = (word) => () => { put(word); toast(`${word} is in your SQL now.`); };
  panel('Tables', () => [
    h('p', {}, 'Tap a name to put it into your SQL.'),
    SCHEME.map(([name, what, columns]) => h('section', { className: 'scheme' },
      h('button', { type: 'button', className: 'head', onclick: add(name) }, h('b', {}, name), h('small', {}, what)),
      columns.map(([c, hint]) => h('button', { type: 'button', onclick: add(c) }, h('b', {}, c), h('small', {}, hint.replace('CUR', store.settings.currency)))))),
    h('p', { className: 'hint' }, 'This is a copy of your records, so nothing you type in SQL can change them.'),
  ], { cls: 'tables' });
}

export function queriesPage(app) {
  const { store } = app;
  const s = (app.view.queries ??= { tab: 'filter', filter: { rules: [{ field: 'type', op: 'in', value: ['Expense'] }], group: 'category', measure: 'SUM(amount)' }, sql: null, out: null, error: '', name: '', id: null });
  const box = h('div'), result = h('div', { 'aria-live': 'polite' });
  const choices = (f) => ({
    type: TYPES, weekday: DAYS,
    category: [...new Set(store.coins.filter((c) => c.kind === 'expense' || c.kind === 'income').map((c) => c.name))],
    account: [...new Set(store.coins.filter((c) => ['account', 'goal', 'debt'].includes(c.kind)).map((c) => c.name))],
    tag: [...new Set(store.all('records').flatMap((r) => r.tags))].sort(),
    currency: [...new Set(store.coins.map((c) => c.currency))],
  })[f] ?? [];
  const sql = () => (s.tab === 'sql' ? s.sql ?? toSql(s.filter) : toSql(s.filter));

  let turn = 0;
  async function run() {
    const mine = ++turn;
    s.error = '';
    result.classList.add('busy');
    try { const out = await app.runner.run(sql()); if (mine !== turn) return; s.out = out; } catch (e) { if (mine !== turn) return; s.out = null; s.error = e.message; }
    result.classList.remove('busy');
    showResult();
  }

  function showResult() {
    if (s.error) return result.replaceChildren(h('p', { className: 'notice bad' }, s.tab === 'sql' ? `The database answered: ${s.error}` : s.error));
    if (!s.out) return result.replaceChildren();
    const { cols, rows, more } = s.out;
    const isMoney = cols.map((c) => MONEY.test(c.trim()));
    const show = (v, i) => (v === null ? '–' : typeof v !== 'number' ? String(v) : isMoney[i] ? money(Math.round(v * 100), store.settings.currency) : String(Math.round(v * 100) / 100));
    result.replaceChildren(
      h('div', { className: 'result-head' }, h('b', {}, more ? 'First 5,000 rows' : `${rows.length} ${rows.length === 1 ? 'row' : 'rows'}`), button('Download', () => download('my-coins-query.csv', toCsv([cols, ...rows]), 'text/csv')), button('Save query', save)),
      rows.length ? h('div', { className: 'scroll card' }, h('table', {}, h('thead', {}, h('tr', {}, cols.map((c, i) => h('th', { scope: 'col', className: typeof rows[0][i] === 'number' ? 'n' : '' }, c.replace(/_/g, ' '))))), h('tbody', {}, rows.slice(0, 300).map((r) => h('tr', {}, r.map((v, i) => h('td', { className: typeof v === 'number' ? 'n' : '' }, show(v, i)))))))) : empty('Nothing matches.'),
      rows.length > 300 ? h('p', { className: 'hint' }, 'The first 300 rows are shown. Download has them all.') : '');
  }

  function save() {
    let name = s.name;
    const p = panel('Save query', () => [field('Name', h('input', { value: name, maxLength: 60, id: 'query-name', oninput: (e) => { name = e.target.value; } })), h('div', { className: 'actions' }, s.id && button('Save as new', () => done(uid())), button('Save', () => done(s.id ?? uid()), 'primary'))], { cls: 'small' });
    async function done(id) {
      if (!name.trim()) return toast('Give it a name first.');
      if (await attempt(() => store.put('queries', { id, name, sql: s.tab === 'sql' ? sql() : '', filter: s.tab === 'sql' ? '' : JSON.stringify(s.filter) }))) { Object.assign(s, { id, name }); p.close(); toast('Saved. Find it under Saved.'); }
    }
  }

  function pick(rule) {
    const f = FIELDS[rule.field][0], list = [...new Set([...choices(rule.field), ...rule.value])];
    const p = panel(f, () => [list.length ? h('div', { className: 'chips wide' }, list.map((v) => h('button', { type: 'button', className: 'chip', 'aria-pressed': String(rule.value.includes(v)), onclick: () => { rule.value = rule.value.includes(v) ? rule.value.filter((x) => x !== v) : [...rule.value, v]; p.draw(); } }, v))) : empty(rule.field === 'tag' ? 'You have no tags yet.' : 'Nothing to choose from yet.'), h('div', { className: 'actions' }, button('Done', () => p.close(), 'primary'))], { cls: 'small' });
    p.onclose = () => { drawBox(); run(); };
  }

  function drawBox() {
    const redo = () => { drawBox(); run(); };
    if (s.tab === 'filter') {
      const f = s.filter;
      const valueOf = (r) => {
        const kind = FIELDS[r.field][1];
        if (kind === 'pick') return button(r.value.length ? r.value.join(', ') : 'Choose…', () => pick(r), 'value');
        return h('input', { type: kind === 'date' ? 'date' : 'text', inputMode: kind === 'number' ? 'decimal' : undefined, value: r.value, 'aria-label': `${FIELDS[r.field][0]} value`, onchange: (e) => { r.value = e.target.value; redo(); } });
      };
      const start = (field) => ({ field, op: Object.keys(OPS[FIELDS[field][1]])[0], value: FIELDS[field][1] === 'pick' ? [] : '' });
      box.replaceChildren(h('section', { className: 'card rules' },
        f.rules.map((r, i) => h('div', { className: 'rule' },
          select(Object.entries(FIELDS).map(([k, v]) => [k, v[0]]), r.field, (v) => { f.rules[i] = start(v); redo(); }, { 'aria-label': 'Field' }),
          select(Object.entries(OPS[FIELDS[r.field][1]]), r.op, (v) => { r.op = v; redo(); }, { 'aria-label': 'Condition' }),
          valueOf(r), iconButton('close', 'Remove this filter', () => { f.rules.splice(i, 1); redo(); }))),
        button('+ Add filter', () => { f.rules.push(start(['category', 'date', 'amount', 'tag'].find((k) => !f.rules.some((r) => r.field === k)) ?? 'note')); redo(); }, 'link'),
        h('div', { className: 'two' }, field('Group by', select(Object.entries(GROUPS), f.group, (v) => { f.group = v; redo(); })), f.group && field('Show', select(Object.entries(MEASURES), f.measure, (v) => { f.measure = v; redo(); })))),
        h('details', { className: 'sql' }, h('summary', {}, 'The same question in SQL'), h('pre', {}, toSql(f)), button('Edit as SQL', () => { s.sql = toSql(f); s.id = null; s.name = ''; go('sql'); }, 'link')));
    } else if (s.tab === 'sql') {
      const area = h('textarea', { rows: 8, spellcheck: false, autocapitalize: 'off', 'aria-label': 'SQL', id: 'sql', value: sql(), oninput: () => { s.sql = area.value; }, onkeydown: (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) run(); } });
      box.replaceChildren(area, h('div', { className: 'actions' }, button('Tables', () => openTables(store, (word) => {
        area.setRangeText(word, area.selectionStart, area.selectionEnd, 'end');
        s.sql = area.value;
      })), button('Run', run, 'primary')));
    } else {
      const list = [...store.all('queries')].sort((a, b) => a.name.localeCompare(b.name));
      box.replaceChildren(list.length ? h('div', { className: 'card' }, list.map((q) => h('div', { className: 'saved' }, h('button', { type: 'button', onclick: () => open(q) }, h('b', {}, q.name), h('small', {}, q.sql ? 'SQL' : 'Filter')), iconButton('close', `Delete ${q.name}`, async () => {
        if (await ask(`Delete "${q.name}"?`, 'Only the saved question goes. Your records stay.', 'Delete', { danger: true })) { await attempt(() => store.write([['queries', q.id, null]])); if (s.id === q.id) s.id = null; drawBox(); }
      })))) : empty('No saved queries yet. Make one under Filters or SQL, then tap Save query.'));
      result.replaceChildren();
    }
  }

  function open(q) {
    s.id = q.id;
    s.name = q.name;
    if (q.sql) { s.sql = q.sql; return go('sql'); }
    try {
      const f = JSON.parse(q.filter);
      f.rules = f.rules.filter((r) => FIELDS[r.field] && r.op in OPS[FIELDS[r.field][1]] && (FIELDS[r.field][1] !== 'pick' || Array.isArray(r.value)));
      s.filter = f;
      go('filter');
    } catch { toast('This saved query can not be read.'); }
  }
  function go(tab) { s.tab = tab; s.out = null; s.error = ''; app.draw(); }

  drawBox();
  if (s.tab !== 'saved') run();
  return h('div', {}, h('div', { className: 'bar' }, h('h1', {}, 'Queries')),
    chips([['filter', 'Filters'], ['sql', 'SQL'], ['saved', 'Saved']], s.tab, go), box, result);
}
