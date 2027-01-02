// The amount screen: opens when a coin is let go over another one, and for editing a record.
import { h, button, panel, field, select, toast, attempt, disc, chips } from './ui.js';
import { icon } from './icons.js';
import { settlePayment } from './payments.js';
import { suggestTags, readTags, tagList } from './tags.js';
import { flow, money, typedCents, today, addDays, dayName, convert, balances, turnover, within, period, uid, EVERY, advance, isDate, toDate, cleanSettings } from './core.js';

const plain = (cents) => (cents / 100).toFixed(cents % 100 ? 2 : 0);

const DRAFT = 'my-coins-draft';
const dropDraft = () => { try { localStorage.removeItem(DRAFT); } catch { /* nothing kept */ } };
const readDraft = () => { try { return JSON.parse(localStorage.getItem(DRAFT)); } catch { return null; } };

/** Opens again what was being typed when the app was closed. */
export function reopenEntry(app) {
  const d = app.demo ? null : readDraft(), { store } = app;
  if (!d || document.querySelector('.entry')) return;
  const old = d.table && store.get(d.table, d.id);
  if (d.table && !old) return dropDraft();
  openEntry(app, { ...(d.table === 'records' ? { record: old } : d.table ? { plan: old } : {}), draft: d.s });
  toast(`This one was not finished. Press ${old ? 'Save' : 'Done'} to keep it.`);
}

/** start: { from, to } for a new record, { record } to edit one, { plan } to edit a repeat. */
export function openEntry(app, { from, to, record, plan, draft }) {
  const { store } = app, old = record ?? plan;
  const s = {
    from: old?.from ?? from, to: old?.to ?? to,
    amount: old ? plain(old.amount) : '', toAmount: old ? plain(old.toAmount) : '', toTouched: !!old,
    date: plan ? plan.next : old?.date ?? today(), other: false, tags: new Set(old?.tags), note: old?.note ?? '', tagText: '',
    every: plan?.every ?? '', until: plan?.until ?? '', active: 'amount', fresh: !!old,
  };
  const typed = () => JSON.stringify([s.from, s.to, s.amount, s.toAmount, s.date, [...s.tags], s.note, s.tagText, s.every, s.until]);
  const before = typed();
  if (draft) Object.assign(s, draft, { tags: new Set(draft.tags) });
  let finished = false;
  /** What is being typed is kept on this device at every step, so closing the app does not lose it. */
  function remember() {
    if (app.demo || finished) return;
    if (typed() === before || !(old || s.amount || s.note || s.tags.size || s.tagText)) return dropDraft();
    try { localStorage.setItem(DRAFT, JSON.stringify({ table: record ? 'records' : plan ? 'repeats' : '', id: old?.id, s: { ...s, tags: [...s.tags] } })); } catch { /* the app still works without it */ }
  }
  const coin = (id) => store.byId.get(id);

  function suggest() {
    const a = coin(s.from), b = coin(s.to), c = typedCents(s.amount);
    if (!a || !b || s.toTouched) return;
    const v = c === null ? null : convert(c, a.currency, b.currency, store.settings);
    s.toAmount = v ? plain(v) : '';
  }

  if (s.payment && !s.toAmount) suggest();

  function press(k) {
    let v = s.fresh && k !== 'back' ? '' : s[s.active];
    s.fresh = false;
    if (k === 'back') v = v.slice(0, -1);
    else if (k === '.') v = v.includes('.') ? v : `${v || '0'}.`;
    else if (!/\.\d\d$/.test(v) && v.replace('.', '').length < 11) v = v === '0' ? k : v + k;
    s[s.active] = v;
    if (s.active === 'toAmount') s.toTouched = true;
    suggest();
    p.draw();
  }

  function pickCoin(key, kinds) {
    const list = store.coins.filter((c) => kinds.includes(c.kind) && (!c.hidden || c.id === s[key]));
    const q = panel(key === 'from' ? 'From' : 'To', () => h('div', { className: 'pick' }, list.map((c) => h('button', { type: 'button', onclick: () => { s[key] = c.id; suggest(); q.close(); p.draw(); } }, disc(c, { size: 44 }), c.name))));
  }

  function hint(a, b) {
    if (b?.kind === 'expense' && b.limit) {
      const spent = turnover([b], within(store.all('records').filter((r) => r.id !== record?.id), period('month', s.date, store.settings.monthStart))).get(b.id);
      const left = b.limit - spent - (typedCents(s.toAmount) || 0);
      return left >= 0 ? `${money(left, b.currency)} left of the limit after this` : `${money(-left, b.currency)} over the limit after this`;
    }
    if (a && a.kind !== 'income') return `${money(balances([a], store.all('records')).get(a.id), a.currency)} in ${a.name} now`;
    return '';
  }

  async function save() {
    takeTags(); // a tag still in the box counts too
    const a = coin(s.from), b = coin(s.to);
    if (!flow(a, b)) return toast(a && b ? `Money can't go from ${a.name} to ${b.name}.` : 'Choose both coins.');
    const amount = typedCents(s.amount), toAmount = a.currency === b.currency ? amount : typedCents(s.toAmount);
    if (!amount) { s.active = 'amount'; p.draw(); return toast('Type an amount first.'); }
    if (!toAmount) { s.active = 'toAmount'; p.draw(); return toast(`Type how much arrives in ${b.currency}.`); }
    if (!isDate(s.date)) return toast('Choose a date.');
    if (s.until && s.until < s.date) return toast('The last day is before the first one.');
    const base = { from: a.id, to: b.id, amount, toAmount, tags: [...s.tags], note: s.note };
    const changes = [];
    if (plan) {
      changes.push(['repeats', { ...plan, ...base, start: s.date, next: s.date, every: s.every || 'once', until: s.until }]);
    } else if (record) {
      changes.push(['records', { ...record, ...base, date: s.date }]);
    } else if (s.date > today()) {
      // Money that has not moved yet waits as a plan, so today's balance stays true.
      changes.push(['repeats', { ...base, id: uid(), start: s.date, next: s.date, every: s.every || 'once', until: s.until }]);
    } else {
      changes.push(['records', { ...base, id: uid(), date: s.date }]);
      if (s.every) {
        const next = advance({ ...base, id: uid(), start: s.date, next: s.date, every: s.every, until: s.until });
        if (next) changes.push(['repeats', next]);
      }
    }
    // Remember the rate just used, so the next amount is filled in.
    const set = store.settings, other = a.currency === set.currency ? b.currency : b.currency === set.currency ? a.currency : null;
    if (a.currency !== b.currency && other && !set.rates[other]) {
      const rate = other === b.currency ? amount / toAmount : toAmount / amount;
      changes.push(['settings', cleanSettings({ ...set, rates: { ...set.rates, [other]: Number(rate.toPrecision(8)) } })]);
    }
    if (await attempt(() => store.write(changes))) {
      finished = true;
      dropDraft();
      if (s.payment) await attempt(() => settlePayment(store, s.payment, base));
      p.close();
      const planned = !record && !plan && s.date > today();
      const line = app.sync.state().kind, here = line === 'tap' || (line !== 'off' && !navigator.onLine) ? ' on this device' : '';
      toast(planned ? `Planned for ${dayName(s.date)}. It is under Records.` : record || plan ? `Changed${here}.` : `${money(amount, a.currency)} saved${here}.`);
    }
  }

  async function remove() {
    const table = record ? 'records' : 'repeats';
    if (await attempt(() => store.write([[table, old.id, null]]))) {
      finished = true;
      dropDraft();
      p.close();
      toast('Deleted.', ['Undo', () => attempt(() => store.put(table, old))]);
    }
  }

  const allTags = suggestTags(store);
  function takeTags() {
    for (const t of readTags(s.tagText, [...s.tags, ...allTags])) s.tags.add(t);
    s.tagText = '';
  }

  /** The chosen tags, then the likely ones, or the ones that match what is being typed. */
  function tagChips(main) {
    const typed = s.tagText.trim().toLowerCase();
    const list = [...new Set([...s.tags, ...suggestTags(store, main)])].filter((t) => s.tags.has(t) || t.toLowerCase().includes(typed)).slice(0, Math.max(12, s.tags.size));
    return list.map((t) => h('button', { type: 'button', className: 'chip', 'aria-pressed': String(s.tags.has(t)), onclick: () => { s.tags.has(t) ? s.tags.delete(t) : s.tags.add(t); s.tagText = ''; p.draw(); } }, `#${t}`));
  }

  /** Every tag there is, by name, with a box to find one or to make a new one. */
  function openAllTags() {
    takeTags();
    let find = '';
    const count = new Map(tagList(store).map((g) => [g.name, g.records]));
    const list = h('div', { className: 'tag-pick' });
    const known = () => [...new Set([...s.tags, ...count.keys()])].sort((x, y) => x.localeCompare(y));
    const flip = (t) => { s.tags.has(t) ? s.tags.delete(t) : s.tags.add(t); fill(); };
    const make = () => { for (const t of readTags(find, known())) s.tags.add(t); find = box.value = ''; fill(); };
    const box = h('input', { placeholder: 'Find a tag, or type a new one', maxLength: 80, 'aria-label': 'Find or type a tag', autocapitalize: 'off', enterKeyHint: 'done',
      oninput: () => { find = box.value; fill(); }, onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); if (find.trim()) make(); } } });
    function fill() {
      const word = find.trim().replace(/^#/, '').toLowerCase(), all = known(), hits = all.filter((t) => t.toLowerCase().includes(word));
      list.replaceChildren(
        ...(word && !all.some((t) => t.toLowerCase() === word) ? [h('button', { type: 'button', className: 'new', onclick: make }, icon('plus', 24), h('b', {}, `Add new tag: ${find.trim()}`))] : []),
        ...hits.map((t) => h('button', { type: 'button', 'aria-pressed': String(s.tags.has(t)), onclick: () => flip(t) }, h('b', {}, `#${t}`), s.tags.has(t) ? icon('ok', 24) : null)));
      if (!list.childElementCount) list.append(h('p', { className: 'hint' }, 'You have no tags yet. Type one above.'));
      remember();
    }
    fill();
    const q = panel('All tags', () => [box, list, h('div', { className: 'actions' }, button('Done', () => q.close(), 'primary'))], { cls: 'all-tags' });
    q.onclose = () => { if (p.el.open) p.draw(); };
  }

  const title = plan ? 'Edit plan' : record ? 'Edit record' : 'New record';
  const p = panel(title, () => {
    remember();
    const a = coin(s.from), b = coin(s.to), two = a && b && a.currency !== b.currency;
    const side = (key, c, kinds) => h('button', { type: 'button', className: 'side', onclick: () => pickCoin(key, kinds), 'aria-label': `${key === 'from' ? 'From' : 'To'} ${c?.name ?? 'choose'}, tap to change` }, c ? disc(c, { size: 56 }) : h('span', { className: 'disc full', style: { '--c': 'var(--quiet)', '--s': '56px' } }, icon('plus', 28)), h('small', {}, c?.name ?? 'Choose'));
    const toKinds = !a ? ['expense', 'account', 'goal', 'debt'] : a.kind === 'account' ? ['expense', 'account', 'goal', 'debt'] : ['account'];
    const amount = (key, c) => h('button', { type: 'button', className: 'amount', 'aria-pressed': String(!two || s.active === key), onclick: () => { s.active = key; s.fresh = !!s[key]; p.draw(); } },
      c?.currency && c.currency !== 'EUR' ? h('small', {}, c.currency) : '€', h('span', {}, s[key] || '0'));
    const days = [addDays(today(), -2), addDays(today(), -1), today()];
    const main = a?.kind === 'income' ? a.id : b?.id, tags = h('div', { className: 'chips tags' }, tagChips(main));
    const add = button('Add', () => { takeTags(); p.draw(); }, 'link', { hidden: !s.tagText, 'aria-label': 'Add this tag' });
    // Typing only changes the row of chips, so the keyboard stays open.
    const tagInput = h('input', { placeholder: 'Add a tag', value: s.tagText, maxLength: 80, 'aria-label': 'New tag', autocapitalize: 'off', enterKeyHint: 'done',
      oninput: () => { s.tagText = tagInput.value; remember(); add.hidden = !s.tagText.trim(); tags.replaceChildren(...tagChips(main)); },
      onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); takeTags(); p.draw(); } } });
    const dateInput = h('input', { type: 'date', value: s.date, 'aria-label': 'Date', onchange: () => { if (isDate(dateInput.value)) { s.date = dateInput.value; p.draw(); } } });
    const showDate = s.other || !days.includes(s.date);
    const repeatOptions = [['', 'Does not repeat'], ...Object.entries(EVERY).filter(([k]) => k !== 'once')];
    return [
      h('div', { className: 'route' }, side('from', a, ['account', 'income', 'goal', 'debt']), icon('right', 28), side('to', b, toKinds)),
      h('div', { className: 'amounts' }, amount('amount', a), two && icon('right', 20), two && amount('toAmount', b)),
      h('p', { className: 'hint' }, hint(a, b)),
      chips([[days[0], toDate(days[0]).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' })], [days[1], 'Yesterday'], [days[2], 'Today'], ['other', 'Other']], showDate ? 'other' : s.date, (v) => { s.other = v === 'other'; if (!s.other) s.date = v; p.draw(); }),
      showDate && dateInput,
      tags.childElementCount ? tags : null,
      button('All tags', openAllTags, 'every-tag'),
      h('div', { className: 'extra' }, icon('tag', 20), tagInput, add),
      h('div', { className: 'extra' }, icon('note', 20), h('input', { placeholder: 'Add a note', value: s.note, maxLength: 300, 'aria-label': 'Note', oninput: (e) => { s.note = e.target.value; remember(); } })),
      !record && h('div', { className: 'two' }, select(repeatOptions, s.every === 'once' ? '' : s.every, (v) => { s.every = v; p.draw(); }, { 'aria-label': 'Repeat' }),
        s.every && s.every !== 'once' && field('Last day (optional)', h('input', { type: 'date', value: s.until, min: s.date, onchange: (e) => { s.until = e.target.value; remember(); } }))),
      h('div', { className: 'keys' }, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back'].map((k) => h('button', { type: 'button', onclick: () => press(k), 'aria-label': k === 'back' ? 'Delete last digit' : k === '.' ? 'Decimal comma' : k }, k === 'back' ? icon('back') : k === '.' ? ',' : k))),
      h('div', { className: 'actions' }, old && button('Delete', remove, 'danger'), button(old ? 'Save' : 'Done', save, 'primary')),
    ];
  }, { cls: 'entry' });
  p.onclose = () => {
    if (finished || document.querySelector('.lock')) return; // behind the PIN it waits to be opened again
    const kept = readDraft();
    if (!kept || app.demo) return;
    dropDraft();
    toast('This was not saved.', ['Bring it back', () => openEntry(app, { from, to, record, plan, draft: kept.s })]);
  };

  p.el.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.matches('input, select')) return;
    if (/^\d$/.test(e.key)) press(e.key);
    else if (e.key === '.' || e.key === ',') press('.');
    else if (e.key === 'Backspace') press('back');
    else if (e.key === 'Enter' && !e.target.matches('.side, .chip, .danger, header button')) save();
    else return;
    e.preventDefault();
  });
  return p;
}
