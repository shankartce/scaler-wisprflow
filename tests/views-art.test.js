import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { createStore } from '../public/js/data.js';
import { ART } from '../public/js/ui/illustrations.js';
import { ICONS } from '../public/js/ui/icons.js';
import { homeView, setupCard } from '../public/js/ui/views/home.js';
import { replyCard } from '../public/js/ui/views/reply.js';
import { customersView, remindersView } from '../public/js/ui/screens/customers.js';

const mem = () => ({ load: () => null, save: () => {} });
const pilot = () => createStore({ backend: mem(), mode: 'pilot' });
const homeVm = (store) => ({ store, reply: null, transcript: '', contactsSupported: true, speechSupported: true,
  ttsSupported: true, earpiece: { supported: false, armed: false } });
const EMOJI = /\p{Extended_Pictographic}/u;

test('every illustration and icon is decorative SVG (hidden from screen readers, no script)', () => {
  for (const [name, svg] of Object.entries({ ...ART, ...ICONS })) {
    assert.match(svg, /^<svg [^>]*aria-hidden="true"/, name);
    assert.doesNotMatch(svg, /<script|on\w+=/i, name);
  }
});

test('the app\'s icons and illustrations stay small (25 KB together)', () => {
  const size = (p) => statSync(new URL(`../public/js/ui/${p}`, import.meta.url)).size;
  assert.ok(size('icons.js') + size('illustrations.js') <= 25 * 1024);
});

test('tabs use SVG icons, not emoji, and the header shows the ledger mark', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const tabs = /<nav class="tabs"[\s\S]*?<\/nav>/.exec(html)[0];
  assert.doesNotMatch(tabs, EMOJI);
  assert.equal((tabs.match(/<svg [^>]*aria-hidden="true"/g) || []).length, 4);
  assert.match(html, /<span class="logo" aria-hidden="true"><svg /);
});

test('empty screens show an illustration with their words', () => {
  const store = pilot();
  // "Last 5 entries" lives on the Customers screen now that Home is the chat.
  assert.match(customersView({ store, due: [] }), /<div class="empty-note">\s*<svg class="art"[\s\S]*?No entries yet today\. Speak your first udhaar\./);
  assert.match(setupCard({ store, contactsSupported: true }), /<svg class="art"/);
  const list = customersView({ store, due: [] });
  assert.match(list, /<div class="empty-note" id="no-customers">\s*<svg class="art"[\s\S]*?No customers yet/);
  assert.match(list, /<div class="empty-note" id="no-match" hidden>\s*<svg class="art"[\s\S]*?No customer matches/);
  const done = remindersView({ store, reminders: { list: [], i: 0, voice: {} }, voiceOk: false });
  assert.match(done, /<svg class="art"[\s\S]*All reminders done/);
});

test('a demo shop with customers shows no empty-customers note', () => {
  assert.doesNotMatch(customersView({ store: createStore({ backend: mem() }), due: [] }), /id="no-customers"/);
});

test('reply buttons use icons, not text symbols', () => {
  const pending = replyCard({ status: 'pending', text: 'Correct?', lang: 'en' });
  assert.match(pending, /<button class="btn" data-say="yes"><svg [^>]*aria-hidden="true"[\s\S]*?<\/svg>Yes \/ Sari<\/button>/);
  assert.doesNotMatch(pending, /[✓✗]/);
  const saved = replyCard({ status: 'saved', text: 'Saved.', lang: 'en', entry: { id: 'x' } });
  assert.match(saved, /data-say="Cancel last entry"><svg [^>]*aria-hidden="true"[\s\S]*?<\/svg>Undo<\/button>/);
});

test('the earpiece button uses the headset icon, not an emoji', () => {
  const store = createStore({ backend: mem() });
  for (const armed of [false, true]) {
    const html = homeView({ ...homeVm(store), earpiece: { supported: true, armed } });
    const btn = /<button class="chip shopday[^"]*" id="shopday" type="button">[\s\S]*?<\/button>/.exec(html)[0];
    assert.doesNotMatch(btn, EMOJI);
    assert.match(btn, /<svg [^>]*aria-hidden="true"/);
  }
});
