import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, seedData, emptyData, normaliseState, DEVICE_SETTINGS, localBackend, EVENTS_KEPT } from '../public/js/data.js';

const mem = () => { let s = null; return { load: () => s, save: (x) => { s = x; } }; };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

test('new entries get UUIDs and pilot metadata', () => {
  const s = createStore({ backend: mem(), mode: 'pilot', shopId: 'S1', deviceId: 'D1' });
  const c = s.addCustomer({ name: 'Lakshmi', honorific: 'akka' });
  assert.match(c.id, UUID);
  assert.equal(c.shopId, 'S1');
  const e = s.addEntry({ customerId: c.id, type: 'credit', items: [], amount: 100, source: 'earpiece', outcome: 'first_time' });
  assert.match(e.id, UUID);
  assert.equal(e.shopId, 'S1');
  assert.equal(e.deviceId, 'D1');
  assert.equal(e.recordedBy, 'D1');
  assert.equal(e.voidedAt, null);
  assert.equal(e.source, 'earpiece');
  assert.equal(e.outcome, 'first_time');
  assert.equal(typeof e.updatedAt, 'number');
});

test('pilot mode starts empty; demo mode seeds', () => {
  const p = createStore({ backend: mem(), mode: 'pilot' });
  assert.equal(p.mode, 'pilot');
  assert.equal(p.state.customers.length, 0);
  assert.equal(p.state.items.length, 0);
  assert.equal(p.state.settings.recogLang, 'ta-IN');
  const d = createStore({ backend: mem() });
  assert.equal(d.mode, 'demo');
  assert.equal(d.state.customers.length, 5);
});

test('emptyData has no records', () => {
  const e = emptyData();
  assert.deepEqual([e.customers.length, e.items.length, e.entries.length, e.events.length], [0, 0, 0, 0]);
});

test('voided entries are kept but excluded from balance and lists', () => {
  const s = createStore({ backend: mem() });
  const e = s.addEntry({ customerId: 'c1', type: 'credit', items: [], amount: 147 });
  assert.equal(s.balance('c1'), 1865);
  const v = s.voidEntry(e.id, 'undo');
  assert.ok(v.voidedAt);
  assert.equal(v.voidReason, 'undo');
  assert.equal(s.balance('c1'), 1718);
  assert.ok(s.state.entries.find((x) => x.id === e.id), 'entry is kept');
  assert.equal(s.entriesFor('c1').some((x) => x.id === e.id), false);
  assert.notEqual(s.lastEntry()?.id, e.id);
  assert.equal(s.todaysCredit(), 0);
  assert.equal(s.voidEntry('nope', 'undo'), null);
});

test('removeEntry no longer exists', () => {
  const s = createStore({ backend: mem() });
  assert.equal(s.removeEntry, undefined);
});

test('setEntryOutcome updates outcome', () => {
  const s = createStore({ backend: mem() });
  const e = s.addEntry({ customerId: 'c1', type: 'credit', items: [], amount: 10, outcome: 'first_time' });
  s.setEntryOutcome(e.id, 'undone');
  assert.equal(s.state.entries.find((x) => x.id === e.id).outcome, 'undone');
});

test('old-format state loads and normalises', () => {
  const old = JSON.stringify(seedData()); // sequential ids, no new fields
  const s = createStore({ backend: { load: () => old, save() {} } });
  assert.equal(s.balance('c1'), 1718);
  const e = s.addEntry({ customerId: 'c1', type: 'credit', items: [], amount: 1 });
  assert.match(e.id, UUID);
  assert.ok(s.state.entries.every((x) => 'voidedAt' in x && typeof x.updatedAt === 'number'));
  assert.ok(s.state.items.every((i) => i.priceStatus === 'confirmed'));
  assert.ok(Array.isArray(s.state.events));
});

test('normaliseState fills defaults without changing ids', () => {
  const n = normaliseState(seedData());
  assert.equal(n.entries[0].id, 'e1');
  assert.equal(n.entries[0].voidedAt, null);
});

test('onChange fires for writes but not for applyRemote', () => {
  const s = createStore({ backend: mem(), mode: 'pilot' });
  const seen = [];
  const off = s.onChange((ch) => seen.push(ch));
  const c = s.addCustomer({ name: 'Ravi' });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].table, 'customers');
  assert.equal(seen[0].record.id, c.id);
  s.applyRemote('customers', { id: 'remote-1', name: 'Selvi', honorific: 'akka', phone: '', lang: 'ta', updatedAt: 5 });
  assert.equal(seen.length, 1);
  assert.equal(s.customer('remote-1').name, 'Selvi');
  s.applyRemote('customers', { id: c.id, name: 'Ravi anna', updatedAt: c.updatedAt + 1000 });
  assert.equal(s.customer(c.id).name, 'Ravi anna', 'applyRemote replaces an existing record');
  s.setSetting('shopName', 'Annai Stores');
  assert.equal(seen.at(-1).table, 'settings');
  off();
  s.addCustomer({ name: 'X' });
  assert.equal(seen.length, 2);
});

test('phone-only settings save locally and never sync; shop settings sync without them', () => {
  const backend = mem();
  const s = createStore({ backend, mode: 'pilot', shopId: 'S1' });
  const seen = [];
  s.onChange((ch) => seen.push(ch));
  for (const [k, v] of [['clipMode', 'retry'], ['recogLang', 'hi-IN'], ['autoListen', false], ['speak', false], ['autoOpenWa', true]]) {
    s.setSetting(k, v);
    assert.equal(s.state.settings[k], v);
  }
  assert.equal(seen.length, 0, 'no change record for phone-only settings');
  assert.equal(JSON.parse(backend.load()).settings.clipMode, 'retry', 'still saved on this phone');
  s.setSetting('onboarded', true);
  assert.equal(seen.length, 1);
  const rec = seen[0].record;
  assert.equal(rec.onboarded, true);
  for (const k of DEVICE_SETTINGS) assert.ok(!(k in rec), `${k} is not synced`);
});

test('a remote settings row does not overwrite this phone\'s own settings', () => {
  const s = createStore({ backend: mem(), mode: 'pilot', shopId: 'S1' });
  s.setSetting('recogLang', 'hi-IN');
  s.applyRemote('settings', { shopId: 'S1', updatedAt: 9, recogLang: 'en-IN', clipMode: 'retry', shopName: 'Annai Stores' });
  assert.equal(s.state.settings.recogLang, 'hi-IN');
  assert.equal(s.state.settings.clipMode, undefined);
  assert.equal(s.state.settings.shopName, 'Annai Stores');
});

test('addEvent records events and fires onChange', () => {
  const s = createStore({ backend: mem(), mode: 'pilot', shopId: 'S1', deviceId: 'D1' });
  const seen = [];
  s.onChange((ch) => seen.push(ch.table));
  const ev = s.addEvent({ type: 'command', source: 'wispr' });
  assert.match(ev.id, UUID);
  assert.equal(ev.type, 'command');
  assert.equal(ev.source, 'wispr');
  assert.equal(ev.deviceId, 'D1');
  assert.equal(s.state.events.length, 1);
  assert.deepEqual(seen, ['events']);
});

test('unconfirmed item has null price until confirmPrice', () => {
  const s = createStore({ backend: mem(), mode: 'pilot' });
  const it = s.addItem({ name: 'Kadalai Paruppu', unit: 'kg', price: null, priceStatus: 'unconfirmed' });
  assert.equal(it.price, null);
  assert.equal(it.priceStatus, 'unconfirmed');
  s.confirmPrice(it.id, 120);
  assert.equal(s.item(it.id).priceStatus, 'confirmed');
  assert.equal(s.item(it.id).price, 120);
  const plain = s.addItem({ name: 'Sugar', unit: 'kg', price: 45 });
  assert.equal(plain.priceStatus, 'confirmed');
});

test('an item added without a price (or ₹0) is unconfirmed, not a ₹0 confirmed item', () => {
  const s = createStore({ backend: mem(), mode: 'pilot' });
  for (const price of ['', 0, '0', undefined, -5]) {
    const it = s.addItem({ name: 'X' + price, unit: 'kg', price });
    assert.equal(it.priceStatus, 'unconfirmed', `price ${JSON.stringify(price)}`);
    assert.equal(it.price, null);
  }
  assert.equal(s.addItem({ name: 'Rice', unit: 'kg', price: '48' }).price, 48);
});

test('old saved items with a ₹0 price load as unconfirmed', () => {
  const backend = mem();
  backend.save(JSON.stringify({ customers: [], items: [{ id: 'i1', name: 'Dal', unit: 'kg', price: 0 }], entries: [], settings: {} }));
  const s = createStore({ backend });
  assert.equal(s.item('i1').priceStatus, 'unconfirmed');
});

test('"last entry" is this phone\'s own: an entry pulled from staff or another phone is never picked', () => {
  const s = createStore({ backend: mem(), mode: 'pilot', shopId: 'S1', deviceId: 'D1' });
  const c = s.addCustomer({ name: 'Ravi' });
  const mine = s.addEntry({ customerId: c.id, type: 'credit', items: [], amount: 100 });
  s.applyRemote('entries', { id: 'staff1', customerId: c.id, type: 'opening', items: [], amount: 1700, ts: 1, deviceId: 'admin', updatedAt: Date.now() + 5000, voidedAt: null });
  s.applyRemote('entries', { id: 'p2', customerId: c.id, type: 'credit', items: [], amount: 30, ts: Date.now(), deviceId: 'D2', updatedAt: Date.now() + 9000, voidedAt: null });
  assert.equal(s.lastEntry().id, mine.id);
});

test('a failed save keeps the entry in memory, raises persist.ok=false, and the next good save clears it', () => {
  let full = false;
  let saved = null;
  const backend = {
    load: () => null,
    save: (s) => { if (full) throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' }); saved = s; },
  };
  const store = createStore({ backend });
  const seen = [];
  store.onPersist((p) => seen.push(p));
  let changes = 0;
  store.onChange(() => { changes++; });
  full = true;
  const before = store.balance('c1');
  const e = store.addEntry({ customerId: 'c1', type: 'credit', items: [], amount: 100 });
  assert.ok(e && e.id, 'the entry is still returned');
  assert.equal(store.balance('c1'), before + 100);
  assert.equal(changes, 1);
  assert.deepEqual(store.persist, { ok: false, error: 'quota' });
  assert.deepEqual(seen.at(-1), { ok: false, error: 'quota' });
  full = false;
  assert.equal(store.retrySave(), true);
  assert.equal(store.persist.ok, true);
  assert.ok(JSON.parse(saved).entries.some((x) => x.id === e.id));
});

test('localBackend.save returns false and calls onError when storage throws', () => {
  const prev = globalThis.localStorage;
  globalThis.localStorage = /** @type {any} */ ({
    getItem: () => null,
    setItem: () => { throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' }); },
  });
  try {
    const errors = [];
    const b = localBackend('k', { onError: (err) => errors.push(err) });
    assert.equal(b.save('x'), false);
    assert.equal(errors.length, 1);
    assert.equal(errors[0].message, 'quota');
  } finally {
    if (prev === undefined) delete globalThis.localStorage; else globalThis.localStorage = prev;
  }
});

test('unparseable stored ledger is backed up before anything overwrites it', () => {
  const calls = [];
  const backend = {
    load: () => '{"customers":[{bad',
    backup: (raw) => calls.push(['backup', raw]),
    save: () => calls.push(['save']),
  };
  const store = createStore({ mode: 'pilot', backend });
  assert.equal(store.recovered, true);
  store.addCustomer({ name: 'Lakshmi' });
  assert.deepEqual(calls[0], ['backup', '{"customers":[{bad']);
  assert.ok(calls.slice(1).every((c) => c[0] === 'save') && calls.length > 1, 'saves come only after the backup');
});

test('a normal load is not marked recovered', () => {
  assert.equal(createStore({ backend: mem() }).recovered, false);
});

test('only the newest 500 events are kept on the phone', () => {
  assert.equal(EVENTS_KEPT, 500);
  const store = createStore({ backend: mem(), mode: 'pilot' });
  const added = [];
  for (let i = 0; i < 600; i++) added.push(store.addEvent({ type: 'command', source: 'typed' }));
  assert.equal(store.state.events.length, 500);
  assert.equal(store.state.events[0].id, added[100].id, 'the first kept event is the 101st added');
  assert.equal(store.state.events.at(-1).id, added[599].id);
});

test('events are trimmed on load too', () => {
  const events = Array.from({ length: 700 }, (_, i) => ({ id: 'ev' + i, type: 'command', ts: i }));
  assert.equal(normaliseState({ customers: [], events }).events.length, 500);
  assert.equal(normaliseState({ customers: [], events }).events[0].id, 'ev200');
});

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('indexed balances equal a full scan after random adds, voids and remote merges', () => {
  const store = createStore({ backend: mem() });
  const rnd = mulberry32(42);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const ids = store.state.customers.map((c) => c.id);
  const scan = (id) => store.state.entries.filter((e) => e.customerId === id && !e.voidedAt)
    .reduce((s, e) => s + (e.type === 'payment' ? -e.amount : e.amount), 0);
  let n = 0;
  for (let i = 1; i <= 2000; i++) {
    const r = rnd();
    if (r < 0.4) {
      store.addEntry({ customerId: pick(ids), type: rnd() < 0.7 ? 'credit' : 'payment', items: [], amount: 1 + Math.floor(rnd() * 500) });
    } else if (r < 0.6) {
      const e = pick(store.state.entries);
      store.voidEntry(e.id, 'test');
    } else if (r < 0.75) {
      const e = pick(store.state.entries); // a remote void of a local entry
      store.applyRemote('entries', { ...e, voidedAt: e.voidedAt ?? 123, updatedAt: (e.updatedAt || 0) + 1 });
    } else if (r < 0.9) {
      store.applyRemote('entries', { id: 'remote-' + i, customerId: pick(ids), type: rnd() < 0.5 ? 'credit' : 'payment', items: [], amount: 1 + Math.floor(rnd() * 300), ts: 1000 + i, updatedAt: 1000 + i });
    } else {
      const e = pick(store.state.entries); // a remote outcome change keeps the balance
      store.applyRemote('entries', { ...e, outcome: 'corrected', updatedAt: (e.updatedAt || 0) + 1 });
    }
    if (i % 100 === 0) {
      for (const id of ids) assert.equal(store.balance(id), scan(id), `customer ${id} after ${i} operations`);
      n++;
    }
  }
  assert.equal(n, 20);
  assert.equal(store.get('customers', 'c1'), store.state.customers[0]);
  assert.equal(store.get('items', 'i2'), store.state.items[1]);
  for (const id of ids) {
    const expected = store.state.entries.filter((e) => e.customerId === id && !e.voidedAt).sort((a, b) => b.ts - a.ts).map((e) => e.id);
    assert.deepEqual(store.entriesFor(id).map((e) => e.id), expected);
  }
});

test('the index follows customers, items, removals and reset', () => {
  const store = createStore({ backend: mem() });
  const c = store.addCustomer({ name: 'Selvam' });
  assert.equal(store.get('customers', c.id), c);
  store.applyRemote('customers', { id: 'rc1', name: 'Remote', updatedAt: 5 });
  assert.equal(store.customer('rc1').name, 'Remote');
  store.applyRemote('customers', { id: 'rc1', name: 'Remote 2', updatedAt: 6 });
  assert.equal(store.customer('rc1').name, 'Remote 2');
  store.removeItem('i1');
  assert.equal(store.item('i1'), undefined);
  store.applyRemote('items', { id: 'i2', deletedAt: 9, updatedAt: 9 });
  assert.equal(store.item('i2'), undefined);
  const e = store.addEntry({ customerId: c.id, type: 'credit', items: [], amount: 70 });
  assert.equal(store.balance(c.id), 70);
  store.reset();
  assert.equal(store.customer(c.id), undefined);
  assert.equal(store.balance(c.id), 0);
  assert.equal(store.get('entries', e.id), undefined);
  assert.equal(store.balance('c1'), 1718);
  assert.ok(store.item('i1'));
});

test('DEVICE_SETTINGS includes largeText, so it stays on the phone', () => {
  assert.ok(DEVICE_SETTINGS.includes('largeText'));
});

test('DEVICE_SETTINGS includes theme, so dark mode on one phone never changes another', () => {
  assert.ok(DEVICE_SETTINGS.includes('theme'));
});
