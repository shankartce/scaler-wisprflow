// Loose purchases said by rupee value ("₹20 jeera", "bees rupaye ka jeera"): an amount line, no price question.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRules } from '../public/js/parser.js';
import { seedData, createStore } from '../public/js/data.js';
import { createEngine } from '../public/js/engine.js';

const data = seedData();
const p = (t) => parseRules(t, data);
const lineOf = (r) => r.items.map((i) => [i.name, i.qty, i.amount ?? null]);

test('parser binds a spoken rupee amount to the item next to it', () => {
  assert.deepEqual(lineOf(p('Lakshmi akka 20 rupees tomato')), [['tomato', null, 20]]);
  assert.deepEqual(lineOf(p('Lakshmi akka tomato 20 rupees')), [['tomato', null, 20]]);
  assert.deepEqual(lineOf(p('Lakshmi akka ₹20 jeera')), [['jeera', null, 20]]);
  assert.deepEqual(lineOf(p('Selvi akka 30 rupees ka jeera')), [['jeera', null, 30]]);
  assert.deepEqual(lineOf(p('Selvi akka bees rupaye ka jeera')), [['jeera', null, 20]]);
  assert.deepEqual(lineOf(p('Lakshmi akka 20 rupaikku jeeragam')), [['jeeragam', null, 20]]);
  assert.deepEqual(lineOf(p('Ravi anna rice 2 kilo and 20 rupees tomato')), [['rice', 2, null], ['tomato', null, 20]]);
  assert.deepEqual(lineOf(p('Ravi anna 2 kilo rice, 30 rupees karuveppilai')), [['rice', 2, null], ['karuveppilai', null, 30]]);
  for (const t of ['Lakshmi akka 20 rupees tomato', 'Ravi anna rice 2 kilo and 20 rupees tomato']) {
    assert.equal(p(t).amount, null, `${t}: the amount belongs to the item`);
  }
});

test('parser keeps a bare amount and a total after a weighed item as the entry amount', () => {
  const bare = p('Lakshmi akka 200 rupees udhaar');
  assert.equal(bare.amount, 200);
  assert.deepEqual(bare.items, []);
  const total = p('Lakshmi akka rice 2 kilo 120 rupees');
  assert.deepEqual(lineOf(total), [['rice', 2, null]]);
  assert.equal(total.amount, 120);
});

function setup() {
  const store = createStore({ backend: { load: () => null, save: () => {} } });
  const engine = createEngine({ store });
  return { store, engine, bal: (id) => store.balance(id) };
}

test('a known item said by rupee value saves that amount, not a kilo at list price', async () => {
  const { engine, bal, store } = setup();
  const r = await engine.handle('Lakshmi akka 20 rupees tomato');
  assert.equal(r.mode, 'confirm');
  assert.equal(r.en, 'Lakshmi akka, Tomato ₹20, ₹20. Total due ₹1,738. Correct?');
  assert.equal((await engine.handle('sari')).status, 'saved');
  assert.equal(bal('c1'), 1738);
  const e = store.state.entries.at(-1);
  assert.deepEqual(e.items.map((l) => [l.itemId, l.qty, l.amount]), [['i11', null, 20]]);
});

test('an unknown item said by rupee value saves without a price question, then joins the list unconfirmed', async () => {
  const { engine, bal, store } = setup();
  const r = await engine.handle('Selvi akka 30 rupees jeera');
  assert.equal(r.mode, 'confirm');
  assert.equal(r.en, 'Selvi akka, Jeera ₹30, ₹30. Total due ₹2,480. Correct?');
  assert.equal(store.state.items.some((i) => i.name === 'Jeera'), false, 'nothing joins the list before the yes');
  await engine.handle('sari');
  assert.equal(bal('c4'), 2480);
  const jeera = store.state.items.find((i) => i.name === 'Jeera');
  assert.ok(jeera, 'Jeera joins the price list');
  assert.equal(jeera.priceStatus, 'unconfirmed');
  assert.equal(store.state.entries.at(-1).items[0].itemId, jeera.id);
});

test('an unpriced starter item said by rupee value does not stop for its price', async () => {
  const { engine, bal, store } = setup();
  store.state.items.find((i) => i.id === 'i11').priceStatus = 'unconfirmed';
  const r = await engine.handle('Lakshmi akka 20 rupees tomato');
  assert.equal(r.mode, 'confirm');
  await engine.handle('sari');
  assert.equal(bal('c1'), 1738);
  assert.equal(store.item('i11').priceStatus, 'unconfirmed', 'the list price is still unconfirmed');
});

test('a basket mixing a weighed item and a rupee item', async () => {
  const { engine, bal } = setup();
  const r = await engine.handle('Ravi anna rice 2 kilo and 20 rupees tomato');
  assert.match(r.en, /2 kilo Ponni rice, Tomato ₹20, ₹140\./);
  await engine.handle('sari');
  assert.equal(bal('c3'), 1240 + 140);
});

test('a rupee line read back in Tamil and Hindi', async () => {
  const ta = setup();
  const t = await ta.engine.handle('லக்ஷ்மி அக்கா 20 ரூபாய்க்கு தக்காளி');
  assert.equal(t.mode, 'confirm');
  assert.match(t.text, /₹20/);
  await ta.engine.handle('சரி');
  assert.equal(ta.bal('c1'), 1738);
  const hi = setup();
  const h = await hi.engine.handle('Fatima didi bees rupaye ka tamatar');
  assert.equal(h.mode, 'confirm');
  assert.match(h.text, /₹20/);
  await hi.engine.handle('haan');
  assert.equal(hi.bal('c5'), 2120);
});

test('correcting a rupee line by voice', async () => {
  const { engine, bal } = setup();
  await engine.handle('Lakshmi akka 20 rupees tomato');
  const c = await engine.handle('no, tomato 30 rupees');
  assert.equal(c.mode, 'confirm');
  assert.match(c.en, /Tomato ₹30, ₹30\./);
  await engine.handle('sari');
  assert.equal(bal('c1'), 1748);
});

test('the duplicate guard tells rupee lines apart by amount', async () => {
  const { engine, bal } = setup();
  await engine.handle('Lakshmi akka 20 rupees tomato'); await engine.handle('sari');
  const r = await engine.handle('Lakshmi akka 30 rupees tomato');
  assert.equal(r.mode, 'confirm');
  const again = await engine.handle('sari');
  assert.equal(again.status, 'saved');
  assert.equal(bal('c1'), 1768);
});

test('a rupee line shows its name and amount on the bill, the reply card and the customer page', async () => {
  const { buildBill } = await import('../public/js/whatsapp.js');
  const { replyCard } = await import('../public/js/ui/views/reply.js');
  const { detailView } = await import('../public/js/ui/screens/customers.js');
  const { engine, store } = setup();
  const pending = await engine.handle('Selvi akka 30 rupees jeera');
  const card = replyCard(pending, { live: true });
  assert.match(card, /Jeera/);
  assert.doesNotMatch(card, /null|NaN|undefined/);
  await engine.handle('sari');
  const bill = buildBill(store, store.customer('c4'));
  assert.match(bill, /• Jeera = ₹30/);
  assert.doesNotMatch(bill, /null|NaN|undefined/);
  const page = detailView({ store, customer: store.customer('c4') });
  assert.match(page, /• Jeera = ₹30/);
  assert.doesNotMatch(page, /null|NaN|undefined/);
});

test('Gemini may return the rupees said for an item, never a computed line total', async () => {
  const { sanitize, buildPrompt } = await import('../server/gemini.js');
  const out = sanitize({ intent: 'credit', customer: 'Selvi', confidence: 0.9, items: [
    { name: 'jeera', qty: null, unit: null, amount: '20' },
    { name: 'Ponni rice', qty: 2, unit: 'kg', amount: 120 }, // a total next to a quantity is dropped
    { name: 'salt', qty: null, amount: 0 },
  ] });
  assert.deepEqual(out.items, [
    { name: 'jeera', qty: null, unit: null, amount: 20 },
    { name: 'Ponni rice', qty: 2, unit: 'kg' },
    { name: 'salt', qty: null, unit: null },
  ]);
  assert.match(buildPrompt('x', [], []), /never computed/);
});

test('an unknown item right after the honorific is the item, not part of the name', () => {
  assert.deepEqual(lineOf(p('Selvi akka jeera 30 rupees')), [['jeera', null, 30]]);
  assert.equal(p('Selvi akka jeera 30 rupees').customer, 'selvi akka');
  // A saved customer's second name after the honorific stays in the name.
  const withMurugan = parseRules('Lakshmi akka Murugan 30 rupees', data);
  assert.equal(withMurugan.customer, 'lakshmi akka murugan');
  assert.equal(withMurugan.amount, 30);
});
