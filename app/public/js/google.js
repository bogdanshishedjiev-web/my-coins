// Sign-in and requests to Google. The app may only reach files it made itself (drive.file).
import { GOOGLE_CLIENT_ID, GOOGLE_RETURN } from '../config.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const KEY = 'my-coins-google', TRY = 'my-coins-google-try', WHO = 'my-coins-google-who';
const MINUTE = 60000;

export class NeedsSignIn extends Error {}
export class GoogleError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

export const canConnect = () => !!GOOGLE_CLIENT_ID;

function saved() {
  try {
    const t = JSON.parse(localStorage.getItem(KEY));
    return t && t.until > Date.now() ? t.token : null;
  } catch { return null; }
}
export const signedIn = () => !!saved();
const read = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const keep = (token, seconds) => localStorage.setItem(KEY, JSON.stringify({ token, until: Date.now() + (Number(seconds) - 60) * 1000 }));
export function forget() { try { localStorage.removeItem(KEY); } catch { /* nothing kept */ } }

let loading;
/** Google's sign-in script. Fetched ahead of the tap, because the window must open right after it. */
export function prepare() {
  return (loading ??= new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = ok;
    s.onerror = () => { loading = null; s.remove(); fail(new Error('Google could not be reached. Check your internet.')); };
    document.head.append(s);
  }));
}

export async function signIn() {
  await prepare();
  return new Promise((ok, fail) => {
    google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPE,
      callback: (r) => {
        if (!r.access_token) return fail(new Error('Google did not allow the sign-in.'));
        if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return fail(new Error('The app needs the tick for Google Drive files to save your Sheet.'));
        try { keep(r.access_token, r.expires_in); localStorage.removeItem(TRY); } catch { return fail(new Error('This browser blocks storage, so the sign-in cannot be kept.')); }
        ok();
      },
      error_callback: (e) => fail(new Error(e?.type === 'popup_failed_to_open' ? 'The browser blocked the Google window. Allow pop-ups for this page and try again.' : 'The Google window was closed before it finished.')),
    }).requestAccessToken({ prompt: '' });
  });
}

// ---------- renewing without a tap ----------
// Google's permission lasts an hour. The app then goes to Google and straight back, without a window or a question.
// It only does so when the internet answers, and not again soon after a try that did not work.

/** True when it is time to renew, and the last try does not speak against it. */
export function canRenew() {
  if (!GOOGLE_CLIENT_ID || !GOOGLE_RETURN || location.origin + location.pathname !== GOOGLE_RETURN || !navigator.onLine) return false;
  const last = read(TRY);
  return !(read(KEY)?.until > Date.now() + 10 * MINUTE) && !(last && Date.now() < last.next);
}

/** Leaves for Google when `ready` still agrees after the internet has answered. The page opens again by itself. */
export async function renew(ready) {
  try { await fetch('https://accounts.google.com/gsi/client', { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(4000) }); } catch { return false; }
  if (!(await ready()) || !canRenew()) return false;
  const state = crypto.randomUUID(), who = read(WHO);
  try { localStorage.setItem(TRY, JSON.stringify({ state, next: Date.now() + 10 * MINUTE })); } catch { return false; }
  location.replace(`https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: GOOGLE_CLIENT_ID, redirect_uri: GOOGLE_RETURN, response_type: 'token', scope: SCOPE, prompt: 'none', state, ...(who && { login_hint: who }) })}`);
  return true;
}

/** Google's answer stands behind the # of the address. It is taken from there at once. */
export function comeBack() {
  const p = new URLSearchParams(location.hash.slice(1)), last = read(TRY);
  if (!p.has('state') || !(p.has('access_token') || p.has('error'))) return;
  history.replaceState(null, '', location.pathname + location.search);
  if (!last?.state || p.get('state') !== last.state) return; // not an answer to our own question
  try {
    if (p.has('access_token') && (p.get('scope') ?? '').split(' ').includes(SCOPE)) { keep(p.get('access_token'), p.get('expires_in')); localStorage.removeItem(TRY); }
    else localStorage.setItem(TRY, JSON.stringify({ next: Date.now() + 12 * 60 * MINUTE })); // Google wants to ask something: a tap does that
  } catch { /* storage is blocked: a tap is needed */ }
}

/** Remembers on this device which Google account it is, so that Google need not ask when there are several. */
export async function noteAccount() {
  if (!GOOGLE_RETURN || read(WHO)) return;
  const { user } = await request('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)');
  if (user?.emailAddress) localStorage.setItem(WHO, JSON.stringify(user.emailAddress));
}

export async function request(url, body, method = body ? 'POST' : 'GET') {
  const token = saved();
  if (!token) throw new NeedsSignIn('Tap to reconnect to Google.');
  const r = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  });
  if (r.status === 401) { forget(); throw new NeedsSignIn('Tap to reconnect to Google.'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new GoogleError(data.error?.message ?? `Google answered with error ${r.status}.`, r.status);
  return data;
}
