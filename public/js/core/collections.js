// Collections Copilot: who Munshi suggests chasing today, why, and how gently. Pure and deterministic, like
// core/insights.js: every function takes the store and an explicit `now`, reads through the store's methods and
// never writes. Money is only read from balances the engine already saved; nothing here prices anything, and
// nothing is ever sent: the owner taps each reminder (wa.me or a shared voice note).

import { lastPaymentTs, daysSince } from './insights.js';

/** Days without a payment before a customer with a balance is worth a reminder. */
export const BRIEF_DAYS = 7;
/** A customer reminded this recently is left out of the brief (give them time to pay). */
export const SNOOZE_DAYS = 3;
/** A usual payment gap at or under this many days makes a customer "reliable". */
export const RELIABLE_GAP_DAYS = 10;
/** Balance above which a long-overdue customer gets a firm reminder whatever their history. */
export const FIRM_BALANCE = 3000;

const REMINDER_EVENTS = new Set(['reminder_text', 'reminder_voice']);

/**
 * How a customer usually pays: the median gap in days between payments (counting from their first entry), and
 * a label: 'new' (never paid), 'reliable' (usually pays within RELIABLE_GAP_DAYS) or 'slow'.
 * @returns {{ kind: 'new'|'reliable'|'slow', payments: number, usualGap: number|null }}
 */
export function payerProfile(store, customerId) {
  const entries = store.entriesFor(customerId);
  if (!entries.length) return { kind: 'new', payments: 0, usualGap: null };
  const pays = entries.filter((e) => e.type === 'payment').map((e) => e.ts).sort((a, b) => a - b);
  if (!pays.length) return { kind: 'new', payments: 0, usualGap: null };
  const first = Math.min(...entries.map((e) => e.ts));
  const marks = [first, ...pays];
  const gaps = [];
  for (let i = 1; i < marks.length; i++) gaps.push(daysSince(marks[i - 1], marks[i]));
  gaps.sort((a, b) => a - b);
  const usualGap = gaps[Math.floor((gaps.length - 1) / 2)];
  return { kind: usualGap <= RELIABLE_GAP_DAYS ? 'reliable' : 'slow', payments: pays.length, usualGap };
}

/** The time of the newest reminder the owner sent this customer (from this phone's events), or null. */
export function lastReminderTs(store, customerId) {
  let last = null;
  for (const ev of store.state.events || []) {
    if (ev.customerId === customerId && REMINDER_EVENTS.has(ev.type) && (last === null || ev.ts > last)) last = ev.ts;
  }
  return last;
}

/**
 * Tone for the reminder: reliable payers get a gentle nudge unless they are far past their habit; slow payers
 * start firmer; a big balance that is a month old is always firm.
 * @param {{ kind: string, usualGap: number|null }} profile
 * @returns {'gentle'|'normal'|'firm'}
 */
export function pickTone(profile, days, balance) {
  if (balance > FIRM_BALANCE && days >= 30) return 'firm';
  if (profile.kind === 'reliable') return days > 2 * (profile.usualGap ?? 0) + 14 ? 'normal' : 'gentle';
  if (profile.kind === 'slow') return days >= 21 ? 'firm' : 'normal';
  return days >= 45 ? 'firm' : days >= 14 ? 'normal' : 'gentle';
}

/**
 * Today's brief: customers with a balance and no payment for BRIEF_DAYS (or never paid, first entry that old),
 * not reminded in the last SNOOZE_DAYS. Ranked by balance weighted by how overdue they are; reliable payers who
 * are only a little late rank lower. Each row carries the numbers for its reason line.
 * @returns {Array<{ id: string, name: string, balance: number, days: number, tone: 'gentle'|'normal'|'firm',
 *   profile: 'new'|'reliable'|'slow', usualGap: number|null, score: number }>}
 */
export function copilotBrief(store, now = Date.now(), { days: minDays = BRIEF_DAYS, limit = 3 } = {}) {
  const out = [];
  for (const c of store.customersByDue()) {
    if (c.balance <= 0) continue;
    const entries = store.entriesFor(c.id);
    if (!entries.length) continue;
    const since = lastPaymentTs(store, c.id) ?? Math.min(...entries.map((e) => e.ts));
    const days = daysSince(since, now);
    if (days < minDays) continue;
    const reminded = lastReminderTs(store, c.id);
    if (reminded != null && daysSince(reminded, now) < SNOOZE_DAYS) continue;
    const profile = payerProfile(store, c.id);
    const lateness = profile.kind === 'reliable' && profile.usualGap != null
      ? days / Math.max(profile.usualGap, 1)
      : days / BRIEF_DAYS;
    const score = Math.round(c.balance * Math.min(lateness, 4));
    out.push({
      id: c.id, name: store.displayName(c), balance: c.balance, days,
      tone: pickTone(profile, days, c.balance), profile: profile.kind, usualGap: profile.usualGap, score,
    });
  }
  out.sort((a, b) => b.score - a.score || b.balance - a.balance);
  return out.slice(0, limit);
}

/** The reason line under a brief row, in English: "20 days, never paid" / "21 days, usually pays in 7". */
export function reasonText(row) {
  const days = `${row.days} days`;
  if (row.profile === 'new') return `${days} · never paid`;
  return `${days} since last payment · usually pays in ${row.usualGap} day${row.usualGap === 1 ? '' : 's'}`;
}

/**
 * Money collected after reminders: for each reminder sent from this phone, the payments that customer made in
 * the next `window` days (each payment counted once). The owner sees that the nudges work.
 * @returns {{ sent: number, recovered: number, customers: number }}
 */
export function reminderEffect(store, now = Date.now(), { sinceDays = 30, window = 7 } = {}) {
  const DAY = 86400000;
  const sent = (store.state.events || []).filter((ev) => REMINDER_EVENTS.has(ev.type) && ev.customerId && ev.ts >= now - sinceDays * DAY);
  const counted = new Set();
  const customers = new Set();
  let recovered = 0;
  for (const ev of sent) {
    for (const e of store.entriesFor(ev.customerId)) {
      if (e.type !== 'payment' || counted.has(e.id) || e.ts < ev.ts || e.ts > ev.ts + window * DAY) continue;
      counted.add(e.id);
      customers.add(ev.customerId);
      recovered += e.amount;
    }
  }
  return { sent: sent.length, recovered, customers: customers.size };
}
