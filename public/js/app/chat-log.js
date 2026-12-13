// Today's conversation with Munshi, kept on this phone only (never synced): what the owner said and what Munshi
// answered, so the home screen reads like a chat and survives a reload. A new local day starts a fresh thread.
// The ledger itself is unaffected: entries are saved by the engine and the store, as before.

const KEY = 'bolkhata.chat';
export const CHAT_KEPT = 200;

// The reply fields a chat bubble shows. Everything else the engine returns stays out of storage.
const REPLY_FIELDS = ['status', 'text', 'en', 'lang', 'mode', 'draft', 'list', 'link', 'links', 'chips', 'editable'];

/**
 * @typedef {{ id: string, role: 'owner' | 'munshi', ts: number, text?: string, source?: string, reply?: any,
 *   settled?: boolean }} ChatMessage
 */

/** The local calendar day of `ts`, e.g. '2026-12-13'. */
export function dayKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** @param {any} reply */
function trim(reply) {
  /** @type {any} */
  const out = {};
  for (const k of REPLY_FIELDS) if (reply[k] != null) out[k] = reply[k];
  if (reply.entry) out.entry = { id: reply.entry.id }; // enough for the Undo button
  return out;
}

/**
 * @param {{ storage?: { getItem(k: string): string | null, setItem(k: string, v: string): void } | null,
 *   now?: () => number }} [deps]
 */
export function createChatLog({ storage = null, now = Date.now } = {}) {
  let day = dayKey(now());
  /** @type {ChatMessage[]} */
  let messages = [];
  let seq = 0;
  try {
    const saved = JSON.parse((storage && storage.getItem(KEY)) || 'null');
    if (saved && saved.day === day && Array.isArray(saved.messages)) messages = saved.messages;
  } catch { messages = []; }

  const save = () => { try { storage && storage.setItem(KEY, JSON.stringify({ day, messages })); } catch { /* memory only */ } };
  /** @param {Omit<ChatMessage, 'id' | 'ts'>} m */
  const push = (m) => {
    const ts = now();
    const msg = /** @type {ChatMessage} */ ({ id: `${ts.toString(36)}-${(seq++).toString(36)}`, ts, ...m });
    messages.push(msg);
    if (messages.length > CHAT_KEPT) messages = messages.slice(-CHAT_KEPT);
    save();
    return msg;
  };

  return {
    /** What the owner said or typed. `source`: earpiece | wispr | typed | chip. */
    addOwner: (/** @type {string} */ text, /** @type {string} */ source) => push({ role: 'owner', text, source }),
    /** Munshi's answer. An earlier question still open is now answered, so its bubble loses its buttons. */
    addMunshi(/** @type {any} */ reply) {
      for (const m of messages) if (m.role === 'munshi' && m.reply.status === 'pending' && !m.settled) m.settled = true;
      return push({ role: 'munshi', reply: trim(reply) });
    },
    /** Oldest first. */
    list: () => [...messages],
    /** Start a fresh thread when the local day has changed. True when it did. */
    rollover() {
      const today = dayKey(now());
      if (today === day) return false;
      day = today; messages = []; save();
      return true;
    },
    clear() { messages = []; save(); },
  };
}
