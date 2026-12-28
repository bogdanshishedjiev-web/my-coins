// Reads the full CSV export of CoinKeeper: the list of records, then tables of income sources, accounts, categories and tags.
import { cleanCoin, cleanRecord, okRecord, cleanSettings, STARTERS } from './core.js';

const LEV = 1.95583; // leva in one euro, fixed by law
const OLD = /\s*(?:лв\.?|BGN)$/i; // "Food лв" is the lev twin of "Food"
const HEAD = ['Type', 'From', 'To', 'Tags', 'Amount', 'Currency', 'Amount converted', 'Currency of conversion'];

const ICON = {
  Car: 'car', ShoppingBag: 'bag', Investments: 'chart', Miscellaneous: 'coin', Transport: 'bus', Woman: 'people', Man: 'people', Eating: 'fork', Hobbies: 'cube',
  Entertainment: 'fun', Newspaper: 'phone', Hitech: 'phone', Plant: 'heart', Debt: 'people', Hammer: 'tool', Travelling: 'trip', ShoppingCart: 'cart', Groceries: 'cart',
  House: 'home', Property: 'home', Insurance: 'safe', Bonus: 'bill', Salary: 'work', Cash: 'wallet', Card: 'card', Bank: 'bank', Globe: 'trip', Emoney: 'coin', Gifts: 'gift',
};

const cents = (s) => Math.round(Number(String(s).replace(/[\s,]/g, '')) * 100);
const toEuro = (c) => Math.sign(c) * Math.max(1, Math.round(Math.abs(c) / LEV));

function day(s) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : '';
}

/** The same row always gets the same ID, so choosing a file twice adds nothing twice. */
function idOf(text) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `ck-${(b >>> 0).toString(36)}-${(a >>> 0).toString(36)}`;
}

/** Splits the parsed file into its parts, or returns null when it is another kind of file. */
export function splitCoinKeeper(rows) {
  const head = rows.slice(0, 3).findIndex((r) => HEAD.every((x) => r.includes(x)));
  if (head < 0) return null;
  const file = { records: [], income: [], account: [], expense: [] };
  let list = file.records;
  for (const r of rows.slice(head + 1)) {
    if (r[0] !== 'Name') { list.push(r); continue; }
    if (r[1] === 'Current amount') list = file.account;
    else if (r[1] === 'Budget') list = file.account.length || file.income.length ? file.expense : file.income;
    else list = []; // tags: the records already carry them
  }
  return file.account.length ? file : null;
}

/**
 * Turns the file into coins and records. Accounts keep their own currency and end on CoinKeeper's balance to the cent.
 * Categories and income sources in leva become euro, and join the one with the same name.
 * join: { 'old name': 'name to join' }; count: { 'account name': false } leaves it out of the total balance.
 */
export function readCoinKeeper(file, { join = {}, count = {} }, coins, records, settings) {
  const euro = settings.currency === 'EUR', lev = (cur) => euro && cur === 'BGN';
  const at = new Map(), made = new Map(), skipped = [], lonely = [];
  for (const kind of ['income', 'expense']) {
    const base = (name, cur) => (lev(cur) ? name.replace(OLD, '') || name : name);
    const now = new Set(file[kind].filter((r) => !lev(r[4])).map((r) => r[0]));
    // Coins in use now go first, so a joined old one takes their look and limit.
    for (const [name, budget, , pic, cur] of [...file[kind]].sort((a, b) => lev(a[4]) - lev(b[4]))) {
      const own = base(name, cur), key = `${kind}|${own}`;
      if (lev(cur) && !now.has(own)) lonely.push({ kind, key, name: own, options: [...now] });
      const into = lev(cur) && now.has(join[key]) ? join[key] : own, k = `${kind}|${into}`;
      let c = made.get(k);
      if (!c) {
        const limit = kind === 'expense' ? Math.max(0, cents(budget) || 0) : 0;
        c = { id: idOf(k), kind, name: into, currency: lev(cur) ? 'EUR' : cur, icon: ICON[pic] ?? 'coin', limit: lev(cur) && limit ? toEuro(limit) : limit, used: 0, last: '' };
        made.set(k, c);
      }
      at.set(`${kind}|${name}`, c);
    }
  }
  for (const [name, amount, pic, cur] of file.account) {
    const c = { id: idOf(`account|${name}`), kind: 'account', name, currency: cur, icon: ICON[pic] ?? 'wallet', now: cents(amount) || 0, flow: 0, used: 0, last: '', inTotal: count[name] !== false };
    made.set(`account|${name}`, c);
    at.set(`account|${name}`, c);
  }

  const seen = new Map(), all = [], sums = new Map(), rate = new Map();
  for (const r of file.records) {
    const [d, type, f, t, tags, amount, cur, got, gotCur, , note = ''] = r, bad = (why) => skipped.push({ why, text: r.join(' · ') });
    const from = at.get(`account|${f}`) ?? at.get(`income|${f}`), to = at.get(type === 'Expense' ? `expense|${t}` : `account|${t}`);
    if (!from || !to) { bad('Its coin is not in the file'); continue; }
    let a = cents(amount), b = cents(got);
    if (from.kind === 'income') sums.set(`income|${f}`, (sums.get(`income|${f}`) ?? 0) + a);
    if (to.kind === 'expense') sums.set(`expense|${t}`, (sums.get(`expense|${t}`) ?? 0) + b);
    if (cur !== gotCur) for (const [c, own, other, otherCur] of [[cur, a, b, gotCur], [gotCur, b, a, cur]]) {
      const v = otherCur === settings.currency ? other : lev(otherCur) ? other / LEV : 0;
      if (v && !lev(c)) { const x = rate.get(c) ?? [0, 0]; rate.set(c, [x[0] + v, x[1] + own]); }
    }
    if (from.kind === 'income' && lev(cur)) a = gotCur === 'EUR' ? b : toEuro(a);
    if (to.kind === 'expense' && lev(gotCur)) b = cur === 'EUR' ? a : toEuro(b);
    const text = r.join('|'), n = (seen.get(text) ?? 0) + 1;
    const x = cleanRecord({ id: idOf(`${text}|${n}`), date: day(d), from: from.id, to: to.id, amount: a, toAmount: b, tags, note: note.replace(/\s+/g, ' ') });
    if (!okRecord(x)) { bad('No date or amount'); continue; }
    seen.set(text, n);
    if (from.kind === 'account') from.flow -= a;
    if (to.kind === 'account') to.flow += b;
    for (const c of [from, to]) { c.used++; if (x.date > c.last) c.last = x.date; }
    all.push(x);
  }

  const year = all.reduce((m, r) => (r.date > m ? r.date : m), '').slice(0, 4);
  const list = [...made.values()];
  for (const c of list) {
    const recent = c.last.startsWith(year);
    if (c.kind === 'account') c.start = c.now - c.flow;
    c.hidden = c.kind === 'account' ? !c.now && (lev(c.currency) || !recent) : !recent;
  }
  list.sort((x, y) => x.hidden - y.hidden || lev(x.currency) - lev(y.currency) || y.used - x.used);

  const have = new Set(coins.map((c) => c.id)), known = new Set(records.map((r) => r.id)), busy = new Set(records.flatMap((r) => [r.from, r.to]));
  const starter = new Set(STARTERS.map((c) => c.id));
  const rates = { ...(euro ? { BGN: Number((1 / LEV).toPrecision(9)) } : {}), ...Object.fromEntries([...rate].filter(([c, [v, own]]) => c !== settings.currency && v && own).map(([c, [v, own]]) => [c, Number((v / own).toPrecision(6))])), ...settings.rates };
  const tables = ['income', 'expense'].flatMap((k) => file[k].map((r) => (sums.get(`${k}|${r[0]}`) ?? 0) === (cents(r[2]) || 0)));
  const fresh = all.filter((r) => !known.has(r.id));
  return {
    records: fresh, duplicates: all.length - fresh.length, skipped, lonely,
    coins: list.map((c, order) => cleanCoin({ ...c, order })).filter((c) => !have.has(c.id)),
    // The coins the app started with step aside when nothing was ever recorded on them.
    aside: coins.filter((c) => starter.has(c.id) && !c.hidden && !c.start && !busy.has(c.id)).map((c) => ({ ...c, hidden: true })),
    settings: cleanSettings({ ...settings, rates }),
    checked: { same: tables.filter(Boolean).length, of: tables.length },
  };
}
