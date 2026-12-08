import test from 'node:test';
import assert from 'node:assert/strict';
import { pcmToWav, callGeminiTts, TTS_VOICE } from '../server/tts.js';

test('pcmToWav writes a 44-byte mono 16-bit header', () => {
  const pcm = Buffer.alloc(4800, 1);
  const wav = pcmToWav(pcm);
  assert.equal(wav.length, 44 + 4800);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  assert.equal(wav.readUInt32LE(4), 36 + 4800);
  assert.equal(wav.readUInt16LE(22), 1, 'mono');
  assert.equal(wav.readUInt32LE(24), 24000, 'sample rate');
  assert.equal(wav.readUInt32LE(28), 48000, 'byte rate');
  assert.equal(wav.readUInt16LE(34), 16, 'bits per sample');
  assert.equal(wav.toString('ascii', 36, 40), 'data');
  assert.equal(wav.readUInt32LE(40), 4800, 'data length = PCM length');
});

const audioReply = (mimeType, buf) => ({
  ok: true, status: 200,
  json: async () => ({ candidates: [{ content: { parts: [{ inlineData: { mimeType, data: buf.toString('base64') } }] } }] }),
});

test('callGeminiTts asks for AUDIO in the customer language and wraps raw L16 PCM', async () => {
  let req;
  const fetch = async (url, init) => { req = { url, body: JSON.parse(init.body), headers: init.headers }; return audioReply('audio/L16;codec=pcm;rate=16000', Buffer.alloc(100)); };
  const wav = await callGeminiTts({ text: 'வணக்கம்', lang: 'ta', fetch, apiKey: 'k', model: 'tts-model' });
  assert.match(req.url, /models\/tts-model:generateContent$/);
  assert.equal(req.headers['x-goog-api-key'], 'k');
  assert.deepEqual(req.body.generationConfig.responseModalities, ['AUDIO']);
  assert.equal(req.body.generationConfig.speechConfig.languageCode, 'ta-IN');
  assert.equal(req.body.generationConfig.speechConfig.voiceConfig.voice, TTS_VOICE);
  assert.equal(req.body.contents[0].parts[0].text, 'வணக்கம்');
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.readUInt32LE(24), 16000, 'rate taken from the mime type');
  assert.equal(wav.length, 144);
});

test('callGeminiTts passes a WAV response through unchanged', async () => {
  const already = pcmToWav(Buffer.alloc(10));
  const out = await callGeminiTts({ text: 'hi', lang: 'en', fetch: async () => audioReply('audio/wav', already), apiKey: 'k' });
  assert.deepEqual(out, already);
});

test('callGeminiTts throws on HTTP failure or missing audio', async () => {
  await assert.rejects(callGeminiTts({ text: 'x', lang: 'en', apiKey: 'k', fetch: async () => ({ ok: false, status: 429 }) }), /HTTP 429/);
  await assert.rejects(callGeminiTts({ text: 'x', lang: 'en', apiKey: 'k', fetch: async () => ({ ok: true, json: async () => ({ candidates: [] }) }) }), /no audio/);
});
