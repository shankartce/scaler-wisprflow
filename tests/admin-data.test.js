import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCustomerCsv, importBatch, importGate, wisprDictionary, metricsCsv } from '../public/js/admin-data.js';
import { istDate } from '../public/js/dates.js';

const NOW = Date.UTC(2026, 11, 7, 6, 30);
let n = 0;
const uuid = () => `id${++n}`;

test('CSV rows become customers plus dated opening entries tagged typed / first_time', () => {
  const csv = `name,honorific,phone,lang,opening,oldest_date
Lakshmi,akka,+91 98765 01001,ta,1700,12/11/2026
Ravi,anna,9876501003,,,
Fatima,didi,9876501005,hi,250,01/10/2026`;
  const r = parseCustomerCsv(csv, { shopId: 'S1', now: NOW, uuid });
  assert.deepEqual(r.errors, []);
  assert.equal(r.customers.length, 3);
  const lak = r.customers[0];
  assert.deepEqual({ ...lak, id: undefined }, { id: undefined, shopId: 'S1', name: 'Lakshmi', honorific: 'akka', phone: '9876501001', lang: 'ta', updatedAt: NOW });
  assert.equal(r.customers[1].lang, 'ta', 'default language');
  assert.equal(r.entries.length, 2);
  const e = r.entries[0];
  assert.equal(e.customerId, lak.id);
  assert.equal(e.type, 'opening');
  assert.equal(e.amount, 1700);
  assert.equal(istDate(e.ts), '2026-11-12');
  assert.equal(e.source, 'typed');
  assert.equal(e.outcome, 'first_time');
  assert.equal(e.voidedAt, null);
  assert.equal(e.shopId, 'S1');
});

test('bad rows are reported with their line number, good rows still import', () => {
  const csv = `,akka,9876500001,ta,,
Selvi,akka,12345,ta,,
Murugan,,9876500003,fr,,
Kumar,,9876500004,ta,abc,12/11/2026
Devi,,9876500005,ta,500,
Gopal,,9876501001,ta,,
Arun,,9876500006,ta,300,31/02/2026
Babu,,,ta,,`;
  const r = parseCustomerCsv(csv, { shopId: 'S1', now: NOW, uuid, existing: [{ phone: '9876501001' }] });
  assert.deepEqual(r.errors.map((x) => x.line), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(r.customers.length, 1);
  assert.equal(r.customers[0].name, 'Babu');
  assert.equal(r.customers[0].phone, '');
  assert.equal(r.entries.length, 0);
});

test('an oldest_date in the future is refused', () => {
  const r = parseCustomerCsv('Selvi,akka,9876500001,ta,500,31/12/2026', { shopId: 'S1', now: NOW, uuid });
  assert.deepEqual(r.errors, [{ line: 1, error: 'oldest_date must be a past date as DD/MM/YYYY' }]);
  assert.equal(r.entries.length, 0);
});

test('importBatch: when the entries request fails, it reports where, and a retry re-sends the same ids', async () => {
  const batch = parseCustomerCsv('Selvi,akka,9876500001,ta,500,12/11/2026', { shopId: 'S1', now: NOW, uuid });
  const sent = [];
  let failEntries = true;
  const post = async (table, rows) => {
    sent.push({ table, ids: rows.map((x) => x.id) });
    if (table === 'entries' && failEntries) throw new Error('HTTP 500');
  };
  const first = await importBatch(batch, post);
  assert.deepEqual(first, { ok: false, failedAt: 'entries', error: 'HTTP 500' });
  failEntries = false;
  const second = await importBatch(batch, post);
  assert.deepEqual(second, { ok: true, failedAt: null, error: null });
  assert.deepEqual(sent.map((s) => s.table), ['customers', 'entries', 'customers', 'entries']);
  assert.deepEqual(sent[2].ids, sent[0].ids, 'same customer ids (upsert, no duplicate)');
  assert.deepEqual(sent[3].ids, sent[1].ids, 'same entry ids');
});

test('importBatch: a customers failure stops before entries; no entries means one request', async () => {
  const tables = [];
  const r = await importBatch({ customers: [{ id: 'c' }], entries: [{ id: 'e' }] }, async (t) => { tables.push(t); throw new Error('down'); });
  assert.deepEqual(r, { ok: false, failedAt: 'customers', error: 'down' });
  assert.deepEqual(tables, ['customers']);
  const t2 = [];
  assert.equal((await importBatch({ customers: [{ id: 'c' }], entries: [] }, async (t) => { t2.push(t); })).ok, true);
  assert.deepEqual(t2, ['customers']);
});

test('duplicate phones inside one paste are rejected after the first', () => {
  const r = parseCustomerCsv('A,,9876500001,ta,,\nB,,9876500001,ta,,', { shopId: 'S1', now: NOW, uuid });
  assert.equal(r.customers.length, 1);
  assert.equal(r.errors[0].line, 2);
});

test('Wispr dictionary: customer names, then items and aliases, deduplicated', () => {
  const list = wisprDictionary(
    [{ name: 'Lakshmi', honorific: 'akka' }, { name: 'Ravi', honorific: '' }, { name: 'lakshmi', honorific: 'akka' }],
    [{ name: 'Ponni rice', aliases: ['ponni', 'arisi'] }, { name: 'Aavin milk', aliases: ['aavin', 'ponni'] }],
  );
  assert.equal(list, 'Lakshmi akka\nRavi\nPonni rice\nAavin milk\nponni\narisi\naavin');
});

test('metrics CSV: one row per shop, quoted where needed', () => {
  const m = {
    entries: 10, firstTimeRate: 0.9, dailyActiveLast7: 5, recordedRate: 0.8,
    bySource: { earpiece: { count: 6, firstTimeRate: 1 }, wispr: { count: 4, firstTimeRate: 0.75 }, typed: { count: 0, firstTimeRate: null }, chip: { count: 0, firstTimeRate: null } },
    overdue30: { amount: 400, customers: 1 }, disputes: { baseline: 6, latestWeek: 2 },
  };
  const csv = metricsCsv([{ code: 'anna1', name: 'Annai "Big" Stores, Madurai', metrics: m }]).split('\n');
  assert.equal(csv[0], 'code,name,entries,first_time_rate,earpiece_count,earpiece_rate,wispr_count,wispr_rate,typed_count,typed_rate,chip_count,chip_rate,active_days_last7,overdue30_amount,overdue30_customers,recorded_rate,disputes_baseline,disputes_latest_week');
  assert.equal(csv[1], 'anna1,"Annai ""Big"" Stores, Madurai",10,0.9,6,1,4,0.75,0,,0,,5,400,1,0.8,6,2');
});

const fakeStorage = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

test('importGate: while a batch is unsaved, a new import (re-paste or double tap) is refused', () => {
  const storage = fakeStorage();
  const gate = importGate(storage, 'S1');
  const batch = { customers: [{ id: 'c1' }], entries: [] };
  gate.start(batch);
  assert.throws(() => gate.start({ customers: [{ id: 'c2' }], entries: [] }), /not fully saved/);
  assert.deepEqual(importGate(storage, 'S1').pending, batch, 'survives a page reload');
  assert.equal(importGate(storage, 'S2').pending, null, 'per shop');
  gate.finish();
  assert.equal(gate.pending, null);
  gate.start({ customers: [{ id: 'c3' }], entries: [] });
});

test('importGate: discard clears a batch that can never be saved', () => {
  const gate = importGate(fakeStorage(), 'S1');
  gate.start({ customers: [{ id: 'c1' }], entries: [] });
  gate.discard();
  assert.equal(gate.pending, null);
});