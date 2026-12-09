import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi, catalogueFor } from '../public/js/adapters/api.js';
import { createHybridParser } from '../public/js/app/parse.js';
import { createStore } from '../public/js/data.js';
import { parseRules } from '../public/js/parser.js';

const demo = () => createStore({ backend: { load: () => null, save: () => {} } });
const memStorage = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };
const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, blob: async () => new Blob(['wav']) });

/** A fake fetch that answers from a table of handlers and records every call. */
function fakeFetch(handler) {
  const calls = [];
  const fn = async (url, opts = {}) => { calls.push({ url, opts, body: opts.body ? JSON.parse(opts.body) : null }); return handler(url, opts); };
  fn.calls = calls;
  return fn;
}

test('config caches on success and falls back to the cache offline', async () => {
  const storage = memStorage();
  const online = createApi({ fetch: fakeFetch(() => json(200, { supabaseUrl: 'https://x' })), storage });
  assert.deepEqual(await online.config(), { supabaseUrl: 'https://x' });
  assert.equal(storage.getItem('bolkhata.config'), '{"supabaseUrl":"https://x"}');
  const offline = createApi({ fetch: fakeFetch(() => { throw new Error('offline'); }), storage });
  assert.deepEqual(await offline.config(), { supabaseUrl: 'https://x' });
  const fresh = createApi({ fetch: fakeFetch(() => { throw new Error('offline'); }), storage: memStorage() });
  assert.deepEqual(await fresh.config(), {});
});

test('health reports whether the llm is on, and null when the server is unreachable', async () => {
  const on = createApi({ fetch: fakeFetch(() => json(200, { llm: 'gemini', model: 'm' })), storage: memStorage() });
  assert.deepEqual(await on.health(), { llm: true, model: 'm' });
  const off = createApi({ fetch: fakeFetch(() => { throw new Error('x'); }), storage: memStorage() });
  assert.equal(await off.health(), null);
});

test('parse returns null on 429, 502 and a throw', async () => {
  for (const h of [() => json(429, {}), () => json(502, {}), () => { throw new Error('net'); }]) {
    const api = createApi({ fetch: fakeFetch(h), storage: memStorage() });
    assert.equal(await api.parse('x', { customers: [], items: [] }), null);
  }
  const ok = createApi({ fetch: fakeFetch(() => json(200, { intent: 'credit', confidence: 0.9 })), storage: memStorage() });
  assert.deepEqual(await ok.parse('x', { customers: [], items: [] }), { intent: 'credit', confidence: 0.9 });
});

test('parse times out and returns null', async () => {
  const hang = fakeFetch((url, opts) => new Promise((_, reject) => {
    opts.signal.addEventListener('abort', () => reject(new Error('aborted')));
  }));
  const api = createApi({ fetch: hang, storage: memStorage(), parseTimeoutMs: 20 });
  assert.equal(await api.parse('x', { customers: [], items: [] }), null);
});

test('transcribe posts base64 audio and the catalogue', async () => {
  const f = fakeFetch(() => json(200, { transcript: 'hi', intent: 'credit' }));
  const api = createApi({ fetch: f, storage: memStorage() });
  const cat = { customers: [{ name: 'Ravi', honorific: 'anna' }], items: [] };
  const r = await api.transcribe(new Blob([Uint8Array.of(1, 2, 3)], { type: 'audio/webm' }), cat);
  assert.equal(r.transcript, 'hi');
  assert.equal(f.calls[0].url, '/api/transcribe-parse');
  assert.equal(f.calls[0].body.audio, 'AQID');
  assert.equal(f.calls[0].body.mimeType, 'audio/webm');
  assert.deepEqual(f.calls[0].body.customers, cat.customers);
  const failing = createApi({ fetch: fakeFetch(() => json(502, {})), storage: memStorage() });
  assert.equal(await failing.transcribe(new Blob([Uint8Array.of(1)]), cat), null);
});

test('tts returns the audio and throws on a refusal', async () => {
  const api = createApi({ fetch: fakeFetch(() => json(200, {})), storage: memStorage() });
  assert.ok((await api.tts({ text: 'x', lang: 'ta' })) instanceof Blob);
  const refused = createApi({ fetch: fakeFetch(() => json(429, {})), storage: memStorage() });
  await assert.rejects(refused.tts({ text: 'x', lang: 'ta' }));
});

test('catalogueFor sends names, honorifics, aliases and units only', () => {
  const cat = catalogueFor(demo().state);
  assert.equal(cat.customers.length, 5);
  assert.equal(cat.items.length, 15);
  assert.deepEqual(Object.keys(cat.customers[0]).sort(), ['honorific', 'name']);
  assert.deepEqual(Object.keys(cat.items[0]).sort(), ['aliases', 'name', 'unit']);
});

test('hybrid parser: no key means no fetch and the rules parse', async () => {
  const store = demo();
  const f = fakeFetch(() => json(200, { intent: 'credit', confidence: 1 }));
  const parse = createHybridParser({ parseRules, api: createApi({ fetch: f, storage: memStorage() }), getState: () => store.state, llmOn: () => false });
  const text = 'Ravi 500 kuduthaan';
  assert.deepEqual(await parse(text), parseRules(text, store.state));
  assert.equal(f.calls.length, 0);
});

test('hybrid parser: an llm failure silently returns the rules parse', async () => {
  const store = demo();
  const f = fakeFetch(() => json(429, {}));
  const parse = createHybridParser({ parseRules, api: createApi({ fetch: f, storage: memStorage() }), getState: () => store.state, llmOn: () => true });
  const text = 'Lakshmi akka, two kilo ponni rice, one Aavin milk, udhaar';
  assert.deepEqual(await parse(text), parseRules(text, store.state));
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].body.transcript, text);
  assert.equal(f.calls[0].body.customers.length, 5);
});

test('hybrid parser: a more confident llm parse is used', async () => {
  const store = demo();
  const llm = { intent: 'credit', customer: 'Ravi', items: [], amount: 50, confidence: 0.99 };
  const parse = createHybridParser({ parseRules, api: createApi({ fetch: fakeFetch(() => json(200, { ...llm })), storage: memStorage() }), getState: () => store.state, llmOn: () => true });
  const out = await parse('mumble mumble');
  assert.equal(out.customer, 'Ravi');
  assert.equal(out.confidence, 0.99);
});
