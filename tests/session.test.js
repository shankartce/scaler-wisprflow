import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSession, saveSession, login, refreshIfNeeded, logout, SESSION_KEY } from '../public/js/session.js';

const memStorage = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test('login maps a 200 to a session with expiresAt', async () => {
  const fetch = async (url, init) => {
    assert.equal(url, '/api/login');
    assert.deepEqual(JSON.parse(init.body), { code: 'anna1', pin: '1234' });
    return res(200, { access_token: 'A', refresh_token: 'R', expires_in: 3600, shop_id: 'S1' });
  };
  const s = await login('anna1', '1234', { fetch, now: () => 1000 });
  assert.deepEqual(s, { accessToken: 'A', refreshToken: 'R', expiresAt: 1000 + 3600 * 1000, shopId: 'S1' });
});

test('login maps 401 to wrong-pin and 429 to locked', async () => {
  await assert.rejects(login('anna1', '0000', { fetch: async () => res(401, { error: 'wrong-pin' }) }), { message: 'wrong-pin' });
  await assert.rejects(login('anna1', '0000', { fetch: async () => res(429, { error: 'locked' }) }), { message: 'locked' });
  await assert.rejects(login('anna1', '0000', { fetch: async () => res(503, { error: 'not configured' }) }), { message: 'unavailable' });
  await assert.rejects(login('anna1', '0000', { fetch: async () => { throw new Error('offline'); } }), { message: 'offline' });
});

test('refreshIfNeeded refreshes at 4 minutes left but not at 10', async () => {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    return res(200, { access_token: 'A2', refresh_token: 'R2', expires_in: 3600 });
  };
  const now = 1_000_000;
  const cfg = { supabaseUrl: 'https://x.supabase.co/', anonKey: 'anon', fetch, now: () => now };
  const fresh = { accessToken: 'A', refreshToken: 'R', expiresAt: now + 10 * 60_000, shopId: 'S1' };
  assert.equal(await refreshIfNeeded(fresh, cfg), fresh);
  assert.equal(calls.length, 0);
  const stale = { ...fresh, expiresAt: now + 4 * 60_000 };
  const next = await refreshIfNeeded(stale, cfg);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://x.supabase.co/auth/v1/token?grant_type=refresh_token');
  assert.equal(calls[0].init.headers.apikey, 'anon');
  assert.deepEqual(JSON.parse(calls[0].init.body), { refresh_token: 'R' });
  assert.deepEqual(next, { accessToken: 'A2', refreshToken: 'R2', expiresAt: now + 3600_000, shopId: 'S1' });
});

test('refreshIfNeeded keeps the old session when refresh fails (offline)', async () => {
  const s = { accessToken: 'A', refreshToken: 'R', expiresAt: 0, shopId: 'S1' };
  const out = await refreshIfNeeded(s, { supabaseUrl: 'https://x', anonKey: 'k', fetch: async () => { throw new Error('offline'); }, now: () => 1 });
  assert.equal(out, s);
});

test('session round-trips through storage and logout clears it', () => {
  const st = memStorage();
  assert.equal(loadSession(st), null);
  saveSession(st, { accessToken: 'A', refreshToken: 'R', expiresAt: 5, shopId: 'S1' });
  assert.equal(loadSession(st).shopId, 'S1');
  st.setItem(SESSION_KEY, '{broken');
  assert.equal(loadSession(st), null);
  saveSession(st, { accessToken: 'A', refreshToken: 'R', expiresAt: 5, shopId: 'S1' });
  logout(st);
  assert.equal(loadSession(st), null);
});
