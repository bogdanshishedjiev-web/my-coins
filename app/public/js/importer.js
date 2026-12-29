// The import screen: choose a file, check how it is read, then save.
import { h, button, panel, field, select, toast, attempt } from './ui.js';
import { decode, parseCsv, findHeader, guessColumns, guessDecimal, guessMonthFirst, guessType, readRows, FIELDS } from './csv.js';
import { splitCoinKeeper, readCoinKeeper, correctCoinKeeper } from './coinkeeper.js';
import { TYPES, money, flow, dayName, cleanSettings, totalBalance, balances } from './core.js';

export function openImport(app) {
  const { store } = app;
  let s = null, out = null;

  async function choose(picked) {
    if (!picked) return;
    await attempt(async () => {
      const all = parseCsv(decode(await picked.arrayBuffer()));
      if (all.length < 2) throw new Error('This file has no rows to import.');
      const file = splitCoinKeeper(all);
      if (file) { s = { name: picked.name, file, count: {}, apart: true }; return; }
      const head = findHeader(all), rows = all.slice(head + 1);
      s = { name: picked.name, header: all[head], rows, map: guessColumns(all[head]), types: {}, noType: '', fileCurrency: store.settings.currency };
      guess();
    });
    p.draw();
  }
  const column = (k) => (s.map[k] < 0 ? [] : s.rows.map((r) => r[s.map[k]] ?? ''));
  function guess() {
    s.decimal = guessDecimal(column('amount'));
    s.monthFirst = guessMonthFirst(column('date'));
    // Only words from the start of real rows matter; a second table below the list has other columns.
    s.types = Object.fromEntries([...new Set(column('type'))].slice(0, 30).map((w) => [w, s.types[w] || guessType(w)]));
    if (s.map.type < 0 && !s.noType) s.noType = column('amount').some((v) => /^\s*[-−(]/.test(v)) ? 'sign' : 'Expense';
  }

  async function save() {
    const n = out.records.length, aside = out.aside ?? [];
    const changes = [...out.coins.map((c) => ['coins', c]), ...aside.map((c) => ['coins', c]), ...out.records.map((r) => ['records', r])];
    const back = [...out.coins.map((c) => ['coins', c.id, null]), ...aside.map((c) => ['coins', store.get('coins', c.id)]), ...out.records.map((r) => ['records', r.id, null])];
    if (out.settings) { changes.push(['settings', out.settings]); back.push(['settings', store.settings]); }
    if (await attempt(() => store.write(changes))) {
      p.close();
      toast(`${n} ${n === 1 ? 'record' : 'records'} imported.`, ['Undo', () => attempt(() => store.write(back))]);
    }
  }

  /** Records from an earlier import that turned old lev categories into euro. */
  function correction(fix) {
    const n = fix.changed.length, others = store.all('records').length - n, back = [...new Set(fix.changed.flatMap((r) => [r.from, r.to]))];
    const names = fix.coins.filter((c) => back.includes(c.id)).map((c) => c.name);
    const put = async () => {
      const changes = [...fix.coins.map((c) => ['coins', c]), ...fix.changed.map((r) => ['records', r]), ...fix.empty.map((c) => ['coins', c.id, null])];
      const undo = [...fix.empty.map((c) => ['coins', c]), ...fix.changed.map((r) => ['records', store.get('records', r.id)]), ...fix.coins.map((c) => ['coins', c.id, null])];
      if (await attempt(() => store.write(changes))) {
        p.close();
        toast(`${n} ${n === 1 ? 'record' : 'records'} corrected.`, ['Undo', () => attempt(() => store.write(undo))]);
      }
    };
    return [
      h('p', { className: 'hint' }, `${s.name}, a full CoinKeeper file`),
      h('section', { className: 'card' }, h('h3', {}, 'Put old categories back in leva'),
        h('p', {}, `${n} ${n === 1 ? 'record goes' : 'records go'} back to the old category or income source, with the amount in leva, as in CoinKeeper.`),
        h('p', { className: 'hint' }, `Nothing is added twice. The other ${others} records, your account balances and your own changes to dates, tags and notes stay as they are.`),
        fix.missing ? h('p', { className: 'hint' }, `${fix.missing} ${fix.missing === 1 ? 'record' : 'records'} from the file ${fix.missing === 1 ? 'is' : 'are'} not in the app. To add them, choose the file again afterwards.`) : null),
      names.length ? h('p', { className: 'hint' }, `They stay out of sight on the first page, under Settings, Hidden coins: ${names.join(', ')}`) : null,
      h('div', { className: 'actions' }, button('Other file', () => { s = null; p.draw(); }), button(`Correct ${n}`, put, 'primary')),
    ];
  }

  /** The preview of a full CoinKeeper file. Nothing needs choosing; the choices are there for those who want them. */
  function coinKeeper() {
    const fix = correctCoinKeeper(s.file, store.coins, store.all('records'), store.all('repeats'), store.settings);
    if (fix.changed.length) return correction(fix);
    out = readCoinKeeper(s.file, s, store.coins, store.all('records'), store.settings);
    const coins = [...store.coins.filter((c) => !out.aside.some((x) => x.id === c.id)), ...out.aside, ...out.coins], by = new Map(coins.map((c) => [c.id, c]));
    const total = totalBalance(coins, [...store.all('records'), ...out.records], out.settings), own = store.all('records').length - out.duplicates;
    const types = {};
    for (const r of out.records) { const t = flow(by.get(r.from), by.get(r.to)); types[t] = (types[t] ?? 0) + 1; }
    const dates = out.records.map((r) => r.date).sort(), shown = out.coins.filter((c) => c.kind === 'account' && !c.hidden), old = out.coins.filter((c) => c.hidden), left = balances(shown, out.records);
    return [
      h('p', { className: 'hint' }, `${s.name}, a full CoinKeeper file`),
      h('section', { className: 'card' }, h('h3', {}, `${out.records.length} new ${out.records.length === 1 ? 'record' : 'records'}`),
        dates.length ? h('p', { className: 'line' }, h('span', {}, 'From'), h('b', {}, `${dayName(dates[0])} to ${dayName(dates.at(-1))}`)) : null,
        Object.entries(types).map(([t, n]) => h('p', { className: 'line' }, h('span', {}, t), h('b', {}, String(n)))),
        h('p', { className: 'line' }, h('span', {}, 'Balance after the import'), h('b', {}, money(total.sum, store.settings.currency))),
        out.duplicates ? h('p', { className: 'hint' }, `${out.duplicates} are already in the app and are left out.`) : null,
        own > 0 ? h('p', { className: 'hint' }, `${own} ${own === 1 ? 'record' : 'records'} you added yourself ${own === 1 ? 'stays' : 'stay'}.`) : null,
        h('p', { className: 'hint' }, out.checked.same === out.checked.of ? `Checked: the totals of all ${out.checked.of} categories and income sources match CoinKeeper's own.` : `Take care: ${out.checked.of - out.checked.same} of ${out.checked.of} totals differ from CoinKeeper's own.`)),
      shown.length ? h('section', { className: 'card' }, h('h3', {}, 'Accounts'), h('p', { className: 'hint' }, 'A tick counts the account in the total balance.'),
        shown.map((c) => h('label', { className: 'line' }, h('span', { className: 'check' }, h('input', { type: 'checkbox', checked: c.inTotal, onchange: (e) => { s.count[c.name] = e.target.checked; p.draw(); } }), c.name), h('b', {}, money(left.get(c.id), c.currency))))) : null,
      old.length ? h('p', { className: 'hint' }, `Not used any more, so kept out of sight under Settings, Hidden coins: ${old.map((c) => c.name).join(', ')}`) : null,
      out.skipped.length ? h('details', { className: 'card' }, h('summary', {}, `${out.skipped.length} ${out.skipped.length === 1 ? 'row' : 'rows'} can not be used`), out.skipped.slice(0, 20).map((x) => h('p', { className: 'sample' }, `${x.why}: ${x.text}`))) : null,
      h('div', { className: 'actions' }, button('Other file', () => { s = null; p.draw(); }), button(`Import ${out.records.length}`, save, 'primary', { disabled: !out.records.length })),
    ];
  }

  const p = panel('Import a file', () => {
    const file = h('input', { type: 'file', accept: '.csv,.tsv,.txt,text/csv', id: 'import-file', onchange: () => choose(file.files[0]) });
    if (!s) return [h('p', {}, 'Choose a CSV file from Keep Coins, CoinKeeper or your bank. You see everything before it is saved.'), file];
    if (s.file) return coinKeeper();
    out = readRows(s.rows, s, store.coins, store.all('records'), store.settings);
    const by = new Map([...store.coins, ...out.coins].map((c) => [c.id, c]));
    const cols = [['-1', 'Not in the file'], ...s.header.map((x, i) => [String(i), x || `Column ${i + 1}`])];
    const redraw = (fn) => (v) => { fn(v); p.draw(); };
    const reasons = Map.groupBy ? Map.groupBy(out.skipped, (x) => x.why) : out.skipped.reduce((m, x) => m.set(x.why, [...(m.get(x.why) ?? []), x]), new Map());
    const sums = {};
    for (const r of out.records) { const a = by.get(r.from), t = flow(a, by.get(r.to)), k = `${t} ${a.currency}`; sums[k] = [(sums[k]?.[0] ?? 0) + 1, (sums[k]?.[1] ?? 0) + r.amount, t, a.currency]; }
    return [
      h('p', { className: 'hint' }, s.name),
      h('section', { className: 'card' }, h('h3', {}, 'Columns'), FIELDS.map(([k, label]) => h('label', { className: 'line' }, h('span', {}, label), select(cols, String(s.map[k]), redraw((v) => { s.map[k] = +v; guess(); }))))),
      h('section', { className: 'card' }, h('h3', {}, 'How to read it'),
        s.map.type < 0 ? h('label', { className: 'line' }, h('span', {}, 'Amounts are'), select([['Expense', 'All spending'], ['Income', 'All income'], ['sign', 'Minus is spending, the rest is income']], s.noType, redraw((v) => { s.noType = v; })))
          : Object.keys(s.types).map((w) => h('label', { className: 'line' }, h('span', {}, `"${w || 'empty'}" means`), select([['', 'Choose…'], ...TYPES.slice(0, 3).map((t) => [t, t]), ['skip', 'Leave out']], s.types[w], redraw((v) => { s.types[w] = v; })))),
        h('label', { className: 'line' }, h('span', {}, 'Dates'), select([['', 'Day first, 24/12/2026'], ['1', 'Month first, 12/24/2026']], s.monthFirst ? '1' : '', redraw((v) => { s.monthFirst = !!v; }))),
        h('label', { className: 'line' }, h('span', {}, 'Decimals'), select([['.', 'Point, 1,250.50'], [',', 'Comma, 1.250,50']], s.decimal, redraw((v) => { s.decimal = v; }))),
        h('label', { className: 'line' }, h('span', {}, 'Currency if none is given'), select([...new Set([store.settings.currency, 'EUR', 'BGN', 'USD', 'GBP'])].map((c) => [c, c]), s.fileCurrency, redraw((v) => { s.fileCurrency = v; }))),
        out.rates.map((c) => field(`1 ${c} in ${store.settings.currency}`, h('input', { inputMode: 'decimal', placeholder: 'For example 0,92', onchange: async (e) => {
          const v = Number(e.target.value.replace(',', '.'));
          if (!(v > 0)) return toast('Type a number above zero.');
          await attempt(() => store.put('settings', cleanSettings({ ...store.settings, rates: { ...store.settings.rates, [c]: v } })));
          p.draw();
        } })))),
      h('section', { className: 'card' }, h('h3', {}, `${out.records.length} new ${out.records.length === 1 ? 'record' : 'records'}`),
        Object.values(sums).map(([n, sum, t, c]) => h('p', { className: 'line' }, h('span', {}, `${t}: ${n}`), h('b', {}, money(sum, c)))),
        out.duplicates ? h('p', { className: 'hint' }, `${out.duplicates} are already in the app and are left out.`) : null,
        out.coins.length ? h('p', { className: 'hint' }, `New coins: ${out.coins.map((c) => c.name).join(', ')}`) : null,
        out.records.slice(0, 6).map((r) => h('p', { className: 'sample' }, `${dayName(r.date)} · ${by.get(r.from).name} → ${by.get(r.to).name} · ${money(r.amount, by.get(r.from).currency)}`))),
      out.skipped.length ? h('details', { className: 'card' }, h('summary', {}, `${out.skipped.length} ${out.skipped.length === 1 ? 'row' : 'rows'} can not be used`), [...reasons].map(([why, list]) => [h('p', {}, h('b', {}, `${list.length} × ${why}`)), list.slice(0, 5).map((x) => h('p', { className: 'sample' }, x.text))])) : null,
      h('div', { className: 'actions' }, button('Other file', () => { s = null; p.draw(); }), button(`Import ${out.records.length}`, save, 'primary', { disabled: !out.records.length })),
    ];
  });
}
