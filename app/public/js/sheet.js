// Keeps this device and the Google Sheet the same.
//
// A sync reads the whole Sheet, takes over what changed there, then sends what changed here in one
// request that Google applies fully or not at all. Rows are never moved: a deleted row is emptied, so
// row numbers read a moment ago stay right even when another device is saving too.
import { cleanTags, flow, isDate, iso, uid, okRecord, CLEAN, EVERY, KINDS, isCurrency, cleanSettings } from './core.js';
import { request as googleRequest, GoogleError } from './google.js';

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE = 'https://www.googleapis.com/drive/v3/files';

const serial = (d) => Math.round((Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 864e5);
function fromCell(v) {
  if (typeof v === 'number') return new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 864e5).toISOString().slice(0, 10);
  const s = String(v ?? '').trim();
  const m = s.match(/^(\d\d?)[./](\d\d?)[./](\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : s;
}
const cents = (v) => {
  if (v === '' || v == null) return 0;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
};
const D = (v) => ({ date: v });
const yes = (v) => v === true || /^(yes|true|1|да)$/i.test(String(v ?? '').trim());

const moneyCols = {
  write: (r, ctx) => {
    const a = ctx.coins.get(r.from), b = ctx.coins.get(r.to);
    return [flow(a, b) ?? '', a?.name ?? '', b?.name ?? '', r.amount / 100, a?.currency ?? '', r.toAmount / 100, b?.currency ?? '', r.tags.join(', '), r.note, r.from, r.to];
  },
};

/** Finds the coin a row means. The name in the row wins when someone changed it by hand in the Sheet. */
function side(row, name, id, kinds, ctx) {
  const known = ctx.coins.get(row[id]), typed = String(row[name] ?? '').trim();
  if (known && (!typed || typed === known.name)) return known;
  const byName = [...ctx.coins.values()].filter((c) => c.name.toLowerCase() === typed.toLowerCase());
  return byName.find((c) => kinds.includes(c.kind)) ?? byName[0] ?? known;
}
function readMoney(row, ctx) {
  const type = String(row.Type ?? '');
  const from = side(row, 'From', 'From ID', type === 'Income' ? ['income'] : ['account', 'goal', 'debt'], ctx);
  const to = side(row, 'To', 'To ID', type === 'Expense' || !type ? ['expense'] : ['account', 'goal', 'debt'], ctx);
  if (!from) return { error: `there is no coin called "${row.From ?? ''}"` };
  if (!to) return { error: `there is no coin called "${row.To ?? ''}"` };
  if (!flow(from, to)) return { error: `money can't go from ${from.name} to ${to.name}` };
  const amount = cents(row.Amount);
  // Same currency on both sides means one amount, so a change by hand to "Amount" is enough.
  const toAmount = from.currency === to.currency ? amount : cents(row['Amount received']);
  if (!(amount > 0) || !(toAmount > 0)) return { error: 'the amount is not a number above zero' };
  return { from: from.id, to: to.id, amount, toAmount, tags: cleanTags(row.Tags), note: row.Note };
}
const MONEY = ['Type', 'From', 'To', 'Amount', 'Currency', 'Amount received', 'Currency received', 'Tags', 'Note', 'From ID', 'To ID'];

export const TABS = [
  {
    table: 'settings', sheetId: 1005, title: 'Settings', cols: ['ID', 'Main currency', 'Month starts on day', 'Exchange rates'],
    write: (s) => [s.id, s.currency, s.monthStart, Object.entries(s.rates).map(([k, v]) => `${k}=${v}`).join('; ')],
    read: (r) => ({ id: 'settings', currency: String(r['Main currency']), monthStart: Number(r['Month starts on day']), rates: Object.fromEntries(String(r['Exchange rates'] ?? '').split(';').map((x) => x.split('=')).filter((x) => x.length === 2).map(([k, v]) => [k.trim(), Number(v.trim().replace(',', '.'))])) }),
  },
  {
    table: 'coins', sheetId: 1002, title: 'Coins', cols: ['Kind', 'Name', 'Currency', 'Limit or target', 'Starting balance', 'In total', 'Hidden', 'Order', 'Icon', 'Color', 'ID'],
    write: (c) => [c.kind, c.name, c.currency, c.limit / 100, c.start / 100, c.inTotal ? 'yes' : 'no', c.hidden ? 'yes' : 'no', c.order, c.icon, c.color, c.id],
    read: (r) => {
      const kind = String(r.Kind ?? '').trim().toLowerCase(), currency = String(r.Currency ?? '').trim().toUpperCase();
      if (!KINDS.includes(kind)) return { error: `"${r.Kind ?? ''}" is not a kind of coin` };
      if (!isCurrency(currency)) return { error: 'the currency is not three letters' };
      const limit = cents(r['Limit or target']), start = cents(r['Starting balance']);
      if (Number.isNaN(limit) || Number.isNaN(start)) return { error: 'an amount is not a number' };
      return { kind, name: r.Name, currency, limit, start, inTotal: r['In total'] === '' || r['In total'] == null || yes(r['In total']), hidden: yes(r.Hidden), order: Number(r.Order) || 0, icon: r.Icon, color: r.Color };
    },
  },
  {
    table: 'records', sheetId: 1001, title: 'Records', cols: ['Date', ...MONEY, 'ID'],
    write: (r, ctx) => [D(r.date), ...moneyCols.write(r, ctx), r.id],
    read: (row, ctx) => {
      const date = fromCell(row.Date);
      return isDate(date) ? { date, ...readMoney(row, ctx) } : { error: 'the date is not a real date' };
    },
  },
  {
    table: 'repeats', sheetId: 1003, title: 'Repeats', cols: ['Start', 'Every', 'Until', 'Next', ...MONEY, 'ID'],
    write: (r, ctx) => [D(r.start), r.every, r.until ? D(r.until) : '', D(r.next), ...moneyCols.write(r, ctx), r.id],
    read: (row, ctx) => {
      const start = fromCell(row.Start), next = fromCell(row.Next), until = row.Until === '' || row.Until == null ? '' : fromCell(row.Until);
      if (!isDate(start) || !isDate(next) || (until && !isDate(until))) return { error: 'a date is not a real date' };
      if (!(row.Every in EVERY)) return { error: `"${row.Every}" is not a repeat the app knows` };
      return { start, next, until, every: row.Every, ...readMoney(row, ctx) };
    },
  },
  {
    table: 'queries', sheetId: 1004, title: 'Queries', cols: ['Name', 'SQL', 'Filter', 'ID'],
    write: (q) => [q.name, q.sql, q.filter, q.id],
    read: (r) => ({ name: r.Name, sql: r.SQL, filter: r.Filter }),
  },
];

const cell = (v) => {
  if (v?.date) return { userEnteredValue: { numberValue: serial(v.date) }, userEnteredFormat: { numberFormat: { type: 'DATE', pattern: 'yyyy-mm-dd' } } };
  if (typeof v === 'number') return { userEnteredValue: { numberValue: v } };
  // stringValue is always plain text, so a note such as "=1+1" can never become a formula.
  return v === '' ? {} : { userEnteredValue: { stringValue: String(v) } };
};

const PART = 1500; // changes in one packet, about 1 MB

/** Rows that follow each other go as one block, which is much less work for Google when many change. */
function together(requests) {
  const out = [];
  for (const r of requests) {
    const last = out.at(-1)?.updateCells, u = r.updateCells;
    if (last && u && last.start.sheetId === u.start.sheetId && last.start.columnIndex === u.start.columnIndex && last.start.rowIndex + last.rows.length === u.start.rowIndex
      && last.rows[0].values.length === u.rows[0].values.length && last.fields === u.fields) last.rows.push(...u.rows);
    else out.push(r);
  }
  return out;
}

export class SheetSync {
  constructor(store, request = googleRequest) {
    this.store = store;
    this.request = request;
    this.problems = [];
  }

  // ---------- finding or making the Sheet ----------

  async connect() {
    const q = encodeURIComponent("appProperties has { key='mycoins' and value='1' } and trashed=false");
    const found = await this.request(`${DRIVE}?q=${q}&orderBy=createdTime&fields=files(id,name)&pageSize=10`);
    let id = found.files?.[0]?.id;
    if (!id) {
      const f = await this.request(`${DRIVE}?fields=id`, { name: 'My Coins', mimeType: 'application/vnd.google-apps.spreadsheet', appProperties: { mycoins: '1' } });
      id = f.id;
    }
    await this.makeTabs(id);
    await this.store.setMeta({ sheetId: id, joining: true });
    await this.sync();
    return id;
  }

  async makeTabs(id) {
    const info = await this.request(`${SHEETS}/${id}?fields=sheets.properties(sheetId,title)`);
    const have = new Set(info.sheets.map((s) => s.properties.sheetId));
    const requests = [];
    for (const t of [...TABS].sort((a, b) => a.sheetId - b.sheetId)) {
      if (have.has(t.sheetId)) continue;
      requests.push(
        { addSheet: { properties: { sheetId: t.sheetId, title: t.title, gridProperties: { rowCount: 200, columnCount: t.cols.length, frozenRowCount: 1 } } } },
        { updateCells: { start: { sheetId: t.sheetId, rowIndex: 0, columnIndex: 0 }, fields: 'userEnteredValue,userEnteredFormat.textFormat.bold', rows: [{ values: t.cols.map((c) => ({ userEnteredValue: { stringValue: c }, userEnteredFormat: { textFormat: { bold: true } } })) }] } },
      );
    }
    if (!requests.length) return;
    // The empty first tab Google adds is removed only while the Sheet is brand new.
    if (have.size === 1 && have.has(0)) requests.push({ deleteSheet: { sheetId: 0 } });
    await this.request(`${SHEETS}/${id}:batchUpdate`, { requests });
  }

  // ---------- reading ----------

  async read(id) {
    const info = await this.request(`${SHEETS}/${id}?fields=sheets.properties(sheetId,title)`);
    const titles = new Map(info.sheets.map((s) => [s.properties.sheetId, s.properties.title]));
    const lost = TABS.find((t) => !titles.has(t.sheetId));
    if (lost) throw new GoogleError(`The tab "${lost.title}" is missing in your Google Sheet. In the Sheet, use File, Version history to bring it back.`, 0);
    const ranges = TABS.map((t) => `ranges=${encodeURIComponent(`'${titles.get(t.sheetId).replace(/'/g, "''")}'`)}`).join('&');
    const got = await this.request(`${SHEETS}/${id}/values:batchGet?${ranges}&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`);
    return TABS.map((t, i) => {
      const values = got.valueRanges[i].values ?? [];
      const header = (values[0] ?? []).map((h) => String(h).trim());
      const at = t.cols.map((c) => header.indexOf(c));
      const miss = t.cols.find((_, n) => at[n] < 0);
      if (miss) throw new GoogleError(`The column "${miss}" is missing in the tab "${t.title}" of your Google Sheet.`, 0);
      const rows = values.slice(1).map((v, n) => ({ index: n + 1, cells: Object.fromEntries(t.cols.map((c, k) => [c, v[at[k]]])) }))
        .filter((r) => Object.values(r.cells).some((v) => v !== '' && v != null));
      return { ...t, at, rows };
    });
  }

  // ---------- the sync ----------

  sync(options) {
    // One at a time, also across two open windows of the app.
    const run = () => (globalThis.navigator?.locks ? navigator.locks.request(`${this.store.name}-sync`, () => this.run(options)) : this.run(options));
    this.busy = (this.busy ?? Promise.resolve()).catch(() => {}).then(run);
    return this.busy;
  }

  async run({ acceptLoss = false, putBack = false } = {}) {
    const store = this.store, id = store.meta.sheetId, first = store.meta.joining;
    if (!id) return;
    if (!this.checked) {
      const f = await this.request(`${DRIVE}/${id}?fields=trashed`);
      if (f.trashed) throw new GoogleError('Your Google Sheet is in the bin of your Drive. Restore it there to keep saving.', 404);
      this.checked = true;
    }
    const tabs = await this.read(id);
    const problems = [], commits = [], where = new Map(), seen = new Set();
    const ctx = { coins: new Map(store.byId) }, sheetCoins = new Map();

    // 1. Take over what is in the Sheet. Changes waiting on this device win over the Sheet.
    for (const tab of tabs) {
      for (const row of tab.rows) {
        let rid = tab.table === 'settings' ? 'settings' : String(row.cells.ID ?? '').trim(), added = false;
        if (!rid || seen.has(`${tab.table}/${rid}`)) {
          if (tab.table === 'settings') continue;
          rid = uid(); // typed or copied by hand in the Sheet
          added = true;
        }
        const key = `${tab.table}/${rid}`;
        const local = store.entries.get(key);
        const raw = tab.read(row.cells, ctx);
        // The row may name a coin that was just deleted here. When our copy moved to another coin, it replaces the row.
        if (raw.error && !added && local?.dirty && !tab.read(row.cells, { coins: new Map([...sheetCoins, ...ctx.coins]) }).error) {
          seen.add(key);
          where.set(key, row.index);
          continue;
        }
        if (raw.error) {
          problems.push(`${tab.title}, row ${row.index + 1}: ${raw.error}`);
          if (!added) { seen.add(key); where.set(key, null); } // leave the row and our copy alone
          continue;
        }
        seen.add(key);
        where.set(key, row.index);
        const data = CLEAN[tab.table]({ ...raw, id: rid });
        if (tab.table === 'records' && !okRecord(data)) continue;
        if (!local?.dirty) {
          if (!local || !local.synced || added || JSON.stringify(local.data) !== JSON.stringify(data)) commits.push({ key, table: tab.table, id: rid, data, rev: (local?.rev ?? 0) + 1, dirty: added, deleted: false, synced: true, was: local?.rev });
          if (tab.table === 'coins') ctx.coins.set(rid, data);
        } else if (tab.table === 'coins' && local.deleted) sheetCoins.set(rid, data);
      }
    }

    // 2. What the Sheet no longer has was deleted there. A sudden big loss needs a person to agree.
    const gone = [...store.entries.values()].filter((e) => !e.dirty && !seen.has(e.key));
    const lost = gone.filter((e) => e.synced && e.table === 'records').length;
    const total = [...store.entries.values()].filter((e) => e.synced && e.table === 'records').length;
    const empty = tabs.every((t) => !t.rows.length);
    if (!acceptLoss && !putBack && ((lost > 10 && lost > total / 4) || (empty && lost))) {
      const err = new GoogleError(`${lost} records are missing from your Google Sheet.`, 0);
      err.lost = lost;
      throw err;
    }
    // A coin that records still point to is put back instead of dropped.
    const goneIds = new Set(gone.map((e) => e.id));
    // Records count as they are in the Sheet now: a record that moved to another coin no longer needs the old one.
    const moved = new Map(commits.filter((c) => c.table === 'records' || c.table === 'repeats').map((c) => [c.id, c.data]));
    const inUse = new Set([...store.all('records'), ...store.all('repeats')].flatMap((r) => { const x = moved.get(r.id) ?? r; return goneIds.has(r.id) ? [] : [x.from, x.to]; }));
    for (const e of gone) {
      const keep = putBack || (first && empty) || e.table === 'settings' || (e.table === 'coins' && inUse.has(e.id));
      commits.push(keep ? { ...e, dirty: true, rev: e.rev + 1, was: e.rev } : { key: e.key, drop: true, was: e.rev });
    }
    // Someone may have typed while we were waiting for Google: their change wins.
    const fresh = commits.filter((c) => (store.entries.get(c.key)?.rev) === c.was).map(({ was, ...c }) => c);
    if (fresh.length) await store.commit(fresh);

    // 3. Send what changed here.
    const push = [...store.entries.values()].filter((e) => e.dirty);
    const now = { coins: store.byId };
    const jobs = [];
    for (const tab of tabs) for (const e of push) {
      if (e.table !== tab.table) continue;
      const row = where.get(e.key);
      if (row === null) continue; // the row can't be read, so it is not overwritten
      jobs.push({ tab, e, row });
    }
    // Google asks for small packets, so many changes go in parts. Each part is marked as saved once Google
    // has it, so a broken line in the middle never sends or loses anything twice. Coins go before records.
    for (let i = 0; i < jobs.length; i += PART) {
      const part = jobs.slice(i, i + PART), requests = [], fresh = new Map();
      for (const { tab, e, row } of part) {
        if (e.deleted) {
          if (row !== undefined) requests.push(...this.cells(tab, row, tab.cols.map(() => '')));
        } else if (row !== undefined) requests.push(...this.cells(tab, row, tab.write(e.data, now)));
        else if (fresh.has(tab)) fresh.get(tab).push(e);
        else fresh.set(tab, [e]);
      }
      for (const [tab, list] of fresh) {
        const width = Math.max(...tab.at) + 1;
        requests.push({ appendCells: { sheetId: tab.sheetId, fields: 'userEnteredValue,userEnteredFormat.numberFormat', rows: list.map((e) => {
          const values = Array.from({ length: width }, () => ({}));
          tab.write(e.data, now).forEach((v, n) => { values[tab.at[n]] = cell(v); });
          return { values };
        }) } });
      }
      if (requests.length) await this.request(`${SHEETS}/${id}:batchUpdate`, { requests: together(requests) });

      // Mark as saved, unless it changed again in the meantime.
      await store.commit(part.map(({ e }) => {
        const cur = store.entries.get(e.key);
        if (!cur) return null;
        if (cur.rev !== e.rev) return { ...cur, synced: true };
        return e.deleted ? { key: e.key, drop: true } : { ...cur, dirty: false, synced: true };
      }).filter(Boolean));
    }

    this.problems = problems;
    await store.commit([], { lastSync: Date.now(), joining: null });
    return { taken: fresh.length, sent: jobs.length, problems };
  }

  /** Writes one row. Only our own columns, so extra columns someone added in the Sheet stay as they are. */
  cells(tab, row, values) {
    const cols = values.map((v, n) => [tab.at[n], v]).sort((a, b) => a[0] - b[0]);
    const runs = [];
    for (const [at, v] of cols) {
      const last = runs.at(-1);
      if (last && last.at + last.values.length === at) last.values.push(cell(v));
      else runs.push({ at, values: [cell(v)] });
    }
    return runs.map((r) => ({ updateCells: { start: { sheetId: tab.sheetId, rowIndex: row, columnIndex: r.at }, fields: 'userEnteredValue,userEnteredFormat.numberFormat', rows: [{ values: r.values }] } }));
  }
}
