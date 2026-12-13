// Munshi data layer: seed data + a tiny store backed by localStorage
// (or an in-memory map when running under Node for tests).

const STORE_KEY = 'bolkhata.v1';

const DAY = 24 * 60 * 60 * 1000;

/** Events kept on the phone (the newest). Every event still goes to the server through the outbox. */
export const EVENTS_KEPT = 500;

export function seedData(now = Date.now()) {
  const customers = [
    { id: 'c1', name: 'Lakshmi', honorific: 'akka', phone: '9876501001', lang: 'ta' },
    { id: 'c2', name: 'Lakshmi Murugan', honorific: '', phone: '9876501002', lang: 'ta' },
    { id: 'c3', name: 'Ravi', honorific: 'anna', phone: '9876501003', lang: 'ta' },
    { id: 'c4', name: 'Selvi', honorific: 'akka', phone: '9876501004', lang: 'ta' },
    { id: 'c5', name: 'Fatima', honorific: 'didi', phone: '9876501005', lang: 'hi' },
  ];

  const items = [
    { id: 'i1', name: 'Ponni rice', aliases: ['rice', 'arisi', 'chawal', 'chaval', 'ponni'], unit: 'kg', price: 60 },
    { id: 'i2', name: 'Aavin milk', aliases: ['milk', 'paal', 'pal', 'doodh', 'aavin', 'avin'], unit: 'packet', price: 27 },
    { id: 'i3', name: 'Atta', aliases: ['wheat flour', 'godhumai maavu', 'godhumai', 'aata', 'gehun'], unit: 'kg', price: 55 },
    { id: 'i4', name: 'Toor dal', aliases: ['thuvaram paruppu', 'thuvaram', 'toor', 'tuvar dal', 'arhar dal', 'arhar'], unit: 'kg', price: 140 },
    { id: 'i5', name: 'Sugar', aliases: ['sakkarai', 'sakkara', 'cheeni', 'chini', 'shakkar'], unit: 'kg', price: 45 },
    { id: 'i6', name: 'Sunflower oil', aliases: ['oil', 'ennai', 'ennei', 'tel', 'tael', 'gold winner'], unit: 'litre', price: 160 },
    { id: 'i7', name: 'Parle-G', aliases: ['parle g', 'parle', 'biscuit', 'biscuits'], unit: 'packet', price: 10 },
    { id: 'i8', name: 'Amul butter', aliases: ['butter', 'amul', 'makhan', 'vennai'], unit: 'packet', price: 58 },
    { id: 'i9', name: 'Eggs', aliases: ['egg', 'muttai', 'mutta', 'anda', 'ande'], unit: 'piece', price: 7 },
    { id: 'i10', name: 'Onion', aliases: ['onions', 'vengayam', 'vengaayam', 'pyaaz', 'pyaz', 'kanda'], unit: 'kg', price: 40 },
    { id: 'i11', name: 'Tomato', aliases: ['tomatoes', 'thakkali', 'takkali', 'tamatar'], unit: 'kg', price: 30 },
    { id: 'i12', name: 'Salt', aliases: ['uppu', 'namak', 'tata salt'], unit: 'packet', price: 25 },
    { id: 'i13', name: 'Tea powder', aliases: ['tea', 'chai patti', 'chai', 'theyilai', 'tea thool', '3 roses', 'three roses'], unit: 'packet', price: 120 },
    { id: 'i14', name: 'Bread', aliases: ['pav', 'roti bread'], unit: 'packet', price: 40 },
    { id: 'i15', name: 'Maggi', aliases: ['maggie', 'noodles'], unit: 'packet', price: 14 },
  ];

  // Opening balances are stored as ledger entries so every rupee is traceable.
  /** @type {Array<[string, number, number]>} */
  const opening = [
    ['c1', 1718, 12], ['c2', 950, 9], ['c3', 1240, 15], ['c4', 2450, 20], ['c5', 2100, 11],
  ];
  const entries = opening.map(([customerId, amount, daysAgo], i) => ({
    id: 'e' + (i + 1),
    customerId,
    type: 'opening',
    items: [],
    amount,
    ts: now - daysAgo * DAY,
    note: 'Carried forward from notebook',
  }));

  return {
    customers,
    items,
    entries,
    events: [],
    settings: { recogLang: 'en-IN', speak: true },
    seq: 100,
  };
}

/** Starting state for a real (pilot) shop: no demo customers, items or entries. */
export function emptyData() {
  return {
    customers: [],
    items: [],
    entries: [],
    events: [],
    settings: { recogLang: 'ta-IN', speak: true, autoListen: true },
  };
}

/** Fill fields added for the pilot into state saved by older versions. Existing ids are kept. */
export function normaliseState(raw) {
  const s = raw || {};
  s.customers = (s.customers || []).map((c) => ({ ...c, updatedAt: c.updatedAt ?? 0 }));
  s.items = (s.items || []).map((i) => ({
    ...i,
    priceStatus: Number(i.price) > 0 ? i.priceStatus || 'confirmed' : 'unconfirmed',
    updatedAt: i.updatedAt ?? 0,
  }));
  s.entries = (s.entries || []).map((e) => ({
    ...e,
    voidedAt: e.voidedAt ?? null,
    updatedAt: e.updatedAt ?? e.ts ?? 0,
  }));
  s.events = (s.events || []).slice(-EVENTS_KEPT);
  s.settings = s.settings || {};
  return s;
}

/** Settings that belong to one phone (its mic, language, voice), not the shop: kept local, never synced. */
export const DEVICE_SETTINGS = ['recogLang', 'autoListen', 'bargeIn', 'speak', 'clipMode', 'voiceEngine', 'autoOpenWa', 'largeText', 'theme'];
const isDeviceSetting = (k) => DEVICE_SETTINGS.includes(k);
const sharedSettings = (all) => Object.fromEntries(Object.entries(all).filter(([k]) => !isDeviceSetting(k)));

const uuid = () => globalThis.crypto.randomUUID();

function memoryBackend() {
  let saved = null;
  return { load: () => saved, save: (s) => { saved = s; } };
}

/**
 * localStorage-backed persistence. The key defaults to the demo key; pilot shops pass their own.
 * `save` never throws (callers run inside change listeners): it returns false and calls `onError`
 * when the write fails, for example when storage is full.
 * @param {string} [key]
 * @param {{ onError?: (err: any) => void }} [opts]
 */
export function localBackend(key = STORE_KEY, { onError = () => {} } = {}) {
  return {
    load: () => {
      try { return localStorage.getItem(key); } catch { return null; }
    },
    /** Keep unreadable stored text under its own key, so nothing overwrites it. */
    backup: (raw) => {
      try { localStorage.setItem(`${key}.corrupt.${Date.now()}`, raw); } catch (err) { onError(err); }
    },
    /** @param {string} s */
    save: (s) => {
      try { localStorage.setItem(key, s); return true; } catch (err) { onError(err); return false; }
    },
  };
}

const live = (e) => !e.voidedAt;

export function createStore(opts = {}) {
  const mode = opts.mode === 'pilot' ? 'pilot' : 'demo';
  const shopId = opts.shopId ?? null;
  const deviceId = opts.deviceId ?? null;
  const backend = opts.backend ||
    (typeof localStorage !== 'undefined' ? localBackend() : memoryBackend());
  const listeners = new Set();
  const changeListeners = new Set();
  const persistListeners = new Set();
  /** Whether the last write reached this phone's storage. A failed write keeps the state in memory. */
  let persist = { ok: true, error: null };
  let state;
  let raw = null;
  try { raw = backend.load(); } catch { raw = null; }
  try { state = raw ? JSON.parse(raw) : null; } catch { state = null; }
  // Stored text that can't be read is kept (backup) before anything is written over it; sync then
  // pulls everything back from the server (`recovered` → a full pull).
  const recovered = Boolean(raw) && (!state || !state.customers);
  if (recovered && typeof backend.backup === 'function') {
    try { backend.backup(raw); } catch { /* keep going: the app must still open */ }
  }
  if (!state || !state.customers) state = mode === 'pilot' ? emptyData() : seedData(opts.now);
  state = normaliseState(state);

  /** Write the whole state. Returns false (and raises `persist`) when the backend refuses it. */
  const write = () => {
    let ok;
    let error = null;
    try {
      ok = backend.save(JSON.stringify(state)) !== false; // backends that return nothing count as success
      if (!ok) error = 'not saved';
    } catch (err) {
      ok = false;
      error = (err && err.message) || String(err);
    }
    if (ok !== persist.ok || error !== persist.error) {
      persist = { ok, error };
      persistListeners.forEach((fn) => fn({ ...persist }));
    }
    return ok;
  };
  const save = () => {
    write();
    listeners.forEach((fn) => fn(state));
  };
  /** Persist and announce a local write so the sync outbox can pick it up. */
  const changed = (table, record) => {
    save();
    changeListeners.forEach((fn) => fn({ table, record }));
  };
  const stamp = () => Date.now();
  const meta = () => ({ shopId, updatedAt: stamp() });

  // In-memory indexes, kept in step with every write below (state is only changed through the store):
  // records by id per table, each customer's entries in ledger order, and a per-customer balance cache.
  // A balance is summed from that customer's entries in ledger order, so it equals a full scan exactly.
  const INDEXED = ['customers', 'items', 'entries'];
  /** @type {Record<string, Map<string, any>>} */
  let byId = {};
  /** @type {Map<string, any[]>} */
  let byCustomer = new Map();
  /** @type {Map<string, number>} */
  const balances = new Map();
  const indexEntry = (e) => {
    if (!byCustomer.has(e.customerId)) byCustomer.set(e.customerId, []);
    byCustomer.get(e.customerId).push(e);
    balances.delete(e.customerId);
  };
  const rebuild = () => {
    byId = Object.fromEntries(INDEXED.map((t) => [t, new Map(state[t].map((r) => [r.id, r]))]));
    byCustomer = new Map();
    balances.clear();
    state.entries.forEach(indexEntry);
  };
  rebuild();

  const store = {
    get state() { return state; },
    get mode() { return mode; },
    get shopId() { return shopId; },
    get deviceId() { return deviceId; },
    /** True when stored data existed but could not be read (it was backed up, and this store started fresh). */
    get recovered() { return recovered; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    onChange(fn) { changeListeners.add(fn); return () => changeListeners.delete(fn); },
    /** `{ ok, error }` of the last write to this phone's storage. */
    get persist() { return { ...persist }; },
    onPersist(fn) { persistListeners.add(fn); return () => persistListeners.delete(fn); },
    /** Try the write again now (after a quota error). Returns whether it was saved. */
    retrySave() { return write(); },

    /** O(1) lookup of a customer, item or entry by id. */
    get(table, id) { return byId[table] ? byId[table].get(id) : undefined; },
    customer(id) { return byId.customers.get(id); },
    item(id) { return byId.items.get(id); },

    displayName(c) {
      return c.honorific ? `${c.name} ${c.honorific}` : c.name;
    },

    balance(customerId) {
      let b = balances.get(customerId);
      if (b === undefined) {
        b = (byCustomer.get(customerId) || [])
          .filter(live)
          .reduce((sum, e) => sum + (e.type === 'payment' ? -e.amount : e.amount), 0);
        balances.set(customerId, b);
      }
      return b;
    },

    customersByDue() {
      return state.customers
        .map((c) => ({ ...c, balance: store.balance(c.id) }))
        .sort((a, b) => b.balance - a.balance);
    },

    entriesFor(customerId) {
      return (byCustomer.get(customerId) || [])
        .filter(live)
        .sort((a, b) => b.ts - a.ts);
    },

    recentEntries(n = 5) {
      return state.entries
        .filter((e) => e.type !== 'opening' && live(e))
        .sort((a, b) => b.ts - a.ts)
        .slice(0, n);
    },

    todaysCredit(now = Date.now()) {
      const start = new Date(now); start.setHours(0, 0, 0, 0);
      return state.entries
        .filter((e) => e.type === 'credit' && live(e) && e.ts >= start.getTime())
        .reduce((s, e) => s + e.amount, 0);
    },

    /**
     * The most recently recorded live entry made on this phone (including a back-dated opening balance), for
     * "cancel last entry". Entries pulled from staff or another phone are never picked.
     */
    lastEntry() {
      let last = null;
      for (const e of state.entries) {
        if (e.deviceId != null && e.deviceId !== deviceId) continue;
        if (live(e) && (!last || (e.updatedAt ?? e.ts) >= (last.updatedAt ?? last.ts))) last = e;
      }
      return last;
    },

    addEntry({ customerId, type, items = [], amount, method, ts, source, outcome, transcript, confidence, parser, note }) {
      const entry = {
        id: uuid(), customerId, type, items, amount,
        method: method || undefined, ts: ts || Date.now(),
        source: source || undefined, outcome: outcome || undefined,
        transcript: transcript || undefined, confidence: confidence ?? undefined, parser: parser || undefined,
        note: note || undefined,
        deviceId, recordedBy: deviceId, voidedAt: null, ...meta(),
      };
      state.entries.push(entry);
      byId.entries.set(entry.id, entry);
      indexEntry(entry);
      changed('entries', entry);
      return entry;
    },

    /** Entries are append-only: cancelling marks them void instead of deleting them. */
    voidEntry(id, reason) {
      const e = byId.entries.get(id);
      if (!e) return null;
      if (!e.voidedAt) { e.voidedAt = stamp(); e.voidReason = reason; balances.delete(e.customerId); }
      e.updatedAt = stamp();
      changed('entries', e);
      return e;
    },

    setEntryOutcome(id, outcome) {
      const e = byId.entries.get(id);
      if (!e) return null;
      e.outcome = outcome;
      e.updatedAt = stamp();
      changed('entries', e);
      return e;
    },

    addCustomer({ name, honorific = '', phone = '', lang = 'ta' }) {
      const c = { id: uuid(), name, honorific, phone, lang, ...meta() };
      state.customers.push(c);
      byId.customers.set(c.id, c);
      changed('customers', c);
      return c;
    },

    updateCustomer(id, patch) {
      const c = store.customer(id);
      if (c) { Object.assign(c, patch, { updatedAt: stamp() }); changed('customers', c); }
      return c;
    },

    addItem({ name, aliases = [], unit = 'kg', price, priceStatus = 'confirmed' }) {
      const unconfirmed = priceStatus === 'unconfirmed' || !(Number(price) > 0); // never a ₹0 confirmed item
      const it = {
        id: uuid(), name, aliases, unit,
        price: unconfirmed ? null : Number(price),
        priceStatus: unconfirmed ? 'unconfirmed' : 'confirmed',
        ...meta(),
      };
      state.items.push(it);
      byId.items.set(it.id, it);
      changed('items', it);
      return it;
    },

    confirmPrice(itemId, price) {
      return store.updateItem(itemId, { price: Number(price), priceStatus: 'confirmed' });
    },

    updateItem(id, patch) {
      const it = store.item(id);
      if (it) { Object.assign(it, patch, { updatedAt: stamp() }); changed('items', it); }
      return it;
    },

    /** Removes the item here and syncs a tombstone (deletedAt) so it disappears everywhere. */
    removeItem(id) {
      const it = store.item(id);
      if (!it) return;
      state.items = state.items.filter((i) => i.id !== id);
      byId.items.delete(id);
      changed('items', { ...it, deletedAt: stamp(), updatedAt: stamp() });
    },

    /** `customerId` and `tone` (reminder events) stay on this phone: sync pushes only the events table's columns. */
    addEvent({ type, source = null, ts, customerId, tone, voice, itemId }) {
      /** @type {Record<string, any>} */
      const ev = { id: uuid(), type, source, ts: ts || Date.now(), deviceId, ...meta() };
      if (customerId) ev.customerId = customerId;
      if (tone) ev.tone = tone;
      if (itemId) ev.itemId = itemId; // price_set events: phone-only, like customerId
      // Which ear heard a spoken command (cloud voice): phone-only, the events table has no such columns.
      if (voice) { ev.engine = voice.engine; ev.latencyMs = voice.latencyMs; ev.fellBack = voice.fellBack; }
      state.events.push(ev);
      if (state.events.length > EVENTS_KEPT) state.events.splice(0, state.events.length - EVENTS_KEPT);
      changed('events', ev);
      return ev;
    },

    setSetting(key, value) {
      state.settings[key] = value;
      if (isDeviceSetting(key)) { save(); return; }
      changed('settings', { ...sharedSettings(state.settings), shopId, updatedAt: stamp() });
    },

    /** Apply a record pulled from the server. Does not fire onChange (it must not be pushed back). */
    applyRemote(table, record) {
      if (table === 'settings') {
        const { shopId: _s, updatedAt: _u, ...rest } = record;
        state.settings = { ...state.settings, ...sharedSettings(rest) }; // old rows may still hold phone-only keys
        save();
        return;
      }
      const list = state[table];
      if (!Array.isArray(list)) return;
      if (table === 'items' && record.deletedAt) {
        state.items = list.filter((x) => x.id !== record.id);
        byId.items.delete(record.id);
        save();
        return;
      }
      const index = byId[table];
      const existing = index ? index.get(record.id) : list.find((x) => x.id === record.id);
      if (existing) {
        const before = existing.customerId;
        Object.assign(existing, record); // the same record object, so every index keeps pointing at it
        if (table === 'entries') {
          if (existing.customerId !== before) rebuild();
          else balances.delete(existing.customerId);
        }
      } else {
        const rec = table === 'entries' ? { voidedAt: null, ...record } : record;
        list.push(rec);
        if (index) index.set(rec.id, rec);
        if (table === 'entries') indexEntry(rec);
      }
      save();
    },

    reset() {
      state = normaliseState(mode === 'pilot' ? emptyData() : seedData(opts.now));
      rebuild();
      save();
    },

    exportJSON() { return JSON.stringify(state, null, 2); },
  };
  if (recovered) write(); // the main key holds readable data again
  return store;
}
