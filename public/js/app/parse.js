// The parser the engine uses: the rule parser always runs; Gemini is asked when the server has a key,
// and the more confident result is kept (core/policy.js). Any Gemini failure silently leaves the rules.

import { pickParse } from '../core/policy.js';
import { catalogueFor } from '../adapters/api.js';

/**
 * @param {{ parseRules: (text: string, state: any) => any, api: { parse(text: string, catalogue: any): Promise<any> },
 *   getState: () => any, llmOn: () => boolean }} deps
 * @returns {(text: string) => Promise<any>}
 */
export function createHybridParser({ parseRules, api, getState, llmOn }) {
  return async (text) => {
    const state = getState();
    const rules = parseRules(text, state);
    if (!llmOn()) return rules;
    const out = await api.parse(text, catalogueFor(state));
    return out ? pickParse(rules, out) : rules;
  };
}
