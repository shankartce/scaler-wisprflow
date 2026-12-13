// Groq-hosted Whisper: audio clip → plain transcript (no parse; Gemini text or the phone's rules parse it).
// Chosen with STT_PROVIDER=groq. Standard library only: fetch, FormData and Blob are global in Node 18+.

export const GROQ_API_KEY = (process.env.GROQ_API_KEY || '').trim();
export const GROQ_STT_MODEL = (process.env.GROQ_STT_MODEL || 'whisper-large-v3-turbo').trim();
/** Optional ISO-639-1 hint ("ta", "hi", "en"). Unset lets Whisper detect it per clip. */
export const GROQ_STT_LANGUAGE = (process.env.GROQ_STT_LANGUAGE || '').trim();
export const GROQ_ON = GROQ_API_KEY.length > 0;
export const GROQ_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
export const STT_TIMEOUT_MS = 6000;
/** Whisper reads at most 224 prompt tokens; ~800 characters of Latin names stays under that. */
export const PROMPT_MAX_CHARS = 800;

const LEAD = 'Kirana shop udhaar book. Tanglish and Hinglish in Latin script: rendu kilo, arai kilo, ek packet, nooru rupees, sari, haan.';

/**
 * A vocabulary line that steers Whisper toward this shop's spellings (names first: they are misheard most).
 * @param {Array<{ name: string, honorific?: string }>} customers
 * @param {Array<{ name: string, aliases?: string[] }>} items
 */
export function whisperPrompt(customers = [], items = []) {
  const words = [
    ...(customers || []).map((c) => (c.honorific ? `${c.name} ${c.honorific}` : c.name)),
    ...(items || []).flatMap((i) => [i.name, ...((i.aliases || []).slice(0, 2))]),
  ].filter((w) => typeof w === 'string' && w.trim() && !/[^\x20-\x7e]/.test(w));
  let out = LEAD;
  for (const w of new Set(words)) {
    const next = `${out} ${w.trim()},`;
    if (next.length > PROMPT_MAX_CHARS) break;
    out = next;
  }
  return out.replace(/,$/, '.');
}

/** File name by container, so Groq's format sniffing matches what MediaRecorder produced. */
export function clipName(mimeType) {
  const t = String(mimeType || '').toLowerCase();
  if (t.includes('ogg')) return 'clip.ogg';
  if (t.includes('mp4') || t.includes('m4a') || t.includes('aac')) return 'clip.m4a';
  if (t.includes('wav')) return 'clip.wav';
  return 'clip.webm';
}

/**
 * Transcribe one short clip. Resolves `{ transcript }`; throws on a non-2xx, a bad body or the timeout.
 * @param {{ audioBase64: string, mimeType?: string, customers?: any[], items?: any[], apiKey?: string,
 *   model?: string, language?: string, fetch?: typeof globalThis.fetch, timeoutMs?: number }} args
 */
export async function callGroqWhisper({
  audioBase64, mimeType, customers, items,
  apiKey = GROQ_API_KEY, model = GROQ_STT_MODEL, language = GROQ_STT_LANGUAGE,
  fetch = globalThis.fetch, timeoutMs = STT_TIMEOUT_MS,
}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const type = String(mimeType || 'audio/webm').split(';')[0].trim();
    const form = new FormData();
    form.append('file', new Blob([Buffer.from(audioBase64, 'base64')], { type }), clipName(type));
    form.append('model', model);
    form.append('prompt', whisperPrompt(customers, items));
    form.append('response_format', 'json');
    form.append('temperature', '0');
    if (language) form.append('language', language);
    const res = await fetch(GROQ_URL, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { authorization: `Bearer ${apiKey}` },
      body: form,
    });
    if (!res.ok) throw new Error(`Groq HTTP ${res.status}`);
    const data = await res.json();
    if (!data || typeof data.text !== 'string') throw new Error('Groq: no text');
    return { transcript: data.text.trim().slice(0, 500) };
  } finally {
    clearTimeout(timer);
  }
}
