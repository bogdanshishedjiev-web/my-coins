// Payments the bank told about that are not in the records yet. They wait in a list on this device, and each one
// leaves the list when it is added. They arrive behind the # of the app's address, so they never travel over the internet.
import { h, button, panel, toast, attempt, empty } from './ui.js';
import { money, today, addDays, dayName, isDate, convert, flow } from './core.js';
import { openEntry } from './entry.js';

const SIGNS = { '€': 'EUR', '$': 'USD', '£': 'GBP', 'лв': 'BGN', 'лв.': 'BGN', 'ЛВ': 'BGN', 'ЛВ.': 'BGN' };
const CURRENCY = String.raw`€|\$|£|лв\.?|ЛВ\.?|[A-Z]{3}(?![A-Za-z])`, NUMBER = String.raw`\d{1,3}(?:[ .,\u00a0]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`;
const MONEY = new RegExp(`(?:(${CURRENCY})\\s?-?(${NUMBER}))|(?:(${NUMBER})\\s?(${CURRENCY}))`, 'u');

const toCents = (s) => {
  const t = s.replace(/[ \u00a0]/g, ''), end = t.match(/[.,](\d{1,2})$/);
  return Number((end ? t.slice(0, end.index) : t).replace(/[.,]/g, '')) * 100 + (end ? Number(end[1].padEnd(2, '0')) : 0);
};

/** Reads one notification: "bank | title | text". What can't be read stays empty, and the words are always kept. */
export function readPayment(line, date = today()) {
  const parts = line.split('|').map((x) => x.replace(/\s+/g, ' ').trim());
  const [bank, title, ...rest] = parts.length > 2 ? parts : parts.length === 2 ? [parts[0], '', parts[1]] : ['', '', parts[0]];
  const text = rest.join(' '), words = `${title} ${text}`.trim(), m = words.match(MONEY);
  const amount = m ? toCents(m[2] ?? m[3]) : 0, sign = m ? m[1] ?? m[4] : '';
  // "… at Lidl" and "… при Лидл" name the place. Otherwise the title does, unless it is only the bank or holds the amount.
  const at = text.match(/(?:\bat|\bto|(?<!\p{L})(?:при|в|на|към))\s+([\p{L}\d][^.;,()]{1,40})/iu)?.[1]?.trim();
  const place = at && !MONEY.test(at) ? at : title && !MONEY.test(title) && title.toLowerCase() !== bank.toLowerCase() ? title : '';
  return { bank: bank.slice(0, 40), text: words.slice(0, 300), amount, currency: SIGNS[sign] ?? sign, place: place.slice(0, 60), date };
}

const waiting = (store) => store.meta.payments ?? [];

/** Takes new payments from the address: #pay= and one line for each, or ;;; between them, because some apps drop line ends. The same one never comes in twice. */
export async function takePayments(app) {
  const m = location.hash.match(/^#pay=([\s\S]*)$/);
  if (!m || app.demo) return;
  history.replaceState(null, '', location.pathname + location.search);
  let text = m[1];
  try { text = decodeURIComponent(text.replace(/\+/g, ' ')); } catch { /* it was not encoded */ }
  const { store } = app, known = new Set([...waiting(store).map((p) => p.id), ...(store.meta.paid ?? [])]), fresh = [];
  text = text.replace(/[{[]l?v=\w+[}\]]/g, ''); // the name of an empty variable, which MacroDroid may leave as written
  for (const line of text.slice(0, 40000).split(/\r?\n|;;;/).filter((l) => l.trim()).slice(0, 100)) {
    // "2026-12-31 14:05 |" in front tells when it came, so two equal coffees on one day are two payments.
    const when = line.match(/^\s*(\d{4})-(\d\d?)-(\d\d?)(?:[ T][\d:.]+)?\s*\|/), day = when && `${when[1]}-${when[2].padStart(2, '0')}-${when[3].padStart(2, '0')}`, date = day && isDate(day) ? day : today();
    const p = { id: line.replace(/\s+/g, ' ').trim().slice(0, 400), ...readPayment(when ? line.slice(when[0].length) : line, date) };
    if (known.has(p.id)) continue;
    known.add(p.id);
    fresh.push(p);
  }
  if (fresh.length && await attempt(() => store.setMeta({ payments: [...waiting(store), ...fresh] }))) openPayments(app);
}

/** Takes a payment off the list, and remembers it so that it can't come back. */
export async function settlePayment(store, id, entry) {
  const p = waiting(store).find((x) => x.id === id);
  if (!p) return;
  const banks = entry && p.bank ? { ...store.meta.banks, [p.bank]: entry.from } : store.meta.banks;
  await store.setMeta({ payments: waiting(store).filter((x) => x.id !== id), paid: [...(store.meta.paid ?? []), id].slice(-500), ...(banks && { banks }) });
}

/** What is likely: the account used for this bank before, and the category used for this place before. */
function start(store, p) {
  const accounts = store.coins.filter((c) => c.kind === 'account' && !c.hidden), bank = p.bank.toLowerCase();
  const from = accounts.find((c) => c.id === store.meta.banks?.[p.bank]) ?? (bank && accounts.find((c) => c.name.toLowerCase().includes(bank))) ?? accounts[0];
  const last = p.place && store.all('records').filter((r) => r.note.toLowerCase().includes(p.place.toLowerCase()) && flow(store.byId.get(r.from), store.byId.get(r.to)) === 'Expense').sort((a, b) => b.date.localeCompare(a.date))[0];
  const to = last && !store.byId.get(last.to)?.hidden ? last.to : undefined;
  const same = !p.currency || !from || p.currency === from.currency, amount = same ? p.amount : convert(p.amount, p.currency, from.currency, store.settings);
  return { from: from?.id, to, draft: {
    amount: amount ? (amount / 100).toFixed(amount % 100 ? 2 : 0) : '', date: p.date, other: p.date < addDays(today(), -2), payment: p.id, fresh: true,
    note: [p.place || (p.amount ? '' : p.text), same ? '' : `${money(p.amount, p.currency)}`].filter(Boolean).join(', '),
  } };
}

export const paymentsNotice = (app) => {
  const n = waiting(app.store).length;
  return n ? button(`${n} ${n === 1 ? 'payment is' : 'payments are'} waiting to be added`, () => openPayments(app), 'notice new-version') : null;
};

export function openPayments(app) {
  if (document.querySelector('.payments')) return;
  const { store } = app;
  const p = panel('Payments to add', () => {
    const list = [...waiting(store)].sort((a, b) => b.date.localeCompare(a.date)), out = [];
    let day = null;
    for (const x of list) {
      if (x.date !== day) { day = x.date; out.push(h('h2', { className: 'day' }, h('span', {}, dayName(day)))); }
      out.push(h('section', { className: 'card payment' },
        h('div', { className: 'line' }, h('b', {}, x.place || x.bank || 'Payment'), x.amount ? h('b', { className: 'sum' }, money(x.amount, x.currency || store.settings.currency)) : null),
        h('p', { className: 'hint' }, [x.bank, x.text].filter(Boolean).join(': ')),
        h('div', { className: 'actions' },
          button('Not needed', async () => { const before = { payments: waiting(store), paid: store.meta.paid ?? [] }; if (await attempt(() => settlePayment(store, x.id))) { p.draw(); toast('Taken off the list.', ['Undo', () => attempt(() => store.setMeta(before)).then(() => p.draw())]); } }),
          button('Add', () => openEntry(app, start(store, x)), 'primary'))));
    }
    return out.length ? out : empty('Everything is added.');
  }, { cls: 'payments' });
  const redraw = () => p.refresh();
  store.addEventListener('change', redraw);
  p.onclose = () => store.removeEventListener('change', redraw);
}
