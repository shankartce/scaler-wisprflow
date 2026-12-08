import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSpokenDate, istDate } from '../public/js/dates.js';

const NOW = Date.UTC(2026, 11, 7, 6, 30); // 7 Dec 2026, 12:00 IST
const d = (text) => { const ts = parseSpokenDate(text, NOW); return ts == null ? null : istDate(ts); };

test('day and month names', () => {
  assert.equal(d('12 November'), '2026-11-12');
  assert.equal(d('November 12'), '2026-11-12');
  assert.equal(d('12 nov'), '2026-11-12');
  assert.equal(d('1st October'), '2026-10-01');
});

test('numeric day/month, with optional year', () => {
  assert.equal(d('12/11'), '2026-11-12');
  assert.equal(d('12-11-2025'), '2025-11-12');
  assert.equal(d('5/1/26'), '2026-01-05');
});

test('relative: days, weeks, months ago in three languages', () => {
  assert.equal(d('3 maasam munnaadi'), '2026-09-07');
  assert.equal(d('moonu maasam munnadi'), '2026-09-07');
  assert.equal(d('20 din pehle'), '2026-11-17');
  assert.equal(d('two weeks ago'), '2026-11-23');
  assert.equal(d('10 naal munnadi'), '2026-11-27');
  assert.equal(d('2 hafte pehle'), '2026-11-23');
  assert.equal(d('1 mahina pehle'), '2026-11-07');
  assert.equal(d('45 days back'), '2026-10-23');
  assert.equal(d('ரெண்டு மாசம் முன்னாடி'), '2026-10-07');
});

test('a future date resolves to the previous year', () => {
  assert.equal(d('25 December'), '2025-12-25');
  assert.equal(d('7 December'), '2026-12-07', 'today stays this year');
});

test('a date with an explicit future year is refused (dues cannot start in the future)', () => {
  assert.equal(d('31/12/2026'), null);
  assert.equal(d('8/12/2026'), null, 'tomorrow');
  assert.equal(d('12 November 2027'), null);
  assert.equal(d('7/12/2026'), '2026-12-07', 'today is fine');
});

test('nonsense, bare numbers and impossible dates give null', () => {
  assert.equal(d('sari'), null);
  assert.equal(d('1500'), null);
  assert.equal(d(''), null);
  assert.equal(d('31/2'), null);
  assert.equal(d('40 November'), null);
});

test('today / yesterday', () => {
  assert.equal(d('today'), '2026-12-07');
  assert.equal(d('innaiku'), '2026-12-07');
  assert.equal(d('yesterday'), '2026-12-06');
  assert.equal(d('kal'), '2026-12-06');
});
