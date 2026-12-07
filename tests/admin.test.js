import test from 'node:test';
import assert from 'node:assert/strict';
import { createAdminHandler } from '../server/admin.js';
import { shopPassword } from '../server/auth.js';

function fakeSupabase({ role = 'staff', insertError = null, createError = null } = {}) {
  const log = { rest: [], users: [] };
  return {
    log,
    async getUser(token) { return token === 'good' ? { id: 'u1', app_metadata: { role } } : null; },
    async rest(path, opts = {}) {
      log.rest.push({ path, ...opts });
      if (opts.method === 'POST') {
        if (insertError) throw insertError;
        return [{ id: 'shop-uuid', code: opts.body.code }];
      }
      return null;
    },
    async adminCreateUser(u) {
      if (createError) throw createError;
      log.users.push(u);
      return { id: 'auth-user' };
    },
  };
}
const body = { code: 'Anna1', pin: '4321', name: 'Annai Stores', ownerName: 'Murugan', lang: 'ta' };
const err = (status, code) => Object.assign(new Error('x'), { status, body: { code } });

test('unconfigured server → 503', async () => {
  assert.equal((await createAdminHandler({ supabase: null, pepper: 'p' })('good', body)).status, 503);
  assert.equal((await createAdminHandler({ supabase: fakeSupabase(), pepper: '' })('good', body)).status, 503);
});

test('missing token or non-staff user → 403', async () => {
  assert.equal((await createAdminHandler({ supabase: fakeSupabase(), pepper: 'p' })('bad', body)).status, 403);
  assert.equal((await createAdminHandler({ supabase: fakeSupabase({ role: 'shop' }), pepper: 'p' })('good', body)).status, 403);
  assert.equal((await createAdminHandler({ supabase: fakeSupabase(), pepper: 'p' })('', body)).status, 403);
});

test('bad PIN, code, lang or overlong name → 400', async () => {
  const h = createAdminHandler({ supabase: fakeSupabase(), pepper: 'p' });
  assert.equal((await h('good', { ...body, pin: '12a4' })).status, 400);
  assert.equal((await h('good', { ...body, code: 'a b' })).status, 400);
  assert.equal((await h('good', { ...body, lang: 'fr' })).status, 400);
  assert.equal((await h('good', { ...body, name: 'x'.repeat(81) })).status, 400);
  assert.equal((await h('good', null)).status, 400);
});

test('success → 201; shop code lowercased; auth user gets the peppered password, never the PIN', async () => {
  const sb = fakeSupabase();
  const r = await createAdminHandler({ supabase: sb, pepper: 'pep' })('good', body);
  assert.equal(r.status, 201);
  assert.deepEqual(r.json, { shop_id: 'shop-uuid', code: 'anna1' });
  assert.deepEqual(sb.log.rest[0].body, { code: 'anna1', name: 'Annai Stores', owner_name: 'Murugan', lang: 'ta' });
  assert.equal(sb.log.rest[0].token, undefined, 'service role, not the staff token');
  const u = sb.log.users[0];
  assert.equal(u.email, 'anna1@shops.bolkhata.app');
  assert.equal(u.password, shopPassword('anna1', '4321', 'pep'));
  assert.notEqual(u.password, '4321');
  assert.deepEqual(u.app_metadata, { shop_id: 'shop-uuid', role: 'shop' });
});

test('duplicate shop code → 409', async () => {
  const h = createAdminHandler({ supabase: fakeSupabase({ insertError: err(409, '23505') }), pepper: 'p' });
  assert.equal((await h('good', body)).status, 409);
});

test('auth user failure removes the shop row and → 502 (or 409 when the email exists)', async () => {
  const sb = fakeSupabase({ createError: err(500) });
  const r = await createAdminHandler({ supabase: sb, pepper: 'p' })('good', body);
  assert.equal(r.status, 502);
  const del = sb.log.rest.find((x) => x.method === 'DELETE');
  assert.equal(del.path, 'shops?id=eq.shop-uuid');
  const sb2 = fakeSupabase({ createError: err(422) });
  assert.equal((await createAdminHandler({ supabase: sb2, pepper: 'p' })('good', body)).status, 409);
});
