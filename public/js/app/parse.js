// The parser the engine uses: the rule parser always runs; Gemini is asked when the server has a key,
// and the more confident result is kept (core/policy.js). Any Gemini failure silently leaves the rules.

import { pickParse, isConfident } from '../core/policy.js';
import { catalogueFor } from '../adapters/api.js';

/**
 * When the rules already understood the command, Gemini gets `budgetMs` to improve on them; after that the
 * rules answer at once (they are what a Gemini failure would give anyway). When the rules are unsure, the
 * parser keeps waiting for Gemini up to the API timeout and calls `onSlow` once, so the screen can say so.
 * Slow network: after FAILS_TO_SKIP Gemini failures in a row (the adapter resolves null on a timeout or error), or
 * while `connection.effectiveType` is 2g, Gemini is skipped for SKIP_MS and the rules answer at once. One success
 * resets the count. `skipping()` tells Settings.
 * @param {{ parseRules: (text: string, state: any) => any, api: { parse(text: string, catalogue: any): Promise<any> },
 *   getState: () => any, llmOn: () => boolean, budgetMs?: number, onSlow?: () => void,
 *   now?: () => number, connection?: { effectiveType?: string } | null }} deps
 * @returns {((text: string) => Promise<any>) & { skipping: () => boolean }}
 */
export function createHybridParser({ parseRules, api, getState, llmOn, budgetMs = 2500, onSlow = () => {},
  now = Date.now, connection = null }) {
  const { skipping, record } = createSkipPolicy({ now, connection });
  const parse = async (/** @type {string} */ text) => {
    const state = getState();
    const rules = parseRules(text, state);
    if (!llmOn() || skipping()) return rules;
    const asked = api.parse(text, catalogueFor(state));
    asked.then(record, () => record(null));
    let timer;
    const late = new Promise((r) => { timer = setTimeout(() => r(LATE), budgetMs); });
    let out = await Promise.race([asked, late]);
    clearTimeout(timer);
    if (out === LATE) {
      if (isConfident(rules) && rules.intent !== 'name') return rules; // a bare "name" is the rules' weakest guess
      onSlow();
      out = await asked;
    }
    return out ? pickParse(rules, out) : rules;
  };
  return Object.assign(parse, { skipping });
}

/**
 * The slow-network rule shared by the text parse and cloud voice: after FAILS_TO_SKIP failures in a row (a null
 * result), or while the link reports 2G, skip the network for SKIP_MS. One success resets the count.
 * @param {{ now?: () => number, connection?: { effectiveType?: string } | null }} [deps]
 */
export function createSkipPolicy({ now = Date.now, connection = null } = {}) {
  let fails = 0;
  let skipUntil = 0;
  const slowLink = () => SLOW_TYPES.has(connection?.effectiveType ?? '');
  return {
    skipping: () => slowLink() || now() < skipUntil,
    /** @param {any} out a result, or null for a failure */
    record(out) {
      if (out) { fails = 0; return; }
      if (++fails >= FAILS_TO_SKIP) { fails = 0; skipUntil = now() + SKIP_MS; }
    },
  };
}

const LATE = Symbol('late');
export const FAILS_TO_SKIP = 2;
export const SKIP_MS = 5 * 60 * 1000;
const SLOW_TYPES = new Set(['2g', 'slow-2g']);
