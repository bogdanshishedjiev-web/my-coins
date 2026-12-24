// Questions about the records: a filter made by tapping, written out as SQL, or SQL typed by hand.
import { flow, baseValue, balances } from './core.js';

export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const weekday = (d) => DAYS[(new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8)).getDay() + 6) % 7];

/** The rows the SQL tables are filled with. */
export function tables(store) {
  const { byId, settings } = store, records = store.all('records'), bal = balances(store.coins, records);
  return {
    records: records.map((r) => {
      const a = byId.get(r.from), b = byId.get(r.to), type = flow(a, b), v = baseValue(r, byId, settings);
      const category = type === 'Expense' ? b.name : type === 'Income' ? a.name : null;
      return [r.id, r.date, +r.date.slice(0, 4), r.date.slice(0, 7), weekday(r.date), type, category, (type === 'Income' ? b : a)?.name ?? null, a?.name ?? null, b?.name ?? null, v === null ? null : v / 100, r.amount / 100, a?.currency ?? null, r.tags.join(', '), r.note];
    }),
    record_tags: records.flatMap((r) => r.tags.map((t) => [r.id, t])),
    coins: store.coins.map((c) => [c.name, c.kind, c.currency, bal.has(c.id) ? bal.get(c.id) / 100 : null, c.limit / 100, c.hidden ? 1 : 0]),
  };
}

const text = (v) => `'${String(v).replace(/'/g, "''")}'`;
const num = (v) => { const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) && String(v).trim() ? String(n) : null; };

// field: [label, kind of value]
export const FIELDS = {
  type: ['Type', 'pick'], category: ['Category', 'pick'], account: ['Account', 'pick'], tag: ['Tag', 'pick'], date: ['Date', 'date'],
  amount: ['Amount', 'number'], note: ['Note', 'text'], weekday: ['Weekday', 'pick'], currency: ['Currency', 'pick'],
};
export const OPS = {
  pick: { in: 'is', out: 'is not' },
  date: { from: 'from', until: 'until', on: 'on' },
  number: { more: 'more than', less: 'less than', equal: 'exactly' },
  text: { has: 'contains', hasnt: 'does not contain' },
};
export const GROUPS = { '': 'No grouping', month: 'Month', year: 'Year', category: 'Category', account: 'Account', type: 'Type', tag: 'Tag', weekday: 'Weekday', date: 'Day' };
export const MEASURES = { 'SUM(amount)': 'Total', 'COUNT(*)': 'How many', 'AVG(amount)': 'Average', 'MAX(amount)': 'Largest' };

function condition({ field, op, value }) {
  const kind = FIELDS[field]?.[1];
  if (kind === 'pick') {
    const list = (value ?? []).map(text).join(', ');
    if (!list) return null;
    if (field === 'tag') return `id ${op === 'out' ? 'NOT ' : ''}IN (SELECT record_id FROM record_tags WHERE tag IN (${list}))`;
    const col = field === 'currency' ? 'original_currency' : field;
    return op === 'out' ? `(${col} NOT IN (${list}) OR ${col} IS NULL)` : `${col} IN (${list})`;
  }
  if (kind === 'date') return value ? `date ${{ from: '>=', until: '<=', on: '=' }[op]} ${text(value)}` : null;
  if (kind === 'number') { const n = num(value); return n === null ? null : `amount ${{ more: '>', less: '<', equal: '=' }[op]} ${n}`; }
  // instr finds the exact letters, so % and _ in a note need no special care.
  if (kind === 'text') return String(value ?? '').trim() ? `instr(lower(note), ${text(String(value).trim().toLowerCase())}) ${op === 'hasnt' ? '=' : '>'} 0` : null;
  return null;
}

/** filter: { rules: [{field, op, value}], group, measure } */
export function toSql({ rules = [], group = '', measure = 'SUM(amount)' }) {
  const where = rules.map(condition).filter(Boolean);
  const w = where.length ? `\nWHERE ${where.join('\n  AND ')}` : '';
  if (!group) return `SELECT date, type, from_coin, to_coin, amount, tags, note\nFROM records${w}\nORDER BY date DESC`;
  const m = measure in MEASURES ? measure : 'SUM(amount)';
  const name = { 'SUM(amount)': 'total', 'COUNT(*)': 'how_many', 'AVG(amount)': 'average', 'MAX(amount)': 'largest' }[m];
  const byTime = ['month', 'year', 'date'].includes(group);
  const from = group === 'tag' ? 'records JOIN record_tags ON record_id = id' : 'records';
  return `SELECT ${group}, ${m} AS ${name}\nFROM ${from}${w}\nGROUP BY ${group}\nORDER BY ${byTime ? group : `${name} DESC`}`;
}

/** Runs SQL in the background. A question that takes over ten seconds is stopped. */
export class Runner {
  constructor(store) {
    this.store = store;
    this.stale = true;
    this.n = 0;
    store.addEventListener('change', () => { this.stale = true; });
  }
  run(sql) {
    // One at a time, so a stopped question can't take another one down with it.
    this.queue = (this.queue ?? Promise.resolve()).catch(() => {}).then(() => this.ask(sql));
    return this.queue;
  }
  ask(sql) {
    return new Promise((ok, fail) => {
      this.worker ??= new Worker(new URL('./query-worker.js', import.meta.url));
      const id = ++this.n, w = this.worker;
      const stop = (msg) => { w.terminate(); this.worker = null; this.stale = true; fail(new Error(msg)); };
      const timer = setTimeout(() => stop('This took longer than ten seconds, so it was stopped.'), 10000);
      w.onerror = (e) => { clearTimeout(timer); e.preventDefault(); stop('Queries could not start on this device.'); };
      w.onmessage = ({ data }) => {
        if (data.id !== id) return;
        clearTimeout(timer);
        data.error ? fail(new Error(data.error)) : ok(data);
      };
      w.postMessage({ id, sql, tables: this.stale ? tables(this.store) : undefined });
      this.stale = false;
    });
  }
}
