import test from 'node:test';
import assert from 'node:assert/strict';
import { createInterestHandler } from '../server/interest.js';
import { createLimiter } from '../server/limiter.js';
import { validateSignup, sendSignup, messageKey } from '../public/js/landing/signup.js';
import { interestTable } from '../public/js/admin-data.js';

const fakeSupabase = ({ fail = false } = {}) => {
  const calls = [];
  return { calls, rest: async (path, opts) => { calls.push([path, opts]); if (fail) throw Object.assign(new Error('down'), { status: 500 }); return null; } };
};
const good = { shopName: '  Murugan Stores ', area: ' Madurai ', phone: '+91 98765-43210', lang: 'ta', role: 'owner', note: ' call after 2 ' };

test('a valid sign-up is stored trimmed, with the phone as 10 digits', async () => {
  const supabase = fakeSupabase();
  const submit = createInterestHandler({ supabase, limiter: createLimiter({ max: 5 }) });
  assert.deepEqual(await submit(good, '1.2.3.4'), { status: 201, json: { ok: true } });
  assert.deepEqual(supabase.calls, [['interest', { method: 'POST', prefer: 'return=minimal',
    body: { shop_name: 'Murugan Stores', area: 'Madurai', phone: '9876543210', lang: 'ta', role: 'owner', note: 'call after 2' } }]]);
  await submit({ shopName: 'Anbu', phone: '09876543210', lang: 'en', role: 'staff', area: '', note: '   ' }, '1.2.3.4');
  assert.deepEqual(supabase.calls[1][1].body, { shop_name: 'Anbu', area: null, phone: '9876543210', lang: 'en', role: 'staff', note: null });
});

test('bad fields get 400 naming the field, and nothing is stored', async () => {
  const supabase = fakeSupabase();
  const submit = createInterestHandler({ supabase, limiter: createLimiter({ max: 50 }) });
  const cases = [
    [{ shopName: 'A' }, 'shopName'], [{ shopName: 'x'.repeat(81) }, 'shopName'], [{ shopName: { a: 1 } }, 'shopName'],
    [{ area: 'x'.repeat(81) }, 'area'], [{ phone: '12345' }, 'phone'], [{ phone: '5876543210' }, 'phone'],
    [{ phone: '98765432101234' }, 'phone'], [{ lang: 'fr' }, 'lang'], [{ role: 'boss' }, 'role'], [{ note: 'x'.repeat(301) }, 'note'],
  ];
  for (const [change, field] of cases) {
    assert.deepEqual(await submit({ ...good, ...change }, 'ip'), { status: 400, json: { error: 'invalid', field } }, field);
  }
  assert.equal((await submit(null, 'ip')).status, 400);
  assert.equal(supabase.calls.length, 0);
});

test('a filled honeypot gets 204 and is not stored; Supabase unset gets 503; a Supabase failure gets 502', async () => {
  const supabase = fakeSupabase();
  const submit = createInterestHandler({ supabase, limiter: createLimiter() });
  assert.deepEqual(await submit({ ...good, website: 'http://spam.example' }, 'ip'), { status: 204, json: null });
  assert.equal(supabase.calls.length, 0);
  assert.equal((await createInterestHandler({ supabase: null, limiter: createLimiter() })(good, 'ip')).status, 503);
  assert.equal((await createInterestHandler({ supabase: fakeSupabase({ fail: true }), limiter: createLimiter() })(good, 'ip')).status, 502);
});

test('more than 5 sign-ups from one address in 15 minutes get 429; another address still gets through', async () => {
  const supabase = fakeSupabase();
  const submit = createInterestHandler({ supabase, limiter: createLimiter({ max: 5 }) });
  for (let i = 0; i < 5; i++) assert.equal((await submit(good, 'a')).status, 201);
  assert.equal((await submit(good, 'a')).status, 429);
  assert.equal((await submit(good, 'b')).status, 201);
  assert.equal(supabase.calls.length, 6);
});

test('the browser checks the same rules before sending, and maps each answer to a message', async () => {
  assert.equal(validateSignup({ ...good, phone: '123' }).field, 'phone');
  assert.equal(validateSignup(good).ok, true);
  const sent = [];
  const fetchOk = async (url, init) => { sent.push([url, JSON.parse(init.body)]); return { status: 201 }; };
  assert.deepEqual(await sendSignup({ ...good, phone: '1' }, fetchOk), { status: 400, field: 'phone' });
  assert.equal(sent.length, 0);
  assert.deepEqual(await sendSignup(good, fetchOk), { status: 201, field: null });
  assert.equal(sent[0][0], '/api/interest');
  assert.equal(sent[0][1].shopName, good.shopName);
  const fetch400 = async () => ({ status: 400, json: async () => ({ field: 'area' }) });
  assert.deepEqual(await sendSignup(good, fetch400), { status: 400, field: 'area' });
  assert.deepEqual(await sendSignup(good, async () => { throw new Error('offline'); }), { status: 0, field: null });
  assert.equal(messageKey({ status: 201 }), 'msgDone');
  assert.equal(messageKey({ status: 204 }), 'msgDone');
  assert.equal(messageKey({ status: 400, field: 'phone' }), 'msgPhone');
  assert.equal(messageKey({ status: 400, field: 'lang' }), 'msgCheck');
  assert.equal(messageKey({ status: 429 }), 'msgTooMany');
  assert.equal(messageKey({ status: 503 }), 'msgSoon');
  assert.equal(messageKey({ status: 0 }), 'msgFailed');
});

test('the admin sign-ups table escapes every field and lists newest first as given', () => {
  const EVIL = '"><script>alert(1)</script>';
  const html = interestTable([
    { created_at: '2026-12-09T10:00:00Z', shop_name: EVIL, area: EVIL, phone: '9876543210', lang: 'ta', role: 'owner', note: EVIL },
    { created_at: '2026-12-08T09:00:00Z', shop_name: 'Anbu Stores', area: null, phone: '9876500000', lang: 'en', role: 'staff', note: null },
  ]);
  assert.doesNotMatch(html, /<script>/);
  assert.equal((html.match(/&lt;script&gt;/g) || []).length, 3);
  assert.match(html, /<a href="tel:9876543210">9876543210<\/a>/);
  assert.ok(html.indexOf('2026-12-09') < html.indexOf('2026-12-08'));
  assert.match(interestTable([]), /No sign-ups yet/);
  assert.match(interestTable(null), /migration 002/);
});
