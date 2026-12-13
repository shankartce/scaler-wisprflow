import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../public/js/data.js';
import { esc, langLabel, LANG_NAME } from '../public/js/ui/dom.js';
import { replyCard } from '../public/js/ui/views/reply.js';
import { homeView, entryRow, setupCard, TRY } from '../public/js/ui/views/home.js';

const mem = () => ({ load: () => null, save: () => {} });
const demo = () => createStore({ backend: mem() });
const EVIL = '<img src=x onerror=alert(1)>';
const homeVm = (store, extra = {}) => ({
  store, reply: null, transcript: '', contactsSupported: false, speechSupported: true, ttsSupported: true,
  earpiece: { supported: false, armed: false }, ...extra,
});

test('esc escapes the five HTML characters', () => {
  assert.equal(esc(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  assert.equal(esc(null), '');
  assert.equal(langLabel('ta-IN'), 'Tamil');
  assert.equal(LANG_NAME.hi, 'Hindi');
});

test('reply card: ready state, pending draft with yes/no/cancel, and total', () => {
  assert.match(replyCard(null), /Ready/);
  const html = replyCard({
    status: 'pending', text: 'Lakshmi akka, 2 kilo Ponni rice, ₹120. Total due ₹1,838. Correct?', en: 'x', lang: 'en',
    draft: { kind: 'credit', customer: 'Lakshmi akka', total: 120, balanceAfter: 1838,
      lines: [{ qty: 2, unit: 'kg', name: 'Ponni rice', price: 60, amount: 120 }] },
  });
  assert.match(html, /data-say="yes"/);
  assert.match(html, /data-say="no"/);
  assert.match(html, /data-say="cancel"/);
  assert.match(html, /₹120/);
  assert.match(html, /₹1,838/);
  assert.match(html, /Waiting for confirmation/);
});

test('reply card escapes user values', () => {
  const html = replyCard({ status: 'error', text: EVIL, en: EVIL, lang: 'ta', editable: EVIL, chips: [{ to: EVIL }] });
  assert.match(html, /&lt;img/);
  assert.doesNotMatch(html, /<img src=x/);
});

test("home view shows today's credit, total due and the recent entries", () => {
  const store = demo();
  store.addEntry({ customerId: 'c3', type: 'credit', items: [{ qty: 1, unit: 'packet', name: 'Aavin milk', price: 27, amount: 27 }], amount: 27 });
  const html = homeView(homeVm(store));
  assert.match(html, /id="total-due">₹8,485</); // 1718+950+1240+2450+2100 + 27
  assert.match(html, /id="today-credit">₹27</);
  assert.match(html, /<input id="typein" type="text"/);
  assert.match(html, /Ravi anna/);
  assert.equal((html.match(/class="chip" data-say=/g) || []).length, TRY.length);
  assert.doesNotMatch(html, /This browser has no speech recognition/);
  assert.match(homeView(homeVm(demo(), { speechSupported: false })), /This browser has no speech recognition/);
});

test('home view shows the earpiece button only when supported, armed state included', () => {
  const store = demo();
  assert.doesNotMatch(homeView(homeVm(store)), /id="shopday"/);
  assert.match(homeView(homeVm(store, { earpiece: { supported: true, armed: false } })), /Start shop day/);
  assert.match(homeView(homeVm(store, { earpiece: { supported: true, armed: true } })), /Earpiece ready/);
});

test('setup card shows only for a pilot shop that has not finished setup', () => {
  assert.equal(setupCard({ store: demo(), contactsSupported: true }), '');
  const pilot = createStore({ backend: mem(), mode: 'pilot' });
  assert.match(setupCard({ store: pilot, contactsSupported: true }), /Pick customers from contacts/);
  assert.doesNotMatch(setupCard({ store: pilot, contactsSupported: false }), /contacts/);
  pilot.setSetting('onboarded', true);
  assert.equal(setupCard({ store: pilot, contactsSupported: true }), '');
});

test('entry row escapes user values', () => {
  const store = createStore({ backend: mem(), mode: 'pilot' });
  const c = store.addCustomer({ name: '<b>x</b>' });
  const e = store.addEntry({ customerId: c.id, type: 'credit', items: [{ qty: 1, unit: 'kg', name: EVIL, price: 1, amount: 1 }], amount: 1 });
  const html = entryRow(store, e);
  assert.match(html, /&lt;b&gt;x&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<b>x<\/b>|<img src=x/);
});

// ------------------------------------------------------------------ counter flow (Task 2)

test('saved card offers Undo; undo-done and pending cards do not', () => {
  const entry = { id: 'x', customerId: 'c1', type: 'credit', amount: 147 };
  const saved = replyCard({ status: 'saved', text: 'Saved. Lakshmi akka total due ₹1,865.', lang: 'en', entry });
  assert.match(saved, /<button class="btn secondary undo" data-say="Cancel last entry">/);
  const undone = replyCard({ status: 'saved', text: 'Deleted. Lakshmi akka total due ₹1,718.', lang: 'en' });
  assert.doesNotMatch(undone, /class="btn secondary undo"/);
  assert.doesNotMatch(replyCard({ status: 'pending', text: 'Correct?', lang: 'en' }), /class="btn secondary undo"/);
});

test("pending card's yes/no/cancel sit in .actions.confirm", () => {
  const html = replyCard({ status: 'pending', text: 'Correct?', lang: 'en' });
  assert.match(html, /<div class="actions confirm"><button class="btn" data-say="yes">/);
});

test('home shows recent-customer chips only after an entry, newest first', () => {
  const store = demo();
  assert.doesNotMatch(homeView(homeVm(store)), /data-prefill/);
  store.addEntry({ customerId: 'c3', type: 'credit', amount: 27, ts: Date.now() - 1000 });
  store.addEntry({ customerId: 'c1', type: 'credit', amount: 147 });
  const html = homeView(homeVm(store));
  const chips = [...html.matchAll(/data-prefill="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(chips, ['Lakshmi akka ', 'Ravi anna ']);
});

test('example chips show in the demo, and in a pilot shop until 10 entries or an empty thread', () => {
  const count = (html) => (html.match(/class="chip" data-say=/g) || []).length;
  const talked = [{ id: '1', role: 'owner', ts: 1, text: 'x', source: 'typed' }];
  assert.equal(count(homeView(homeVm(demo(), { messages: talked }))), TRY.length);
  const pilot = createStore({ backend: mem(), mode: 'pilot' });
  const c = pilot.addCustomer({ name: 'Selvam' });
  for (let i = 0; i < 9; i++) pilot.addEntry({ customerId: c.id, type: 'credit', amount: 10 });
  assert.equal(count(homeView(homeVm(pilot, { messages: talked }))), TRY.length);
  pilot.addEntry({ customerId: c.id, type: 'credit', amount: 10 });
  assert.equal(count(homeView(homeVm(pilot, { messages: talked }))), 0, 'folded away once the shop is busy and talking');
  assert.equal(count(homeView(homeVm(pilot))), TRY.length, 'a fresh thread still offers them');
});

test('recent-customer chips escape the name', () => {
  const store = createStore({ backend: mem(), mode: 'pilot' });
  const c = store.addCustomer({ name: '<b>x</b>' });
  store.addEntry({ customerId: c.id, type: 'credit', amount: 1 });
  const html = homeView(homeVm(store));
  assert.match(html, /data-prefill="&lt;b&gt;x&lt;\/b&gt; "/);
  assert.doesNotMatch(html, /<b>x<\/b>/);
});

// ------------------------------------------------------------------ day summary (Task 4)

test('home shows credit, collected and total due for today', () => {
  const store = demo();
  store.addEntry({ customerId: 'c1', type: 'credit', amount: 147 });
  const html = homeView(homeVm(store));
  assert.match(html, /id="today-credit">₹147</);
  assert.match(html, /id="today-collected">₹0</);
  assert.match(html, /id="total-due">₹8,605</);
});

test("Munshi's brief ranks Selvi akka, Fatima didi, Lakshmi akka on the seed, with reason, tone and a Remind button", () => {
  const html = homeView(homeVm(demo()));
  const card = [...html.matchAll(/<section class="chase brief"[\s\S]*?<\/section>/g)][0][0];
  assert.match(card, /<h2>Munshi's brief<\/h2>/);
  const order = [...card.matchAll(/data-open="(c\d)"/g)].map((m) => m[1]);
  assert.deepEqual(order, ['c4', 'c5', 'c1']);
  assert.match(card, /Selvi akka<\/div>\s*<div class="days">20 days · never paid<\/div><\/div><div class="end"><span class="tone normal">This week<\/span><div class="amt credit">₹2,450</);
  assert.match(card, /Fatima didi[\s\S]*?<span class="tone gentle">Gentle<\/span>/);
  assert.match(card, /<button class="btn wa" id="brief-remind" type="button">Remind these 3<\/button>/);
  assert.doesNotMatch(card, /brief-effect/, 'no "collected after reminders" line before any reminder');
});

test("Munshi's brief is left out when nobody is due a reminder", () => {
  const store = demo();
  for (const c of ['c1', 'c2', 'c3', 'c4', 'c5']) store.addEntry({ customerId: c, type: 'payment', amount: 1 });
  assert.doesNotMatch(homeView(homeVm(store)), /class="chase/);
});

test("Munshi's brief shows what was collected after reminders, and snoozes whoever was just reminded", () => {
  const store = demo();
  store.addEvent({ type: 'reminder_text', customerId: 'c4', tone: 'normal' });
  store.addEntry({ customerId: 'c4', type: 'payment', amount: 1000 });
  const card = [...homeView(homeVm(store)).matchAll(/<section class="chase brief"[\s\S]*?<\/section>/g)][0][0];
  assert.match(card, /After your reminders: ₹1,000 collected from 1 customer \(30 days\)\./);
  assert.doesNotMatch(card, /data-open="c4"/);
});

// ------------------------------------------------------------------ keyboard reach (deferred minor)

test('tappable rows on Home are links a keyboard can reach', () => {
  const store = demo();
  const e = store.addEntry({ customerId: 'c1', type: 'credit', amount: 147 });
  assert.match(entryRow(store, e), /^<a class="row click" href="#" data-open="c1">[\s\S]*<\/a>$/);
  const html = homeView(homeVm(store));
  assert.match(html, /<section class="chase brief"[^>]*><h2>Munshi's brief<\/h2>\s*<a class="row click" href="#" data-open="c4">/);
  assert.doesNotMatch(html, /<div class="row click"/);
});

test('tabFromHash opens the tab a shortcut names and ignores anything else', async () => {
  const { tabFromHash } = await import('../public/js/ui/dom.js');
  assert.equal(tabFromHash('#customers'), 'customers');
  assert.equal(tabFromHash('#home'), 'home');
  assert.equal(tabFromHash(''), null);
  assert.equal(tabFromHash('#admin'), null);
  assert.equal(tabFromHash('#<img>'), null);
});

test('a pending question (not yes/no) offers only Cancel, and is labelled a question', () => {
  for (const mode of ['askCustomer', 'choose', 'askItems', 'askAmount', 'askPrice', 'askPhone', 'askOpeningDate', 'heardCustomer']) {
    const html = replyCard({ status: 'pending', mode, text: 'Which customer?', lang: 'en' });
    assert.doesNotMatch(html, /data-say="yes"|data-say="no"/, mode);
    assert.match(html, /data-say="cancel"/, mode);
    assert.match(html, /<span class="state">Question<\/span>/, mode);
  }
  for (const mode of ['confirm', 'large', 'undo', 'newCustomer', 'priceChange']) {
    const html = replyCard({ status: 'pending', mode, text: 'Correct?', lang: 'en' });
    assert.match(html, /data-say="yes"/, mode);
    assert.match(html, /Waiting for confirmation/, mode);
  }
});

test('mic label says what the mic is doing, including the short reply window', async () => {
  const { micLabel } = await import('../public/js/ui/views/home.js');
  assert.equal(micLabel({ state: 'idle' }), 'Tap to speak');
  assert.equal(micLabel({ state: 'listening' }), 'Listening… tap to finish');
  assert.equal(micLabel({ state: 'processing' }), 'Thinking…');
  assert.equal(micLabel({ state: 'slow' }), 'Still checking… slow internet');
  assert.equal(micLabel({ state: 'listening', replyWindow: true, mode: 'confirm' }), 'Listening for yes / no…');
  assert.equal(micLabel({ state: 'listening', replyWindow: true, mode: 'askItems' }), 'Listening for your answer…');
  assert.equal(micLabel({ state: 'idle', pending: true }), 'Tap to answer');
});

test('saved card: Undo sits in the top row beside the stamp, not on a row of its own', () => {
  const entry = { id: 'x', customerId: 'c1', type: 'credit', amount: 147 };
  const html = replyCard({ status: 'saved', text: 'Saved. Lakshmi akka total due ₹1,865.', lang: 'en', entry });
  assert.match(html, /<div class="reply-head"><span class="state">Saved<\/span><button class="btn secondary undo" data-say="Cancel last entry">/);
  assert.doesNotMatch(html, /<div class="actions"><button class="btn secondary undo"/);
});

test('home on a laptop: the chat and composer on the left, the Today panel on the right', () => {
  const store = demo();
  const narrow = homeView(homeVm(store));
  assert.doesNotMatch(narrow, /home-grid|today-panel/);
  const wide = homeView(homeVm(store, { wide: true }));
  assert.match(wide, /^\s*<div class="home-grid"><div class="home-main">\s*<div class="thread" id="thread"[\s\S]*id="composer"[\s\S]*<\/div><aside class="today-panel" id="today-panel"/);
  assert.equal((wide.match(/id="total-due"/g) || []).length, 1);
  assert.equal((wide.match(/id="typein"/g) || []).length, 1);
});
