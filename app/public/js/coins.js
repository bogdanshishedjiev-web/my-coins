// Home screen: rows of coins that can be dragged onto each other.
import { h, button, panel, field, select, toast, attempt, disc, iconButton, ask } from './ui.js';
import { icon, ICONS } from './icons.js';
import { KINDS, KIND_NAMES, PALETTE, flow, money, balances, turnover, totals, totalBalance, within, period, periodName, shiftPeriod, today, iso, planned, uid, typedCents, isCurrency, cleanCoin } from './core.js';
import { openEntry } from './entry.js';
import { paymentsNotice } from './payments.js';
import { byDay } from './records.js';

const ONE = { income: 'income source', account: 'account', expense: 'expense category', goal: 'savings goal', debt: 'debt' };
const CURRENCIES = ['EUR', 'USD', 'GBP', 'BGN', 'CHF', 'RON', 'TRY', 'RSD', 'PLN', 'CZK', 'HUF', 'SEK', 'NOK', 'DKK', 'UAH', 'RUB', 'JPY', 'CAD', 'AUD'];

/**
 * The first page has two parts, as in CoinKeeper: accounts above, and below them expenses, income, goals or debts.
 * Each part shows as many coins as fit and turns by itself, so both stay in sight without scrolling the page.
 */
export function room(notices = 0) {
  const across = Math.max(4, Math.floor((Math.min(innerWidth, 760) - 36) / 80));
  const rows = (above) => Math.floor((innerHeight - 340 - notices * 57 - above * 94) / 112); // the bars and headings take the 340
  const above = rows(4) >= 3 ? 4 : rows(3) >= 3 ? 3 : rows(2) >= 2 ? 2 : 1; // categories get their rows first
  return { across, above: across * above, below: across * Math.min(4, Math.max(1, rows(above))) };
}

export function coinsPage(app) {
  const { store } = app, S = store.settings, now = period('month', today(), S.monthStart);
  const records = store.all('records'), current = within(records, now);
  const t = totals(current, store.byId, S), total = totalBalance(store.coins, records, S);
  const bal = balances(store.coins, records), turn = turnover(store.coins, current);
  const due = planned(store.all('repeats'), today(), 0);

  const value = (c) => (bal.has(c.id) ? bal.get(c.id) : turn.get(c.id));
  const small = (c) => {
    if (c.kind === 'expense') return c.limit ? `of ${money(c.limit, c.currency, { short: true })}` : '';
    if (c.kind === 'goal') return c.limit ? `of ${money(c.limit, c.currency, { short: true })}` : '';
    if (c.kind === 'debt') return value(c) > 0 ? 'owed to you' : value(c) < 0 ? 'you owe' : 'settled';
    return '';
  };
  const figure = (c) => money(c.kind === 'debt' ? Math.abs(value(c)) : value(c), c.currency, { short: Math.abs(value(c)) < 1e5 }).replace(/(\d,\d{3}.*)\.\d\d$/, '$1');

  const top = h('div', { className: 'top' },
    [['Spent', t.Expense], ['Balance', total.sum], ['Received', t.Income]].map(([l, v]) => h('div', { className: l === 'Balance' ? 'mid' : '' }, h('small', {}, l), h('b', {}, money(v, S.currency, { short: true, whole: true })))));

  const notices = [
    paymentsNotice(app),
    app.newVersion ? button('A new version is ready. Tap here to open it.', () => location.reload(), 'notice new-version') : null,
    (t.missing || total.missing) ? button('Some amounts need an exchange rate. Tap to set it.', app.openSettings, 'notice') : null,
    due.length ? button(`${due.length} planned ${due.length === 1 ? 'record is' : 'records are'} waiting for you`, () => app.go('records'), 'notice') : null,
  ].filter(Boolean);
  const fits = room(notices.length), low = (app.view.low ??= 'expense'), at = (app.view.part ??= {});

  function part(kind, size, tabs) {
    const list = store.coins.filter((c) => c.kind === kind && !c.hidden), parts = Math.ceil(list.length / size) || 1, many = KIND_NAMES[kind].toLowerCase();
    const count = h('span', { className: 'count', 'aria-live': 'polite' }), grid = h('div', { className: 'grid' }, list.map((c) => h('button', {
      type: 'button', className: `coin ${kind}`, 'data-id': c.id, onclick: () => openCoin(app, c.id),
      'aria-label': `${c.name}, ${money(value(c), c.currency)}${small(c) ? `, ${small(c)}` : ''}`,
    }, h('span', { className: 'name' }, c.name), disc(c, { value: value(c) }), h('b', {}, figure(c)), small(c) && h('small', {}, small(c)))));
    // Every coin stays on the page and only changes its class, so a part can turn while a coin is in the air.
    const turn = (step) => {
      at[kind] = (((at[kind] ?? 0) + step) % parts + parts) % parts;
      [...grid.children].forEach((el, i) => el.classList.toggle('away', Math.floor(i / size) !== at[kind]));
      count.textContent = `${at[kind] + 1} of ${parts}`;
    };
    at[kind] = Math.min(at[kind] ?? 0, parts - 1);
    // A shorter last part keeps the height, so the part below stays where it is.
    if (parts > 1) grid.style.minHeight = `${(size / fits.across) * 94 - 4}px`;
    turn(0);
    const arrow = (step, pic, label) => { const el = iconButton(pic, `${label} ${many}`, () => turn(step)); el.turn = () => turn(step); el.classList.add('turn'); return el; };
    const tray = h('section', { className: 'tray', 'data-kind': kind }, tabs,
      h('div', { className: 'tray-head' }, tabs ? null : h('h2', {}, KIND_NAMES[kind]),
        parts > 1 ? h('div', { className: 'parts' }, arrow(-1, 'left', 'Previous'), count, arrow(1, 'right', 'Next')) : null,
        list.length ? h('button', { type: 'button', className: 'add', onclick: () => arrange(app, kind), 'aria-label': `Change ${many}` }, 'Change')
          : h('button', { type: 'button', className: 'add', onclick: () => editCoin(app, { kind }), 'aria-label': `Add ${ONE[kind]}` }, icon('plus', 18), 'Add')),
      grid);
    tray.turn = parts > 1 ? turn : () => {};
    return tray;
  }
  const tabs = h('div', { className: 'kinds' }, ['expense', 'income', 'goal', 'debt'].map((k) => h('button', { type: 'button', 'data-low': k, 'aria-pressed': String(k === low), onclick: () => { app.view.low = k; app.draw(); } }, KIND_NAMES[k])));

  const page = h('div', { className: 'coins' },
    h('div', { className: 'bar' }, h('span', { className: 'month' }, periodName('month', now)), app.syncChip(), iconButton('gear', 'Settings', app.openSettings)),
    top, notices, part('account', fits.above), part(low, fits.below, tabs),
    records.length ? null : h('p', { className: 'hint center' }, 'Drag a coin onto another one to move money. Press Change to add coins or put them in order.'),
  );
  drag(app, page);
  return page;
}

// ---------- dragging ----------

function drag(app, page) {
  const { store } = app;
  let d = null, justDragged = false, swipe = null;

  const coinAt = (x, y) => {
    let best = null, near = 44;
    for (const el of page.querySelectorAll('.coin[data-id]')) {
      if (el === d.el || el.classList.contains('away')) continue;
      const r = el.querySelector('.disc').getBoundingClientRect(), away = Math.hypot(r.x + r.width / 2 - x, r.y + r.height / 2 - y);
      if (away < near) { near = away; best = el; }
    }
    return best;
  };

  function begin(mode) {
    d.mode = mode;
    app.dragging = true;
    d.ghost = d.el.querySelector('.disc').cloneNode(true);
    d.ghost.classList.add('ghost');
    document.body.append(d.ghost);
    d.el.classList.add('source');
    page.classList.add('dragging', mode);
    if (mode === 'move') for (const el of page.querySelectorAll('.coin[data-id]')) el.classList.toggle('no', el !== d.el && !flow(d.coin, store.byId.get(el.dataset.id)));
    navigator.vibrate?.(12);
    place();
    d.timer = setInterval(scroll, 16);
  }

  // Near the top or bottom edge the page scrolls by itself, to reach coins further away.
  function scroll() {
    const edge = 90, bottom = innerHeight - 60;
    const v = d.y < edge ? d.y - edge : d.y > bottom - edge ? d.y - bottom + edge : 0;
    if (v) { scrollBy(0, v / 6); aim(); }
  }

  // Resting on an arrow with a coin turns to the next part.
  function overArrow() {
    const el = [...page.querySelectorAll('.turn')].find((x) => { const r = x.getBoundingClientRect(); return d.x > r.left - 4 && d.x < r.right + 4 && d.y > r.top - 4 && d.y < r.bottom + 4; });
    if (el === d.arrow) return;
    clearInterval(d.turning);
    d.arrow = el;
    if (el) d.turning = setInterval(() => { el.turn(); navigator.vibrate?.(6); }, 650);
  }

  function place() {
    overArrow();
    d.ghost.style.transform = `translate(${d.x}px, ${d.y}px) translate(-50%, -50%) scale(1.12)`;
    aim();
  }

  function aim() {
    const el = coinAt(d.x, d.y);
    const ok = el && (d.mode === 'move' ? !el.classList.contains('no') : store.byId.get(el.dataset.id)?.kind === d.coin.kind);
    if (el === d.over) return;
    d.over?.classList.remove('target');
    d.over = el;
    d.ok = ok;
    if (ok) { el.classList.add('target'); navigator.vibrate?.(6); }
  }

  function end(drop) {
    const { el, coin, over, ok, mode, ghost } = d;
    clearTimeout(d.hold);
    clearInterval(d.timer);
    clearInterval(d.turning);
    d = null;
    if (!mode) return;
    app.dragging = false;
    ghost.remove();
    el.classList.remove('source');
    over?.classList.remove('target');
    page.classList.remove('dragging', 'move', 'sort');
    page.querySelectorAll('.no').forEach((x) => x.classList.remove('no'));
    justDragged = true;
    setTimeout(() => { justDragged = false; }, 60);
    if (drop && over) {
      const other = store.byId.get(over.dataset.id);
      if (mode === 'sort') { if (ok) reorder(app, coin, other); } else if (ok) openEntry(app, { from: coin.id, to: other.id });
      else toast(coin.kind === 'income' ? `Drag ${coin.name} onto an account first.` : `Money can't go from ${coin.name} to ${other.name}.`);
    }
    if (app.late) app.draw();
  }

  page.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.coin[data-id]');
    if (d || e.button) return;
    if (!el || el.classList.contains('expense')) swipe = { x: e.clientX, y: e.clientY, id: e.pointerId, tray: e.target.closest('.grid')?.parentElement };
    if (!el) return;
    const coin = store.byId.get(el.dataset.id);
    if (!coin) return;
    d = { el, coin, id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY };
    d.hold = setTimeout(() => { if (d && !d.mode) { el.setPointerCapture?.(d.id); begin('sort'); } }, 480);
  });
  page.addEventListener('pointermove', (e) => {
    if (!d || e.pointerId !== d.id) return;
    d.x = e.clientX;
    d.y = e.clientY;
    if (d.mode) return place();
    if (Math.hypot(d.x - d.x0, d.y - d.y0) < 9) return;
    clearTimeout(d.hold);
    if (d.coin.kind === 'expense') { d = null; return; } // expenses only receive money, so this is a scroll
    d.el.setPointerCapture?.(d.id);
    begin('move');
  });
  // A swipe sideways turns a part. Coins that can be dragged are left out, there a move means dragging.
  page.addEventListener('pointerup', (e) => {
    const s = swipe;
    swipe = null;
    if (!s?.tray || e.pointerId !== s.id || d?.mode) return;
    const x = e.clientX - s.x;
    if (Math.abs(x) < 50 || Math.abs(x) < 2 * Math.abs(e.clientY - s.y)) return;
    s.tray.turn(x < 0 ? 1 : -1);
    justDragged = true;
    setTimeout(() => { justDragged = false; }, 60);
  });
  page.addEventListener('pointercancel', () => { swipe = null; });
  page.addEventListener('pointerup', (e) => { if (d && e.pointerId === d.id) end(true); });
  page.addEventListener('pointercancel', (e) => { if (d && e.pointerId === d.id) end(false); });
  // Stops the page from scrolling away under a coin that is being held.
  page.addEventListener('touchmove', (e) => { if (d?.mode && e.cancelable) e.preventDefault(); }, { passive: false });
  page.addEventListener('contextmenu', (e) => { if (e.target.closest('.coin')) e.preventDefault(); });
  page.addEventListener('click', (e) => { if (justDragged) { e.stopPropagation(); e.preventDefault(); } }, true);
  page.addEventListener('dragstart', (e) => e.preventDefault());
}

/** All coins of one kind in a list with large arrows, for putting them in order without dragging. */
function arrange(app, kind) {
  const { store } = app, many = KIND_NAMES[kind].toLowerCase();
  const all = () => store.coins.filter((c) => c.kind === kind), seen = () => all().filter((c) => !c.hidden);
  const put = async (list) => { await setOrder(app, [...list, ...all().filter((c) => c.hidden)]); p.draw(); };
  const move = (c, to) => { const list = seen(), i = list.findIndex((x) => x.id === c.id); list.splice(to, 0, ...list.splice(i, 1)); return put(list); };
  const mostUsed = () => {
    const since = new Date();
    since.setDate(since.getDate() - 90);
    const from = iso(since), n = new Map(), before = seen();
    // The last three months count most. Older use only decides between coins that were not used since.
    for (const r of store.all('records')) for (const id of [r.from, r.to]) n.set(id, (n.get(id) ?? 0) + (r.date >= from ? 1e6 : 1));
    put([...before].sort((a, b) => (n.get(b.id) ?? 0) - (n.get(a.id) ?? 0)));
    toast('Most used first.', ['Undo', () => put(before)]);
  };
  const p = panel(`Change ${many}`, () => {
    const list = seen();
    return [
      h('div', { className: 'actions' }, button(`Add ${ONE[kind]}`, () => editCoin(app, { kind })), list.length > 1 ? button('Most used first', mostUsed, 'primary') : null),
      h('p', { className: 'hint' }, 'The top ones are shown first. The arrows move one up or down. Tap a name to rename or hide it.'),
      h('div', { className: 'order' }, list.map((c, i) => h('div', { className: 'order-row', 'data-id': c.id },
        h('button', { type: 'button', className: 'order-name', onclick: () => editCoin(app, c) }, disc(c, { size: 36 }), h('span', {}, c.name)),
        h('button', { type: 'button', className: 'step', disabled: !i, onclick: () => move(c, i - 1), 'aria-label': `Move ${c.name} up` }, '↑'),
        h('button', { type: 'button', className: 'step', disabled: i === list.length - 1, onclick: () => move(c, i + 1), 'aria-label': `Move ${c.name} down` }, '↓')))),
    ];
  });
  const again = () => p.refresh();
  store.addEventListener('change', again);
  p.onclose = () => store.removeEventListener('change', again);
}

const setOrder = (app, list) => attempt(() => app.store.write(list.map((c, i) => [c, i]).filter(([c, i]) => c.order !== i).map(([c, i]) => ['coins', { ...c, order: i }])));

function reorder(app, coin, other) {
  const list = app.store.coins.filter((c) => c.kind === coin.kind);
  const from = list.findIndex((c) => c.id === coin.id), to = list.findIndex((c) => c.id === other.id);
  list.splice(to, 0, ...list.splice(from, 1));
  setOrder(app, list);
}

// ---------- one coin ----------

export function openCoin(app, id) {
  const { store } = app;
  let shown = 30, now = period('month', today(), store.settings.monthStart), whole = false;
  const p = panel(store.byId.get(id).name, (p) => {
    const c = store.byId.get(id);
    if (!c) { queueMicrotask(p.close); return []; }
    p.title(c.name);
    const mine = store.all('records').filter((r) => r.from === id || r.to === id).sort((a, b) => b.date.localeCompare(a.date) || (a.id < b.id ? 1 : -1));
    const held = c.kind !== 'income' && c.kind !== 'expense';
    const list = held || whole ? mine : within(mine, now);
    const v = held ? balances([c], mine).get(id) : turnover([c], list).get(id);
    const note = c.kind === 'expense' && c.limit && !whole ? (v > c.limit ? `${money(v - c.limit, c.currency)} over the limit of ${money(c.limit, c.currency)}` : `${money(c.limit - v, c.currency)} left of ${money(c.limit, c.currency)}`)
      : c.kind === 'goal' && c.limit ? (v >= c.limit ? 'You reached this goal' : `${money(c.limit - v, c.currency)} to go`)
      : c.kind === 'debt' ? (v > 0 ? 'Owed to you' : v < 0 ? 'You owe this' : 'Settled') : c.kind === 'account' && !c.inTotal ? 'Not counted in the total balance' : '';
    const first = store.coins.find((x) => x.kind === 'account' && !x.hidden && x.id !== id);
    return [
      h('div', { className: 'coin-head' }, disc(c, { value: v, size: 72 }), h('div', {}, h('b', { className: 'big' }, money(c.kind === 'debt' ? Math.abs(v) : v, c.currency)), h('small', {}, note))),
      h('div', { className: 'actions' }, button('Edit', () => editCoin(app, c, p)), button('Add record', () => openEntry(app, c.kind === 'expense' || c.kind === 'goal' || c.kind === 'debt' ? { from: first?.id, to: id } : { from: id, to: c.kind === 'income' ? first?.id : undefined }), 'primary')),
      !held && h('div', { className: 'nav' }, !whole && iconButton('left', 'Earlier', () => { now = shiftPeriod('month', now, -1, store.settings.monthStart); p.draw(); }), h('b', {}, whole ? 'All time' : periodName('month', now)), !whole && iconButton('right', 'Later', () => { now = shiftPeriod('month', now, 1, store.settings.monthStart); p.draw(); }), button(whole ? 'By month' : 'All time', () => { whole = !whole; p.draw(); }, 'link')),
      h('div', { className: 'list' }, byDay(app, list.slice(0, shown))),
      !list.length && h('p', { className: 'hint center' }, 'No records here yet.'),
      list.length > shown && button('Show more', () => { shown += 60; p.draw(); }),
    ];
  });
  const redraw = () => p.refresh();
  store.addEventListener('change', redraw);
  p.onclose = () => store.removeEventListener('change', redraw);
}

export function editCoin(app, coin, parent) {
  const { store } = app, isNew = !coin.id;
  const used = !isNew && [...store.all('records'), ...store.all('repeats')].some((r) => r.from === coin.id || r.to === coin.id);
  const show = (v) => (v ? (v / 100).toFixed(v % 100 ? 2 : 0).replace('.', ',') : '');
  const c = { currency: store.settings.currency, icon: { income: 'work', account: 'wallet', expense: 'bag', goal: 'flag', debt: 'people' }[coin.kind], inTotal: true, name: '', color: '', ...coin };
  const s = { limit: show(c.limit), start: show(c.start) };
  const colors = ['', '#3c78c8', '#1f8a8a', '#2f8f5b', '#7f8a1f', '#b87a0c', '#cf5a3c', '#c2477f', '#7a5bc0', '#4d6b7a'];
  const p = panel(isNew ? `New ${ONE[c.kind]}` : `Edit ${coin.name}`, () => [
    field('Name', h('input', { value: c.name, maxLength: 40, id: 'coin-name', oninput: (e) => { c.name = e.target.value; } })),
    h('div', { className: 'icons', role: 'group', 'aria-label': 'Icon' }, ICONS.map((i) => h('button', { type: 'button', 'aria-pressed': String(i === c.icon), 'aria-label': `Icon: ${i}`, onclick: () => { c.icon = i; p.draw(); } }, icon(i)))),
    h('div', { className: 'colors', role: 'group', 'aria-label': 'Colour' }, colors.map((x) => h('button', { type: 'button', style: { '--c': x || PALETTE[c.kind] || '#6f7d76' }, 'aria-pressed': String(x === c.color), 'aria-label': x ? `Colour ${x}` : 'Usual colour', onclick: () => { c.color = x; p.draw(); } }))),
    (c.kind === 'expense' || c.kind === 'goal') && field(c.kind === 'goal' ? 'Target amount' : 'Monthly limit', h('input', { inputMode: 'decimal', value: s.limit, placeholder: 'None', id: 'coin-limit', oninput: (e) => { s.limit = e.target.value; } }), c.kind === 'expense' ? 'The ring turns yellow at 80% of the limit and red above it.' : undefined),
    ['account', 'goal', 'debt'].includes(c.kind) && field(c.kind === 'debt' ? 'Amount at the start' : c.kind === 'goal' ? 'Already saved' : 'Balance at the start', h('input', { inputMode: 'text', value: s.start, placeholder: '0', id: 'coin-start', oninput: (e) => { s.start = e.target.value; } }), c.kind === 'debt' ? 'Plain number if they owe you. With a minus if you owe them.' : c.kind === 'account' ? 'The balance before the first record in this app.' : undefined),
    c.kind !== 'expense' && c.kind !== 'income' && field('Currency', select([...new Set([...CURRENCIES, c.currency])].map((x) => [x, x]), c.currency, (v) => { c.currency = v; }, { disabled: used }), used ? 'Fixed, because this coin already has records.' : undefined),
    c.kind === 'account' && h('label', { className: 'check' }, h('input', { type: 'checkbox', checked: c.inTotal, onchange: (e) => { c.inTotal = e.target.checked; } }), 'Count it in the total balance'),
    h('div', { className: 'actions' }, !isNew && button(c.hidden ? 'Show again' : used ? 'Hide' : 'Delete', drop, 'danger'), button('Save', save, 'primary')),
    !isNew && used && !c.hidden && h('p', { className: 'hint' }, 'Hiding keeps all its records. You can show it again in Settings.'),
  ]);

  async function save() {
    const limit = s.limit.trim() ? typedCents(s.limit) : 0, start = s.start.trim() ? typedCents(s.start) : 0;
    if (!c.name.trim()) return toast('Give it a name first.');
    if (limit === null || limit < 0) return toast(c.kind === 'goal' ? 'The target is not a valid amount.' : 'The limit is not a valid amount.');
    if (start === null) return toast('The starting amount is not valid.');
    if (!isCurrency(c.currency)) return toast('Choose a currency.');
    const next = cleanCoin({ ...c, limit, start, id: c.id ?? uid(), order: isNew ? Math.max(-1, ...store.coins.map((x) => x.order)) + 1 : c.order });
    if (store.coins.some((x) => x.id !== next.id && x.kind === next.kind && x.name.toLowerCase() === next.name.toLowerCase() && x.currency === next.currency)) return toast(`You already have "${next.name}" there.`);
    const changes = [['coins', next]];
    // Names are written next to each record in the Google Sheet, so those rows change too.
    if (!isNew && next.name !== coin.name) for (const t of ['records', 'repeats']) for (const r of store.all(t)) if (r.from === c.id || r.to === c.id) changes.push([t, r]);
    if (await attempt(() => store.write(changes))) { p.close(); toast('Saved.'); }
  }

  async function drop() {
    if (used) {
      if (await attempt(() => store.put('coins', { ...coin, hidden: !coin.hidden }))) { p.close(); parent?.close(); toast(coin.hidden ? 'Shown again.' : 'Hidden. Its records are kept.'); }
    } else if (await ask(`Delete ${coin.name}?`, 'It has no records, so nothing else changes.', 'Delete', { danger: true })) {
      if (await attempt(() => store.write([['coins', coin.id, null]]))) { p.close(); parent?.close(); }
    }
  }
}
