// Pilot metrics, computed from one shop's entries, events and field-staff check-ins.
// Voided entries never count as recorded udhaar. Accuracy is strict: only `first_time` is correct;
// `corrected` and `undone` are not (voided-by-staff entries are left out of the rate).

import { istDate } from './dates.js';

const DAY = 86400000;
const SOURCES = ['earpiece', 'wispr', 'typed', 'chip'];

function rate(list) {
  const ft = list.filter((e) => e.outcome === 'first_time').length;
  const denom = list.filter((e) => ['first_time', 'corrected', 'undone'].includes(e.outcome)).length;
  return denom ? ft / denom : null;
}

/** Overdue > 30 days by FIFO: each customer's payments pay off their oldest debits first. */
function overdue(live, now) {
  const byCustomer = new Map();
  for (const e of live) {
    if (!byCustomer.has(e.customerId)) byCustomer.set(e.customerId, []);
    byCustomer.get(e.customerId).push(e);
  }
  let amount = 0;
  let customers = 0;
  for (const list of byCustomer.values()) {
    const debits = list.filter((e) => e.type !== 'payment').sort((a, b) => a.ts - b.ts).map((e) => ({ ts: e.ts, left: Number(e.amount) || 0 }));
    let paid = list.filter((e) => e.type === 'payment').reduce((s, e) => s + (Number(e.amount) || 0), 0);
    for (const d of debits) { const use = Math.min(d.left, paid); d.left -= use; paid -= use; }
    const old = debits.filter((d) => d.ts < now - 30 * DAY).reduce((s, d) => s + d.left, 0);
    if (old > 0) { amount += old; customers++; }
  }
  return { amount, customers };
}

export function computeMetrics({ entries = [], events = [], checkins = [], now = Date.now() }) {
  const live = entries.filter((e) => !e.voidedAt);
  const commands = entries.filter((e) => e.type !== 'opening');
  const liveCommands = live.filter((e) => e.type !== 'opening');

  const bySource = {};
  for (const s of SOURCES) {
    const all = commands.filter((e) => e.source === s);
    bySource[s] = { count: liveCommands.filter((e) => e.source === s).length, firstTimeRate: rate(all) };
  }

  const days = new Set();
  for (const ev of events) if (ev.type === 'command') days.add(istDate(ev.ts));
  for (const e of liveCommands) days.add(istDate(e.ts));
  const activeDays = [...days].sort();
  const last7 = new Set(Array.from({ length: 7 }, (_, i) => istDate(now - i * DAY)));

  const weekly = checkins.filter((c) => c.kind === 'weekly').sort((a, b) => String(a.weekStart || a.createdAt).localeCompare(String(b.weekStart || b.createdAt)));
  const latest = weekly[weekly.length - 1];
  const baseline = checkins.find((c) => c.kind === 'baseline');

  return {
    entries: liveCommands.length,
    firstTimeRate: rate(commands),
    bySource,
    activeDays,
    dailyActiveLast7: activeDays.filter((d) => last7.has(d)).length,
    overdue30: overdue(live, now),
    recordedRate: latest && latest.notebookCount > 0 ? latest.bolkhataCount / latest.notebookCount : null,
    disputes: { baseline: baseline ? baseline.disputes ?? null : null, latestWeek: latest ? latest.disputes ?? null : null },
  };
}
