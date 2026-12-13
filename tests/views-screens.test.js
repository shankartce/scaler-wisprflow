import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../public/js/data.js';
import { dueCustomers } from '../public/js/whatsapp.js';
import { customersView, customerListView, customerExtrasView, customersSplitView, detailView, remindersView } from '../public/js/ui/screens/customers.js';
import { pricesView } from '../public/js/ui/screens/prices.js';
import { settingsView, shopCard, LOGIN_ERRORS, bindSettings } from '../public/js/ui/screens/settings.js';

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
  assert.match(d, /Gemini key not set/); // inside "For the Munshi team"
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

// ------------------------------------------------------------------ find a customer fast (Task 3)

test('customer rows say when each customer last paid', () => {
  const store = demo();
  const now = Date.now();
  const before = customersView({ store, due: [], now });
  assert.equal((before.match(/never paid/g) || []).length, 5);
  store.addEntry({ customerId: 'c3', type: 'payment', amount: 500, ts: now });
  store.addEntry({ customerId: 'c4', type: 'payment', amount: 50, ts: now - 12 * 24 * 60 * 60 * 1000 });
  const html = customersView({ store, due: [], now });
  assert.match(html, /data-id="c3"[\s\S]*?9876501003 · paid today/);
  assert.match(html, /data-id="c4"[\s\S]*?9876501004 · paid 12 days ago/);
  assert.equal((html.match(/never paid/g) || []).length, 3);
});

test('customers view has a search box and a hidden no-match note', () => {
  const html = customersView({ store: demo(), due: [] });
  assert.match(html, /<input id="cust-search" type="search"/);
  assert.match(html, /<div class="empty-note" id="no-match" hidden>[\s\S]*?<p>No customer matches<\/p><\/div>/);
  assert.equal((html.match(/<a class="row click" href="#" data-open="c\d" data-id="c\d"/g) || []).length, 5);
});

test('detail shows a running balance ending at the current balance', () => {
  const store = demo();
  store.addEntry({ customerId: 'c1', type: 'credit', amount: 147,
    items: [{ qty: 2, unit: 'kg', name: 'Ponni rice', price: 60, amount: 120 }, { qty: 1, unit: 'packet', name: 'Aavin milk', price: 27, amount: 27 }] });
  const html = detailView({ store, customer: store.customer('c1') });
  const bals = [...html.matchAll(/<div class="s bal">balance (₹[\d,]+)<\/div>/g)].map((m) => m[1]);
  assert.deepEqual(bals, ['₹1,865', '₹1,718']);
});

test('search and last-paid text escape user values', () => {
  const store = createStore({ backend: mem(), mode: 'pilot' });
  const c = store.addCustomer({ name: EVIL, phone: '9876500000' });
  store.addEntry({ customerId: c.id, type: 'payment', amount: 5 });
  const html = customersView({ store, due: [] }) + detailView({ store, customer: c });
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /paid today/);
});

test('settings has a Large text toggle reflecting the setting', () => {
  const store = demo();
  assert.match(settingsView(settingsVm(store)), /<input type="checkbox" id="s-large" >/);
  store.setSetting('largeText', true);
  assert.match(settingsView(settingsVm(store)), /<input type="checkbox" id="s-large" checked>/);
});

test('settings has a Theme picker (this phone only) that shows the saved choice, defaulting to the phone', () => {
  const store = demo();
  const html = settingsView(settingsVm(store));
  assert.match(html, /<select id="s-theme">/);
  assert.match(html, /<option value="system" selected>Same as phone<\/option><option value="light" >Light<\/option><option value="dark" >Dark<\/option>/);
  store.setSetting('theme', 'dark');
  assert.match(settingsView(settingsVm(store)), /<option value="dark" selected>Dark<\/option>/);
});

// A stand-in for the settings screen's DOM: every id bindSettings asks for is an EventTarget.
function fakeRoot(ids) {
  const els = Object.fromEntries(ids.map((id) => [id, Object.assign(new EventTarget(), { value: '', checked: false })]));
  return { els, querySelector: (sel) => els[sel.replace(/^#/, '')] || null };
}

test('Reset demo data re-applies the look, so Large text turns off with the reset', () => {
  const store = demo();
  store.setSetting('largeText', true);
  const calls = [];
  const root = fakeRoot(['s-lang', 's-speak', 's-auto', 's-wa', 's-large', 's-shop', 's-export', 's-reset']);
  bindSettings(/** @type {any} */ (root), {
    store, bindSetup: () => {}, signIn: async () => {}, syncNow: async () => {}, pendingSync: () => 0,
    signOut: () => {}, confirm: () => true,
    resetDemo: () => { calls.push('reset'); store.reset(); },
    rerender: () => calls.push('rerender'),
    applyLook: () => calls.push(`look:${Boolean(store.state.settings.largeText)}`),
  });
  root.els['s-reset'].dispatchEvent(new Event('click'));
  assert.deepEqual(calls, ['reset', 'look:false', 'rerender']);
});

test('choosing a theme saves it on the phone and re-applies the look at once', () => {
  const store = demo();
  const looks = [];
  const root = fakeRoot(['s-lang', 's-speak', 's-auto', 's-wa', 's-large', 's-theme', 's-shop', 's-export', 's-reset']);
  bindSettings(/** @type {any} */ (root), {
    store, bindSetup: () => {}, signIn: async () => {}, syncNow: async () => {}, pendingSync: () => 0,
    signOut: () => {}, confirm: () => true, resetDemo: () => {}, rerender: () => {},
    applyLook: () => looks.push(store.state.settings.theme),
  });
  root.els['s-theme'].value = 'dark';
  root.els['s-theme'].dispatchEvent(new Event('change'));
  assert.deepEqual(looks, ['dark']);
  assert.equal(store.state.settings.theme, 'dark');
});

test('customer rows are links a keyboard can reach', () => {
  const html = customersView({ store: demo(), due: [] });
  assert.match(html, /<a class="row click" href="#" data-open="c4" data-id="c4">[\s\S]*?<\/a>/);
  assert.doesNotMatch(html, /<div class="row click"/);
});

test('balances are red only when the customer owes money', () => {
  const store = demo();
  const settled = store.addCustomer({ name: 'Selvam', phone: '9876501009' });
  const ahead = store.addCustomer({ name: 'Murugan', phone: '9876501010' });
  store.addEntry({ customerId: ahead.id, type: 'payment', amount: 50 });
  const list = customersView({ store, due: [] });
  assert.match(list, /<div class="amt credit">₹2,450<\/div>/);
  assert.match(list, new RegExp(`data-id="${settled.id}">[\\s\\S]*?<div class="amt settled">₹0</div>`));
  assert.match(list, new RegExp(`data-id="${ahead.id}">[\\s\\S]*?<div class="amt advance">-₹50</div>`));
  assert.match(detailView({ store, customer: store.customer('c1') }), /<div class="big">₹1,718<\/div><div class="s">balance due<\/div>/);
  assert.match(detailView({ store, customer: settled }), /<div class="big settled">₹0<\/div><div class="s">nothing due<\/div>/);
  assert.match(detailView({ store, customer: ahead }), /<div class="big advance">-₹50<\/div><div class="s">paid in advance<\/div>/);
});

test('settings shows Install Munshi when Chrome offers it, iPhone steps on iOS, nothing once installed', () => {
  const store = demo();
  assert.match(settingsView(settingsVm(store, { install: 'prompt' })), /<button class="btn" id="s-install">Install Munshi<\/button>/);
  assert.match(settingsView(settingsVm(store, { install: 'ios' })), /tap Share, then Add to Home Screen/);
  for (const state of ['installed', 'unsupported', undefined]) {
    assert.doesNotMatch(settingsView(settingsVm(store, { install: state })), /id="s-install"|Add to Home Screen/);
  }
});

test("the reminder queue from Munshi's brief shows the tone and the bill's closing line in the customer's language", async () => {
  const { remindersView } = await import('../public/js/ui/screens/customers.js');
  const { createStore } = await import('../public/js/data.js');
  const store = createStore({ backend: { load: () => null, save: () => {} } });
  const c = store.customer('c4');
  const html = remindersView({ store, voiceOk: false, reminders: { i: 0, voice: {}, list: [{ customer: c, balance: 2450, hasPhone: true, tone: 'firm', days: 20 }] } });
  assert.match(html, /tone: Firm/);
  assert.match(html, /The bill ends: “இந்த பாக்கி 20 நாட்களாக நிலுவையில் உள்ளது\./);
  assert.match(html, /href="https:\/\/wa\.me\/919876501004\?text=[^"]*%E0%AE%87%E0%AE%A8%E0%AF%8D%E0%AE%A4/, 'the wa.me text carries the firm line');
  const plain = remindersView({ store, voiceOk: false, reminders: { i: 0, voice: {}, list: [{ customer: c, balance: 2450, hasPhone: true }] } });
  assert.doesNotMatch(plain, /tone:|rq-tone/, 'the plain queue from Customers is unchanged');
});

test('settings view: plain words for owners, developer details folded away', () => {
  const vm = (llm) => settingsVm(demo(), { llm });
  for (const llm of [{ on: false, model: null }, { on: true, model: 'gemini-x' }]) {
    const html = settingsView(vm(llm));
    const team = html.match(/<details class="team"><summary>For the Munshi team<\/summary>([\s\S]*?)<\/details>/);
    assert.ok(team, 'a closed "For the Munshi team" section');
    const outside = html.replace(team[0], '');
    assert.doesNotMatch(outside, /Gemini|GEMINI_API_KEY|parser|localStorage|<code>/);
    assert.doesNotMatch(team[0], /<details[^>]* open/);
  }
  assert.match(settingsView(vm({ on: true, model: 'gemini-x' })), /id="llm-status">Smart understanding is on\./);
  assert.match(settingsView(vm({ on: false, model: null })), /id="llm-status">Munshi understands you on this phone, even without internet\./);
});

test('app shell: no developer badge in the header', async () => {
  const { readFile } = await import('node:fs/promises');
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /engine-badge|Transcript parser/);
  assert.match(html, /id="sync-badge"/);
});

test('settings: a skipped Gemini says "Slow network" in the team section only', async () => {
  const { settingsView } = await import('../public/js/ui/screens/settings.js');
  const { createStore } = await import('../public/js/data.js');
  const store = createStore({ backend: { load: () => null, save: () => {} } });
  const base = { store, voices: { ta: true, hi: true }, speechSupported: true, contactsSupported: false, pendingSync: 0, install: 'unsupported' };
  assert.match(settingsView({ ...base, llm: { on: true, model: 'm', skipping: true } }), /Slow network: offline understanding for now/);
  assert.doesNotMatch(settingsView({ ...base, llm: { on: true, model: 'm', skipping: false } }), /Slow network/);
});

test('settings: the Hearing choice shows only with a cloud ear, and the team note names it', () => {
  const store = demo();
  assert.doesNotMatch(settingsView(settingsVm(store, { llm: { on: true, model: 'm', stt: 'off' } })), /s-hearing/);
  assert.doesNotMatch(settingsView(settingsVm(store)), /s-hearing|Cloud ear/);
  const on = settingsView(settingsVm(store, { llm: { on: true, model: 'm', stt: 'gemini', voiceSkipping: true,
    voice: { spoken: 10, cloud: 8, medianMs: 1700, fallbackRate: 0.2 } } }));
  assert.match(on, /<option value="cloud" selected>Accurate \(online\)<\/option>/);
  assert.match(on, /Cloud ear: Gemini audio \(every spoken command/);
  assert.match(on, /Slow network: phone recognition for now/);
  assert.match(on, /heard by the cloud: 8, median 1\.7 s, fell back to the phone: 20%/);
  store.setSetting('voiceEngine', 'phone');
  const phone = settingsView(settingsVm(store, { llm: { on: false, model: null, stt: 'groq' } }));
  assert.match(phone, /<option value="phone" selected>Phone first/);
  assert.match(phone, /Cloud ear: Groq Whisper \(only when the phone is unsure\)/);
});

// ------------------------------------------------------------------ chat UX: the moved list and the chat's reset

test('Customers shows the last 5 entries (moved from Home, which is now the chat)', () => {
  const store = demo();
  store.addEntry({ customerId: 'c3', type: 'credit', items: [{ qty: 1, unit: 'packet', name: 'Aavin milk', price: 27, amount: 27 }], amount: 27 });
  const html = customersView({ store, due: [] });
  const recent = /<div class="list" id="recent">([\s\S]*?)<\/div>\s*<h2>Add customer<\/h2>/.exec(html)[1];
  assert.match(recent, /data-open="c3"[\s\S]*Ravi anna[\s\S]*1 packet Aavin milk[\s\S]*\+₹27/);
});

test("Settings offers to clear today's chat, which leaves the ledger alone", () => {
  const html = settingsView(settingsVm(demo()));
  assert.match(html, /<button class="btn secondary" id="s-chat-clear">Clear today's chat<\/button>/);
  assert.match(html, /stays on this phone only/);
});

test('customers on a laptop: the list on the left, the chosen customer on the right', () => {
  const store = demo();
  const due = dueCustomers(store);
  assert.equal(customersView({ store, due }), customerListView({ store, due }) + customerExtrasView({ store }));
  const list = customerListView({ store, due, selected: 'c1' });
  assert.match(list, /<a class="row click" href="#" data-open="c1" data-id="c1" aria-current="true">/);
  assert.equal((list.match(/aria-current/g) || []).length, 1);
  assert.doesNotMatch(customerListView({ store, due }), /aria-current/);
  assert.doesNotMatch(customerExtrasView({ store }), /cust-list/);
  assert.match(customerExtrasView({ store }), /Last 5 entries[\s\S]*id="addcust"/);
  const split = customersSplitView({ list, pane: '<p>pane</p>' });
  assert.match(split, /^<div class="split"><section class="pane list-pane" aria-label="Customers">[\s\S]*id="cust-list"[\s\S]*<\/section><section class="pane detail-pane" id="detail-pane" aria-label="Customer"><p>pane<\/p><\/section><\/div>$/);
});

test('prices on a laptop: the list beside the Add item form; the phone layout is unchanged', () => {
  const store = demo();
  const narrow = pricesView({ store });
  assert.doesNotMatch(narrow, /screen-grid/);
  const wide = pricesView({ store, wide: true });
  assert.match(wide, /^<div class="screen-grid"><div class="col-main">[\s\S]*id="prices"[\s\S]*<\/div><aside class="col-side" aria-label="Add item">[\s\S]*id="additem"[\s\S]*<\/aside><\/div>$/);
  assert.equal(wide.replace(/<[^>]*(screen-grid|col-main|col-side)[^>]*>|<\/div><aside[^>]*>|<\/aside><\/div>$/g, '').replace(/\s+/g, ' '), narrow.replace(/\s+/g, ' '));
});
