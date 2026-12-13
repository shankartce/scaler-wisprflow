import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../public/js/data.js';
import { createEngine } from '../public/js/engine.js';
import { wantsCloud, createCloudVoice } from '../public/js/app/cloud-voice.js';

const mem = () => ({ load: () => null, save: () => {} });
const demo = () => createStore({ backend: mem() });
const blob = /** @type {any} */ ({ type: 'audio/webm', arrayBuffer: async () => new ArrayBuffer(4) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CONFIDENT = 'Lakshmi akka two kilo rice';

/** A fake api whose transcribe answers `reply` after `ms` (null = failure). */
function fakeApi(reply, ms = 0) {
  const calls = [];
  return {
    calls,
    async transcribe(b, catalogue) { calls.push({ b, catalogue }); if (ms) await sleep(ms); return typeof reply === 'function' ? reply() : reply; },
  };
}

function voice(api, o = {}) {
  const store = o.store || demo();
  const slow = [];
  const cv = createCloudVoice({ api, getState: () => store.state, enabled: () => o.enabled ?? true, budgetMs: o.budgetMs ?? 40,
    now: o.now, connection: o.connection ?? null, onSlow: () => slow.push(1) });
  return { cv, store, slow };
}

test('routing: a new command or a mid-dialogue answer goes to the cloud', () => {
  const { state } = demo();
  assert.equal(wantsCloud({ engineMode: 'idle', chromeText: CONFIDENT, alts: [], state }), true);
  assert.equal(wantsCloud({ engineMode: 'idle', chromeText: '', alts: [], state }), true);
  assert.equal(wantsCloud({ engineMode: 'heardCustomer', chromeText: 'two kilo rice', alts: [], state }), true);
});

test('routing: a clear yes / no / cancel in a yes/no step stays on Chrome; an unclear reply goes to the cloud', () => {
  const { state } = demo();
  for (const t of ['sari', 'haan', 'yes', 'no', 'illa', 'cancel']) {
    assert.equal(wantsCloud({ engineMode: 'confirm', chromeText: t, alts: [], state }), false, t);
  }
  assert.equal(wantsCloud({ engineMode: 'confirm', chromeText: 'hmm', alts: [], state }), true);
  assert.equal(wantsCloud({ engineMode: 'confirm', chromeText: 'hmm', alts: ['sari'], state }), false, 'a yes among the alternatives');
  assert.equal(wantsCloud({ engineMode: 'large', chromeText: 'rice three kilo', alts: [], state }), true, 'a correction is not a short reply');
});

test('the cloud transcript and its parse win when they arrive within the budget', async () => {
  const api = fakeApi({ transcript: ' Lakshmi akka rendu kilo ponni ', intent: 'credit', customer: 'Lakshmi akka',
    items: [{ name: 'Ponni rice', qty: 2, unit: 'kg' }], amount: null, confidence: 0.95, source: 'gemini-audio' });
  const { cv } = voice(api);
  const h = await cv.resolve({ blob, chromeText: 'lechumi aka rendu kilo pony', alts: [], engineMode: 'idle' });
  assert.equal(h.engine, 'gemini-audio');
  assert.equal(h.text, 'Lakshmi akka rendu kilo ponni');
  assert.equal(h.fellBack, false);
  assert.equal(h.parsed.intent, 'credit');
  assert.equal(h.parsed.source, 'gemini-audio');
  assert.ok(h.parsed.lang, 'language comes from the rules');
  assert.equal(api.calls[0].b, blob);
  assert.ok(api.calls[0].catalogue.customers.length, 'the catalogue goes with the clip');
});

test('mid-dialogue the cloud transcript is run as text (no command parse)', async () => {
  const { cv } = voice(fakeApi({ transcript: 'rendu', intent: 'number', confidence: 0.9, source: 'gemini-audio' }));
  const h = await cv.resolve({ blob, chromeText: 'rendu', alts: [], engineMode: 'askQty' });
  assert.equal(h.text, 'rendu');
  assert.equal(h.parsed, null);
});

test('late cloud + confident Chrome: Chrome answers at the budget', async () => {
  const { cv, slow } = voice(fakeApi({ transcript: 'x', intent: 'credit', confidence: 0.9 }, 200));
  const h = await cv.resolve({ blob, chromeText: CONFIDENT, alts: [], engineMode: 'idle' });
  assert.equal(h.engine, 'chrome');
  assert.equal(h.text, CONFIDENT);
  assert.equal(h.fellBack, true);
  assert.equal(slow.length, 0);
});

test('late cloud + unsure Chrome: says it is slow, then waits for the cloud', async () => {
  const { cv, slow } = voice(fakeApi({ transcript: CONFIDENT, intent: 'credit', customer: 'Lakshmi akka', items: [{ name: 'rice', qty: 2, unit: 'kg' }], confidence: 0.9, source: 'gemini-audio' }, 100));
  const h = await cv.resolve({ blob, chromeText: 'hmm', alts: [], engineMode: 'idle' });
  assert.equal(slow.length, 1);
  assert.equal(h.engine, 'gemini-audio');
  assert.equal(h.text, CONFIDENT);
});

test('a failed or empty cloud reply falls back to Chrome', async () => {
  for (const reply of [null, { transcript: '  ' }, () => { throw new Error('net'); }]) {
    const { cv } = voice(fakeApi(reply));
    const h = await cv.resolve({ blob, chromeText: 'hmm', alts: ['x'], engineMode: 'idle' });
    assert.deepEqual([h.engine, h.text, h.fellBack], ['chrome', 'hmm', true]);
  }
});

test('no clip: Chrome', async () => {
  const api = fakeApi({ transcript: 'x' });
  const { cv } = voice(api);
  const h = await cv.resolve({ blob: null, chromeText: CONFIDENT, alts: [], engineMode: 'idle' });
  assert.equal(h.engine, 'chrome');
  assert.equal(api.calls.length, 0);
});

test('Groq Whisper with no Gemini parse: the rules parse its transcript, labelled with the ear', async () => {
  const { cv } = voice(fakeApi({ transcript: CONFIDENT, intent: null, source: 'groq-whisper' }));
  const h = await cv.resolve({ blob, chromeText: 'hmm', alts: [], engineMode: 'idle' });
  assert.equal(h.engine, 'groq-whisper');
  assert.equal(h.parsed.intent, 'credit');
  assert.equal(h.parsed.source, 'groq-whisper');
});

test('a weak cloud parse loses to a confident rules reading of the same transcript', async () => {
  const { cv } = voice(fakeApi({ transcript: CONFIDENT, intent: 'unknown', confidence: 0.2, source: 'gemini-audio' }));
  const h = await cv.resolve({ blob, chromeText: 'hmm', alts: [], engineMode: 'idle' });
  assert.equal(h.parsed.intent, 'credit');
  assert.equal(h.parsed.source, 'gemini-audio', 'still labelled with the ear that heard it');
});

test('two failures in a row skip the cloud for 5 minutes; one success resets', async () => {
  let t = 0;
  const { cv } = voice(fakeApi(null), { now: () => t });
  assert.equal(cv.available(), true);
  await cv.resolve({ blob, chromeText: 'hmm', engineMode: 'idle' });
  await sleep(0);
  assert.equal(cv.available(), true);
  await cv.resolve({ blob, chromeText: 'hmm', engineMode: 'idle' });
  await sleep(0);
  assert.equal(cv.available(), false);
  assert.equal(cv.skipping(), true);
  t += 5 * 60 * 1000;
  assert.equal(cv.available(), true);
});

test('2G or the owner choosing "Phone first" (enabled false) means no cloud', () => {
  assert.equal(voice(fakeApi(null), { connection: { effectiveType: '2g' } }).cv.available(), false);
  assert.equal(voice(fakeApi(null), { enabled: false }).cv.available(), false);
});

test('a cloud-heard command saves with its ear as the parser and the right balance', async () => {
  const store = createStore({ backend: mem() });
  const engine = createEngine({ store, parse: async () => { throw new Error('not used'); } });
  const { cv } = voice(fakeApi({ transcript: 'Ravi paid 300', intent: 'payment', customer: 'Ravi', items: [], amount: 300,
    method: 'cash', confidence: 0.92, source: 'groq-whisper' }), { store });
  const ravi = store.state.customers.find((c) => /ravi/i.test(c.name));
  const before = store.balance(ravi.id);
  const h = await cv.resolve({ blob, chromeText: 'robbie paid 300', alts: [], engineMode: 'idle' });
  const r = await engine.handle(h.text, { source: 'earpiece', parsed: h.parsed });
  assert.equal(r.status, 'pending');
  const s = await engine.handle('sari');
  assert.equal(s.entry.parser, 'groq-whisper');
  assert.equal(store.balance(ravi.id), before - 300);
});
