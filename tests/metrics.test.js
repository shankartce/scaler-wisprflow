import test from 'node:test';
import assert from 'node:assert/strict';
import { computeMetrics } from '../public/js/metrics.js';

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 7, 6, 30); // 12:00 IST
const e = (o) => ({ id: Math.random().toString(36), customerId: 'c1', type: 'credit', amount: 100, ts: NOW, voidedAt: null, source: 'earpiece', outcome: 'first_time', ...o });

test('FIFO overdue: payments pay off the oldest debits first', () => {
  const m = computeMetrics({ now: NOW, events: [], entries: [
    e({ type: 'opening', amount: 1000, ts: NOW - 40 * DAY }),
    e({ type: 'credit', amount: 500, ts: NOW - 10 * DAY }),
    e({ type: 'payment', amount: 600, ts: NOW - 5 * DAY }),
  ] });
  assert.deepEqual(m.overdue30, { amount: 400, customers: 1 });
});

test('firstTimeRate ignores voided and opening entries', () => {
  const m = computeMetrics({ now: NOW, events: [], entries: [
    e({}), e({}), e({}), e({ outcome: 'corrected' }), e({ outcome: 'voided', voidedAt: NOW }),
    e({ type: 'opening', outcome: 'corrected' }),
  ] });
  assert.equal(m.firstTimeRate, 0.75);
  assert.equal(m.entries, 4);
});

test('bySource splits counts and first-time rates; undone counts against accuracy', () => {
  const m = computeMetrics({ now: NOW, events: [], entries: [
    e({ source: 'earpiece' }), e({ source: 'earpiece', outcome: 'corrected' }),
    e({ source: 'wispr' }), e({ source: 'wispr', outcome: 'undone', voidedAt: NOW }),
    e({ source: 'typed' }),
  ] });
  assert.deepEqual(m.bySource.earpiece, { count: 2, firstTimeRate: 0.5 });
  assert.deepEqual(m.bySource.wispr, { count: 1, firstTimeRate: 0.5 });
  assert.deepEqual(m.bySource.typed, { count: 1, firstTimeRate: 1 });
  assert.deepEqual(m.bySource.chip, { count: 0, firstTimeRate: null });
});

test('IST day boundary: 23:30 IST counts on that IST day', () => {
  const t = Date.UTC(2026, 11, 5, 18, 0); // 23:30 IST on 5 Dec
  const m = computeMetrics({ now: NOW, entries: [], events: [{ type: 'command', ts: t }, { type: 'app_open', ts: NOW }] });
  assert.deepEqual(m.activeDays, ['2026-12-05']);
  assert.equal(m.dailyActiveLast7, 1);
});

test('check-ins give the recorded rate and disputes', () => {
  const m = computeMetrics({ now: NOW, entries: [], events: [], checkins: [
    { kind: 'baseline', disputes: 6, createdAt: '2026-11-01' },
    { kind: 'weekly', weekStart: '2026-11-23', notebookCount: 20, bolkhataCount: 15, disputes: 4 },
    { kind: 'weekly', weekStart: '2026-11-30', notebookCount: 25, bolkhataCount: 22, disputes: 2 },
  ] });
  assert.equal(m.recordedRate, 0.88);
  assert.deepEqual(m.disputes, { baseline: 6, latestWeek: 2 });
});

test('byParser: outcome rates per ear (entries.parser), openings left out', async () => {
  const m = computeMetrics({ now: NOW, events: [], entries: [
    e({ parser: 'gemini-audio' }), e({ parser: 'gemini-audio' }), e({ parser: 'gemini-audio', outcome: 'corrected' }),
    e({ parser: 'gemini-audio', outcome: 'undone' }),
    e({ parser: 'rules', outcome: 'corrected' }), e({ parser: 'rules' }),
    e({ type: 'opening', parser: 'rules', outcome: 'corrected' }),
    e({}),
  ] });
  assert.deepEqual(m.byParser['gemini-audio'], { count: 4, firstTimeRate: 0.5, correctedRate: 0.25, undoneRate: 0.25 });
  assert.deepEqual(m.byParser.rules, { count: 2, firstTimeRate: 0.5, correctedRate: 0.5, undoneRate: 0 });
  assert.equal(m.byParser.unknown.count, 1);
});

test('voiceStats: cloud share, median latency and fallback rate from phone command events', async () => {
  const { voiceStats } = await import('../public/js/metrics.js');
  const ev = (engine, latencyMs, fellBack) => ({ type: 'command', engine, latencyMs, fellBack });
  const s = voiceStats([
    ev('gemini-audio', 1200, false), ev('gemini-audio', 2000, false), ev('gemini-audio', 1600, false),
    ev('chrome', 3000, true), ev('chrome', 0, false), { type: 'command' }, { type: 'reminder' },
  ]);
  assert.deepEqual(s, { spoken: 5, cloud: 3, medianMs: 1600, fallbackRate: 0.25, bargeIns: 0 });
  assert.deepEqual(voiceStats([]), { spoken: 0, cloud: 0, medianMs: null, fallbackRate: null, bargeIns: 0 });
});
