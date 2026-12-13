// "Not understood" log: every command Munshi answered with "Sorry, say again", kept on this phone only (last 50),
// so field staff and mentors' off-script tries become eval rows (eval/golden) in minutes. Never synced.

const KEY = 'bolkhata.missed';
export const MISSED_KEPT = 50;

/**
 * @typedef {{ ts: number, heard: string, top: string, alts: string[], mode: string, lang: string, engine?: string }} Missed
 * @param {{ storage?: { getItem(k: string): string | null, setItem(k: string, v: string): void } | null,
 *   now?: () => number }} [deps]
 */
export function createMissedLog({ storage = null, now = Date.now } = {}) {
  /** @type {Missed[]} */
  let list = [];
  try { list = JSON.parse((storage && storage.getItem(KEY)) || '[]'); } catch { list = []; }
  if (!Array.isArray(list)) list = [];
  const save = () => { try { storage && storage.setItem(KEY, JSON.stringify(list)); } catch { /* memory only */ } };
  return {
    /** @param {{ heard: string, top?: string, alts?: string[], mode?: string, lang?: string, engine?: string }} m */
    add(m) {
      /** @type {Missed} */
      const row = { ts: now(), heard: m.heard || '', top: m.top ?? m.heard ?? '', alts: m.alts || [], mode: m.mode || 'idle', lang: m.lang || 'en' };
      if (m.engine) row.engine = m.engine; // which ear heard it (chrome | gemini-audio | groq-whisper)
      list.push(row);
      if (list.length > MISSED_KEPT) list = list.slice(-MISSED_KEPT);
      save();
    },
    /** Newest first. */
    list: () => [...list].reverse(),
    clear() { list = []; save(); },
    /** One golden-row draft per line (eval/golden format, `expected` left for a person to fill in). */
    jsonl: () => list.map((m) => JSON.stringify({ utterance: m.heard, lang: m.lang, mode: m.mode === 'idle' ? undefined : m.mode, alts: m.alts, expected: {} })).join('\n'),
  };
}
