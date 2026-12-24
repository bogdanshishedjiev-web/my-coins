// Rules of the app with no screen and no storage: money, dates, balances, repeats.
// Amounts are whole cents everywhere, so sums never pick up rounding errors.

export const KINDS = ['income', 'account', 'expense', 'goal', 'debt'];
export const KIND_NAMES = { income: 'Income', account: 'Accounts', expense: 'Expenses', goal: 'Goals', debt: 'Debts' };

const FLOWS = {
  'income>account': 'Income',
  'account>expense': 'Expense',
  'account>account': 'Transfer',
  'account>goal': 'Saving',
  'goal>account': 'Saving',
  'account>debt': 'Debt',
  'debt>account': 'Debt',
};

export const TYPES = ['Expense', 'Income', 'Transfer', 'Saving', 'Debt'];

/** The type of a record between two coins, or null when money can't move that way. */
export function flow(from, to) {
  if (!from || !to || from.id === to.id) return null;
  return FLOWS[`${from.kind}>${to.kind}`] ?? null;
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// ---------- money ----------

export function money(cents, currency = 'EUR', { short = false, sign = false, whole = false } = {}) {
  if (whole && Math.abs(cents) >= 1e6) cents = Math.round(cents / 100) * 100; // big headline numbers read better without cents
  const digits = short && cents % 100 === 0 ? 0 : 2;
  const n = (Math.abs(cents) / 100).toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const symbol = { EUR: '€', USD: '$', GBP: '£' }[currency] ?? `${currency} `;
  const mark = cents < 0 ? '−' : sign && cents > 0 ? '+' : '';
  return mark + symbol + n;
}

/** Reads what a person typed, such as "24,50". Returns cents, or null when it isn't an amount. */
export function typedCents(text) {
  const s = String(text).trim().replace(/\s/g, '').replace(',', '.');
  if (!/^-?(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(s)) return null;
  const c = Math.round(Number(s) * 100);
  return Number.isSafeInteger(c) ? c : null;
}

export const isCurrency = (c) => /^[A-Z]{3}$/.test(c);

/** rates[X] is how much one X is worth in the main currency. */
export function convert(cents, from, to, settings) {
  if (from === to) return cents;
  const rate = (c) => (c === settings.currency ? 1 : settings.rates?.[c]);
  const a = rate(from), b = rate(to);
  if (!a || !b) return null;
  return Math.round((cents * a) / b);
}

// ---------- dates (always 'YYYY-MM-DD' in local time) ----------

const pad = (n) => String(n).padStart(2, '0');
export const iso = (d) => `${String(d.getFullYear()).padStart(4, '0')}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => iso(new Date());
export const toDate = (s) => new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));

export function isDate(s) {
  return /^\d{4}-\d\d-\d\d$/.test(s) && s >= '1900-01-01' && iso(toDate(s)) === s;
}

export function addDays(s, n) {
  const d = toDate(s);
  d.setDate(d.getDate() + n);
  return iso(d);
}

/** Moves by months and keeps the day where possible: 31 January + 1 is the last day of February. */
export function addMonths(s, n) {
  const d = toDate(s), day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return iso(d);
}

/** First and last day of the week, month or year around a date. `startDay` is the day a month begins. */
export function period(unit, date, startDay = 1) {
  if (unit === 'week') {
    const start = addDays(date, -((toDate(date).getDay() + 6) % 7));
    return { start, end: addDays(start, 6) };
  }
  let start = `${date.slice(0, 7)}-${pad(startDay)}`;
  if (start > date) start = addMonths(start, -1);
  if (unit === 'month') return { start, end: addDays(addMonths(start, 1), -1) };
  start = `${date.slice(0, 4)}-01-${pad(startDay)}`;
  if (start > date) start = addMonths(start, -12);
  return { start, end: addDays(addMonths(start, 12), -1) };
}

export function shiftPeriod(unit, p, n, startDay = 1) {
  const date = unit === 'week' ? addDays(p.start, 7 * n) : addMonths(p.start, unit === 'month' ? n : 12 * n);
  return period(unit, date, startDay);
}

const fmt = (s, o) => toDate(s).toLocaleDateString('en-GB', o);
export const dayName = (s) => (s === today() ? 'Today' : s === addDays(today(), -1) ? 'Yesterday' : fmt(s, { weekday: 'short', day: 'numeric', month: 'short', ...(s.slice(0, 4) !== today().slice(0, 4) && { year: 'numeric' }) }));

export function periodName(unit, p) {
  const whole = p.start.endsWith('-01');
  if (unit === 'month' && whole) return fmt(p.start, { month: 'long', year: 'numeric' });
  if (unit === 'year' && whole) return p.start.slice(0, 4);
  const o = { day: 'numeric', month: 'short' };
  return `${fmt(p.start, { ...o, ...(p.start.slice(0, 4) !== p.end.slice(0, 4) && { year: 'numeric' }) })} – ${fmt(p.end, { ...o, year: 'numeric' })}`;
}

// ---------- totals ----------

export const within = (records, p) => records.filter((r) => r.date >= p.start && r.date <= p.end);

/** Balance of accounts, goals and debts: starting amount, plus money in, minus money out. */
export function balances(coins, records) {
  const b = new Map(coins.filter((c) => c.kind !== 'income' && c.kind !== 'expense').map((c) => [c.id, c.start || 0]));
  for (const r of records) {
    if (b.has(r.from)) b.set(r.from, b.get(r.from) - r.amount);
    if (b.has(r.to)) b.set(r.to, b.get(r.to) + r.toAmount);
  }
  return b;
}

/** Money through income and expense coins, each in the coin's own currency. */
export function turnover(coins, records) {
  const t = new Map(coins.filter((c) => c.kind === 'income' || c.kind === 'expense').map((c) => [c.id, 0]));
  for (const r of records) {
    if (t.has(r.from)) t.set(r.from, t.get(r.from) + r.amount);
    if (t.has(r.to)) t.set(r.to, t.get(r.to) + r.toAmount);
  }
  return t;
}

/** A record's value in the main currency, or null when an exchange rate is missing. */
export function baseValue(r, byId, settings) {
  const from = byId.get(r.from), to = byId.get(r.to);
  // An amount already in the main currency is exact, so it wins over a conversion.
  if (to?.currency === settings.currency) return r.toAmount;
  if (from?.currency === settings.currency) return r.amount;
  return to ? convert(r.toAmount, to.currency, settings.currency, settings) : null;
}

export function totals(records, byId, settings) {
  const t = { Income: 0, Expense: 0, missing: 0 };
  for (const r of records) {
    const type = flow(byId.get(r.from), byId.get(r.to));
    if (type !== 'Income' && type !== 'Expense') continue;
    const v = baseValue(r, byId, settings);
    if (v === null) t.missing++;
    else t[type] += v;
  }
  return t;
}

/** Sum of the accounts that count towards the total, in the main currency. */
export function totalBalance(coins, records, settings) {
  const b = balances(coins, records);
  let sum = 0, missing = 0;
  for (const c of coins) {
    if (c.kind !== 'account' || !c.inTotal) continue;
    const v = convert(b.get(c.id), c.currency, settings.currency, settings);
    if (v === null) missing++;
    else sum += v;
  }
  return { sum, missing };
}

export const limitState = (spent, limit) => (!limit ? 'none' : spent > limit ? 'over' : spent >= limit * 0.8 ? 'near' : 'ok');

// ---------- repeats ----------

export const EVERY = { once: 'Once', day: 'Every day', week: 'Every week', '2weeks': 'Every 2 weeks', month: 'Every month', year: 'Every year' };

/** The first date of a repeat after `after`, or null when there is none. Counted from the start, so the 31st stays the 31st. */
export function nextDate(every, start, after) {
  if (after < start) return start;
  if (every === 'once') return null;
  const step = { day: 1, week: 7, '2weeks': 14 }[every];
  if (step) {
    const days = Math.round((toDate(after) - toDate(start)) / 864e5);
    return addDays(start, (Math.floor(days / step) + 1) * step);
  }
  const size = every === 'year' ? 12 : 1;
  const months = (+after.slice(0, 4) - +start.slice(0, 4)) * 12 + (+after.slice(5, 7) - +start.slice(5, 7));
  for (let n = Math.max(0, Math.floor(months / size)); ; n++) {
    const d = addMonths(start, n * size);
    if (d > after) return d;
  }
}

/** What is left of a plan after its next date was added or skipped: the plan moved on, or null when it is over. */
export function advance(plan) {
  const next = nextDate(plan.every, plan.start, plan.next);
  return next && (!plan.until || next <= plan.until) ? { ...plan, next } : null;
}

/** Repeats waiting for a yes: due already, or due in the next few days. */
export function planned(repeats, now = today(), ahead = 5) {
  return repeats
    .filter((r) => r.next <= addDays(now, ahead) && (!r.until || r.next <= r.until))
    .sort((a, b) => a.next.localeCompare(b.next));
}

// ---------- clean copies ----------
// Everything that enters the app, from any source, passes through these. Two equal things always give
// equal results, which is how the app tells whether a row in the Google Sheet has changed.

const str = (v, max) => String(v ?? '').trim().slice(0, max);
const int = (v) => (Number.isSafeInteger(v) ? v : 0);

export const cleanTags = (v) => [...new Set((Array.isArray(v) ? v : String(v ?? '').split(/[,#]/)).map((t) => str(t, 40).replace(/[,#]/g, '')).filter(Boolean))].sort();

export function cleanCoin(c) {
  return {
    id: str(c.id, 60),
    kind: KINDS.includes(c.kind) ? c.kind : 'expense',
    name: str(c.name, 40) || 'No name',
    icon: str(c.icon, 20) || 'coin',
    color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color.toLowerCase() : '',
    currency: isCurrency(c.currency) ? c.currency : 'EUR',
    limit: Math.max(0, int(c.limit)),
    start: int(c.start),
    inTotal: c.inTotal !== false,
    hidden: c.hidden === true,
    order: Number.isFinite(c.order) ? c.order : 0,
  };
}

export function cleanRecord(r) {
  return {
    id: str(r.id, 60),
    date: r.date,
    from: str(r.from, 60),
    to: str(r.to, 60),
    amount: int(r.amount),
    toAmount: int(r.toAmount ?? r.amount),
    tags: cleanTags(r.tags),
    note: str(r.note, 300),
  };
}

export function cleanRepeat(r) {
  return {
    ...cleanRecord({ ...r, date: r.start }),
    start: r.start,
    every: r.every in EVERY ? r.every : 'month',
    until: isDate(r.until ?? '') ? r.until : '',
    next: isDate(r.next ?? '') ? r.next : r.start,
  };
}

export const cleanQuery = (q) => ({ id: str(q.id, 60), name: str(q.name, 60) || 'Query', sql: str(q.sql, 5000), filter: str(q.filter, 5000) });

export function cleanSettings(s) {
  const rates = Object.fromEntries(Object.entries(s.rates ?? {}).filter(([k, v]) => isCurrency(k) && Number.isFinite(v) && v > 0).sort(([a], [b]) => (a < b ? -1 : 1)));
  return { id: 'settings', currency: isCurrency(s.currency) ? s.currency : 'EUR', monthStart: s.monthStart >= 1 && s.monthStart <= 28 ? Math.floor(s.monthStart) : 1, rates };
}

export const CLEAN = { coins: cleanCoin, records: cleanRecord, repeats: cleanRepeat, queries: cleanQuery, settings: cleanSettings };

export const okRecord = (r) => isDate(r.date ?? '') && r.amount > 0 && r.toAmount > 0;

export const PALETTE = { income: '#3c78c8', account: '#b87a0c', goal: '#7a5bc0', debt: '#4d6b7a' };

export const STARTERS = [
  ['income', 'Salary', 'work'], ['income', 'Other income', 'coin'],
  ['account', 'Cash', 'wallet'], ['account', 'Bank card', 'card'],
  ['expense', 'Food', 'cart'], ['expense', 'Transport', 'bus'], ['expense', 'Home', 'home'], ['expense', 'Bills', 'bill'],
  ['expense', 'Health', 'heart'], ['expense', 'Shopping', 'bag'], ['expense', 'Fun', 'fun'], ['expense', 'Hobby', 'cube'],
].map(([kind, name, icon], order) => cleanCoin({ id: `start-${name.toLowerCase().replace(/\W/g, '')}`, kind, name, icon, order }));
