// Voice-note bills: Gemini text-to-speech → a WAV file the phone shares to WhatsApp.
// Current Gemini TTS models return a complete WAV for generateContent; older ones return raw
// 16-bit PCM (audio/L16), which is wrapped in a WAV header here.

import { GEMINI_API_KEY } from './gemini.js';

export const TTS_MODEL = (process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-lite-tts').trim();
export const TTS_VOICE = (process.env.GEMINI_TTS_VOICE || 'Kore').trim();
export const TTS_MAX_CHARS = 600;
const LANG_CODE = { en: 'en-IN', ta: 'ta-IN', hi: 'hi-IN' };

/** Wrap mono 16-bit little-endian PCM in a 44-byte WAV header. */
export function pcmToWav(pcm, sampleRate = 24000) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'ascii');
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVE', 8, 'ascii');
  h.write('fmt ', 12, 'ascii');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36, 'ascii');
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

export async function callGeminiTts({
  text, lang, fetch = globalThis.fetch, apiKey = GEMINI_API_KEY, model = TTS_MODEL, voice = TTS_VOICE, timeoutMs = 20000,
}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: String(text).slice(0, TTS_MAX_CHARS) }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { languageCode: LANG_CODE[lang] || 'en-IN', voiceConfig: { voice } },
        },
      }),
    });
    if (!res.ok) throw new Error(`Gemini TTS HTTP ${res.status}`);
    const data = await res.json();
    const part = data?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData || p.inline_data);
    const inline = part && (part.inlineData || part.inline_data);
    if (!inline || !inline.data) throw new Error('no audio in response');
    const buf = Buffer.from(inline.data, 'base64');
    if (buf.toString('ascii', 0, 4) === 'RIFF') return buf;
    const rate = Number((/rate=(\d+)/i.exec(inline.mimeType || inline.mime_type || '') || [])[1]) || 24000;
    return pcmToWav(buf, rate);
  } finally {
    clearTimeout(timer);
  }
}
