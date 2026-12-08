// Shop sign-in session (pilot mode). The server turns shop code + PIN into a Supabase session
// (/api/login); the browser keeps it in localStorage and refreshes it before it expires.
// No session = demo mode.

export const SESSION_KEY = 'bolkhata.session';
const REFRESH_MARGIN_MS = 5 * 60_000;

export function loadSession(storage) {
  try {
    const s = JSON.parse(storage.getItem(SESSION_KEY) || 'null');
    return s && s.accessToken && s.shopId ? s : null;
  } catch { return null; }
}

export function saveSession(storage, session) {
  storage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function logout(storage) {
  storage.removeItem(SESSION_KEY);
}

const ERRORS = { 400: 'bad-request', 401: 'wrong-pin', 403: 'not-a-shop', 429: 'locked' };

/** Sign in with shop code + PIN. Throws Error('wrong-pin' | 'locked' | 'not-a-shop' | 'bad-request' | 'unavailable' | 'offline'). */
export async function login(code, pin, { fetch = globalThis.fetch.bind(globalThis), now = Date.now } = {}) {
  let res;
  try {
    res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, pin }),
    });
  } catch { throw new Error('offline'); }
  if (!res.ok) throw new Error(ERRORS[res.status] || 'unavailable');
  const j = await res.json();
  return { accessToken: j.access_token, refreshToken: j.refresh_token, expiresAt: now() + j.expires_in * 1000, shopId: j.shop_id };
}

/** Returns a refreshed session when less than 5 minutes are left; otherwise (or when offline) the same session. */
export async function refreshIfNeeded(session, { supabaseUrl, anonKey, fetch = globalThis.fetch.bind(globalThis), now = Date.now }) {
  if (!session || session.expiresAt - now() > REFRESH_MARGIN_MS) return session;
  try {
    const res = await fetch(String(supabaseUrl).replace(/\/+$/, '') + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { apikey: anonKey, 'content-type': 'application/json' },
      body: JSON.stringify({ refresh_token: session.refreshToken }),
    });
    if (!res.ok) return session;
    const j = await res.json();
    return { accessToken: j.access_token, refreshToken: j.refresh_token, expiresAt: now() + j.expires_in * 1000, shopId: session.shopId };
  } catch { return session; }
}
