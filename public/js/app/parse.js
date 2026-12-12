// The parser the engine uses: the rule parser always runs; Gemini is asked when the server has a key,
// and the more confident result is kept (core/policy.js). Any Gemini failure silently leaves the rules.

import { pickParse, isConfident } from '../core/policy.js';
import { catalogueFor } from '../adapters/api.js';

/**
 * When the rules already understood the command, Gemini gets `budgetMs` to improve on them; after that the
 * rules answer at once (they are what a Gemini failure would give anyway). When the rules are unsure, the
 * parser keeps waiting for Gemini up to the API timeout and calls `onSlow` once, so the screen can say so.
 * @param {{ parseRules: (text: string, state: any) => any, api: { parse(text: string, catalogue: any): Promise<any> },
 *   getState: () => any, llmOn: () => boolean, budgetMs?: number, onSlow?: () => void }} deps
 * @returns {(text: string) => Promise<any>}
 */
export function createHybridParser({ parseRules, api, getState, llmOn, budgetMs = 2500, onSlow = () => {} }) {
  return async (text) => {
    const state = getState();
    const rules = parseRules(text, state);
    if (!llmOn()) return rules;
    const asked = api.parse(text, catalogueFor(state));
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
}

const LATE = Symbol('late');
