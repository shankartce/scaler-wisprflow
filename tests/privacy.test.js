// Counter privacy: the speaker never says a customer's running balance; the screen and an earpiece still get it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../public/js/data.js';
import { createEngine } from '../public/js/engine.js';
import { spokenText } from '../public/js/speech.js';

function setup() {
  const store = createStore({ backend: { load: () => null, save: () => {} } });
  return { store, engine: createEngine({ store }) };
}
const all = () => true;

test('a credit read-back: the screen has the balance, the speaker does not', async () => {
  const { engine } = setup();
  const r = await engine.handle('Lakshmi akka, two kilo ponni rice, one Aavin milk, udhaar.');
  assert.equal(r.en, 'Lakshmi akka, 2 kilo Ponni rice, 1 Aavin milk, ₹147. Total due ₹1,865. Correct?');
  assert.equal(r.say.en, 'Lakshmi akka, 2 kilo Ponni rice, 1 Aavin milk, ₹147. Correct?');
  assert.equal(spokenText(r, { voiceFor: all }).text, 'Lakshmi akka, 2 kilo Ponni rice, 1 Aavin milk, 147 rupees. Correct?');
  assert.match(spokenText(r, { full: true, voiceFor: all }).text, /Total due 1,865 rupees/, 'the earpiece hears it all');
  const s = await engine.handle('sari');
  assert.equal(s.en, 'Saved. Lakshmi akka total due ₹1,865.');
  assert.equal(s.say.en, 'Saved.');
});

test('a payment: read-back and save leave the balance off the speaker', async () => {
  const { engine } = setup();
  const r = await engine.handle('Ravi anna paid 500');
  assert.equal(r.say.en, 'Ravi anna paid ₹500. Correct?');
  assert.doesNotMatch(r.say.en, /Balance/);
  const s = await engine.handle('sari');
  assert.equal(s.say.en, 'Saved. Ravi anna paid ₹500.');
  assert.match(s.en, /Balance ₹740/);
});

test('Tamil and Hindi speaker versions leave out the balance', async () => {
  const ta = setup();
  const t = await ta.engine.handle('Lakshmi akka ku rendu kilo arisi kadan');
  assert.equal(t.lang, 'ta');
  assert.doesNotMatch(t.say.text, /பாக்கி/);
  assert.match(t.say.text, /சரியா\?$/);
  assert.match(t.text, /மொத்த பாக்கி/);
  const hi = setup();
  const h = await hi.engine.handle('Fatima didi do kilo chawal likh do');
  assert.equal(h.lang, 'hi');
  assert.doesNotMatch(h.say.text, /बाकी/);
  assert.match(h.text, /कुल बाकी/);
});

test('a reply with no speaker version is spoken as shown, and the voice falls back to English', async () => {
  const { engine } = setup();
  const q = await engine.handle('Lakshmi akka evvalavu baaki');
  assert.equal(q.say, undefined, 'a balance the owner asked for is spoken');
  assert.equal(spokenText(q, { voiceFor: () => false }).lang, 'en');
  const t = await setup().engine.handle('Lakshmi akka ku rendu kilo arisi kadan');
  const fallback = spokenText(t, { voiceFor: () => false });
  assert.equal(fallback.lang, 'en');
  assert.doesNotMatch(fallback.text, /Total due/);
});

test('a prefix (new customer added) keeps the speaker version in step', async () => {
  const { engine } = setup();
  await engine.handle('Kannan anna 2 kilo rice');
  await engine.handle('yes');
  const r = await engine.handle('9876543210');
  assert.equal(r.en, 'Added Kannan Anna. Kannan Anna, 2 kilo Ponni rice, ₹120. Total due ₹120. Correct?');
  assert.equal(r.say.en, 'Added Kannan Anna. Kannan Anna, 2 kilo Ponni rice, ₹120. Correct?');
});
