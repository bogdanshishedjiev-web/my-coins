import { Store } from './store.js';
import { STARTERS } from './core.js';
import { h, button, toast, redraw } from './ui.js';
import { icon } from './icons.js';
import { coinsPage, room } from './coins.js';
import { recordsPage } from './records.js';
import { reportsPage } from './reports.js';
import { queriesPage } from './queries.js';
import { openSettings } from './settings.js';
import { Runner } from './query.js';
import { AutoSync } from './autosync.js';
import { comeBack } from './google.js';
import { takePayments } from './payments.js';
import { reopenEntry } from './entry.js';
import { lock } from './lock.js';
import { demoData } from './demo.js';

const PAGES = { coins: ['Coins', 'coins', coinsPage], records: ['Records', 'list', recordsPage], reports: ['Reports', 'bars', reportsPage], queries: ['Queries', 'ask', queriesPage] };

const app = {
  demo: new URLSearchParams(location.search).has('demo') || document.documentElement.dataset.mode === 'demo',
  page: 'coins', view: {}, dragging: false, late: false,
  settingsChanged() {},
  openSettings: () => openSettings(app),
  go(page) { app.page = page; app.draw(); scrollTo(0, 0); },
  unlocked() { app.draw(); reopenEntry(app); takePayments(app); },
  syncChip() {
    if (app.demo) return h('span', { className: 'chip-note' }, 'Made-up data');
    const s = app.sync.state();
    if (s.kind === 'off') return null;
    return h('button', { type: 'button', className: `cloud ${s.kind}`, onclick: () => (s.kind === 'ok' ? openSettings(app) : app.sync.tap()), 'aria-label': s.text, title: s.text }, icon('cloud', 22), { tap: 'Reconnect', wait: String(app.store.waiting || ''), bad: 'Problem', busy: '', ok: '' }[s.kind]);
  },
  draw() {
    if (app.dragging) { app.late = true; return; } // a coin in the air must not lose its place
    app.late = false;
    const main = document.getElementById('page'), y = scrollY;
    redraw(main, PAGES[app.page][2](app));
    scrollTo(0, y);
    for (const b of document.querySelectorAll('#tabs button')) b.setAttribute('aria-current', b.dataset.page === app.page ? 'page' : 'false');
  },
};

/**
 * A new version arrives in the background while the old one runs. The page then opens again by itself, but only right
 * after opening or while out of sight, and never while something is open, being typed or being saved. Settings shows it too.
 */
function keepUpToDate(app) {
  const sw = navigator.serviceWorker, had = !!sw.controller;
  sw.register('sw.js').then((reg) => {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
  sw.addEventListener('controllerchange', () => {
    if (!had || app.newVersion) return; // the very first visit has nothing to replace
    app.newVersion = true;
    app.settingsChanged();
    if (app.page === 'coins') app.draw();
    const look = async () => {
      const calm = !app.dragging && !app.sync.working && !document.querySelector('dialog[open], .lock') && !document.activeElement?.matches('input, textarea, select');
      if (!calm || app.sync.renewing || (performance.now() > 20000 && document.visibilityState === 'visible')) return;
      clearInterval(timer);
      await app.store.saving.catch(() => {});
      location.reload();
    };
    const timer = setInterval(look, 1000);
    look();
  });
}

/**
 * May the page leave for a moment to renew Google's permission? Right after opening or coming back, while nothing
 * was touched yet, or when nobody has touched it for a while. Only from the first page, so no place is lost.
 */
function watchCalm(app) {
  let touched = -1, shown = 0;
  for (const type of ['pointerdown', 'keydown', 'wheel']) addEventListener(type, () => { touched = performance.now(); }, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') shown = performance.now(); });
  return () => {
    if (document.visibilityState !== 'visible' || app.dragging || app.newVersion || app.page !== 'coins' || location.hash) return false;
    if (document.querySelector('dialog[open]:not(.lock)') || document.activeElement?.matches('input, textarea, select')) return false;
    return touched < shown || performance.now() - touched > 20000;
  };
}

async function start() {
  comeBack();
  app.store = await new Store(app.demo ? 'my-coins-demo' : 'my-coins').open();
  const { store } = app;
  if (!store.coins.length && !store.meta.started) {
    if (app.demo) await store.write(demoData(), { dirty: false });
    // Starting coins count as unsaved only if this device turns out to be the first one.
    else await store.write(STARTERS.map((c) => ['coins', c]), { dirty: false });
    await store.setMeta({ started: true });
  }
  app.runner = new Runner(store);
  app.sync = new AutoSync(store, app.demo, watchCalm(app));
  document.getElementById('tabs').append(...Object.entries(PAGES).map(([k, [label, pic]]) => h('button', { type: 'button', 'data-page': k, onclick: () => app.go(k) }, icon(pic), label)));

  let queued = false;
  const later = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; if (!(app.page === 'queries' && document.activeElement?.matches('#page textarea, #page input'))) app.draw(); }); };
  store.addEventListener('change', later);
  app.sync.addEventListener('state', () => { if (app.page === 'coins') later(); });
  let fit = JSON.stringify(room());
  addEventListener('resize', () => { const now = JSON.stringify(room()); if (now !== fit) { fit = now; if (app.page === 'coins') later(); } });
  app.draw();

  if (!app.demo) {
    lock(app);
    const arrived = () => { if (!document.querySelector('.lock')) takePayments(app); };
    if (!document.querySelector('.lock')) reopenEntry(app);
    arrived();
    addEventListener('hashchange', arrived);
    let left = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') left = Date.now();
      else if (left && Date.now() - left > 60000) lock(app);
    });
    navigator.storage?.persist?.().catch(() => {});
    if (!store.db) toast('This browser does not let the app store anything. Records will be lost when you close it.');
    if ('serviceWorker' in navigator) keepUpToDate(app);
  }
  // A page left open overnight still shows the right "today".
  let day = new Date().toDateString();
  setInterval(() => { const d = new Date().toDateString(); if (d !== day) { day = d; later(); } }, 60000);
}

start().catch((e) => {
  console.error(e);
  document.getElementById('page').replaceChildren(h('div', { className: 'empty' }, h('p', {}, 'The app could not start. Your records are not changed.'), h('p', { className: 'hint' }, e.message), button('Try again', () => location.reload(), 'primary')));
});
