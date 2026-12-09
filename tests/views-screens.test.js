import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../public/js/data.js';
import { dueCustomers } from '../public/js/whatsapp.js';
import { customersView, detailView, remindersView } from '../public/js/ui/screens/customers.js';
import { pricesView } from '../public/js/ui/screens/prices.js';
import { settingsView, shopCard, LOGIN_ERRORS } from '../public/js/ui/screens/settings.js';

const mem = () => ({ load: () => null, save: () => {} });
const demo = () => createStore({ backend: mem() });
const EVIL = '"><script>alert(1)</script>';
const settingsVm = (store, extra = {}) => ({
  store, llm: { on: false, model: null }, voices: { ta: true, hi: false }, speechSupported: true,
  contactsSupported: false, pendingSync: 0, ...extra,
});

test('customers view lists highest due first with a reminder count', () => {
  const store = demo();
  const html = customersView({ store, due: dueCustomers(store) });
  const names = [...html.matchAll(/<div class="t">([^<]*)<\/div>/g)].map((m) => m[1]);
  assert.equal(names[0], 'Selvi akka');
  assert.match(html, /<div class="amt credit">₹2,450<\/div>/);
  assert.match(html, new RegExp(`Send reminders \\(${dueCustomers(store).length}\\)`));
  assert.match(html, /id="addcust"/);
  assert.doesNotMatch(customersView({ store, due: [] }), /send-reminders/);
});

test('detail view shows balance, entries and the WhatsApp link for c1', () => {
  const store = demo();
  const html = detailView({ store, customer: store.customer('c1') });
  assert.match(html, /Lakshmi akka/);
  assert.match(html, /<div class="big">₹1,718<\/div>/);
  assert.match(html, /wa\.me\//);
  assert.match(html, /Opening balance/);
  assert.match(html, /<option value="ta" selected>Tamil<\/option>/);
});

test('reminders view walks the queue and ends with "All reminders done"', () => {
  const store = demo();
  const list = dueCustomers(store);
  const first = remindersView({ store, reminders: { list, i: 0, voice: {} }, voiceOk: false });
  assert.match(first, new RegExp(`Reminder 1 of ${list.length}`));
  assert.match(first, /id="rq-text"/);
  assert.match(first, /id="rq-next"/);
  assert.doesNotMatch(first, /id="rq-voice"/);
  assert.match(remindersView({ store, reminders: { list, i: 0, voice: {} }, voiceOk: true }), /\+ Voice note/);
  const done = remindersView({ store, reminders: { list, i: list.length, voice: {} }, voiceOk: false });
  assert.match(done, /All reminders done/);
  assert.match(done, new RegExp(`${list.length} customer\\(s\\) in the queue`));
});

test('prices view shows every item and counts unpriced ones', () => {
  const store = demo();
  const html = pricesView({ store });
  assert.equal((html.match(/class="price-row"/g) || []).length, 15);
  assert.doesNotMatch(html, /have no price yet/);
  store.addItem({ name: 'Kadalai paruppu' });
  const after = pricesView({ store });
  assert.match(after, /1 item\(s\) have no price yet/);
  assert.match(after, /<b>price not set<\/b>/);
});

test('settings view: demo has Reset and sign-in, pilot has Sync now and Sign out', () => {
  const d = settingsView(settingsVm(demo()));
  assert.match(d, /id="s-reset"/);
  assert.match(d, /id="s-login"/);
  assert.match(d, /Gemini key not set/);
  assert.match(d, /Tamil ✓ · Hindi ✗ \(English fallback\)/);
  const pilot = createStore({ backend: mem(), mode: 'pilot' });
  const p = settingsView(settingsVm(pilot, { pendingSync: 3, llm: { on: true, model: 'gemini-x' } }));
  assert.match(p, /id="s-sync"/);
  assert.match(p, /id="s-logout"/);
  assert.match(p, /3 change\(s\) waiting to sync/);
  assert.match(p, /<code>gemini-x<\/code>/);
  assert.doesNotMatch(p, /id="s-reset"/);
  assert.match(shopCard({ store: pilot, pendingSync: 0, contactsSupported: true }), /Everything is synced\..*/s);
  assert.equal(LOGIN_ERRORS['wrong-pin'], 'Wrong shop code or PIN.');
});

test('screens escape user values', () => {
  const store = createStore({ backend: mem(), mode: 'pilot' });
  const c = store.addCustomer({ name: EVIL, phone: '9876500000' });
  store.addEntry({ customerId: c.id, type: 'credit', items: [{ qty: 1, unit: 'kg', name: EVIL, price: 5, amount: 5 }], amount: 5 });
  store.addItem({ name: EVIL, aliases: [EVIL], unit: 'kg', price: 10 });
  store.setSetting('shopName', EVIL);
  const list = dueCustomers(store);
  const pages = {
    customers: customersView({ store, due: list }),
    detail: detailView({ store, customer: c }),
    reminders: remindersView({ store, reminders: { list, i: 0, voice: {} }, voiceOk: false }),
    prices: pricesView({ store }),
    settings: settingsView(settingsVm(store)),
  };
  for (const [name, html] of Object.entries(pages)) {
    assert.doesNotMatch(html, /<script>/, name);
    assert.match(html, /&lt;script&gt;/, name);
  }
});
