// End-of-day slips: one itemised WhatsApp per customer served on credit (or who paid) today, sent on the owner's tap.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../public/js/data.js';
import { createEngine } from '../public/js/engine.js';
import { parseRules } from '../public/js/parser.js';
import { seedData } from '../public/js/data.js';
import { slipCustomers, SLIP_HOUR } from '../public/js/core/slips.js';
import { buildSlip } from '../public/js/whatsapp.js';
import { remindersView } from '../public/js/ui/screens/customers.js';
import { dayCard } from '../public/js/ui/views/chat.js';

const NOW = new Date(2026, 11, 13, 19, 0).getTime(); // 7 PM local
const H = 3600000;

function setup() {
  const store = createStore({ backend: { load: () => null, save: () => {} } });
  const add = (e) => store.addEntry({ type: 'credit', items: [], ...e });
  return { store, add };
}

test('slipCustomers: who bought or paid today, live entries only, not already sent', () => {
  const { store, add } = setup();
  add({ customerId: 'c1', amount: 120, items: [{ itemId: 'i1', name: 'Ponni rice', qty: 2, unit: 'kg', price: 60, amount: 120 }], ts: NOW - 2 * H });
  add({ customerId: 'c3', type: 'payment', amount: 500, ts: NOW - H });
  const voided = add({ customerId: 'c4', amount: 45, ts: NOW - H });
  store.voidEntry(voided.id);
  add({ customerId: 'c5', amount: 30, ts: NOW - 30 * H }); // yesterday
  let list = slipCustomers(store, NOW);
  assert.deepEqual(list.map((r) => r.customer.id), ['c1', 'c3']);
  assert.deepEqual(list.map((r) => [r.credit, r.paid, r.hasPhone]), [[120, 0, true], [0, 500, true]]);
  store.addEvent({ type: 'slip_text', customerId: 'c1', ts: NOW - 10 * 60000 });
  list = slipCustomers(store, NOW);
  assert.deepEqual(list.map((r) => r.customer.id), ['c3'], 'a slip sent today is not offered again');
});

test('buildSlip: today\'s lines, payments and the balance, with a check-it-today line, in the customer\'s language', () => {
  const { store, add } = setup();
  add({ customerId: 'c1', amount: 140, items: [
    { itemId: 'i1', name: 'Ponni rice', qty: 2, unit: 'kg', price: 60, amount: 120 },
    { itemId: null, name: 'Jeera', qty: null, unit: '', price: null, amount: 20 }], ts: NOW - 2 * H });
  add({ customerId: 'c1', type: 'payment', amount: 200, ts: NOW - H });
  add({ customerId: 'c1', amount: 999, ts: NOW - 30 * H }); // yesterday: not on today's slip
  store.setSetting('shopName', 'Murugan Stores');
  const ta = buildSlip(store, store.customer('c1'), NOW);
  assert.match(ta, /Murugan Stores இன்று \(13\/12\):/);
  assert.match(ta, /• 2 kilo Ponni rice = ₹120/);
  assert.match(ta, /• Jeera = ₹20/);
  assert.match(ta, /கொடுத்தது: -₹200/);
  assert.match(ta, /\*மொத்த பாக்கி: ₹2,657\*/);
  assert.match(ta, /தவறு இருந்தால் இன்றே சொல்லுங்கள்/);
  assert.doesNotMatch(ta, /999/);
  store.updateCustomer('c1', { lang: 'en' });
  const en = buildSlip(store, store.customer('c1'), NOW);
  assert.match(en, /^Hello Lakshmi akka,\nToday at Murugan Stores \(13\/12\):/);
  assert.match(en, /If anything is wrong, please tell us today\. Thank you!$/);
  store.updateCustomer('c1', { lang: 'hi' });
  assert.match(buildSlip(store, store.customer('c1'), NOW), /Murugan Stores में आज \(13\/12\):[\s\S]*कुछ गलत हो तो आज ही बताएं/);
});

test('"today\'s slips" is its own voice intent; a named customer\'s bill is still a reminder', () => {
  const data = seedData();
  for (const t of ["send today's slips", 'today bills anuppu', 'inniku bill anuppu', 'aaj ke bill bhejo', 'slips']) {
    assert.equal(parseRules(t, data).intent, 'slips', t);
  }
  assert.equal(parseRules('Lakshmi akka bill anuppu', data).intent, 'reminder');
  assert.equal(parseRules('remind Ravi anna', data).intent, 'reminder');
});

test('the engine answers "today\'s slips" and asks the app to open the queue', async () => {
  const { store, add } = setup();
  const engine = createEngine({ store, now: () => NOW });
  assert.equal((await engine.handle("today's slips")).en, 'Nobody bought on credit or paid today.');
  add({ customerId: 'c1', amount: 120, ts: NOW - H });
  add({ customerId: 'c3', amount: 60, ts: NOW - H });
  const r = await engine.handle("send today's slips");
  assert.equal(r.status, 'info');
  assert.equal(r.en, "2 customers today. Opening their slips: tap Send for each.");
  assert.deepEqual(r.navigate, { screen: 'slips' });
  const ta = await engine.handle('inniku bill anuppu');
  assert.equal(ta.lang, 'ta');
  assert.match(ta.text, /2/);
});

test('the slips queue shows the slip and a WhatsApp link; no voice note', () => {
  const { store, add } = setup();
  add({ customerId: 'c1', amount: 120, items: [{ itemId: 'i1', name: 'Ponni rice', qty: 2, unit: 'kg', price: 60, amount: 120 }], ts: NOW - H });
  const list = slipCustomers(store, NOW);
  const html = remindersView({ store, reminders: { kind: 'slips', list, i: 0, voice: {}, now: NOW }, voiceOk: true });
  assert.match(html, /Slip 1 of 1/);
  assert.match(html, /id="rq-text" href="https:\/\/wa\.me\/919876501001\?text=/);
  assert.match(html, /Send slip/);
  assert.doesNotMatch(html, /Voice note/);
  assert.match(remindersView({ store, reminders: { kind: 'slips', list, i: 1, voice: {}, now: NOW }, voiceOk: true }), /All slips done/);
});

test('the day card offers the slips from the evening, when someone bought today', () => {
  const { store, add } = setup();
  const evening = new Date(2026, 11, 13, SLIP_HOUR, 5).getTime();
  assert.doesNotMatch(dayCard({ store, now: evening }), /slips-start/, 'nobody bought today');
  add({ customerId: 'c1', amount: 120, ts: evening - H });
  assert.match(dayCard({ store, now: evening }), /id="slips-start"[^>]*>Send today's slips \(1\)/);
  assert.doesNotMatch(dayCard({ store, now: evening - 3 * H }), /slips-start/, 'not in the afternoon');
});
