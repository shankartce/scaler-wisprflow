import test from 'node:test';
import assert from 'node:assert/strict';
import { shopEmail, shopPassword, createLimiter, createLoginHandler } from '../server/auth.js';

function fakeSupabase({ correct = { email: shopEmail('ANNAI'), password: shopPassword('ANNAI', '1234', 'pep') } } = {}) {
  const calls = [];
  return {
    calls,
    async passwordGrant(email, password) {
      calls.push({ email, password });
      if (email === correct.email && password === correct.password) {
        return { access_token: 'AT', refresh_token: 'RT', expires_in: 3600, user: { app_metadata: { shop_id: 'S1', role: 'shop' } } };
      }
      const err = new Error('Invalid login credentials'); err.status = 400; throw err;
    },
  };
}

test('shopEmail lowercases the code', () => {
  assert.equal(shopEmail('ANNAI'), 'annai@shops.bolkhata.app');
});

test('shopPassword is a hex HMAC of code:pin, case-insensitive on code, never the raw pin', () => {
  const p = shopPassword('ANNAI', '1234', 'pep');
  assert.match(p, /^[0-9a-f]{64}$/);
  assert.equal(p, shopPassword('annai', '1234', 'pep'));
  assert.notEqual(p, shopPassword('ANNAI', '1234', 'other-pepper'));
  assert.notEqual(p, '1234');
});

test('correct PIN returns tokens and shop_id', async () => {
  const supabase = fakeSupabase();
  const login = createLoginHandler({ supabase, pepper: 'pep', limiter: createLimiter() });
  const r = await login({ code: 'ANNAI', pin: '1234' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { access_token: 'AT', refresh_token: 'RT', expires_in: 3600, shop_id: 'S1' });
  assert.equal(supabase.calls[0].password, shopPassword('ANNAI', '1234', 'pep'));
});

test('wrong PIN → 401', async () => {
  const login = createLoginHandler({ supabase: fakeSupabase(), pepper: 'pep', limiter: createLimiter() });
  const r = await login({ code: 'ANNAI', pin: '9999' });
  assert.equal(r.status, 401);
  assert.equal(r.json.error, 'wrong-pin');
});

test('6th attempt in 15 min → 429 without calling supabase', async () => {
  let t = 0;
  const supabase = fakeSupabase();
  const login = createLoginHandler({ supabase, pepper: 'pep', limiter: createLimiter({ now: () => t }) });
  for (let i = 0; i < 5; i++) assert.equal((await login({ code: 'ANNAI', pin: '0000' })).status, 401);
  const r = await login({ code: 'annai', pin: '1234' });
  assert.equal(r.status, 429);
  assert.equal(r.json.error, 'locked');
  assert.equal(supabase.calls.length, 5);
  t = 15 * 60 * 1000 + 1;
  assert.equal((await login({ code: 'ANNAI', pin: '1234' })).status, 200, 'window expires');
});

test('limiter is per shop code', async () => {
  const login = createLoginHandler({ supabase: fakeSupabase(), pepper: 'pep', limiter: createLimiter() });
  for (let i = 0; i < 5; i++) await login({ code: 'OTHER', pin: '0000' });
  assert.equal((await login({ code: 'ANNAI', pin: '1234' })).status, 200);
});

test('bad shape → 400', async () => {
  const supabase = fakeSupabase();
  const login = createLoginHandler({ supabase, pepper: 'pep', limiter: createLimiter() });
  for (const body of [{ code: 'ANNAI', pin: '12a4' }, { code: 'A', pin: '1234' }, { code: 'ANNAI' }, {}, null]) {
    assert.equal((await login(body)).status, 400);
  }
  assert.equal(supabase.calls.length, 0);
});

test('missing supabase config → 503', async () => {
  const login = createLoginHandler({ supabase: null, pepper: '', limiter: createLimiter() });
  assert.equal((await login({ code: 'ANNAI', pin: '1234' })).status, 503);
});
