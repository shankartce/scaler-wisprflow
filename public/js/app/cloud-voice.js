// Cloud voice (no DOM): the recorded clip is the primary ear for a spoken command. Gemini audio (or Groq Whisper,
// chosen on the server) hears it; Chrome's own transcript is the fallback when the cloud is off, slow or fails.
// Quick yes/no replies stay on Chrome unless it heard something unclear.

import { parseRules } from '../parser.js';
import { isConfident, pickParse, YES_NO_MODES } from '../core/policy.js';
import { catalogueFor } from '../adapters/api.js';
import { chooseInput } from './record-command.js';
import { createSkipPolicy } from './parse.js';

const SHORT_REPLY = new Set(['confirm', 'deny', 'cancel']);
const LATE = Symbol('late');

/**
 * Should this utterance's clip go to the cloud? In a yes/no step, not when Chrome (or one of its alternatives)
 * heard a clear yes, no or cancel: that answer is instant and already reliable. Everything else does.
 * @param {{ engineMode: string, chromeText: string, alts?: string[], state: any }} o
 */
export function wantsCloud({ engineMode, chromeText, alts = [], state }) {
  if (!YES_NO_MODES.has(engineMode)) return true;
  const input = chooseInput(chromeText || '', alts, state, engineMode);
  const ctx = { customers: state.customers, items: state.items, expectYesNo: true };
  return !SHORT_REPLY.has(parseRules(input || '', ctx).intent);
}

/** Chrome's text is good enough to answer without waiting for a late cloud reply (a bare name is not). */
function chromeIsConfident(text, alts, state, engineMode) {
  if (!text) return false;
  const p = parseRules(chooseInput(text, alts, state, engineMode), state);
  return isConfident(p) && p.intent !== 'name';
}

/**
 * @typedef {{ text: string, parsed: any, engine: 'gemini-audio'|'groq-whisper'|'chrome', latencyMs: number,
 *   fellBack: boolean }} Heard
 * @param {{ api: { transcribe(blob: Blob, catalogue: any): Promise<any> }, getState: () => any,
 *   enabled: () => boolean, budgetMs?: number, now?: () => number,
 *   connection?: { effectiveType?: string } | null, onSlow?: () => void }} deps
 *   enabled: the server has a voice provider, the owner chose "Accurate (online)" and the phone is online.
 */
export function createCloudVoice({ api, getState, enabled, budgetMs = 3000, now = Date.now, connection = null, onSlow = () => {} }) {
  const policy = createSkipPolicy({ now, connection });

  /**
   * Turn one recording into the text to run. `blob` is the clip (null when none was recorded).
   * @param {{ blob: Blob|null, chromeText: string, alts?: string[], engineMode: string }} o
   * @returns {Promise<Heard>}
   */
  async function resolve({ blob, chromeText, alts = [], engineMode }) {
    const t0 = now();
    const state = getState();
    /** @returns {Heard} */
    const chrome = () => ({ text: chromeText, parsed: null, engine: 'chrome', latencyMs: now() - t0, fellBack: true });
    if (!blob) return chrome();
    const asked = Promise.resolve()
      .then(() => api.transcribe(blob, catalogueFor(state)))
      .then((r) => (r && typeof r.transcript === 'string' && r.transcript.trim() ? r : null), () => null);
    asked.then((r) => policy.record(r));
    let timer;
    const late = new Promise((r) => { timer = setTimeout(() => r(LATE), budgetMs); });
    let out = await Promise.race([asked, late]);
    clearTimeout(timer);
    if (out === LATE) {
      if (chromeIsConfident(chromeText, alts, state, engineMode)) return chrome();
      onSlow();
      out = await asked;
    }
    if (!out) return chrome();
    const text = out.transcript.trim();
    const engine = out.source === 'groq-whisper' ? 'groq-whisper' : 'gemini-audio';
    // A command parse is used only for a new command; the engine reads mid-dialogue answers as text. The rules
    // also read the cloud's transcript and the more confident parse wins (as in app/parse.js); either way the
    // entry is labelled with the ear that heard it. Whisper without a Gemini key returns no intent at all.
    let parsed = null;
    if (engineMode === 'idle') {
      const rules = parseRules(text, state);
      parsed = out.intent ? pickParse(rules, { ...out }) : rules;
      if (parsed === rules) parsed = { ...rules, source: engine };
    }
    return { text, parsed, engine, latencyMs: now() - t0, fellBack: false };
  }

  return {
    /** Whether a new recording should capture a clip for the cloud. */
    available: () => enabled() && !policy.skipping(),
    /** True while the slow-network rule is skipping the cloud (Settings says so). */
    skipping: policy.skipping,
    resolve,
  };
}
