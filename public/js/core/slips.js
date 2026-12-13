// End-of-day slips: at closing, one itemised WhatsApp per customer who bought on credit or paid today, so a line
// is checked the same day instead of argued about a month later ("I never took that oil packet"). Read-only and
// pure: the owner still taps Send for each slip (wa.me), nothing goes out on its own.

import { startOfDay } from './insights.js';

/** From this local hour the day card offers "Send today's slips". */
export const SLIP_HOUR = 18;
/** The event a sent slip leaves (customerId kept on the phone, like reminders). Not a reminder for the brief. */
export const SLIP_EVENT = 'slip_text';

/** A customer's live credit and payment entries since local midnight, oldest first. */
export function todaysEntries(store, customerId, now = Date.now()) {
  const from = startOfDay(now);
  return store.entriesFor(customerId)
    .filter((e) => e.ts >= from && e.ts <= now && (e.type === 'credit' || e.type === 'payment'))
    .sort((a, b) => a.ts - b.ts);
}

/**
 * Customers to send a slip to today, in the order they were first served, skipping anyone already sent one today.
 * @returns {{ customer: any, credit: number, paid: number, balance: number, hasPhone: boolean }[]}
 */
export function slipCustomers(store, now = Date.now()) {
  const from = startOfDay(now);
  const sent = new Set(store.state.events
    .filter((e) => e.type === SLIP_EVENT && e.customerId && e.ts >= from && e.ts <= now).map((e) => e.customerId));
  /** @type {Map<string, number>} */
  const first = new Map();
  for (const e of store.state.entries) {
    if (e.voidedAt || e.ts < from || e.ts > now || (e.type !== 'credit' && e.type !== 'payment')) continue;
    if (!first.has(e.customerId) || e.ts < /** @type {number} */ (first.get(e.customerId))) first.set(e.customerId, e.ts);
  }
  return [...first.entries()]
    .filter(([id]) => !sent.has(id) && store.customer(id))
    .sort((a, b) => a[1] - b[1])
    .map(([id]) => {
      const entries = todaysEntries(store, id, now);
      const sum = (type) => entries.filter((e) => e.type === type).reduce((s, e) => s + (Number(e.amount) || 0), 0);
      const customer = store.customer(id);
      return {
        customer, credit: sum('credit'), paid: sum('payment'), balance: store.balance(id),
        hasPhone: String(customer.phone || '').replace(/\D/g, '').length >= 10,
      };
    });
}
