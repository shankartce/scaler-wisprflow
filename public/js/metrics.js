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

/** Outcome rates for one group of (non-opening) entries; voided-by-staff entries count but are in no rate. */
function parserStats(list) {
  const scored = list.filter((e) => ['first_time', 'corrected', 'undone'].includes(e.outcome));
  const share = (o) => (scored.length ? scored.filter((e) => e.outcome === o).length / scored.length : null);
  return { count: list.length, firstTimeRate: share('first_time'), correctedRate: share('corrected'), undoneRate: share('undone') };
}

/**
 * Cloud voice on this phone, from its command events (phone-only fields `engine`, `latencyMs`, `fellBack`):
 * how many spoken commands the cloud heard, its median latency and how often the phone fell back to Chrome.
 * @param {Array<{ type: string, engine?: string, latencyMs?: number, fellBack?: boolean }>} events
 */
export function voiceStats(events = []) {
  const spoken = events.filter((e) => e.type === 'command' && e.engine);
  const cloud = spoken.filter((e) => e.engine !== 'chrome');
  const tried = spoken.filter((e) => e.engine !== 'chrome' || e.fellBack);
  const ms = cloud.map((e) => Number(e.latencyMs)).filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  const median = ms.length ? (ms.length % 2 ? ms[(ms.length - 1) / 2] : (ms[ms.length / 2 - 1] + ms[ms.length / 2]) / 2) : null;
  return {
    spoken: spoken.length,
    cloud: cloud.length,
    medianMs: median,
    fallbackRate: tried.length ? tried.filter((e) => e.fellBack).length / tried.length : null,
    // Answers ("sari") given while Munshi was still reading the entry back (app/barge-in.js).
    bargeIns: events.filter((e) => e.type === 'barge_in').length,
  };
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

  // Which ear and parser produced each entry (entries.parser syncs): first-time / corrected / undone per engine.
  const byParser = {};
  for (const e of commands) {
    const k = e.parser || 'unknown';
    (byParser[k] = byParser[k] || []).push(e);
  }
  for (const k of Object.keys(byParser)) byParser[k] = parserStats(byParser[k]);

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
    byParser,
    activeDays,
    dailyActiveLast7: activeDays.filter((d) => last7.has(d)).length,
    overdue30: overdue(live, now),
    recordedRate: latest && latest.notebookCount > 0 ? latest.bolkhataCount / latest.notebookCount : null,
    disputes: { baseline: baseline ? baseline.disputes ?? null : null, latestWeek: latest ? latest.disputes ?? null : null },
  };
}
