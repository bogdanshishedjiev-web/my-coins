// Settings: the Google Sheet, currencies, month start, PIN, import and backup.
import { h, button, panel, field, select, toast, attempt, ask, download, disc } from './ui.js';
import { today, cleanSettings, flow, baseValue } from './core.js';
import { toCsv } from './csv.js';
import { openImport } from './importer.js';
import { choosePin } from './lock.js';
import { editCoin } from './coins.js';
import { openTags } from './tags.js';
import { canConnect } from './google.js';
import { VERSION } from './version.js';

export function openSettings(app) {
  const { store } = app;
  const save = (o) => attempt(() => store.put('settings', cleanSettings({ ...store.settings, ...o })));
  const p = panel('Settings', () => {
    const S = store.settings, m = store.meta, used = store.coins.some((c) => c.currency !== S.currency) || store.all('records').length > 0;
    const others = [...new Set([...store.coins.map((c) => c.currency), ...Object.keys(S.rates)])].filter((c) => c !== S.currency);
    const hidden = store.coins.filter((c) => c.hidden);
    return [
      h('section', { className: 'card' }, h('h3', {}, 'Google Sheet'),
        app.demo ? h('p', {}, 'This is the trial with made-up data. It is never sent anywhere.')
          : m.sheetId ? [
            h('p', {}, app.sync.state().text, m.lastSync ? ` Last saved ${new Date(m.lastSync).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.` : ''),
            app.sync.problems.length ? h('details', {}, h('summary', {}, `${app.sync.problems.length} rows in the Sheet can not be read`), app.sync.problems.slice(0, 30).map((x) => h('p', { className: 'sample' }, x))) : null,
            h('div', { className: 'actions' }, h('a', { className: 'btn', href: `https://docs.google.com/spreadsheets/d/${encodeURIComponent(m.sheetId)}/edit`, target: '_blank', rel: 'noopener' }, 'Open the Sheet'), button('Save now', () => app.sync.tap(), 'primary')),
          ] : canConnect() ? [h('p', {}, 'Your records are only on this device. Connect to keep them in a Google Sheet in your own Drive. The app can reach only that Sheet.'), h('div', { className: 'actions' }, button('Connect to Google', () => app.sync.tap(), 'primary'))]
          : h('p', {}, 'Not set up yet. Your records are only on this device for now.')),
      h('section', { className: 'card' }, h('h3', {}, 'Money and months'),
        field('Main currency', select([...new Set([S.currency, 'EUR', 'USD', 'GBP', 'BGN', 'CHF', 'RON', 'TRY', 'PLN'])].map((c) => [c, c]), S.currency, async (currency) => { await save({ currency, rates: {} }); }, { disabled: used }), used ? 'Fixed once you have records or coins in it.' : undefined),
        field('A month starts on day', select(Array.from({ length: 28 }, (_, i) => [String(i + 1), String(i + 1)]), String(S.monthStart), (v) => save({ monthStart: +v })), 'Choose your payday if you count from there.'),
        others.map((c) => field(`1 ${c} in ${S.currency}`, h('input', { inputMode: 'decimal', value: S.rates[c] ? String(S.rates[c]).replace('.', ',') : '', placeholder: 'Not set', onchange: (e) => {
          const v = Number(e.target.value.trim().replace(',', '.'));
          if (!(v > 0)) return toast('Type a number above zero.');
          save({ rates: { ...S.rates, [c]: v } });
        } })))),
      h('section', { className: 'card' }, h('h3', {}, 'Your data'),
        h('div', { className: 'stack' }, button('Tags', () => openTags(app)), button('Import a file', () => openImport(app)), button('Save a full backup', () => { download(`my-coins-backup-${today()}.json`, JSON.stringify(store.backup(), null, 1), 'application/json'); }), restoreButton(), button('Download records as a table', () => download(`my-coins-records-${today()}.csv`, recordsCsv(store), 'text/csv'))),
        h('p', { className: 'hint' }, 'The full backup holds everything: records, coins, limits, starting balances, plans and queries.')),
      hidden.length ? h('section', { className: 'card' }, h('h3', {}, 'Hidden coins'), h('div', { className: 'pick' }, hidden.map((c) => h('button', { type: 'button', onclick: () => editCoin(app, c) }, disc(c, { size: 44 }), c.name)))) : null,
      app.demo ? null : h('section', { className: 'card' }, h('h3', {}, 'PIN on this device'), m.pin
        ? h('div', { className: 'actions' }, button('Remove PIN', async () => { await store.setMeta({ pin: null }); p.draw(); toast('PIN removed.'); }, 'danger'), button('Change PIN', () => choosePin(app)))
        : [h('p', {}, 'Off. A PIN stops others from opening the app on this device.'), h('div', { className: 'actions' }, button('Set a PIN', () => choosePin(app)))]),
      app.newVersion ? h('section', { className: 'card' }, h('p', {}, 'A new version of the app is ready.'), h('div', { className: 'actions' }, button('Open the new version', () => location.reload(), 'primary'))) : null,
      h('p', { className: 'hint' }, `My Coins, version ${VERSION}`),
    ];
  });

  function restoreButton() {
    const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, id: 'restore-file', onchange: () => attempt(async () => {
      let data;
      try { data = JSON.parse(await file.files[0].text()); } catch { throw new Error('This is not a My Coins backup file.'); }
      if (!(await ask('Put this backup back?', `It is from ${String(data.made ?? 'an unknown day').slice(0, 10)}. Records and coins in it return to how they were then. Anything you added later stays.`, 'Restore'))) return;
      const n = await store.restore(data);
      toast(n ? `${n} things put back.` : 'Everything in the backup is already here.');
    }) });
    return h('div', {}, button('Restore a backup', () => { file.value = ''; file.click(); }), file);
  }

  const redraw = () => p.refresh();
  store.addEventListener('change', redraw);
  app.sync.addEventListener('state', redraw);
  app.settingsChanged = () => p.draw();
  p.onclose = () => { store.removeEventListener('change', redraw); app.sync.removeEventListener('state', redraw); app.settingsChanged = () => {}; };
}

export function recordsCsv(store) {
  const { byId, settings } = store;
  return toCsv([['Date', 'Type', 'From', 'To', 'Amount', 'Currency', 'Amount received', 'Currency received', `Value in ${settings.currency}`, 'Tags', 'Note'],
    ...[...store.all('records')].sort((a, b) => a.date.localeCompare(b.date)).map((r) => {
      const a = byId.get(r.from), b = byId.get(r.to), v = baseValue(r, byId, settings);
      return [r.date, flow(a, b) ?? '', a?.name, b?.name, r.amount / 100, a?.currency, r.toAmount / 100, b?.currency, v === null ? '' : v / 100, r.tags.join(', '), r.note];
    })]);
}
