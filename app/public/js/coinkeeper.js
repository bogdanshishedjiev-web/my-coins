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
 * With apart they stay as they were in CoinKeeper: on their own, under their old name and in leva.
 * join: { 'old name': 'name to join' }; count: { 'account name': false } leaves it out of the total balance.
 */
export function readCoinKeeper(file, { join = {}, count = {}, apart = false }, coins, records, settings) {
  const euro = settings.currency === 'EUR', lev = (cur) => euro && cur === 'BGN', turn = (cur) => !apart && lev(cur);
  const at = new Map(), made = new Map(), skipped = [], lonely = [];
  for (const kind of ['income', 'expense']) {
    const base = (name, cur) => (turn(cur) ? name.replace(OLD, '') || name : name);
    const now = new Set(file[kind].filter((r) => !turn(r[4])).map((r) => r[0]));
    // Coins in use now go first, so a joined old one takes their look and limit.
    for (const [name, budget, , pic, cur] of [...file[kind]].sort((a, b) => turn(a[4]) - turn(b[4]))) {
      const own = base(name, cur), key = `${kind}|${own}`;
      if (turn(cur) && !now.has(own)) lonely.push({ kind, key, name: own, options: [...now] });
      const into = turn(cur) && now.has(join[key]) ? join[key] : own, k = `${kind}|${into}`;
      let c = made.get(k);
      if (!c) {
        const limit = kind === 'expense' ? Math.max(0, cents(budget) || 0) : 0;
        c = { id: idOf(apart && lev(cur) ? `${k}|${cur}` : k), kind, name: into, currency: turn(cur) ? 'EUR' : cur, icon: ICON[pic] ?? 'coin', limit: turn(cur) && limit ? toEuro(limit) : limit, used: 0, last: '' };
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
    if (from.kind === 'income' && turn(cur)) a = gotCur === 'EUR' ? b : toEuro(a);
    if (to.kind === 'expense' && turn(gotCur)) b = cur === 'EUR' ? a : toEuro(b);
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
    c.hidden = c.kind === 'account' ? !c.now && (lev(c.currency) || !recent) : !recent || lev(c.currency);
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

/**
 * Puts records that an earlier import turned into euro back in leva, on their old categories.
 * Only what that import wrote is changed. Dates, tags, notes, other coins and amounts edited since stay as they are.
 */
export function correctCoinKeeper(file, coins, records, repeats, settings) {
  const have = new Map(records.map((r) => [r.id, r])), named = new Map(coins.map((c) => [c.id, c]));
  const first = readCoinKeeper(file, {}, [], [], settings), next = readCoinKeeper(file, { apart: true }, [], [], settings);
  // A coin of that name and currency which is in the app already is used, not made a second time.
  for (const c of next.coins) {
    const same = !named.has(c.id) && coins.find((x) => x.kind === c.kind && x.currency === c.currency && x.name.trim() === c.name);
    if (!same) continue;
    for (const r of next.records) { if (r.from === c.id) r.from = same.id; if (r.to === c.id) r.to = same.id; }
    c.id = same.id;
  }
  // An old category may have been joined to another one at the import. Where most of its records are tells.
  const join = {};
  for (const x of first.lonely) {
    const own = idOf(x.key), side = x.kind === 'income' ? 'from' : 'to', votes = new Map();
    for (const r of first.records) if (r[side] === own && have.has(r.id)) { const v = have.get(r.id)[side]; votes.set(v, (votes.get(v) ?? 0) + 1); }
    const most = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
    const into = x.options.find((o) => idOf(`${x.kind}|${o}`) === most);
    if (into) join[x.key] = into;
  }
  const before = new Map(readCoinKeeper(file, { join }, [], [], settings).records.map((r) => [r.id, r]));
  const after = new Map(next.coins.map((c) => [c.id, c])), currency = (id) => (after.get(id) ?? named.get(id))?.currency;

  const changed = [];
  let missing = 0;
  for (const want of next.records) {
    const now = have.get(want.id), old = before.get(want.id);
    if (!now) { missing++; continue; }
    const r = { ...now };
    for (const [side, sum, otherSide, otherSum] of [['from', 'amount', 'to', 'toAmount'], ['to', 'toAmount', 'from', 'amount']]) {
      if (now[side] !== old[side] || old[side] === want[side]) continue;
      r[side] = want[side];
      if (now[sum] === old[sum] && now[otherSum] === old[otherSum]) r[sum] = want[sum];
      else r[sum] = currency(now[otherSide]) === currency(want[side]) ? now[otherSum] : Math.max(1, Math.round(now[sum] * LEV));
    }
    if (r.from !== now.from || r.to !== now.to) changed.push(r);
  }
  const fixed = new Map(changed.map((r) => [r.id, r]));
  const used = new Set([...records.map((r) => fixed.get(r.id) ?? r), ...repeats].flatMap((r) => [r.from, r.to]));
  const wrote = new Set([...before.values()].flatMap((r) => [r.from, r.to]));
  return {
    changed, missing,
    coins: next.coins.filter((c) => used.has(c.id) && !named.has(c.id)).map((c, n) => ({ ...c, order: coins.length + n })),
    // Euro coins that only the earlier import needed, now empty.
    empty: changed.length ? coins.filter((c) => wrote.has(c.id) && !after.has(c.id) && !used.has(c.id)) : [],
  };
}
