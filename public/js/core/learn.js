// Learning from corrections: when the owner fixes a misheard word with a tap-to-fix chip ("lechmy" -> Lakshmi akka)
// and then confirms that entry, the misheard word becomes an alias of the confirmed customer or item, so the next
// "lechmy" matches at once, offline. Deterministic and local: no LLM, nothing learned without a confirmed save.

import { rankCustomers, rankItems, tokens, similarity, CUSTOMER_THRESHOLD, ITEM_THRESHOLD, HONORIFICS } from '../match.js';

/** At most this many learned aliases per customer or item. */
export const MAX_ALIASES = 10;

/**
 * @param {{ store: any, fixes: Array<{ from: string, to: string }>, customerId?: string | null, itemIds?: string[] }} args
 * @returns {Array<{ from: string, to: string, table: 'customers' | 'items', id: string }>} what was learned
 */
export function learnAliases({ store, fixes, customerId = null, itemIds = [] }) {
  /** @type {Array<{ from: string, to: string, table: 'customers' | 'items', id: string }>} */
  const learned = [];
  for (const f of fixes || []) {
    const from = tokens(f.from).filter((w) => !HONORIFICS.has(w)).join(' ');
    if (from.length < 3 || /\d/.test(from)) continue;
    const c = customerId ? store.customer(customerId) : null;
    if (c && similarity(tokens(f.to).join(' '), tokens(store.displayName(c)).join(' ')) >= 0.9) {
      const others = store.state.customers.filter((x) => x.id !== c.id);
      if (canLearn(c, from, rankCustomers(from, others), CUSTOMER_THRESHOLD)) {
        store.updateCustomer(c.id, { aliases: [...(c.aliases || []), from] });
        learned.push({ from, to: store.displayName(c), table: 'customers', id: c.id });
      }
      continue;
    }
    const it = itemIds.map((id) => store.item(id)).find((x) => x && similarity(tokens(f.to).join(' '), tokens(x.name).join(' ')) >= 0.9);
    if (it) {
      const others = store.state.items.filter((x) => x.id !== it.id);
      if (canLearn(it, from, rankItems(from, others), ITEM_THRESHOLD)) {
        store.updateItem(it.id, { aliases: [...(it.aliases || []), from] });
        learned.push({ from, to: it.name, table: 'items', id: it.id });
      }
    }
  }
  return learned;
}

/**
 * Not already known, room left, and never a word that already points at another record.
 * @param {{ name: string, aliases?: string[] }} rec
 * @param {string} from
 * @param {Array<{ score: number }>} rankedOthers
 * @param {number} threshold
 */
function canLearn(rec, from, rankedOthers, threshold) {
  const have = (rec.aliases || []).map((a) => String(a).toLowerCase());
  if (have.includes(from) || tokens(rec.name).join(' ') === from) return false;
  if (have.length >= MAX_ALIASES) return false;
  return !(rankedOthers.length && rankedOthers[0].score >= threshold);
}
