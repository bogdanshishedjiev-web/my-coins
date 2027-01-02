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

// Banks also send advertisements, and news about payments that did not happen.
const NO_PAYMENT = /T&Cs|terms apply|\bdeclined\b|отказан|неуспешн|реклам/iu, OFFER = /\bclaim\b|\binvite\b/iu;
// Money that comes in. The words are a guess until the banks' own are known, so the list also lets you say it yourself.
const MONEY_IN = /\breceived\b|\bsent you\b|\bpaid you\b|\brefund|\bsalary\b|\bcashback\b|\b(?:was|been) added\b|\btop(?:ped)?[- ]up\b|получ(?:ен|их|ав|и)|постъп|заверен|входящ|възстанов|захранен|заплата/iu;
// Words that stand behind the name of a shop in its address.
const TAIL = [/\s+(?:EOOD|OOD|EAD|AD|ЕООД|ООД|ЕАД|АД|ET|ЕТ)(?![\p{L}\d]).*$/u, /\s+[A-Z]{2}$/, /\s+(?:SOFIA|SOFIYA|PLOVDIV|VARNA|BURGAS|RUSE|STARA ZAGORA|PLEVEN|СОФИЯ|ПЛОВДИВ|ВАРНА|БУРГАС|РУСЕ)$/i];

/** Reads one notification: "bank | title | text". What can't be read stays empty, and the words are kept. */
export function readPayment(line, date = today()) {
  const parts = line.split('|').map((x) => x.replace(/\s+/g, ' ').trim());
  const [bank, title, ...rest] = parts.length > 2 ? parts : parts.length === 2 ? [parts[0], '', parts[1]] : ['', '', parts[0]];
  const text = rest.join(' | '), name = title.toLowerCase() === bank.toLowerCase() ? '' : title, words = `${name} ${text}`.trim(), m = words.match(MONEY);
  const amount = m ? toCents(m[2] ?? m[3]) : 0, sign = m ? m[1] ?? m[4] : '';
  // Fibank writes the shop behind "адрес:". "… at Lidl" and "… при Лидл" name the place too. Otherwise the title does.
  const address = text.match(/адрес:\s*(.+?)(?:\.?\s*Разполагаема|\.?\s*$)/iu)?.[1];
  const at = address ? TAIL.reduce((s, r) => s.replace(r, ''), address.trim()) : text.match(/(?:\b(?:at|to)|(?<!\p{L})(?:при|към))\s+([\p{L}\d][^.;,()]{1,40})/iu)?.[1]?.trim();
  const income = MONEY_IN.test(words), who = income && (text.match(/(?:\bfrom|(?<!\p{L})(?:от|наредител):?)\s+(?!карта|сметка|your\b)([\p{L}\d][^.;,()]{1,40})/iu) ?? text.match(/^([\p{L}][^.;,()\d€$£]{1,40}?)\s+(?:has\s+)?(?:sent|paid) you/iu))?.[1]?.trim();
  const place = income ? who || (name && !MONEY.test(name) && !MONEY_IN.test(name) ? name : '') : at && (address || !MONEY.test(at)) ? at : name && !MONEY.test(name) ? name : '';
  // The card, the account number and the money left in the account are nobody's business here.
  const shown = words.replace(/\.?\s*(?:Разполагаема|Наличност|Салдо).*$/iu, '').replace(/\b[A-Z]{2}\d\d[A-Z\d* ]{8,}\d\b/g, '…').replace(/\s*(?:от|с)?\s*карта\s*[*\d]+/giu, '');
  const card = words.match(/карта\s*\**(\d{4})(?!\d)|(?:card|ending)\D{0,12}(\d{4})(?!\d)/iu);
  return { bank: bank.slice(0, 40), card: card ? card[1] ?? card[2] : '', text: shown.slice(0, 300), amount, currency: SIGNS[sign] ?? sign, place: place.slice(0, 60), date, income, other: NO_PAYMENT.test(words) || !income && (!amount || OFFER.test(words)) };
}

/** "2026-12-31 14:05 |" in front tells when it came, so two equal coffees on one day are two payments. */
function readLine(line, fallback) {
  const when = line.match(/^\s*(\d{4})-(\d\d?)-(\d\d?)(?:[ T][\d:.]+)?\s*\|/), day = when && `${when[1]}-${when[2].padStart(2, '0')}-${when[3].padStart(2, '0')}`;
  return readPayment(when ? line.slice(when[0].length) : line, day && isDate(day) ? day : fallback);
}

const kept = (store) => store.meta.payments ?? [];
/** The list is read from the bank's own words each time, so better reading also helps the payments already in it. */
const all = (store) => kept(store).map((p) => ({ id: p.id, ...readLine(p.id, p.date) }));
const waiting = (store) => all(store).filter((p) => !p.other);

/** Takes new payments from the address: #pay= and one line for each, or ;;; between them, because some apps drop line ends. The same one never comes in twice. */
export async function takePayments(app) {
  const m = location.hash.match(/^#pay=([\s\S]*)$/);
  if (!m || app.demo) return;
  history.replaceState(null, '', location.pathname + location.search);
  let text = m[1];
  try { text = decodeURIComponent(text.replace(/\+/g, ' ')); } catch { /* it was not encoded */ }
  const { store } = app, known = new Set([...kept(store).map((p) => p.id), ...(store.meta.paid ?? [])]), fresh = [];
  text = text.replace(/[{[]l?v=\w+[}\]]/g, ''); // the name of an empty variable, which MacroDroid may leave as written
  for (const line of text.slice(-60000).split(/\r?\n|;;;/).filter((l) => l.trim()).slice(-200)) {
    const id = line.replace(/\s+/g, ' ').trim().slice(0, 400);
    if (known.has(id)) continue;
    known.add(id);
    fresh.push({ id, date: today() });
  }
  if (fresh.length && await attempt(() => store.setMeta({ payments: [...kept(store), ...fresh] }))) openPayments(app);
}

/** One bank can have several cards, each with its own account. Only a short mark made from the digits is kept, not the digits. */
const cardKey = (p) => p.card && `${p.bank}#${[...p.card + p.bank].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 997, 7)}`;

/** Takes a payment off the list, and remembers it so that it can't come back. */
export async function settlePayment(store, id, entry) {
  const p = all(store).find((x) => x.id === id);
  if (!p) return;
  const own = entry ? [entry.from, entry.to].filter((x) => store.byId.get(x)?.kind === 'account') : []; // a transfer has two, and doesn't tell which
  const banks = p.bank && own.length === 1 ? { ...store.meta.banks, [p.bank]: own[0], ...(p.card && { [cardKey(p)]: own[0] }) } : store.meta.banks;
  await store.setMeta({ payments: kept(store).filter((x) => x.id !== id), paid: [...(store.meta.paid ?? []), id].slice(-1000), ...(banks && { banks }) });
}

/** What is likely: the account used for this bank before, and the category used for this place before. */
function start(store, p, income) {
  const accounts = store.coins.filter((c) => c.kind === 'account' && !c.hidden), bank = p.bank.toLowerCase().replace(/^my /, '');
  const known = (key) => key && accounts.find((c) => c.id === store.meta.banks?.[key]);
  // An account that isn't known stays empty, because a wrong one is easy to overlook.
  const own = known(cardKey(p)) || known(p.bank) || (bank && accounts.find((c) => c.name.toLowerCase().includes(bank))) || (accounts.length === 1 ? accounts[0] : undefined);
  const type = income ? 'Income' : 'Expense', far = income ? 'from' : 'to';
  const last = p.place && store.all('records').filter((r) => r.note.toLowerCase().includes(p.place.toLowerCase()) && flow(store.byId.get(r.from), store.byId.get(r.to)) === type).sort((a, b) => b.date.localeCompare(a.date))[0];
  const other = last && !store.byId.get(last[far])?.hidden ? last[far] : undefined;
  const from = income ? other : own?.id, to = income ? own?.id : other;
  const currency = store.byId.get(from)?.currency ?? (income ? store.settings.currency : p.currency);
  const same = !p.currency || !currency || p.currency === currency, amount = same ? p.amount : convert(p.amount, p.currency, currency, store.settings);
  return { from, to, draft: {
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
  let others = false;
  const p = panel('Payments to add', () => {
    const rest = all(store).filter((x) => x.other), list = (others ? all(store) : waiting(store)).sort((a, b) => b.date.localeCompare(a.date)), out = [];
    let day = null;
    for (const x of list) {
      if (x.date !== day) { day = x.date; out.push(h('h2', { className: 'day' }, h('span', {}, dayName(day)))); }
      out.push(h('section', { className: 'card payment' },
        h('div', { className: 'line' }, h('b', {}, x.place || x.bank || 'Payment'), x.amount ? h('b', { className: 'sum' }, money(x.amount, x.currency || store.settings.currency, { sign: x.income })) : null),
        h('p', { className: 'hint' }, [x.bank, x.text].filter(Boolean).join(': ')),
        h('div', { className: 'actions' },
          button('Not needed', async () => { const before = { payments: kept(store), paid: store.meta.paid ?? [] }; if (await attempt(() => settlePayment(store, x.id))) { p.draw(); toast('Taken off the list.', ['Undo', () => attempt(() => store.setMeta(before)).then(() => p.draw())]); } }),
          button(x.income ? 'Add income' : 'Add expense', () => openEntry(app, start(store, x, x.income)), 'primary')),
        button(x.income ? 'No, this is an expense' : 'No, this is income', () => openEntry(app, start(store, x, !x.income)), 'swap')));
    }
    if (!out.length) out.push(empty('Everything is added.'));
    if (rest.length) out.push(button(others ? 'Hide the other messages' : `Other messages from the bank (${rest.length})`, () => { others = !others; p.draw(); }, 'every-tag'));
    return out;
  }, { cls: 'payments' });
  const redraw = () => p.refresh();
  store.addEventListener('change', redraw);
  p.onclose = () => store.removeEventListener('change', redraw);
}
