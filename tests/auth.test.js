import test from 'node:test';
import assert from 'node:assert/strict';
import { shopEmail, shopPassword, createLoginHandler, memoryFailures, supabaseFailures } from '../server/auth.js';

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
  const login = createLoginHandler({ supabase, pepper: 'pep' });
  const r = await login({ code: 'ANNAI', pin: '1234' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { access_token: 'AT', refresh_token: 'RT', expires_in: 3600, shop_id: 'S1' });
  assert.equal(supabase.calls[0].password, shopPassword('ANNAI', '1234', 'pep'));
});

test('wrong PIN → 401', async () => {
  const login = createLoginHandler({ supabase: fakeSupabase(), pepper: 'pep' });
  const r = await login({ code: 'ANNAI', pin: '9999' });
  assert.equal(r.status, 401);
  assert.equal(r.json.error, 'wrong-pin');
});

test('6th attempt in 15 min → 429 without calling supabase', async () => {
  let t = 0;
  const supabase = fakeSupabase();
  const login = createLoginHandler({ supabase, pepper: 'pep', now: () => t });
  for (let i = 0; i < 5; i++) assert.equal((await login({ code: 'ANNAI', pin: '0000' })).status, 401);
  const r = await login({ code: 'annai', pin: '1234' });
  assert.equal(r.status, 429);
  assert.equal(r.json.error, 'locked');
  assert.equal(supabase.calls.length, 5);
  t = 15 * 60 * 1000 + 1;
  assert.equal((await login({ code: 'ANNAI', pin: '1234' })).status, 200, 'window expires');
});

test('limiter is per shop code', async () => {
  const login = createLoginHandler({ supabase: fakeSupabase(), pepper: 'pep' });
  for (let i = 0; i < 5; i++) await login({ code: 'OTHER', pin: '0000' });
  assert.equal((await login({ code: 'ANNAI', pin: '1234' })).status, 200);
});

test('bad shape → 400', async () => {
  const supabase = fakeSupabase();
  const login = createLoginHandler({ supabase, pepper: 'pep' });
  for (const body of [{ code: 'ANNAI', pin: '12a4' }, { code: 'A', pin: '1234' }, { code: 'ANNAI' }, {}, null]) {
    assert.equal((await login(body)).status, 400);
  }
  assert.equal(supabase.calls.length, 0);
});

test('missing supabase config → 503', async () => {
  const login = createLoginHandler({ supabase: null, pepper: '' });
  assert.equal((await login({ code: 'ANNAI', pin: '1234' })).status, 503);
});

test('successful sign-ins never count towards the lock', async () => {
  const login = createLoginHandler({ supabase: fakeSupabase(), pepper: 'pep' });
  for (let i = 0; i < 8; i++) assert.equal((await login({ code: 'ANNAI', pin: '1234' }, '1.1.1.1')).status, 200);
});

test('10 wrong PINs in a day lock the shop code until the day is over', async () => {
  let t = 0;
  const login = createLoginHandler({ supabase: fakeSupabase(), pepper: 'pep', now: () => t });
  for (let i = 0; i < 5; i++) await login({ code: 'ANNAI', pin: '0000' }, 'ip' + i);
  t = 16 * 60 * 1000;
  for (let i = 0; i < 5; i++) assert.equal((await login({ code: 'ANNAI', pin: '0000' }, 'ip' + i)).status, 401);
  t = 40 * 60 * 1000;
  assert.equal((await login({ code: 'ANNAI', pin: '1234' }, 'ip9')).status, 429, 'locked although the 15-min window passed');
  t = 16 * 60 * 1000 + 24 * 3600 * 1000 + 1;
  assert.equal((await login({ code: 'ANNAI', pin: '1234' }, 'ip9')).status, 200);
});

test('20 wrong PINs in an hour from one IP lock that IP for every shop code', async () => {
  const supabase = fakeSupabase();
  const login = createLoginHandler({ supabase, pepper: 'pep' });
  for (let i = 0; i < 20; i++) await login({ code: 'shop' + i, pin: '0000' }, '6.6.6.6');
  assert.equal((await login({ code: 'ANNAI', pin: '1234' }, '6.6.6.6')).status, 429);
  assert.equal(supabase.calls.length, 20, 'the locked attempt never reached Supabase');
  assert.equal((await login({ code: 'ANNAI', pin: '1234' }, '7.7.7.7')).status, 200);
});

test('failures are kept in Supabase, so a server restart does not reset the lock', async () => {
  const rows = [];
  const supabase = {
    ...fakeSupabase(),
    async rest(path, { method = 'GET', body } = {}) {
      if (method === 'POST') { rows.push(body); return null; }
      const q = new URLSearchParams(path.split('?')[1]);
      const since = Number(q.get('at').replace('gte.', ''));
      return rows.filter((r) => r.kind === q.get('kind').replace('eq.', '') && r.key === q.get('key').replace('eq.', '') && r.at >= since).map((r) => ({ at: r.at }));
    },
  };
  const first = createLoginHandler({ supabase, pepper: 'pep', failures: supabaseFailures(supabase) });
  for (let i = 0; i < 5; i++) await first({ code: 'ANNAI', pin: '0000' }, '1.1.1.1');
  const afterRestart = createLoginHandler({ supabase, pepper: 'pep', failures: supabaseFailures(supabase) });
  assert.equal((await afterRestart({ code: 'ANNAI', pin: '1234' }, '2.2.2.2')).status, 429);
  assert.deepEqual(Object.keys(rows[0]).sort(), ['at', 'key', 'kind']);
});

test('if the failure log cannot be read, sign-in fails closed', async () => {
  const supabase = fakeSupabase();
  const failures = { recent: async () => { throw new Error('down'); }, add: async () => {} };
  const r = await createLoginHandler({ supabase, pepper: 'pep', failures })({ code: 'ANNAI', pin: '1234' }, '1.1.1.1');
  assert.equal(r.status, 503);
  assert.equal(supabase.calls.length, 0);
});

test('memoryFailures forgets failures older than a day', async () => {
  let t = 0;
  const m = memoryFailures({ now: () => t });
  await m.add('code', 'annai', 0);
  t = 24 * 3600 * 1000 + 1;
  await m.add('code', 'other', t);
  assert.deepEqual(await m.recent('code', 'annai', 0), []);
});
