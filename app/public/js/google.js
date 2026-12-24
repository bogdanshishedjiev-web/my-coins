// Sign-in and requests to Google. The app may only reach files it made itself (drive.file).
import { GOOGLE_CLIENT_ID } from '../config.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const KEY = 'my-coins-google';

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
        try { localStorage.setItem(KEY, JSON.stringify({ token: r.access_token, until: Date.now() + (Number(r.expires_in) - 60) * 1000 })); } catch { return fail(new Error('This browser blocks storage, so the sign-in cannot be kept.')); }
        ok();
      },
      error_callback: (e) => fail(new Error(e?.type === 'popup_failed_to_open' ? 'The browser blocked the Google window. Allow pop-ups for this page and try again.' : 'The Google window was closed before it finished.')),
    }).requestAccessToken({ prompt: '' });
  });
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
