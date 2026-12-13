// Decision rules shared by the engine and the app: one place for the thresholds and for which parse wins.
// Pure: no I/O, no globals.

/** Confidence below this gets "say again". */
export const MIN_CONFIDENCE = 0.7;
/** Entries above this (₹) need a second confirmation. */
export const LARGE_AMOUNT = 3000;

/** Yes/no steps: an unclear reply re-asks, only an explicit no cancels, and the screen shows Yes / No buttons. */
export const YES_NO_MODES = new Set(['confirm', 'large', 'undo', 'newCustomer', 'priceChange', 'duplicate']);
/** The same entry confirmed again within this window (ms) asks "Save it again?" first. */
export const DUPLICATE_WINDOW_MS = 2 * 60 * 1000;

/** @param {{ confidence?: number } | null | undefined} parse */
export const isConfident = (parse) => (parse?.confidence ?? 0) >= MIN_CONFIDENCE;

/**
 * Keep whichever parse is more confident. The LLM parse takes the language the rules detected.
 * The rules win when the LLM parse is unknown, below MIN_CONFIDENCE, or less confident than the rules.
 * An exact tie at or above MIN_CONFIDENCE goes to the LLM parse: that is how app.js behaved, kept as is
 * (CLAUDE.md says "rules win ties"; changing it is a behaviour change for its own commit).
 * @template {{ intent?: string, confidence?: number, lang?: string }} P
 * @param {P} rules
 * @param {P} llm
 * @returns {P}
 */
export function pickParse(rules, llm) {
  llm.lang = rules.lang;
  if (llm.intent === 'unknown' || (llm.confidence ?? 0) < Math.max(MIN_CONFIDENCE, rules.confidence)) {
    return isConfident(rules) ? rules : llm;
  }
  return llm;
}
