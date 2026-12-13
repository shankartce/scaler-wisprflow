// The Munshi server's HTTP API, behind an injected `fetch` so it runs under `node --test`.
// Every call that feeds the voice pipeline resolves to null on failure: the rule parser stays in charge.

const CONFIG_KEY = 'bolkhata.config';

/**
 * What the LLM is told about the shop: names, honorifics, aliases and units only (no phones, no balances).
 * @param {{ customers: any[], items: any[] }} state
 */
export function catalogueFor(state) {
  return {
    customers: state.customers.map((c) => ({ name: c.name, honorific: c.honorific })),
    items: state.items.map((i) => ({ name: i.name, aliases: i.aliases, unit: i.unit })),
  };
}

/** @param {Blob} blob */
async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/**
 * @param {{ fetch: typeof globalThis.fetch, storage: { getItem(k: string): string|null, setItem(k: string, v: string): void },
 *   parseTimeoutMs?: number, audioTimeoutMs?: number }} deps
 */
export function createApi({ fetch, storage, parseTimeoutMs = 7000, audioTimeoutMs = 9000 }) {
  /** POST JSON with a timeout. Resolves the parsed body, or null on a timeout, a non-2xx or any error. */
  async function postJson(url, body, timeoutMs) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify(body),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    /** Server config (Supabase URL + anon key), cached so a pilot phone can boot offline. */
    async config() {
      try {
        const res = await fetch('/api/config');
        const cfg = await res.json();
        try { storage.setItem(CONFIG_KEY, JSON.stringify(cfg)); } catch { /* storage full: use it this time anyway */ }
        return cfg;
      } catch {
        try { return JSON.parse(storage.getItem(CONFIG_KEY) || '{}'); } catch { return {}; }
      }
    },

    /**
     * Whether the server parses with Gemini, and which cloud ear hears clips (`stt`). Null when the server can't be
     * reached (the caller keeps its state). A server from before `stt` existed hears clips with Gemini when it has a key.
     * @returns {Promise<{ llm: boolean, model: string|null, stt: 'gemini'|'groq'|'off' } | null>}
     */
    async health() {
      try {
        const h = await (await fetch('/api/health')).json();
        const stt = ['gemini', 'groq', 'off'].includes(h.stt) ? h.stt : h.llm === 'gemini' ? 'gemini' : 'off';
        return { llm: h.llm === 'gemini', model: h.model ?? null, stt };
      } catch {
        return null;
      }
    },

    /** Gemini text parse. */
    parse(transcript, catalogue) {
      return postJson('/api/parse', { transcript, ...catalogue }, parseTimeoutMs);
    },

    /** Gemini audio → transcript + parse. */
    async transcribe(blob, catalogue) {
      let audio;
      try { audio = await blobToBase64(blob); } catch { return null; }
      return postJson('/api/transcribe-parse', { audio, mimeType: blob.type, ...catalogue }, audioTimeoutMs);
    },

    /** Voice-note bill as WAV. Throws on a refusal, so the caller can say the voice note is unavailable. */
    async tts({ text, lang }) {
      const res = await fetch('/api/tts', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, lang }),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.blob();
    },
  };
}
