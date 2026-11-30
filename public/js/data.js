// BolKhata data layer: seed data + a tiny store backed by localStorage
// (or an in-memory map when running under Node for tests).

const STORE_KEY = 'bolkhata.v1';

const DAY = 24 * 60 * 60 * 1000;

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
    settings: { recogLang: 'en-IN', speak: true },
    seq: 100,
  };
}

function memoryBackend() {
  let saved = null;
  return { load: () => saved, save: (s) => { saved = s; } };
}

function localBackend() {
  return {
    load: () => {
      try { return localStorage.getItem(STORE_KEY); } catch { return null; }
    },
    save: (s) => {
      try { localStorage.setItem(STORE_KEY, s); } catch { /* private mode: keep in memory */ }
    },
  };
}

export function createStore(opts = {}) {
  const backend = opts.backend ||
    (typeof localStorage !== 'undefined' ? localBackend() : memoryBackend());
  const listeners = new Set();
  let state;
  try {
    const raw = backend.load();
    state = raw ? JSON.parse(raw) : null;
  } catch { state = null; }
  if (!state || !state.customers) state = seedData(opts.now);

  const persist = () => {
    backend.save(JSON.stringify(state));
    listeners.forEach((fn) => fn(state));
  };

  const nextId = (prefix) => prefix + (++state.seq);

  const store = {
    get state() { return state; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },

    customer(id) { return state.customers.find((c) => c.id === id); },
    item(id) { return state.items.find((i) => i.id === id); },

    displayName(c) {
      return c.honorific ? `${c.name} ${c.honorific}` : c.name;
    },

    balance(customerId) {
      return state.entries
        .filter((e) => e.customerId === customerId)
        .reduce((sum, e) => sum + (e.type === 'payment' ? -e.amount : e.amount), 0);
    },

    customersByDue() {
      return state.customers
        .map((c) => ({ ...c, balance: store.balance(c.id) }))
        .sort((a, b) => b.balance - a.balance);
    },

    entriesFor(customerId) {
      return state.entries
        .filter((e) => e.customerId === customerId)
        .sort((a, b) => b.ts - a.ts);
    },

    recentEntries(n = 5) {
      return state.entries
        .filter((e) => e.type !== 'opening')
        .sort((a, b) => b.ts - a.ts)
        .slice(0, n);
    },

    todaysCredit(now = Date.now()) {
      const start = new Date(now); start.setHours(0, 0, 0, 0);
      return state.entries
        .filter((e) => e.type === 'credit' && e.ts >= start.getTime())
        .reduce((s, e) => s + e.amount, 0);
    },

    lastEntry() {
      return store.recentEntries(1)[0] || null;
    },

    addEntry({ customerId, type, items = [], amount, method, ts }) {
      const entry = {
        id: nextId('e'), customerId, type, items, amount,
        method: method || undefined, ts: ts || Date.now(),
      };
      state.entries.push(entry);
      persist();
      return entry;
    },

    removeEntry(id) {
      const idx = state.entries.findIndex((e) => e.id === id);
      if (idx < 0) return null;
      const [removed] = state.entries.splice(idx, 1);
      persist();
      return removed;
    },

    addCustomer({ name, honorific = '', phone = '', lang = 'ta' }) {
      const c = { id: nextId('c'), name, honorific, phone, lang };
      state.customers.push(c);
      persist();
      return c;
    },

    updateCustomer(id, patch) {
      const c = store.customer(id);
      if (c) { Object.assign(c, patch); persist(); }
      return c;
    },

    addItem({ name, aliases = [], unit = 'kg', price }) {
      const it = { id: nextId('i'), name, aliases, unit, price: Number(price) || 0 };
      state.items.push(it);
      persist();
      return it;
    },

    updateItem(id, patch) {
      const it = store.item(id);
      if (it) { Object.assign(it, patch); persist(); }
      return it;
    },

    removeItem(id) {
      state.items = state.items.filter((i) => i.id !== id);
      persist();
    },

    setSetting(key, value) {
      state.settings[key] = value;
      persist();
    },

    reset() {
      state = seedData(opts.now);
      persist();
    },

    exportJSON() { return JSON.stringify(state, null, 2); },
  };
  return store;
}
