// Voice in the reminder queue: "next" / "skip" / "adutha" / "agla" moves on, "back" goes back, and "send" /
// "anuppu" / "bhejo" asks for the tap. WhatsApp still opens only on the owner's tap (a voice result is not a
// user gesture, and reminders are never sent without one). Pure: no DOM.

import { normalize } from '../parser.js';

const NEXT = new Set(['next', 'skip', 'adutha', 'aduthu', 'aduththa', 'adutthu', 'agla', 'agli', 'aage', 'aagey', 'move']);
const BACK = new Set(['back', 'previous', 'pinnadi', 'munnadi', 'peeche', 'pichhe', 'wapas']);
const SEND = new Set(['send', 'anuppu', 'anupu', 'anuppunga', 'bhejo', 'bhej', 'bhejdo', 'whatsapp']);

/**
 * @param {string} text
 * @returns {'next' | 'back' | 'send' | null}
 */
export function queueIntent(text) {
  const toks = normalize(text).filter((t) => t !== ',');
  if (!toks.length || toks.length > 4) return null;
  if (toks.some((t) => NEXT.has(t))) return 'next';
  if (toks.some((t) => BACK.has(t))) return 'back';
  if (toks.some((t) => SEND.has(t))) return 'send';
  return null;
}
