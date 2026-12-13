import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { callGroqWhisper, whisperPrompt, clipName, PROMPT_MAX_CHARS, GROQ_URL } from '../server/groq.js';
import { resolveStt, transcribeClip } from '../server/stt.js';
import { callGeminiAudio, thinkingFor } from '../server/gemini.js';

const base = { audioBase64: Buffer.from('fake-audio').toString('base64'), mimeType: 'audio/webm;codecs=opus',
  customers: [{ name: 'Lakshmi', honorific: 'akka' }, { name: 'முருகன்' }], items: [{ name: 'Ponni rice', aliases: ['ponni', 'arisi', 'x'], unit: 'kg' }],
  apiKey: 'k', model: 'whisper-large-v3-turbo' };
const ok = (obj) => ({ ok: true, status: 200, json: async () => obj });

test('whisper request: multipart with model, prompt, json format, file named by container, bearer key', async () => {
  let seen;
  const fetch = async (url, init) => { seen = { url, init }; return ok({ text: ' Lakshmi akka rendu kilo ponni ' }); };
  const out = await callGroqWhisper({ ...base, fetch });
  assert.deepEqual(out, { transcript: 'Lakshmi akka rendu kilo ponni' });
  assert.equal(seen.url, GROQ_URL);
  assert.equal(seen.init.headers.authorization, 'Bearer k');
  const form = seen.init.body;
  assert.equal(form.get('model'), 'whisper-large-v3-turbo');
  assert.equal(form.get('response_format'), 'json');
  assert.equal(form.get('temperature'), '0');
  assert.equal(form.get('language'), null, 'no language unless configured');
  assert.match(form.get('prompt'), /Lakshmi akka/);
  assert.match(form.get('prompt'), /Ponni rice, ponni, arisi/);
  assert.doesNotMatch(form.get('prompt'), /முருகன்/, 'native script stays out of the Latin vocabulary');
  const file = form.get('file');
  assert.equal(file.name, 'clip.webm');
  assert.equal(file.type, 'audio/webm');
  assert.equal(Buffer.from(await file.arrayBuffer()).toString(), 'fake-audio');
});

test('a language hint is sent when configured', async () => {
  let form;
  await callGroqWhisper({ ...base, language: 'ta', fetch: async (u, init) => { form = init.body; return ok({ text: 'x' }); } });
  assert.equal(form.get('language'), 'ta');
});

test('clip names follow the recorder container', () => {
  assert.equal(clipName('audio/ogg;codecs=opus'), 'clip.ogg');
  assert.equal(clipName('audio/mp4'), 'clip.m4a');
  assert.equal(clipName(''), 'clip.webm');
});

test('the prompt stays under Whisper\'s limit however big the shop is', () => {
  const customers = Array.from({ length: 300 }, (_, i) => ({ name: `Customer${i}`, honorific: 'anna' }));
  const p = whisperPrompt(customers, []);
  assert.ok(p.length <= PROMPT_MAX_CHARS, String(p.length));
  assert.match(p, /Customer0 anna/);
});

test('non-2xx, a body without text, and the timeout all throw', async () => {
  await assert.rejects(callGroqWhisper({ ...base, fetch: async () => ({ ok: false, status: 401 }) }), /Groq HTTP 401/);
  await assert.rejects(callGroqWhisper({ ...base, fetch: async () => ok({}) }), /no text/);
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const fetch = (u, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))));
    const p = callGroqWhisper({ ...base, fetch, timeoutMs: 6000 });
    mock.timers.tick(6000);
    await assert.rejects(p, /aborted/);
  } finally { mock.timers.reset(); }
});

test('provider choice: groq only when asked and keyed; Gemini otherwise; off with no keys', () => {
  assert.equal(resolveStt({ requested: 'groq', geminiOn: true, groqOn: true }), 'groq');
  assert.equal(resolveStt({ requested: 'GROQ', geminiOn: true, groqOn: false }), 'gemini', 'no Groq key: Gemini');
  assert.equal(resolveStt({ requested: '', geminiOn: true, groqOn: true }), 'gemini');
  assert.equal(resolveStt({ requested: '', geminiOn: false, groqOn: true }), 'groq', 'only a Groq key');
  assert.equal(resolveStt({ requested: 'groq', geminiOn: false, groqOn: false }), 'off');
});

const body = { audio: 'AAAA', mimeType: 'audio/webm', customers: [], items: [] };
const deps = (o = {}) => ({
  callGeminiAudio: async () => ({ intent: 'credit', transcript: 'g', source: 'gemini-audio' }),
  callGemini: async (t) => ({ intent: 'payment', amount: 300, confidence: 0.9, source: 'gemini', heard: t }),
  callGroqWhisper: async () => ({ transcript: 'Ravi paid 300' }),
  ...o,
});

test('transcribeClip: gemini hears and parses in one call', async () => {
  const out = await transcribeClip({ stt: 'gemini', llmOn: true, body, ...deps() });
  assert.equal(out.source, 'gemini-audio');
});

test('transcribeClip: groq transcribes, Gemini text parses, the ear is groq-whisper', async () => {
  const out = await transcribeClip({ stt: 'groq', llmOn: true, body, ...deps() });
  assert.equal(out.transcript, 'Ravi paid 300');
  assert.equal(out.intent, 'payment');
  assert.equal(out.heard, 'Ravi paid 300');
  assert.equal(out.source, 'groq-whisper');
});

test('transcribeClip: groq without a Gemini key, or with a Gemini failure, returns the transcript and no intent', async () => {
  assert.deepEqual(await transcribeClip({ stt: 'groq', llmOn: false, body, ...deps() }),
    { transcript: 'Ravi paid 300', intent: null, source: 'groq-whisper' });
  const failed = await transcribeClip({ stt: 'groq', llmOn: true, body, ...deps({ callGemini: async () => { throw new Error('x'); } }) });
  assert.deepEqual(failed, { transcript: 'Ravi paid 300', intent: null, source: 'groq-whisper' });
  await assert.rejects(transcribeClip({ stt: 'groq', llmOn: true, body, ...deps({ callGroqWhisper: async () => { throw new Error('Groq HTTP 500'); } }) }), /500/);
});

test('Gemini: no thinking on Flash models (latency), the default for others', async () => {
  assert.deepEqual(thinkingFor('gemini-2.5-flash'), { thinkingConfig: { thinkingBudget: 0 } });
  assert.deepEqual(thinkingFor('gemini-2.5-pro'), {});
  let cfg;
  const fetch = async (url, init) => { cfg = { url, body: JSON.parse(init.body) }; return ok({ candidates: [{ content: { parts: [{ text: '{"intent":"credit","transcript":"x"}' }] } }] }); };
  await callGeminiAudio({ audioBase64: 'AAAA', mimeType: 'audio/webm', customers: [], items: [], apiKey: 'k', model: 'gemini-2.5-flash', fetch });
  assert.equal(cfg.body.generationConfig.thinkingConfig.thinkingBudget, 0);
  assert.match(cfg.url, /gemini-2\.5-flash:generateContent/);
});
