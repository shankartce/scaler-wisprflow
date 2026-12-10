import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, localBackend } from '../public/js/data.js';
import { createOutbox, createSync, mergeRecord, supabaseRemote, toRow, fromRow } from '../public/js/sync.js';

const mem = () => { let s = null; return { load: () => s, save: (x) => { s = x; } }; };

// Fake server: like the real trigger, every write gets a server-assigned syncedAt from one clock.
function fakeRemote() {
  const tables = { customers: [], items: [], entries: [], events: [], settings: [] };
  let clock = 1000;
  return {
    tables,
    fail: false,
    upserts: 0,
    before: null,
    add(table, row) { tables[table].push({ ...row, syncedAt: ++clock }); },
    async upsert(table, rows) {
      if (this.fail) throw new Error('offline');
      if (this.before) await this.before(table, rows);
      this.upserts++;
      for (const r of rows) {
        const key = table === 'settings' ? 'shopId' : 'id';
        const i = tables[table].findIndex((x) => x[key] === r[key]);
        const row = { ...r, syncedAt: ++clock };
        if (i >= 0) tables[table][i] = row; else tables[table].push(row);
      }
    },
    async since(table, after) {
      if (this.fail) throw new Error('offline');
      return tables[table].filter((r) => r.syncedAt > after).sort((a, b) => a.syncedAt - b.syncedAt);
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
  remote.add('customers', { id: 'r1', shopId: 'S1', name: 'Selvi', honorific: 'akka', phone: '', lang: 'ta', updatedAt: 10 });
  assert.equal(await sync.pullOnce(), 1);
  assert.equal(store.customer('r1').name, 'Selvi');
  assert.equal(outbox.size, 0);
});

test('cursor advances to the max server syncedAt pulled', async () => {
  const { remote, sync, cursor } = setup();
  remote.add('customers', { id: 'a', name: 'A', updatedAt: 10 });
  remote.add('customers', { id: 'b', name: 'B', updatedAt: 30 });
  await sync.pullOnce();
  assert.equal(JSON.parse(cursor.load()).customers, remote.tables.customers[1].syncedAt);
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
  remote.add('items', { id: 'i9', name: 'Sugar', unit: 'kg', price: 45, priceStatus: 'confirmed', updatedAt: 1 });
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
  assert.match(calls[1].url, /synced_at=gte\.0&/);
  assert.equal(rows[0].shopId, 'S1');
});

test('a record changed during an in-flight push is re-sent, and changes queued behind it are not lost', async () => {
  const { store, remote, outbox } = setup();
  const c = store.addCustomer({ name: 'Ravi' });
  const e1 = store.addEntry({ customerId: c.id, type: 'credit', items: [], amount: 100 });
  const e0 = store.addEntry({ customerId: c.id, type: 'credit', items: [], amount: 70 });
  const small = createSync({ store: { onChange() {}, state: store.state, applyRemote() {} }, remote, outbox, cursor: mem(), batch: 2 });
  let voided = false;
  remote.before = async () => { if (!voided) { voided = true; store.voidEntry(e1.id, 'undo'); } };
  await small.pushOnce(); // sends [customer, e1]; e1 is voided while that request is in flight
  remote.before = null;
  for (let i = 0; i < 5 && outbox.size; i++) await small.pushOnce();
  assert.equal(outbox.size, 0);
  assert.ok(remote.tables.entries.find((x) => x.id === e0.id), 'the ₹70 entry reached the server');
  assert.ok(remote.tables.entries.find((x) => x.id === e1.id).voidedAt, 'the void reached the server');
});

test('rows written late with an old device clock are still pulled (cursor is server time)', async () => {
  const { store, remote, sync } = setup();
  remote.add('entries', { id: 'fast', customerId: 'a', type: 'credit', items: [], amount: 10, ts: 1, updatedAt: Date.now() + 600000, voidedAt: null }); // phone clock 10 min fast
  await sync.pullOnce();
  remote.add('entries', { id: 'late', customerId: 'a', type: 'credit', items: [], amount: 40, ts: 5, updatedAt: 5, voidedAt: null });
  await sync.pullOnce();
  assert.ok(store.state.entries.find((x) => x.id === 'late'), 'an entry synced late from an offline phone arrives');
});

test('a row the server rejects is set aside; the rest of the queue still syncs', async () => {
  const { store, remote, outbox, sync } = setup();
  const c = store.addCustomer({ name: 'Ravi' });
  const bad = store.addEntry({ customerId: c.id, type: 'credit', items: [], amount: 100 });
  store.addEntry({ customerId: c.id, type: 'credit', items: [], amount: 50 });
  remote.before = async (table, rows) => {
    if (rows.some((r) => r.id === bad.id)) { const err = new Error('HTTP 400 check violation'); err.status = 400; throw err; }
  };
  await sync.syncNow();
  assert.equal(outbox.size, 0);
  assert.equal(remote.tables.entries.length, 1);
  assert.equal(remote.tables.customers.length, 1);
  assert.equal(sync.status.rejected, 1);
  assert.equal(outbox.rejected[0].record.id, bad.id);
});

test('an expired sign-in (401) keeps the outbox and reports authExpired', async () => {
  const { store, remote, outbox, sync } = setup();
  store.addCustomer({ name: 'Ravi' });
  remote.before = async () => { const err = new Error('HTTP 401 JWT expired'); err.status = 401; throw err; };
  await sync.syncNow();
  assert.equal(outbox.size, 1);
  assert.equal(sync.status.authExpired, true);
  remote.before = null;
  await sync.syncNow();
  assert.equal(sync.status.authExpired, false);
  assert.equal(outbox.size, 0);
});

test('deleting an item syncs a tombstone; a pulled tombstone removes the item', async () => {
  const { store, remote, sync } = setup();
  const it = store.addItem({ name: 'Sugar', unit: 'kg', price: 45 });
  await sync.syncNow();
  store.removeItem(it.id);
  assert.equal(store.item(it.id), undefined);
  await sync.syncNow();
  assert.ok(remote.tables.items[0].deletedAt, 'server keeps the row, marked deleted');
  const other = createStore({ backend: mem(), mode: 'pilot', shopId: 'S1', deviceId: 'D2' });
  const sync2 = createSync({ store: other, remote, outbox: createOutbox(mem()), cursor: mem() });
  await sync2.pullOnce();
  assert.equal(other.item(it.id), undefined, 'a deleted item never appears on another phone');
});

test('a confirmed remote price beats a local unconfirmed item whatever the clocks say', () => {
  const local = { id: 'i', name: 'Dal', price: null, priceStatus: 'unconfirmed', updatedAt: 9e12 };
  const remote = { id: 'i', name: 'Dal', price: 120, priceStatus: 'confirmed', updatedAt: 5 };
  const m = mergeRecord('items', local, remote);
  assert.equal(m.price, 120);
  assert.equal(m.priceStatus, 'confirmed');
});

test('supabaseRemote pulls by server synced_at with an overlap, paging past 1000 rows', async () => {
  const calls = [];
  const page = (n, from) => Array.from({ length: n }, (_, i) => ({ id: 'r' + (from + i), shop_id: 'S1', name: 'x', updated_at: 1, synced_at: 5000 }));
  const fetch = async (url) => {
    calls.push(url);
    return { ok: true, status: 200, json: async () => (calls.length === 1 ? page(1000, 0) : page(2, 1000)), text: async () => '' };
  };
  const r = supabaseRemote({ url: 'https://x.supabase.co', anonKey: 'anon', getToken: async () => 'T', fetch });
  const rows = await r.since('customers', 100000);
  assert.equal(rows.length, 1002);
  assert.match(calls[0], /synced_at=gte\.40000(&|$)/, 'starts 60 s before the cursor');
  assert.match(calls[0], /order=synced_at\.asc,id\.asc/);
  assert.match(decodeURIComponent(calls[1]), /or=\(synced_at\.gt\.5000,and\(synced_at\.eq\.5000,id\.gt\.r999\)\)/);
  assert.equal(rows[0].syncedAt, 5000);
});

test('supabaseRemote errors carry the HTTP status', async () => {
  const fetch = async () => ({ ok: false, status: 401, text: async () => 'JWT expired', json: async () => ({}) });
  const r = supabaseRemote({ url: 'https://x.supabase.co', anonKey: 'anon', getToken: async () => 'T', fetch });
  await assert.rejects(r.upsert('customers', [{ id: 'a' }]), (e) => e.status === 401);
  await assert.rejects(r.since('customers', 0), (e) => e.status === 401);
});

test('an outbox saved by the previous version (plain array) still loads and pushes', async () => {
  const backend = mem();
  backend.save(JSON.stringify([{ table: 'customers', record: { id: 'old', name: 'Ravi', updatedAt: 1 } }]));
  const outbox = createOutbox(backend);
  assert.equal(outbox.size, 1);
  outbox.ack(outbox.peek(1).map((c) => c.seq));
  assert.equal(outbox.size, 0);
});

test('status.pulledAt is set only after a pull that succeeds', async () => {
  const { remote, sync } = setup();
  assert.equal(sync.status.pulledAt, null);
  remote.fail = true;
  await sync.pullOnce();
  assert.equal(sync.status.pulledAt, null, 'a failed pull does not count');
  remote.fail = false;
  await sync.pullOnce();
  assert.ok(sync.status.pulledAt > 0);
});
test('syncNow during a running sync waits for it (so a caller sees its pull)', async () => {
  const { remote, sync } = setup();
  const since = remote.since.bind(remote);
  remote.since = async (...a) => { await new Promise((r) => setTimeout(r, 20)); return since(...a); };
  const first = sync.syncNow();
  await sync.syncNow();
  assert.ok(sync.status.pulledAt > 0, 'the second call returned only after the running pull finished');
  await first;
});
test('outbox save failure raises the same persist error', () => {
  const prev = globalThis.localStorage;
  globalThis.localStorage = /** @type {any} */ ({
    getItem: () => null,
    setItem: () => { throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' }); },
  });
  try {
    const errors = [];
    const outbox = createOutbox(localBackend('k', { onError: (err) => errors.push(err) }));
    assert.doesNotThrow(() => outbox.push({ table: 'entries', record: { id: 'x1' } }));
    assert.equal(outbox.size, 1, 'the change is still queued in memory');
    assert.equal(errors.length, 1);
  } finally {
    if (prev === undefined) delete globalThis.localStorage; else globalThis.localStorage = prev;
  }
});

test('fullPull ignores a saved cursor and pulls from zero', async () => {
  const store = createStore({ backend: mem(), mode: 'pilot', shopId: 'S1', deviceId: 'D1' });
  const remote = fakeRemote();
  const asked = [];
  const since = remote.since.bind(remote);
  remote.since = (t, after) => { asked.push([t, after]); return since(t, after); };
  const cursor = { load: () => '{"entries":999999,"customers":999999}', save: () => {} };
  const sync = createSync({ store, remote, outbox: createOutbox(mem()), cursor, fullPull: true });
  await sync.pullOnce();
  assert.ok(asked.length >= 4);
  assert.ok(asked.every(([, after]) => after === 0), JSON.stringify(asked));
});

test('a settings row skipped while local settings wait is applied on a later pull', async () => {
  const { store, remote, outbox, sync, cursor } = setup();
  store.setSetting('shopName', 'Local');
  remote.add('settings', { shopId: 'S1', shopName: 'Remote', updatedAt: 5 });
  const at = remote.tables.settings[0].syncedAt;
  await sync.pullOnce();
  assert.equal(store.state.settings.shopName, 'Local', 'a local edit waiting to be pushed is not overwritten');
  const saved = JSON.parse(cursor.load() || '{}');
  assert.ok(!(saved.settings >= at), 'the cursor does not move past the skipped row');
  outbox.ack(outbox.peek(100).map((c) => c.seq));
  await sync.pullOnce();
  assert.equal(store.state.settings.shopName, 'Remote');
});

test('a trimmed event is still in the outbox', () => {
  const { store, remote, outbox } = setup();
  remote.fail = true;
  const first = store.addEvent({ type: 'command', source: 'typed' });
  for (let i = 0; i < 599; i++) store.addEvent({ type: 'command', source: 'typed' });
  assert.equal(store.state.events.length, 500, 'the phone keeps only the newest events');
  const queued = outbox.peek(1000).filter((c) => c.table === 'events');
  assert.equal(queued.length, 600);
  assert.ok(queued.some((c) => c.record.id === first.id), 'a trimmed event is still pushed');
});
