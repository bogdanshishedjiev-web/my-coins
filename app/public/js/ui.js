// Small building blocks for the screens.
import { icon } from './icons.js';
import { PALETTE, limitState } from './core.js';

/** Makes an element. Text is always added as text, so names and notes can never turn into page code. */
export function h(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style') for (const [p, x] of Object.entries(v)) e.style.setProperty(p, x);
    else if (k in e && !['list', 'form'].includes(k) && !k.startsWith('aria')) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...children.flat(9).filter((c) => c !== null && c !== undefined && c !== false));
  return e;
}

export const button = (label, onclick, cls = '', props = {}) => h('button', { type: 'button', className: cls, onclick, ...props }, label);
export const iconButton = (name, label, onclick, cls = 'ib') => h('button', { type: 'button', className: cls, onclick, 'aria-label': label, title: label }, icon(name));

export const chips = (options, value, onpick) => h('div', { className: 'chips' }, options.map(([v, label]) => h('button', { type: 'button', className: 'chip', 'aria-pressed': String(v === value), onclick: () => onpick(v) }, label)));

export const field = (label, control, hint) => h('label', { className: 'field' }, h('span', {}, label), control, hint && h('small', {}, hint));

export const select = (options, value, onchange, props = {}) => {
  const s = h('select', { ...props, onchange: () => onchange?.(s.value) }, options.map(([v, t]) => h('option', { value: v }, t)));
  s.value = value;
  return s;
};

const FOCUS = 'button, input, select, textarea, a, summary';
/** Redraws a part of the screen and puts the keyboard focus back where it was. */
export function redraw(root, ...content) {
  const at = root.contains(document.activeElement) ? [...root.querySelectorAll(FOCUS)].indexOf(document.activeElement) : -1;
  const tag = document.activeElement?.tagName;
  root.replaceChildren(...content);
  const next = at < 0 ? null : root.querySelectorAll(FOCUS)[at];
  if (next?.tagName === tag) next.focus({ preventScroll: true });
  else if (at >= 0) root.closest('dialog')?.focus({ preventScroll: true });
}

/** A panel over the screen. The phone's back gesture closes it. */
export function panel(title, build, { cls = '' } = {}) {
  const d = h('dialog', { className: `panel ${cls}`, tabIndex: -1 });
  const body = h('div', { className: 'panel-body' });
  const heading = h('h2', {}, title);
  d.append(h('header', {}, heading, iconButton('close', 'Close', () => d.close())), body);
  d.setAttribute('aria-label', title);
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  d.addEventListener('close', () => { d.remove(); api.onclose?.(); });
  const api = {
    el: d, body,
    close: () => d.close(),
    draw: () => { const y = body.scrollTop; redraw(body, ...[build(api)].flat(9).filter(Boolean)); body.scrollTop = y; },
    /** For news from outside: waits when someone is typing in this panel. */
    refresh: () => { if (!(body.contains(document.activeElement) && document.activeElement.matches('input:not([type=checkbox], [type=file]), select'))) api.draw(); },
    title: (t) => { heading.textContent = t; },
  };
  document.body.append(d);
  api.draw();
  d.showModal();
  d.focus();
  return api;
}

let toastTimer;
export function toast(message, action) {
  document.querySelector('.toast')?.remove();
  const t = h('div', { className: 'toast', role: 'status' }, h('span', {}, message), action && button(action[0], () => { t.remove(); action[1](); }));
  // An open panel covers the page, so the message goes inside it.
  ([...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body).append(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), action ? 7000 : 3500);
}

/** Runs something that can fail and says so in plain words. */
export async function attempt(job) {
  try { return (await job()) ?? true; } catch (e) { console.error(e); toast(e.message); return false; }
}

export function ask(title, text, yes, { danger = false } = {}) {
  return new Promise((done) => {
    let answer = false;
    const p = panel(title, () => [h('p', {}, text), h('div', { className: 'actions' }, button('Cancel', () => p.close()), button(yes, () => { answer = true; p.close(); }, danger ? 'danger' : 'primary'))], { cls: 'small' });
    p.onclose = () => done(answer);
  });
}

export function download(name, content, type) {
  if (document.documentElement.dataset.mode === 'demo') return toast('Downloads are off in this trial.'); // see scripts/trial.js
  const url = URL.createObjectURL(new Blob([content], { type }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

const STATE = { none: 'var(--quiet)', ok: 'var(--ok)', near: 'var(--near)', over: 'var(--over)' };

/** The round part of a coin. Expenses and goals carry a ring that fills up. */
export function disc(coin, { value = 0, size = 48 } = {}) {
  const ringed = coin.kind === 'expense' || coin.kind === 'goal';
  if (!ringed) return h('span', { className: 'disc full', style: { '--c': coin.color || PALETTE[coin.kind], '--s': `${size}px` } }, icon(coin.icon, size / 2));
  const state = coin.kind === 'goal' ? 'ok' : limitState(value, coin.limit);
  const part = coin.limit ? Math.max(0, Math.min(1, value / coin.limit)) : 0;
  const c = coin.kind === 'goal' ? coin.color || PALETTE.goal : state === 'none' && coin.color ? coin.color : STATE[state];
  return h('span', { className: 'disc ring', style: { '--c': c, '--p': `${part * 100}%`, '--s': `${size}px` } }, h('i', {}, icon(coin.icon, size / 2)));
}

export const empty = (text, ...more) => h('div', { className: 'empty' }, h('p', {}, text), more);
