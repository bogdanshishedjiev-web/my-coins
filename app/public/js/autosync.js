// Decides when to talk to the Google Sheet, and what to tell the person about it.
import { SheetSync } from './sheet.js';
import { signIn, signedIn, canConnect, prepare, canRenew, renew, noteAccount, NeedsSignIn } from './google.js';
import { toast, ask } from './ui.js';

export class AutoSync extends EventTarget {
  constructor(store, demo, calm = () => false) {
    super();
    this.store = store;
    this.calm = calm;
    this.on = !demo && canConnect();
    this.sheet = new SheetSync(store);
    this.error = '';
    this.working = false;
    if (!this.on) return;
    let known = store.waiting;
    store.addEventListener('change', () => { const n = store.waiting; if (n > known || (n && !this.working)) this.soon(); known = n; });
    addEventListener('online', () => this.soon(0));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') this.soon(0); else if (store.waiting) this.go(); });
    if (store.meta.sheetId) { if (!signedIn()) prepare().catch(() => {}); this.soon(0); }
    this.renew();
    setInterval(() => this.renew(), 5000);
  }
  /** Renews Google's permission without a tap, only while nobody is busy in the app. */
  async renew() {
    if (this.renewing || this.working || !this.store.meta.sheetId || !canRenew() || !this.calm()) return;
    this.renewing = true;
    this.tell();
    const ready = async () => { await this.store.saving.catch(() => {}); return !this.working && this.calm(); };
    const left = await renew(ready).catch(() => false);
    if (left) await new Promise((ok) => setTimeout(ok, 15000)); // the page is on its way to Google
    this.renewing = false;
    this.tell();
  }

  get problems() { return this.sheet.problems; }

  state() {
    const n = this.store.waiting, wait = n ? ` ${n} ${n === 1 ? 'change is' : 'changes are'} waiting.` : '';
    if (!this.on || !this.store.meta.sheetId) return { kind: 'off', text: '' };
    if (this.working) return { kind: 'busy', text: 'Saving to your Sheet…' };
    if (!navigator.onLine) return { kind: 'wait', text: `No internet. Everything is kept on this device.${wait}` };
    if (this.renewing && !signedIn()) return { kind: 'busy', text: 'Connecting to Google…' };
    if (!signedIn()) return { kind: 'tap', text: `Tap to reconnect to Google.${wait}` };
    if (this.error) return { kind: 'bad', text: `${this.error}${wait}` };
    return n ? { kind: 'wait', text: wait.trim() } : { kind: 'ok', text: 'Everything is in your Sheet.' };
  }
  tell() { this.dispatchEvent(new Event('state')); }

  soon(ms = 2500) {
    if (!this.on || !this.store.meta.sheetId) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.go(), ms);
  }

  async go(options) {
    clearTimeout(this.timer);
    if (!this.on || !this.store.meta.sheetId || !signedIn() || !navigator.onLine) return this.tell();
    if (this.working) { this.again = true; return; }
    this.working = true;
    this.tell();
    let retry = 0;
    try {
      await this.sheet.sync(options);
      this.error = '';
      this.tries = 0;
      noteAccount().catch(() => {});
    } catch (e) {
      if (e.lost) this.lost = e.lost;
      if (!(e instanceof NeedsSignIn)) {
        this.error = e.status === undefined ? 'Google could not be reached.' : e.message;
        // Busy or broken lines get another try, later each time. Other errors wait for the person.
        if (e.status === undefined || e.status === 429 || e.status >= 500) { this.tries = (this.tries ?? 0) + 1; retry = Math.min(300, 10 * 2 ** this.tries) * 1000; }
      } else prepare().catch(() => {});
    }
    this.working = false;
    this.tell();
    if (this.again) { this.again = false; this.soon(); } else if (retry) this.soon(retry);
  }

  /** A tap on the cloud or on Connect: signs in when needed, then syncs. */
  async tap() {
    if (!this.on) return;
    try {
      if (!signedIn()) await signIn();
      if (!this.store.meta.sheetId) {
        this.working = true;
        this.tell();
        try { await this.sheet.connect(); toast('Connected. Your records are now in your Google Sheet.'); } finally { this.working = false; }
        this.error = '';
        return this.tell();
      }
      if (this.lost) {
        const n = this.lost;
        this.lost = 0;
        const back = await ask(`${n} records are missing from the Sheet`, 'This device still has them. Put them back in the Sheet? If you deleted them there on purpose, choose Cancel.', 'Put them back');
        if (back) return this.go({ putBack: true });
        if (await ask(`Delete these ${n} records here too?`, 'They will be gone from the app as well.', 'Delete them', { danger: true })) return this.go({ acceptLoss: true });
        this.lost = n;
        return;
      }
      await this.go();
      if (this.error) toast(this.error);
    } catch (e) { toast(e.message); this.tell(); }
  }
}
