// The command pipeline as a use case (no DOM): one spoken, dictated, typed or chip command goes through the
// serial queue, picks the recogniser's best guess, records the pilot "command" event and asks the engine.

import { createSerial } from '../serial.js';
import { parseRules } from '../parser.js';
import { isConfident, YES_NO_MODES } from '../core/policy.js';

const SHORT_REPLY = new Set(['confirm', 'deny', 'cancel']);

/**
 * If the recogniser's top guess makes no sense, use the first of its other guesses that does.
 * For a new command, any confident alternative. While a yes/no question is open, only a yes, no or cancel, and
 * only when the top guess is neither one nor a command (Chrome's ta-IN recogniser may put "yes" second).
 * Other mid-dialogue answers (a price, a phone number) keep the top guess.
 * @param {string} text
 * @param {string[]} alts
 * @param {any} state
 * @param {string} engineMode
 */
export function chooseInput(text, alts, state, engineMode) {
  if (!alts.length) return text;
  if (engineMode === 'idle') {
    if (isConfident(parseRules(text, state))) return text;
    return alts.find((a) => isConfident(parseRules(a, state))) ?? text;
  }
  if (!YES_NO_MODES.has(engineMode)) return text;
  const ctx = { customers: state.customers, items: state.items, expectYesNo: true };
  const top = parseRules(text, ctx);
  if (top.intent !== 'unknown' && top.intent !== 'name') return text;
  return alts.find((a) => SHORT_REPLY.has(parseRules(a, ctx).intent)) ?? text;
}

/** True when none of the texts parses confidently (then an audio clip may be sent to Gemini). */
export function isLowConfidence(texts, state) {
  return !texts.some((t) => t && isConfident(parseRules(t, state)));
}

/**
 * @typedef {{ alts?: string[], fromMic?: boolean, source?: string, parsed?: any,
 *   fixes?: Array<{ from: string, to: string }>,
 *   voice?: { engine: string, latencyMs: number, fellBack: boolean } | null }} RunOptions
 *   voice: which ear heard a spoken command (app/cloud-voice.js); kept on the phone's command event.
 * @param {{ engine: { mode: string, handle(text: string, opts?: any): Promise<any> }, store: any,
 *   before?: (cmd: { text: string, fromMic: boolean, source: string }) => void, onReply?: (reply: any) => void,
 *   onMissed?: (m: { heard: string, top: string, alts: string[], mode: string, lang: string, engine?: string }) => void,
 *   intercept?: (text: string) => any }} deps  intercept: a screen's own voice commands (the reminder queue); a
 *   reply object handles the command there, null passes it to the engine.
 */
export function createCommandRunner({ engine, store, before = () => {}, onReply = () => {}, onMissed = () => {}, intercept = () => null }) {
  const serial = createSerial();

  /** @param {string} text @param {RunOptions} [opts] */
  async function runNow(text, { alts = [], fromMic = false, source = fromMic ? 'earpiece' : 'typed', parsed = null, fixes = [], voice = null } = {}) {
    before({ text, fromMic, source });
    const own = engine.mode === 'idle' ? intercept(text) : null;
    if (own) { own.heard = text; onReply(own); return own; }
    const mode = engine.mode;
    const input = chooseInput(text, alts, store.state, mode);
    if (engine.mode === 'idle' && store.mode === 'pilot') store.addEvent({ type: 'command', source, ...(voice ? { voice } : {}) });
    const reply = await engine.handle(input, { source, ...(parsed ? { parsed } : {}), ...(fixes.length ? { fixes } : {}) });
    reply.heard = input;
    if (reply.status === 'error' || reply.missed) onMissed({ heard: input, top: text, alts, mode, lang: reply.lang || 'en', ...(voice ? { engine: voice.engine } : {}) });
    onReply(reply);
    return reply;
  }

  return {
    /** Commands are queued: one finishes (reply shown) before the next one starts. */
    run: (text, opts) => serial(() => runNow(text, opts)),
  };
}
