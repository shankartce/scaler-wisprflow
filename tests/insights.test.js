import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../public/js/data.js';
import {
  CHASE_DAYS, startOfDay, daysSince, todayTotals, lastPaymentTs, chaseList, withRunningBalance, recentCustomers,
} from '../public/js/core/insights.js';
import { searchCustomers } from '../public/js/core/search.js';

const DAY = 24 * 60 * 60 * 1000;
// A fixed afternoon, so "today" and "N days ago" never depend on when the suite runs.
const NOW = new Date(2026, 11, 9, 15, 0, 0).getTime();
const mem = () => ({ load: () => null, save: () => {} });
const seeded = () => createStore({ backend: mem(), now: NOW });
const ids = (list) => list.map((x) => x.id);

test('startOfDay and daysSince count whole calendar days', () => {
  assert.equal(startOfDay(NOW), new Date(2026, 11, 9).getTime());
  assert.equal(daysSince(NOW, NOW), 0);
  assert.equal(daysSince(startOfDay(NOW) - 1, NOW), 1); // 23:59:59.999 yesterday
  assert.equal(daysSince(NOW - 20 * DAY, NOW), 20);
  assert.equal(CHASE_DAYS, 14);
});

test('todayTotals on the seed is 0 / 0 / 8458, then counts today\'s credit and payment', () => {
  const store = seeded();
  assert.deepEqual(todayTotals(store, NOW), { credit: 0, collected: 0, due: 8458 });
  store.addEntry({ customerId: 'c1', type: 'credit', amount: 147, ts: NOW });
  store.addEntry({ customerId: 'c3', type: 'payment', amount: 500, ts: NOW });
  assert.deepEqual(todayTotals(store, NOW), { credit: 147, collected: 500, due: 8105 });
});

test('a payment at 23:59 yesterday is not collected today', () => {
  const store = seeded();
  store.addEntry({ customerId: 'c3', type: 'payment', amount: 100, ts: startOfDay(NOW) - 60 * 1000 });
  assert.equal(todayTotals(store, NOW).collected, 0);
  store.addEntry({ customerId: 'c3', type: 'payment', amount: 40, ts: startOfDay(NOW) });
  assert.equal(todayTotals(store, NOW).collected, 40);
});

test('a voided payment is not collected and not the last payment', () => {
  const store = seeded();
  assert.equal(lastPaymentTs(store, 'c3'), null);
  const older = store.addEntry({ customerId: 'c3', type: 'payment', amount: 100, ts: NOW - 3 * DAY });
  const p = store.addEntry({ customerId: 'c3', type: 'payment', amount: 500, ts: NOW });
  assert.equal(lastPaymentTs(store, 'c3'), NOW);
  store.voidEntry(p.id, 'test');
  assert.equal(todayTotals(store, NOW).collected, 0);
  assert.equal(lastPaymentTs(store, 'c3'), older.ts);
});

test('chase list on the seed is Selvi akka (20 days) then Ravi anna (15 days)', () => {
  const list = chaseList(seeded(), NOW);
  assert.deepEqual(ids(list), ['c4', 'c3']);
  assert.deepEqual(list.map((x) => x.balance), [2450, 1240]);
  assert.deepEqual(list.map((x) => x.days), [20, 15]);
  assert.deepEqual(list.map((x) => x.name), ['Selvi akka', 'Ravi anna']);
});

test('a customer who paid within 14 days leaves the chase list', () => {
  const store = seeded();
  store.addEntry({ customerId: 'c3', type: 'payment', amount: 500, ts: NOW });
  assert.deepEqual(ids(chaseList(store, NOW)), ['c4']);
});

test('a customer in credit (negative balance) is never chased', () => {
  const store = seeded();
  store.addEntry({ customerId: 'c4', type: 'payment', amount: 3000, ts: NOW - 30 * DAY });
  assert.ok(store.balance('c4') < 0);
  assert.deepEqual(ids(chaseList(store, NOW)), ['c3']);
});

test('chase list is limited and the limit and threshold can be changed', () => {
  const store = seeded();
  assert.deepEqual(ids(chaseList(store, NOW, { days: 9 })), ['c4', 'c5', 'c1']);
  assert.deepEqual(ids(chaseList(store, NOW, { days: 9, limit: 5 })), ['c4', 'c5', 'c1', 'c3', 'c2']);
});

test('running balance: the newest row equals store.balance and voided entries are skipped', () => {
  const store = seeded();
  store.addEntry({ customerId: 'c1', type: 'credit', amount: 147, ts: NOW - 2 * DAY });
  const wrong = store.addEntry({ customerId: 'c1', type: 'credit', amount: 999, ts: NOW - DAY });
  store.addEntry({ customerId: 'c1', type: 'payment', amount: 65, ts: NOW });
  store.voidEntry(wrong.id, 'test');
  const rows = withRunningBalance(store.entriesFor('c1'));
  assert.deepEqual(rows.map((r) => r.amount), [65, 147, 1718]); // newest first, the voided 999 is gone
  assert.deepEqual(rows.map((r) => r.balanceAfter), [1800, 1865, 1718]);
  assert.equal(rows[0].balanceAfter, store.balance('c1'));
});

test('recent customers are distinct and newest first', () => {
  const store = seeded();
  assert.deepEqual(recentCustomers(store), []); // opening balances don't count
  store.addEntry({ customerId: 'c1', type: 'credit', amount: 10, ts: NOW - 3000 });
  store.addEntry({ customerId: 'c3', type: 'credit', amount: 10, ts: NOW - 2000 });
  store.addEntry({ customerId: 'c1', type: 'credit', amount: 10, ts: NOW - 1000 });
  assert.deepEqual(recentCustomers(store), [{ id: 'c1', name: 'Lakshmi akka' }, { id: 'c3', name: 'Ravi anna' }]);
  for (const c of ['c2', 'c4', 'c5']) store.addEntry({ customerId: c, type: 'credit', amount: 1, ts: NOW });
  assert.equal(recentCustomers(store).length, 4);
  assert.equal(recentCustomers(store, 5).length, 5);
});

test("search: 'laksh' finds c1 and c2; '501003' finds c3; 'lechumi' finds c1; '' finds all; 'zzz' finds none", () => {
  const cs = seeded().state.customers;
  assert.deepEqual(ids(searchCustomers(cs, 'laksh')), ['c1', 'c2']);
  assert.deepEqual(ids(searchCustomers(cs, 'LAKSH')), ['c1', 'c2']);
  assert.deepEqual(ids(searchCustomers(cs, '501003')), ['c3']);
  assert.deepEqual(ids(searchCustomers(cs, '98765 01003')), ['c3']);
  assert.ok(ids(searchCustomers(cs, 'lechumi')).includes('c1'));
  assert.deepEqual(ids(searchCustomers(cs, 'akka')), ['c1', 'c4']);
  assert.equal(searchCustomers(cs, '').length, 5);
  assert.equal(searchCustomers(cs, '   ').length, 5);
  assert.deepEqual(searchCustomers(cs, 'zzz'), []);
});

test("search does not throw on '(' or '*' and returns []", () => {
  const cs = seeded().state.customers;
  for (const q of ['(', '*', '[', '\\', '<b>', '.*']) assert.deepEqual(searchCustomers(cs, q), [], q);
});
