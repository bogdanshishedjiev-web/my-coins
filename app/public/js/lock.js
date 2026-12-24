// The PIN keeps curious people out of the app on this phone. It does not encrypt what is stored.
import { h, button, panel, field, toast, ask } from './ui.js';
import { icon } from './icons.js';

const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
async function digest(pin, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 200000 }, key, 256));
}
export async function makePin(pin) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return { salt, hash: await digest(pin, salt) };
}

export function lock(app) {
  if (document.querySelector('.lock') || !app.store.meta.pin) return;
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  let pin = '', busy = false;
  const dots = h('div', { className: 'dots', 'aria-live': 'polite' });
  const say = h('p', { className: 'hint' });
  const draw = () => { dots.textContent = '●'.repeat(pin.length) || ' '; dots.setAttribute('aria-label', `${pin.length} digits typed`); };
  const d = h('dialog', { className: 'lock', 'aria-label': 'Locked' });

  async function check() {
    if (busy || pin.length < 4) return;
    busy = true;
    const { pin: saved, wrong = 0, wait = 0 } = app.store.meta;
    if (Date.now() < wait) say.textContent = `Wait ${Math.ceil((wait - Date.now()) / 1000)} seconds, then try again.`;
    else if ((await digest(pin, saved.salt)) === saved.hash) {
      await app.store.setMeta({ wrong: null, wait: null }).catch(() => {});
      d.close();
      d.remove();
      app.unlocked();
    } else {
      const n = wrong + 1;
      await app.store.setMeta({ wrong: n, wait: n >= 5 ? Date.now() + 30000 * (n - 4) : null }).catch(() => {});
      say.textContent = n >= 5 ? 'Wrong PIN. Wait a little before the next try.' : 'Wrong PIN. Try again.';
    }
    pin = '';
    busy = false;
    draw();
  }
  const press = (k) => {
    if (k === 'back') pin = pin.slice(0, -1);
    else if (k === 'ok') return check();
    else if (pin.length < 8) pin += k;
    draw();
  };
  d.append(h('div', { className: 'lock-in' }, h('h1', {}, 'My Coins'), h('p', {}, 'Type your PIN'), dots, say,
    h('div', { className: 'keys' }, ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', 'ok'].map((k) => h('button', { type: 'button', className: k === 'ok' ? 'primary' : '', onclick: () => press(k), 'aria-label': { back: 'Delete last digit', ok: 'Open' }[k] ?? k }, k === 'back' ? icon('back') : k === 'ok' ? 'OK' : k))),
    button('Forgot PIN', async () => {
      const left = app.store.waiting;
      const text = app.store.meta.sheetId && !left ? 'This removes the app\'s copy on this device. Your Google Sheet keeps everything, and you can connect it again.' : app.store.meta.sheetId ? `This removes the app's copy on this device. ${left} changes have not reached your Google Sheet yet and would be lost.` : 'Your records are only on this device. This deletes them for good, unless you have a backup file.';
      if (await ask('Start over on this device?', text, 'Delete and start over', { danger: true })) { await app.store.erase(); location.reload(); }
    }, 'link')));
  d.addEventListener('cancel', (e) => e.preventDefault());
  d.addEventListener('close', () => { if (d.isConnected) d.showModal(); }); // the back gesture can't skip the PIN
  d.addEventListener('keydown', (e) => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('back'); else if (e.key === 'Enter' && !e.target.matches('button')) press('ok'); });
  document.body.append(d);
  draw();
  d.showModal();
}

export function choosePin(app) {
  let a = '', b = '';
  const input = (set, id) => h('input', { type: 'password', inputMode: 'numeric', autocomplete: 'off', maxLength: 8, id, oninput: (e) => set(e.target.value) });
  const p = panel('Set a PIN', () => [
    field('PIN, 4 to 8 digits', input((v) => { a = v; }, 'pin-a')), field('The same PIN again', input((v) => { b = v; }, 'pin-b')),
    h('p', { className: 'hint' }, 'The app asks for it when you open it, and after a minute in the background. It is only for this device.'),
    h('div', { className: 'actions' }, button('Save', async () => {
      if (!/^\d{4,8}$/.test(a)) return toast('Use 4 to 8 digits.');
      if (a !== b) return toast('The two PINs are different.');
      await app.store.setMeta({ pin: await makePin(a) });
      p.close();
      toast('PIN set.');
      app.settingsChanged();
    }, 'primary')),
  ], { cls: 'small' });
}
