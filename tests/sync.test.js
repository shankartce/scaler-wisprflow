import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../public/js/data.js';
import { createOutbox, createSync, mergeRecord, supabaseRemote, toRow, fromRow } from '../public/js/sync.js';

const mem = () => { let s = null; return { load: () => s, save: (x) => { s = x; } }; };

function fakeRemote() {
  const tables = { customers: [], items: [], entries: [], events: [], settings: [] };
  return {
    tables,
    fail: false,
    upserts: 0,
    async upsert(table, rows) {
      if (this.fail) throw new Error('offline');
      this.upserts++;
      for (const r of rows) {
        const key = table === 'settings' ? 'shopId' : 'id';
        const i = tables[table].findIndex((x) => x[key] === r[key]);
        if (i >= 0) tables[table][i] = { ...r }; else tables[table].push({ ...r });
      }
    },
    async since(table, after) {
      if (this.fail) throw new Error('offline');
      return tables[table].filter((r) => (r.updatedAt || 0) > after).sort((a, b) => a.updatedAt - b.updatedAt);
    },
  };
}

function setup() {
  const store = createStore({ backend: mem(), mode: 'pilot', shopId: 'S1', deviceId: 'D1' });
  const remote = fakeRemote();
  const outbox = createOutbox(mem());
  const cursor = mem();
  const sync = createSync({ store, remote, outbox, cursor });
  return { store, remote, outbox, sync, cursor };
}

test('writes queue offline and push when remote is reachable', async () => {
  const { store, remote, outbox, sync } = setup();
  remote.fail = true;
  const c = store.addCustomer({ name: 'Lakshmi', honorific: 'akka' });
  store.addEntry({ customerId: c.id, type: 'credit', items: [], amount: 100 });
  assert.equal(outbox.size, 2);
  assert.equal(await sync.pushOnce(), 0);
  assert.equal(outbox.size, 2, 'nothing dropped on failure');
  assert.ok(sync.status.lastError);
  remote.fail = false;
  assert.equal(await sync.pushOnce(), 2);
  assert.equal(outbox.size, 0);
  assert.equal(remote.tables.entries.length, 1);
  assert.equal(remote.tables.customers[0].name, 'Lakshmi');
});

test('outbox coalesces repeated changes to the same record', () => {
  const { store, outbox } = setup();
  const c = store.addCustomer({ name: 'Ravi' });
  store.updateCustomer(c.id, { phone: '9876500000' });
  assert.equal(outbox.size, 1);
  assert.equal(outbox.peek(1)[0].record.phone, '9876500000');
});

test('outbox survives a reload', () => {
  const backend = mem();
  const a = createOutbox(backend);
  a.push({ table: 'customers', record: { id: 'x', updatedAt: 1 } });
  const b = createOutbox(backend);
  assert.equal(b.size, 1);
});

test('pull applies remote rows without re-queuing them', async () => {
  const { store, remote, outbox, sync } = setup();
  remote.tables.customers.push({ id: 'r1', shopId: 'S1', name: 'Selvi', honorific: 'akka', phone: '', lang: 'ta', updatedAt: 10 });
  assert.equal(await sync.pullOnce(), 1);
  assert.equal(store.customer('r1').name, 'Selvi');
  assert.equal(outbox.size, 0);
});

test('cursor advances to max updatedAt pulled', async () => {
  const { remote, sync, cursor } = setup();
  remote.tables.customers.push({ id: 'a', name: 'A', updatedAt: 10 }, { id: 'b', name: 'B', updatedAt: 30 });
  await sync.pullOnce();
  assert.equal(JSON.parse(cursor.load()).customers, 30);
  assert.equal(await sync.pullOnce(), 0, 'nothing new on the second pull');
});

test('merge keeps earliest voidedAt; entries never overwritten', () => {
  const a = { id: 'x', amount: 100, updatedAt: 1, voidedAt: null };
  const b = { id: 'x', amount: 999, updatedAt: 5, voidedAt: 3, voidReason: 'staff' };
  assert.deepEqual(mergeRecord('entries', a, b), { ...a, voidedAt: 3, voidReason: 'staff', updatedAt: 5 });
  const c = { id: 'x', amount: 100, updatedAt: 9, voidedAt: 2, voidReason: 'undo' };
  assert.equal(mergeRecord('entries', c, b).voidedAt, 2, 'a void is never undone by an older copy');
  assert.equal(mergeRecord('entries', c, b).voidReason, 'undo');
});

test('customers: last write wins by updatedAt', () => {
  const local = { id: 'c', name: 'Ravi', updatedAt: 10 };
  assert.equal(mergeRecord('customers', local, { id: 'c', name: 'Ravi anna', updatedAt: 20 }).name, 'Ravi anna');
  assert.equal(mergeRecord('customers', local, { id: 'c', name: 'Old', updatedAt: 5 }).name, 'Ravi');
});

test('pulled older entry copy does not un-void a local void', async () => {
  const { store, remote, sync } = setup();
  const c = store.addCustomer({ name: 'Ravi' });
  const e = store.addEntry({ customerId: c.id, type: 'payment', items: [], amount: 500 });
  await sync.pushOnce();
  store.voidEntry(e.id, 'undo');
  remote.tables.entries[0].updatedAt = e.updatedAt + 1; // remote copy (not voided) looks newer
  await sync.pullOnce();
  assert.ok(store.state.entries.find((x) => x.id === e.id).voidedAt);
  assert.equal(store.balance(c.id), 0);
});

test('syncNow pushes then pulls', async () => {
  const { store, remote, sync } = setup();
  store.addCustomer({ name: 'Local' });
  remote.tables.items.push({ id: 'i9', name: 'Sugar', unit: 'kg', price: 45, priceStatus: 'confirmed', updatedAt: 1 });
  const r = await sync.syncNow();
  assert.deepEqual(r, { pushed: 1, pulled: 2 }); // pulls back its own customer plus the new item
  assert.ok(store.item('i9'));
});

test('row mapping: camelCase ↔ snake_case with only known columns', () => {
  const row = toRow('entries', { id: 'e', shopId: 'S1', customerId: 'c', type: 'credit', items: [], amount: 5, ts: 1, voidedAt: null, updatedAt: 2, junk: 1 });
  assert.equal(row.customer_id, 'c');
  assert.equal(row.shop_id, 'S1');
  assert.equal(row.voided_at, null);
  assert.equal('junk' in row, false);
  assert.equal('source' in row, true, 'every known column present so bulk upserts share keys');
  const back = fromRow('entries', row);
  assert.equal(back.customerId, 'c');
  const s = toRow('settings', { shopId: 'S1', updatedAt: 3, speak: false });
  assert.deepEqual(s, { shop_id: 'S1', data: { speak: false }, updated_at: 3 });
  assert.deepEqual(fromRow('settings', s), { shopId: 'S1', updatedAt: 3, speak: false });
});

test('supabaseRemote upserts with merge-duplicates and pulls by updated_at', async () => {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url, init });
    return { ok: true, status: 200, json: async () => [{ id: 'c1', shop_id: 'S1', name: 'A', updated_at: 7 }], text: async () => '[]' };
  };
  const r = supabaseRemote({ url: 'https://x.supabase.co', anonKey: 'anon', getToken: async () => 'TOKEN', fetch });
  await r.upsert('customers', [{ id: 'c1', shopId: 'S1', name: 'A', updatedAt: 7 }]);
  assert.match(calls[0].url, /\/rest\/v1\/customers\?on_conflict=id/);
  assert.equal(calls[0].init.method, 'POST');
  assert.match(calls[0].init.headers.prefer, /resolution=merge-duplicates/);
  assert.equal(calls[0].init.headers.authorization, 'Bearer TOKEN');
  const rows = await r.since('customers', 5);
  assert.match(calls[1].url, /updated_at=gt\.5/);
  assert.equal(rows[0].shopId, 'S1');
});
