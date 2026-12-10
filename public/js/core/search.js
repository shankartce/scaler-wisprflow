// Customer search for the Customers screen: by name, by phone digits, or by a misheard spelling
// ("lechumi" → Lakshmi) through the same phonetic matcher the voice commands use. Pure, and it never builds a
// RegExp from what the owner typed.

import { rankCustomers, CUSTOMER_THRESHOLD } from '../match.js';

/**
 * @template {{ name: string, honorific?: string, phone?: string }} C
 * @param {C[]} customers
 * @param {string} query
 * @returns {C[]} the matching customers, in their original order
 */
export function searchCustomers(customers, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return customers.slice();
  const digits = q.replace(/\D/g, '');
  const letters = q.replace(/[^\p{L}]/gu, '');
  return customers.filter((c) => {
    const label = `${c.name} ${c.honorific || ''}`.toLowerCase();
    if (label.includes(q)) return true;
    if (digits.length >= 3 && String(c.phone || '').includes(digits)) return true;
    if (letters.length >= 3) {
      const [best] = rankCustomers(q, [c]);
      if (best && best.score >= CUSTOMER_THRESHOLD) return true;
    }
    return false;
  });
}
