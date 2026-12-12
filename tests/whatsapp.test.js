import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../public/js/data.js';
import { buildBill, buildBillSpeech, dueCustomers } from '../public/js/whatsapp.js';

const mem = () => ({ load: () => null, save: () => {} });

test('buildBill excludes a voided entry and never prints NaN', () => {
  const store = createStore({ backend: mem() });
  const c = store.customer('c1');
  const good = store.addEntry({ customerId: 'c1', type: 'credit', items: [{ name: 'Sugar', qty: 1, unit: 'kg', price: 45, amount: 45 }], amount: 45 });
  const bad = store.addEntry({ customerId: 'c1', type: 'credit', items: [{ name: 'Mystery', qty: 1, unit: 'kg', price: null, amount: null }, { name: 'Salt', qty: 1, unit: 'packet', price: 20, amount: 20 }], amount: 20 });
  const voided = store.addEntry({ customerId: 'c1', type: 'credit', items: [{ name: 'Ghee', qty: 1, unit: 'litre', price: 600, amount: 600 }], amount: 600 });
  store.voidEntry(voided.id, 'undo');
  const bill = buildBill(store, c);
  assert.ok(good && bad);
  assert.doesNotMatch(bill, /NaN/);
  assert.doesNotMatch(bill, /Ghee/);
  assert.doesNotMatch(bill, /Mystery/);
  assert.match(bill, /Salt/);
  assert.match(bill, /மொத்த பாக்கி: ₹1,783/);
});

test('dueCustomers skips zero balances, sorts by balance and flags missing phones', () => {
  const store = createStore({ backend: mem() });
  const z = store.addCustomer({ name: 'Zero', phone: '9000000000' });
  const n = store.addCustomer({ name: 'Nophone' });
  store.addEntry({ customerId: n.id, type: 'credit', items: [], amount: 5000 });
  const list = dueCustomers(store);
  assert.ok(!list.some((x) => x.customer.id === z.id));
  assert.equal(list[0].customer.id, n.id);
  assert.equal(list[0].balance, 5000);
  assert.equal(list[0].hasPhone, false);
  assert.equal(list.find((x) => x.customer.id === 'c1').hasPhone, true);
  for (let i = 1; i < list.length; i++) assert.ok(list[i - 1].balance >= list[i].balance);
  assert.equal(dueCustomers(store, { min: 2200 }).length, 2);
});

test('buildBillSpeech in Tamil says the total due', () => {
  const store = createStore({ backend: mem() });
  store.state.settings.shopName = 'Annai Stores';
  const s = buildBillSpeech(store, store.customer('c1'));
  assert.match(s, /மொத்த பாக்கி/);
  assert.match(s, /1718/);
  assert.match(s, /Annai Stores/);
  assert.doesNotMatch(s, /NaN|undefined|₹/);
});

test('buildBillSpeech lists at most the last 5 entries, in English for an English customer', () => {
  const store = createStore({ backend: mem() });
  const c = store.addCustomer({ name: 'Ravi', lang: 'en' });
  for (let i = 1; i <= 7; i++) store.addEntry({ customerId: c.id, type: 'credit', items: [{ name: 'Item' + i, qty: 1, unit: 'piece', price: 10, amount: 10 }], amount: 10, ts: Date.UTC(2026, 10, i) });
  store.addEntry({ customerId: c.id, type: 'payment', items: [], amount: 20, ts: Date.UTC(2026, 10, 8) });
  const s = buildBillSpeech(store, c);
  assert.match(s, /Total due 50 rupees/);
  assert.match(s, /paid 20 rupees/);
  assert.doesNotMatch(s, /Item1\b|Item2\b|Item3\b/);
  assert.match(s, /Item7/);
});

test('a bill with no tone ends as before; the brief\'s tone changes only the closing line, in the customer\'s language', async () => {
  const { closingLine } = await import('../public/js/whatsapp.js');
  const store = createStore({ backend: mem() });
  const ta = store.customer('c4');
  const hi = store.customer('c5');
  assert.match(buildBill(store, ta), /மொத்த பாக்கி: ₹2,450\*\n\nவசதிப்படும்போது செலுத்துங்கள். நன்றி!$/);
  assert.equal(buildBill(store, ta, { tone: 'gentle', days: 20 }), buildBill(store, ta));
  assert.match(buildBill(store, ta, { tone: 'firm', days: 20 }), /இந்த பாக்கி 20 நாட்களாக நிலுவையில் உள்ளது. தயவுசெய்து 3 நாட்களுக்குள் செலுத்துங்கள். நன்றி.$/);
  assert.match(buildBill(store, hi, { tone: 'normal', days: 11 }), /कृपया इस हफ़्ते बाकी चुका दें. धन्यवाद!$/);
  assert.match(buildBill(store, hi, { tone: 'normal' }), /\*कुल बाकी: ₹2,100\*/, 'the amount is the store balance');
  assert.equal(closingLine('en', 'firm', 31, 'x'), 'This balance has been pending for 31 days. Please pay it within 3 days. Thank you.');
  assert.equal(closingLine('en', 'gentle', 31, 'x'), 'x');
  assert.match(buildBillSpeech(store, hi, { tone: 'normal', days: 11 }), /कृपया इस हफ़्ते बाकी चुका दें. धन्यवाद.$/);
});
