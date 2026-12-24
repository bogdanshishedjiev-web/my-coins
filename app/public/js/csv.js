// Reading other apps' files and writing our own.
import { isDate, uid, flow, cleanCoin, cleanRecord, isCurrency, convert } from './core.js';

export function decode(bytes) {
  const b = new Uint8Array(bytes);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    return new TextDecoder('windows-1251').decode(b); // older Bulgarian and Russian files
  }
}

export function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '');
  const head = text.split(/\r?\n/).slice(0, 5).join('\n');
  const d = ['\t', ';', ','].map((c) => [c, head.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [[]];
  let v = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') v += c;
      else if (text[i + 1] === '"') { v += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && !v) quoted = true;
    else if (c === d) { rows.at(-1).push(v); v = ''; }
    else if (c === '\n') { rows.at(-1).push(v); v = ''; rows.push([]); }
    else if (c !== '\r') v += c;
  }
  rows.at(-1).push(v);
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean));
}

/** Text that starts like a formula gets a leading ' so a spreadsheet shows it instead of running it. */
const cell = (v) => {
  const s = typeof v === 'number' ? String(v) : String(v ?? '').replace(/^[=+\-@\t]/, "'$&");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (rows) => '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';

// ---------- import ----------

export const FIELDS = [
  ['date', 'Date', /^(date|дата|data)\b|дата/i],
  ['type', 'Type', /^(transaction |operation )?type|^тип/i],
  ['from', 'From', /^from|^от(куда)?$|^из$|source|источник/i],
  ['to', 'To', /^to$|^to\b|^към|^куда$|^в$|destination/i],
  ['account', 'Account', /account|wallet|сметка|счет|счёт|кошел/i],
  ['category', 'Category', /category|категори/i],
  ['amount', 'Amount', /^(amount|sum|value|сума|сумма)\b|amount|^сум/i],
  ['currency', 'Currency', /^currency|^валута|^валюта/i],
  ['tags', 'Tags', /^tags?\b|label|метк|тег|етикет/i],
  ['note', 'Note', /note|comment|description|memo|бележ|коммент|описание/i],
];

export function guessColumns(header) {
  const used = new Set(), map = {};
  for (const [key, , re] of FIELDS) {
    const i = header.findIndex((h, n) => !used.has(n) && re.test(h));
    map[key] = i;
    if (i >= 0) used.add(i);
  }
  return map;
}

/** Where the list of records begins: the first row that names a date and an amount. */
export function findHeader(rows) {
  const [date, amount] = ['date', 'amount'].map((k) => FIELDS.find((f) => f[0] === k)[2]);
  const i = rows.findIndex((r) => r.some((c) => date.test(c)) && r.some((c) => amount.test(c)));
  return Math.max(0, i);
}

export function guessType(word) {
  if (/trans|прев|перев|move/i.test(word)) return 'Transfer';
  if (/inc|приход|доход|credit|deposit/i.test(word)) return 'Income';
  if (/exp|разход|расход|debit|spend|spent|withdraw/i.test(word)) return 'Expense';
  return '';
}

/** Is "1.250" one and a quarter, or one thousand two hundred and fifty? Looks at the whole column. */
export function guessDecimal(values) {
  let point = 0, comma = 0;
  for (const v of values) {
    const s = v.replace(/[^\d.,]/g, ''), p = s.lastIndexOf('.'), c = s.lastIndexOf(',');
    if (p >= 0 && c >= 0) p > c ? (point += 5) : (comma += 5);
    else if (/\.\d{1,2}$/.test(s)) point++;
    else if (/,\d{1,2}$/.test(s)) comma++;
    else if (/^\d{1,3}(,\d{3})+$/.test(s)) point += 0.1;
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) comma += 0.1;
  }
  return comma > point ? ',' : '.';
}

export function readAmount(text, decimal) {
  const negative = /^\s*[(\-−–]|[-−]\s*$/.test(text) || /[-−]\s*\d/.test(text);
  let s = text.replace(/[^\d.,]/g, '').replace(/[.,]+$/, '');
  s = s.split(decimal === ',' ? '.' : ',').join('');
  if (decimal === ',') s = s.replace(',', '.');
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(s)) return null;
  const c = Math.round(Number(s) * 100);
  return Number.isSafeInteger(c) ? (negative ? -c : c) : null;
}

/** Day first or month first? A number above 12 gives it away. */
export function guessMonthFirst(values) {
  let first = 0, second = 0;
  for (const v of values) {
    const m = v.match(/^(\d\d?)[./-](\d\d?)[./-]\d{2,4}/);
    if (m && +m[1] > 12) first++;
    if (m && +m[2] > 12) second++;
  }
  return second > first;
}

export function readDate(text, monthFirst) {
  const p = (n) => String(+n).padStart(2, '0');
  let m = text.match(/^(\d{4})[-/.](\d\d?)[-/.](\d\d?)/), out;
  if (m) out = `${m[1]}-${p(m[2])}-${p(m[3])}`;
  else {
    m = text.match(/^(\d\d?)[./-](\d\d?)[./-](\d{4}|\d\d)(?!\d)/);
    if (!m) return null;
    const [d, mo] = monthFirst ? [m[2], m[1]] : [m[1], m[2]];
    out = `${m[3].length === 2 ? '20' + m[3] : m[3]}-${p(mo)}-${p(d)}`;
  }
  return isDate(out) ? out : null;
}

const KIND_OF = { Income: ['income', 'account'], Expense: ['account', 'expense'], Transfer: ['account', 'account'] };

/**
 * Turns file rows into records and the coins they need. Nothing is saved here.
 * opts: map, monthFirst, decimal, types {word: type or 'skip'}, noType 'sign'|'Expense'|'Income', fileCurrency
 */
export function readRows(rows, opts, coins, records, settings) {
  const g = (r, k) => (opts.map[k] >= 0 ? r[opts.map[k]] ?? '' : '').replace(/^'(?=[=+\-@])/, '');
  const made = new Map(), out = [], skipped = [];
  const key = (kind, name, cur) => `${kind}|${name.toLowerCase()}|${cur}`;
  const known = new Map();
  for (const c of coins) if (!known.has(key(c.kind, c.name, c.currency))) known.set(key(c.kind, c.name, c.currency), c);
  let order = Math.max(0, ...coins.map((c) => c.order));

  const find = (kind, name, currency) => {
    name = name.slice(0, 40).trim() || (kind === 'account' ? 'Imported account' : kind === 'income' ? 'Other income' : 'Other');
    const k = key(kind, name, currency);
    let c = known.get(k) ?? made.get(k);
    if (!c) made.set(k, (c = cleanCoin({ id: uid(), kind, name, currency, icon: { income: 'work', account: 'wallet', expense: 'coin' }[kind], order: ++order })));
    return c;
  };

  // The lev is fixed to the euro, so old amounts convert exactly without asking for a rate.
  const lev = 1.95583;
  const seen = new Map(), rates = new Set();
  const sign = (r) => [r.date, r.from, r.to, r.amount, r.toAmount, r.note, r.tags.join()].join('|');
  for (const r of records) seen.set(sign(r), (seen.get(sign(r)) ?? 0) + 1);
  let duplicates = 0;

  rows.forEach((row, i) => {
    const skip = (why) => skipped.push({ line: i + 1, why, text: row.filter(Boolean).join(' · ').slice(0, 90) });
    const date = readDate(g(row, 'date'), opts.monthFirst);
    if (!date) return skip('no valid date');
    let amount = readAmount(g(row, 'amount'), opts.decimal);
    if (amount === null) return skip('no valid amount');
    if (!amount) return skip('amount is zero');

    let type;
    if (opts.map.type >= 0) type = opts.types[g(row, 'type')];
    else if (opts.noType === 'sign') type = amount < 0 ? 'Expense' : 'Income';
    else type = opts.noType;
    if (type === 'skip') return skip(`type "${g(row, 'type')}" left out`);
    if (!KIND_OF[type]) return skip(`type "${g(row, 'type')}" not chosen`);

    let currency = g(row, 'currency').toUpperCase();
    if (/BGN|ЛВ|LV/.test(currency)) currency = 'BGN';
    if (/€/.test(currency)) currency = 'EUR';
    if (!isCurrency(currency)) currency = opts.fileCurrency;
    amount = Math.abs(amount);
    if (currency === 'BGN' && settings.currency === 'EUR') {
      amount = Math.round(amount / lev);
      currency = 'EUR';
      if (!amount) return skip('amount is zero');
    }

    // From and To are used as given. Account and Category swap sides for income.
    const [fromKind, toKind] = KIND_OF[type];
    const pick = (side) => {
      const other = type === 'Income' ? (side === 'from' ? 'category' : 'account') : side === 'from' ? 'account' : 'category';
      return g(row, side) || g(row, other);
    };
    // Accounts keep the currency of the file. Categories and income sources use the main one.
    const main = type === 'Transfer' ? amount : convert(amount, currency, settings.currency, settings);
    if (main === null) { rates.add(currency); return skip(`no exchange rate for ${currency}`); }
    const cur = (kind) => (kind === 'account' ? currency : settings.currency);
    const from = find(fromKind, pick('from'), cur(fromKind)), to = find(toKind, pick('to'), cur(toKind));
    if (!flow(from, to)) return skip('both sides are the same account');

    const rec = cleanRecord({ id: uid(), date, from: from.id, to: to.id, amount: type === 'Income' ? main : amount, toAmount: type === 'Expense' ? main : amount, tags: g(row, 'tags'), note: g(row, 'note') });
    const s = sign(rec), n = seen.get(s);
    if (n) { seen.set(s, n - 1); duplicates++; return; }
    out.push(rec);
  });

  const used = new Set(out.flatMap((r) => [r.from, r.to]));
  return { records: out, coins: [...made.values()].filter((c) => used.has(c.id)), skipped, duplicates, rates: [...rates] };
}
