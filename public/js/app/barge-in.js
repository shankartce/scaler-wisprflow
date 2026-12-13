// Barge-in: the owner may say "sari" while Munshi is still reading an entry back, to save time in the rush.
// On a phone speaker the mic also hears Munshi, and a read-back ends with a yes word of its own ("Correct?",
// "ठीक है?"), so while Munshi speaks only a clear yes / no / cancel counts, and never words that all came
// from the read-back itself. Pure: no DOM, no timers; app.js owns the recogniser.

import { normalize, parseRules } from '../parser.js';

/** Words of a text as the parser sees them (Tamil and Devanagari in Latin letters), without commas. */
const words = (/** @type {string} */ text) => normalize(text).filter((t) => t !== ',');

/** True when every word heard is a word of the read-back: Munshi hearing itself, not the owner. */
export function isEcho(heard, spoken) {
  const said = new Set(words(spoken));
  const got = words(heard);
  return got.length > 0 && got.every((t) => said.has(t));
}

/**
 * Drop the leading words that came from the read-back ("correct sari" -> "sari"); '' when nothing is left.
 * Works on the heard words as written, so Tamil and Hindi text stay in their script for the parser.
 */
export function dropEcho(heard, spoken) {
  const said = new Set(words(spoken));
  const parts = String(heard || '').trim().split(/\s+/).filter(Boolean);
  let i = 0;
  while (i < parts.length && words(parts[i]).every((t) => said.has(t))) i++;
  return parts.slice(i).join(' ');
}

const ANSWERS = new Set(['confirm', 'deny', 'cancel']);

/**
 * The answer to act on while Munshi is still speaking, or null to keep listening.
 * @param {string} heard what the recogniser has so far
 * @param {{ spoken: string, state: { customers: any[], items: any[] } }} ctx spoken = the text being read aloud
 */
export function acceptBargeIn(heard, { spoken, state }) {
  if (!heard || isEcho(heard, spoken)) return null;
  const rest = dropEcho(heard, spoken);
  if (!rest) return null;
  const p = parseRules(rest, { customers: state.customers, items: state.items, expectYesNo: true });
  return ANSWERS.has(p.intent) ? rest : null;
}
