import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { callGeminiAudio } from '../server/gemini.js';
import { createClipRecorder } from '../public/js/clip.js';

const geminiReply = (obj) => ({
  ok: true, status: 200,
  json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }),
});
const base = { audioBase64: 'AAAA', mimeType: 'audio/webm;codecs=opus', customers: [{ name: 'Lakshmi', honorific: 'akka' }], items: [{ name: 'Ponni rice', aliases: ['ponni'], unit: 'kg' }], lang: 'ta', apiKey: 'k', model: 'm' };

test('audio request sends inline_data with the bare mime type plus the parse prompt', async () => {
  let body;
  const fetch = async (url, init) => { body = JSON.parse(init.body); return geminiReply({ intent: 'credit', transcript: 'x', confidence: 0.9 }); };
  await callGeminiAudio({ ...base, fetch });
  const parts = body.contents[0].parts;
  const audio = parts.find((p) => p.inline_data);
  assert.equal(audio.inline_data.mime_type, 'audio/webm');
  assert.equal(audio.inline_data.data, 'AAAA');
  const text = parts.find((p) => p.text).text;
  assert.match(text, /Lakshmi \(akka\)/);
  assert.match(text, /"transcript"/);
  assert.match(text, /Latin script/);
});

test('response with transcript maps to source gemini-audio', async () => {
  const fetch = async () => geminiReply({ intent: 'credit', customer: 'Lakshmi akka', items: [{ name: 'Ponni rice', qty: 2, unit: 'kg' }], transcript: ' Lakshmi akka rendu kilo ponni ', confidence: 0.92 });
  const out = await callGeminiAudio({ ...base, fetch });
  assert.equal(out.source, 'gemini-audio');
  assert.equal(out.transcript, 'Lakshmi akka rendu kilo ponni');
  assert.equal(out.intent, 'credit');
  assert.deepEqual(out.items, [{ name: 'Ponni rice', qty: 2, unit: 'kg' }]);
});

test('an invented amount on a credit with items still goes through sanitize', async () => {
  const fetch = async () => geminiReply({ intent: 'credit', customer: 'Lakshmi', items: [{ name: 'Ponni rice', qty: 2, unit: 'kilo' }], amount: '142', transcript: 't', confidence: 2 });
  const out = await callGeminiAudio({ ...base, fetch });
  assert.equal(out.amount, 142);
  assert.equal(out.items[0].unit, null, 'unknown units are dropped');
  assert.equal(out.confidence, 1, 'confidence clamped');
});

test('a missing transcript becomes an empty string and unknown intent stays unknown', async () => {
  const out = await callGeminiAudio({ ...base, fetch: async () => geminiReply({ intent: 'dance' }) });
  assert.equal(out.transcript, '');
  assert.equal(out.intent, 'unknown');
});

test('aborts after 6000 ms', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const fetch = (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))));
    const p = callGeminiAudio({ ...base, fetch });
    mock.timers.tick(5999);
    let settled = false; p.catch(() => {}).finally(() => { settled = true; });
    await Promise.resolve();
    assert.equal(settled, false);
    mock.timers.tick(1);
    await assert.rejects(p, /aborted/);
  } finally { mock.timers.reset(); }
});

test('HTTP failure throws', async () => {
  await assert.rejects(callGeminiAudio({ ...base, fetch: async () => ({ ok: false, status: 500 }) }), /HTTP 500/);
});

// ---------------------------------------------------------------- clip recorder (browser)
function fakeMedia() {
  const log = [];
  const track = { stop: () => log.push('track.stop') };
  const stream = { getTracks: () => [track] };
  class FakeRecorder {
    static isTypeSupported(t) { return t === 'audio/webm;codecs=opus'; }
    constructor(s, opts) { this.stream = s; this.mimeType = opts.mimeType; this.state = 'inactive'; log.push('new ' + opts.mimeType); }
    start() { this.state = 'recording'; log.push('start'); }
    stop() {
      this.state = 'inactive';
      this.ondataavailable({ data: new Blob(['abc'], { type: this.mimeType }) });
      this.onstop();
    }
  }
  return { log, getUserMedia: async (c) => { log.push('gum ' + JSON.stringify(c)); return stream; }, MediaRecorder: FakeRecorder };
}

test('clip recorder records opus webm and releases the mic on stop', async () => {
  const m = fakeMedia();
  const clip = createClipRecorder({ getUserMedia: m.getUserMedia, MediaRecorder: m.MediaRecorder });
  assert.equal(await clip.stop(), null, 'stop before start gives null');
  await clip.start();
  assert.equal(clip.active, true);
  const blob = await clip.stop();
  assert.equal(clip.active, false);
  assert.equal(blob.size, 3);
  assert.equal(blob.type, 'audio/webm;codecs=opus');
  assert.ok(m.log.includes('track.stop'));
  assert.ok(m.log.includes('new audio/webm;codecs=opus'));
});

test('clip recorder start failure leaves it inactive', async () => {
  const clip = createClipRecorder({ getUserMedia: async () => { throw new Error('busy'); }, MediaRecorder: fakeMedia().MediaRecorder });
  await assert.rejects(clip.start(), /busy/);
  assert.equal(clip.active, false);
});
