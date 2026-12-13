// Read-only numbers for the counter screens: today's totals, who to chase, when someone last paid, a
// customer's running balance and the customers the owner served most recently. Pure: every function takes
// the store (or entries) and an explicit `now`, reads through the store's methods and never writes.
// Money is only summed here, never priced: totals come from entries the engine already saved.

const DAY = 24 * 60 * 60 * 1000;

/** Days without a payment before a customer with a balance shows under "Chase today". */
export const CHASE_DAYS = 14;

/** Local midnight of the day `ts` falls on (the same day boundary as `store.todaysCredit`). */
export function startOfDay(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Whole calendar days from `ts` to `now` (0 = the same day). Rounded, so a DST hour never shifts it. */
export function daysSince(ts, now) {
  return Math.round((startOfDay(now) - startOfDay(ts)) / DAY);
}

const live = (e) => !e.voidedAt;

/**
 * @param {any} store
 * @returns {{ credit: number, collected: number, due: number }}
 */
export function todayTotals(store, now = Date.now()) {
  const start = startOfDay(now);
  let credit = 0;
  let collected = 0;
  for (const e of store.state.entries) {
    if (!live(e) || e.ts < start) continue;
    if (e.type === 'credit') credit += e.amount;
    else if (e.type === 'payment') collected += e.amount;
  }
  const due = store.customersByDue().reduce((a, c) => a + Math.max(0, c.balance), 0);
  return { credit, collected, due };
}

/** The time of a customer's newest live payment, or null if they have never paid. */
export function lastPaymentTs(store, customerId) {
  let last = null;
  for (const e of store.entriesFor(customerId)) {
    if (e.type === 'payment' && (last === null || e.ts > last)) last = e.ts;
  }
  return last;
}

/**
 * Customers with a balance who have not paid for `days` days (or, if they never paid, whose first entry is that
 * old), highest balance first.
 * @returns {Array<{ id: string, name: string, balance: number, days: number }>}
 */
export function chaseList(store, now = Date.now(), { days = CHASE_DAYS, limit = 3 } = {}) {
  const out = [];
  for (const c of store.customersByDue()) {
    if (c.balance <= 0) continue;
    const entries = store.entriesFor(c.id);
    if (!entries.length) continue;
    const since = lastPaymentTs(store, c.id) ?? Math.min(...entries.map((e) => e.ts));
    const d = daysSince(since, now);
    if (d >= days) out.push({ id: c.id, name: store.displayName(c), balance: c.balance, days: d });
  }
  return out.slice(0, limit);
}

/**
 * The balance after each entry, summed oldest first. Takes `store.entriesFor(id)` (live, newest first) and
 * returns copies in the same order.
 * @param {any[]} entries
 */
export function withRunningBalance(entries) {
  const oldestFirst = [...entries].sort((a, b) => a.ts - b.ts);
  const after = new Map();
  let bal = 0;
  for (const e of oldestFirst) {
    bal += e.type === 'payment' ? -e.amount : e.amount;
    after.set(e, bal);
  }
  return entries.map((e) => ({ ...e, balanceAfter: after.get(e) }));
}

/**
 * The customers in the newest entries (opening balances left out), each once, newest first.
 * @returns {Array<{ id: string, name: string }>}
 */
export function recentCustomers(store, n = 4) {
  const out = [];
  const seen = new Set();
  for (const e of store.recentEntries(20)) {
    if (seen.has(e.customerId)) continue;
    const c = store.customer(e.customerId);
    if (!c) continue;
    seen.add(c.id);
    out.push({ id: c.id, name: store.displayName(c) });
    if (out.length === n) break;
  }
  return out;
}

/** Days of price history that count towards "Today's rates". */
export const RATE_DAYS = 30;

/**
 * Items whose price the owner keeps changing (at least `min` rate changes in `days`): the loose vegetables and
 * staples whose wholesale rate moves. Newest change first, at most `limit`. Reads this phone's `price_set` events.
 * @returns {{ id: string, name: string, price: number, unit: string }[]}
 */
export function movingRates(store, now = Date.now(), { days = RATE_DAYS, min = 2, limit = 4 } = {}) {
  const since = now - days * DAY;
  /** @type {Map<string, { n: number, last: number }>} */
  const seen = new Map();
  for (const ev of store.state.events) {
    if (ev.type !== 'price_set' || !ev.itemId || ev.ts < since || ev.ts > now) continue;
    const s = seen.get(ev.itemId) || { n: 0, last: 0 };
    s.n++; s.last = Math.max(s.last, ev.ts);
    seen.set(ev.itemId, s);
  }
  return [...seen.entries()]
    .filter(([id, s]) => s.n >= min && store.item(id) && store.item(id).price > 0)
    .sort((a, b) => b[1].last - a[1].last)
    .slice(0, limit)
    .map(([id]) => { const it = store.item(id); return { id, name: it.name, price: it.price, unit: it.unit }; });
}

/** True once a live entry (credit or payment) has been saved since local midnight. */
export function soldToday(store, now = Date.now()) {
  const from = startOfDay(now);
  return store.state.entries.some((e) => live(e) && e.ts >= from && e.ts <= now && e.type !== 'opening');
}
