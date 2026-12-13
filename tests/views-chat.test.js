import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../public/js/data.js';
import { threadView, dayCard, todayPanel, ownerBubble, munshiBubble, typingBubble, heardBubble, greetingKey, chatLang, SHOWN } from '../public/js/ui/views/chat.js';
import { say } from '../public/js/replies.js';

const mem = () => ({ load: () => null, save: () => {} });
const demo = () => createStore({ backend: mem() });
const EVIL = '<img src=x onerror=alert(1)>';
const at = (h) => new Date(2026, 11, 13, h).getTime();
let n = 0;
const owner = (text, source = 'typed') => ({ id: `o${n++}`, role: 'owner', ts: 1, text, source });
const munshi = (reply, extra = {}) => ({ id: `m${n++}`, role: 'munshi', ts: 1, reply, ...extra });
const PENDING = { status: 'pending', mode: 'confirm', text: 'Lakshmi akka, ₹120. Correct?', en: 'x', lang: 'en',
  draft: { kind: 'credit', customer: 'Lakshmi akka', total: 120, balanceAfter: 1838, lines: [{ qty: 2, unit: 'kg', name: 'Ponni rice', price: 60, amount: 120 }] } };
const SAVED = { status: 'saved', text: 'Saved. Lakshmi akka total due ₹1,838.', en: 'x', lang: 'en', entry: { id: 'e1' } };

test('the greeting follows the local hour, in en, ta and hi', () => {
  assert.equal(greetingKey(at(8)), 'greet_morning');
  assert.equal(greetingKey(at(13)), 'greet_afternoon');
  assert.equal(greetingKey(at(19)), 'greet_evening');
  for (const k of ['greet_morning', 'greet_afternoon', 'greet_evening']) {
    for (const lang of ['en', 'ta', 'hi']) {
      const r = say(k, lang);
      assert.equal(r.lang, lang, `${k} ${lang}`);
      assert.ok(r.text.length > 5);
    }
  }
});

test("the day card greets in the owner's language and keeps today's numbers and the brief", () => {
  const store = demo();
  store.setSetting('recogLang', 'ta-IN');
  assert.equal(chatLang(store), 'ta');
  const html = dayCard({ store, now: at(9) });
  assert.match(html, /<p class="greet">காலை வணக்கம்/);
  assert.match(html, /<p class="sub">Good morning! Here&#39;s today so far\.<\/p>/);
  assert.match(html, /id="today-credit">₹0</);
  assert.match(html, /id="today-collected">₹0</);
  assert.match(html, /id="total-due">₹8,458</);
  assert.match(html, /<section class="chase brief"/);
  assert.match(html, /id="brief-remind"/);
  store.setSetting('recogLang', 'en-IN');
  assert.doesNotMatch(dayCard({ store, now: at(9) }), /class="sub"/);
});

test('the day card carries the setup card for a pilot shop that has not finished setup', () => {
  const pilot = createStore({ backend: mem(), mode: 'pilot' });
  assert.match(dayCard({ store: pilot, contactsSupported: true }), /id="setup"[\s\S]*Pick customers from contacts/);
  pilot.setSetting('onboarded', true);
  assert.doesNotMatch(dayCard({ store: pilot }), /id="setup"/);
});

test('owner bubbles escape what was said and mark how it arrived', () => {
  const html = ownerBubble(owner(EVIL, 'wispr'));
  assert.match(html, /^<div class="msg owner"><p class="bubble">&lt;img/);
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /title="Wispr Flow"/);
  assert.match(ownerBubble(owner('x', 'earpiece')), /title="Spoken"/);
  assert.match(ownerBubble(owner('x', 'chip')), /title="Tapped"/);
  assert.match(ownerBubble(owner('x', 'nonsense')), /title="Typed"/);
});

test('an empty thread opens with the day card and the Ready line, which carries #reply', () => {
  const html = threadView({ store: demo(), messages: [] });
  assert.match(html, /class="msg munshi day"/);
  assert.match(html, /<div class="msg munshi live">[\s\S]*?<section class="reply ready" id="reply">/);
  assert.equal((html.match(/id="reply"/g) || []).length, 1);
});

test('only the newest Munshi reply is live: one #reply, and Yes / No only there', () => {
  const messages = [owner('Lakshmi akka 2 kg rice'), munshi(PENDING, { settled: true }), owner('sari', 'chip'), munshi(SAVED),
    owner('Ravi 500 kuduthaan', 'earpiece'), munshi({ ...PENDING, text: 'Ravi anna paid ₹500. Correct?' })];
  const html = threadView({ store: demo(), messages, engineMode: 'confirm' });
  assert.equal((html.match(/id="reply"/g) || []).length, 1);
  assert.equal((html.match(/id="reply-text"/g) || []).length, 1);
  assert.equal((html.match(/data-say="yes"/g) || []).length, 1);
  assert.match(html, /<section class="reply pending" id="reply" data-status="pending">[\s\S]*?Ravi anna paid/);
  assert.match(html, /<section class="reply pending old">[\s\S]*?<span class="state">Answered<\/span>/);
  assert.doesNotMatch(html, /class="btn secondary undo"/, 'an older save has no Undo: Undo always targets the newest entry');
  assert.equal((html.match(/class="msg owner"/g) || []).length, 3);
  assert.doesNotMatch(html, /Ready/);
});

test('the newest saved reply keeps Undo; the bill table shows in old and new bubbles', () => {
  const html = threadView({ store: demo(), messages: [munshi(PENDING, { settled: true }), munshi(SAVED)] });
  assert.match(html, /<section class="reply saved" id="reply" data-status="saved">[\s\S]*?class="btn secondary undo"/);
  assert.match(html, /<section class="reply pending old">[\s\S]*?<table class="lines">[\s\S]*?Ponni rice/);
});

test('a question whose dialogue is gone (after a reload) is marked expired, with no buttons', () => {
  const html = threadView({ store: demo(), messages: [owner('x'), munshi(PENDING)], engineMode: 'idle' });
  assert.match(html, /<span class="state">Expired<\/span>/);
  assert.match(html, /Say it again to continue\./);
  assert.doesNotMatch(html, /data-say="yes"|data-say="cancel"/);
  assert.match(html, /id="reply"/, 'still the live bubble, so new replies replace it as usual');
});

test('the edit box and fix-it chips show only on the live reply', () => {
  const err = { status: 'error', text: 'Sorry, say again?', lang: 'en', editable: 'Lakshmi akka blorp', chips: [{ from: 'blorp', to: 'Ponni rice' }] };
  const live = threadView({ store: demo(), messages: [munshi(err)] });
  assert.match(live, /id="edit-box"/);
  assert.match(live, /data-chip="0"/);
  const old = threadView({ store: demo(), messages: [munshi(err), munshi(SAVED)] });
  assert.equal((old.match(/id="edit-box"/g) || []).length, 0);
});

test('Munshi bubbles escape reply text and carry the avatar', () => {
  const html = munshiBubble(munshi({ status: 'error', text: EVIL, lang: 'en' }), { live: true });
  assert.match(html, /<svg class="avatar"/);
  assert.doesNotMatch(html, /<img src=x/);
});

test('the typing bubble shows dots while thinking and says so in words when slow', () => {
  assert.match(typingBubble(''), /id="typing" hidden/);
  const busy = typingBubble('processing');
  assert.doesNotMatch(busy, /hidden>/);
  assert.match(busy, /<span class="dots" aria-hidden="true">/);
  assert.match(busy, /class="typing-text sr-only"[^>]*>Munshi is thinking/);
  assert.match(typingBubble('slow'), /class="typing-text" id="typing-text">Still checking… slow internet/);
  assert.match(threadView({ store: demo(), micState: 'processing' }), /<div class="msg munshi typing" id="typing">/);
});

test('the heard bubble holds the live transcript (#transcript) and is hidden unless listening', () => {
  assert.match(heardBubble('', false), /id="heard" hidden[\s\S]*id="transcript">Listening…/);
  assert.match(heardBubble(EVIL, true), /id="heard"><p class="bubble" id="transcript">&lt;img/);
  assert.match(threadView({ store: demo(), micState: 'listening', transcript: 'Lakshmi' }), /id="heard"><p class="bubble" id="transcript">Lakshmi</);
});

test(`a long day folds all but the newest ${SHOWN} messages under "Earlier today"`, () => {
  const messages = Array.from({ length: SHOWN + 5 }, (_, i) => owner(`m${i}`));
  messages.push(munshi(SAVED));
  const html = threadView({ store: demo(), messages });
  assert.match(html, /<details class="earlier"><summary>Earlier today \(6\)<\/summary>[\s\S]*?m0[\s\S]*?m5<\/p>[\s\S]*?<\/details>/);
  assert.equal((html.match(/id="reply"/g) || []).length, 1);
});

test('wide (laptop) layout: the day card moves out of the thread into the Today panel, once', () => {
  const store = demo();
  const messages = [owner('hi'), munshi(SAVED)];
  const narrow = threadView({ store, messages, now: at(9) });
  const wide = threadView({ store, messages, now: at(9), wide: true });
  assert.match(narrow, /class="bubble day-card"/);
  assert.doesNotMatch(wide, /day-card|id="total-due"/);
  assert.equal(wide, narrow.replace(dayCard({ store, now: at(9) }), ''), 'only the day card goes; the rest is the same thread');
  const panel = todayPanel({ store, now: at(9) });
  assert.match(panel, /^<aside class="today-panel" id="today-panel" aria-label="Today">/);
  assert.match(panel, /id="total-due">₹8,458</);
  assert.match(panel, /Munshi's brief[\s\S]*id="brief-remind"/);
  assert.doesNotMatch(panel, /class="avatar"/);
});

test('the Today panel carries the setup card for an unfinished pilot shop, as the day card does', () => {
  const store = createStore({ backend: mem(), mode: 'pilot' });
  assert.match(dayCard({ store, now: at(9) }), /id="setup"/);
  assert.match(todayPanel({ store, now: at(9) }), /id="setup"/);
});
