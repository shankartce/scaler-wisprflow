import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../public/js/data.js';
import {
  BRIEF_DAYS, SNOOZE_DAYS, payerProfile, pickTone, copilotBrief, reasonText, reminderEffect, lastReminderTs,
} from '../public/js/core/collections.js';

const DAY = 24 * 60 * 60 * 1000;
// A fixed afternoon, so "N days ago" never depends on when the suite runs.
const NOW = new Date(2026, 11, 9, 15, 0, 0).getTime();
const mem = () => ({ load: () => null, save: () => {} });
const seeded = () => createStore({ backend: mem(), now: NOW });
const ago = (d) => NOW - d * DAY;
const ids = (list) => list.map((x) => x.id);

test("the seed's brief is Selvi akka, Fatima didi, Lakshmi akka: never paid, ranked by balance × days overdue", () => {
  const brief = copilotBrief(seeded(), NOW);
  assert.deepEqual(brief.map((r) => [r.id, r.days, r.tone, r.profile]), [
    ['c4', 20, 'normal', 'new'], ['c5', 11, 'gentle', 'new'], ['c1', 12, 'gentle', 'new'],
  ]);
  assert.equal(brief[0].balance, 2450);
  assert.equal(BRIEF_DAYS, 7);
  assert.deepEqual(ids(copilotBrief(seeded(), NOW, { limit: 5 })), ['c4', 'c5', 'c1', 'c3', 'c2']);
});

test('the brief never changes a balance or writes anything', () => {
  const store = seeded();
  const before = JSON.stringify(store.state);
  copilotBrief(store, NOW); reminderEffect(store, NOW);
  assert.equal(JSON.stringify(store.state), before);
});

test('a reliable payer (usually pays within days) gets a gentle nudge; a slow payer long overdue gets firm', () => {
  const store = seeded();
  // Ravi anna: opening 15 days ago, then small payments 1 and 2 days later → usual gap 1 day, reliable.
  store.addEntry({ customerId: 'c3', type: 'payment', amount: 100, ts: ago(14) });
  store.addEntry({ customerId: 'c3', type: 'payment', amount: 100, ts: ago(12) });
  assert.deepEqual(payerProfile(store, 'c3'), { kind: 'reliable', payments: 2, usualGap: 1 });
  // Selvi akka: an old credit 60 days ago, paid 20 days after it, nothing for 40 days → slow, firm.
  store.addEntry({ customerId: 'c4', type: 'credit', amount: 300, ts: ago(60) });
  store.addEntry({ customerId: 'c4', type: 'payment', amount: 300, ts: ago(40) });
  assert.equal(payerProfile(store, 'c4').kind, 'slow');
  const brief = copilotBrief(store, NOW, { limit: 5 });
  const row = (id) => brief.find((r) => r.id === id);
  assert.equal(row('c3').tone, 'gentle');
  assert.equal(row('c4').tone, 'firm');
  assert.equal(row('c4').days, 40);
  assert.equal(reasonText(row('c4')), '40 days since last payment · usually pays in 20 days');
  assert.equal(reasonText(row('c1')), '12 days · never paid');
});

test('pickTone: a big balance a month old is firm whatever the history', () => {
  assert.equal(pickTone({ kind: 'reliable', usualGap: 5 }, 30, 3001), 'firm');
  assert.equal(pickTone({ kind: 'reliable', usualGap: 5 }, 20, 3001), 'gentle');
  assert.equal(pickTone({ kind: 'reliable', usualGap: 5 }, 25, 500), 'normal');
  assert.equal(pickTone({ kind: 'new', usualGap: null }, 13, 500), 'gentle');
  assert.equal(pickTone({ kind: 'new', usualGap: null }, 14, 500), 'normal');
  assert.equal(pickTone({ kind: 'new', usualGap: null }, 45, 500), 'firm');
  assert.equal(pickTone({ kind: 'slow', usualGap: 20 }, 20, 500), 'normal');
});

test('a customer who paid within 7 days, or owes nothing, is left out', () => {
  const store = seeded();
  store.addEntry({ customerId: 'c4', type: 'payment', amount: 50, ts: ago(3) });
  store.addEntry({ customerId: 'c5', type: 'payment', amount: 2100, ts: ago(20) });
  assert.deepEqual(ids(copilotBrief(store, NOW, { limit: 5 })), ['c1', 'c3', 'c2']);
});

test('a customer reminded in the last 3 days is snoozed, then comes back', () => {
  const store = seeded();
  store.addEvent({ type: 'reminder_text', customerId: 'c4', tone: 'normal', ts: ago(2) });
  assert.equal(lastReminderTs(store, 'c4'), ago(2));
  assert.ok(!ids(copilotBrief(store, NOW)).includes('c4'));
  assert.ok(ids(copilotBrief(store, NOW + DAY)).includes('c4'), `back after ${SNOOZE_DAYS} days`);
  store.addEvent({ type: 'command', ts: ago(1) }); // other events never snooze
  assert.equal(lastReminderTs(store, 'c1'), null);
});

test('reminderEffect counts payments in the 7 days after a reminder, each payment once', () => {
  const store = seeded();
  store.addEvent({ type: 'reminder_text', customerId: 'c4', ts: ago(10) });
  store.addEvent({ type: 'reminder_voice', customerId: 'c4', ts: ago(9) });
  store.addEvent({ type: 'reminder_text', customerId: 'c5', ts: ago(5) });
  store.addEntry({ customerId: 'c4', type: 'payment', amount: 500, ts: ago(11) }); // before the reminder
  store.addEntry({ customerId: 'c4', type: 'payment', amount: 1000, ts: ago(8) }); // after both: counted once
  store.addEntry({ customerId: 'c5', type: 'payment', amount: 700, ts: ago(1) });
  store.addEntry({ customerId: 'c1', type: 'payment', amount: 900, ts: ago(1) }); // never reminded
  assert.deepEqual(reminderEffect(store, NOW), { sent: 3, recovered: 1700, customers: 2 });
});
