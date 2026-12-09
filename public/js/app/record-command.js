// The command pipeline as a use case (no DOM): one spoken, dictated, typed or chip command goes through the
// serial queue, picks the recogniser's best guess, records the pilot "command" event and asks the engine.

import { createSerial } from '../serial.js';
import { parseRules } from '../parser.js';
import { isConfident } from '../core/policy.js';

/**
 * If the recogniser's top guess makes no sense, use the first of its other guesses that does.
 * Only for a new command: mid-dialogue ("sari", a price, a phone number) the top guess is kept.
 * @param {string} text
 * @param {string[]} alts
 * @param {any} state
 * @param {string} engineMode
 */
export function chooseInput(text, alts, state, engineMode) {
  if (engineMode !== 'idle' || !alts.length || isConfident(parseRules(text, state))) return text;
  return alts.find((a) => isConfident(parseRules(a, state))) ?? text;
}

/** True when none of the texts parses confidently (then an audio clip may be sent to Gemini). */
export function isLowConfidence(texts, state) {
  return !texts.some((t) => t && isConfident(parseRules(t, state)));
}

/**
 * @typedef {{ alts?: string[], fromMic?: boolean, source?: string, parsed?: any }} RunOptions
 * @param {{ engine: { mode: string, handle(text: string, opts?: any): Promise<any> }, store: any,
 *   before?: (cmd: { text: string, fromMic: boolean, source: string }) => void, onReply?: (reply: any) => void }} deps
 */
export function createCommandRunner({ engine, store, before = () => {}, onReply = () => {} }) {
  const serial = createSerial();

  /** @param {string} text @param {RunOptions} [opts] */
  async function runNow(text, { alts = [], fromMic = false, source = fromMic ? 'earpiece' : 'typed', parsed = null } = {}) {
    before({ text, fromMic, source });
    const input = chooseInput(text, alts, store.state, engine.mode);
    if (engine.mode === 'idle' && store.mode === 'pilot') store.addEvent({ type: 'command', source });
    const reply = await engine.handle(input, parsed ? { source, parsed } : { source });
    reply.heard = input;
    onReply(reply);
    return reply;
  }

  return {
    /** Commands are queued: one finishes (reply shown) before the next one starts. */
    run: (text, opts) => serial(() => runNow(text, opts)),
  };
}
