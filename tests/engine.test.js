import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../public/js/data.js';
import { createEngine } from '../public/js/engine.js';

function setup() {
  const store = createStore({ backend: { load: () => null, save: () => {} } });
  const engine = createEngine({ store });
  const bal = (id) => store.balance(id);
  return { store, engine, bal };
}

test('1-3. add credit, read back, confirm with "sari"', async () => {
  const { engine, bal } = setup();
  const r = await engine.handle('Lakshmi akka, two kilo ponni rice, one Aavin milk, udhaar.');
  assert.equal(r.status, 'pending');
  assert.match(r.en, /₹147\. Total due ₹1,865\. Correct\?/);
  assert.equal(bal('c1'), 1718, 'nothing saved before confirmation');
  const s = await engine.handle('sari');
  assert.equal(s.status, 'saved');
  assert.equal(bal('c1'), 1865);
});

test('3. correction by voice ("milk two") re-reads before saving', async () => {
  const { engine, bal } = setup();
  await engine.handle('Lakshmi akka two kilo ponni rice one aavin milk');
  const c = await engine.handle('no, milk two');
  assert.equal(c.status, 'pending');
  assert.match(c.en, /₹174/);
  await engine.handle('haan');
  assert.equal(bal('c1'), 1718 + 174);
});

test('"no" keeps the draft, "cancel" discards it', async () => {
  const { engine, bal } = setup();
  await engine.handle('Selvi one kilo sugar');
  assert.equal((await engine.handle('no')).status, 'pending');
  assert.equal((await engine.handle('cancel')).status, 'info');
  assert.equal(bal('c4'), 2450);
});

test('4. payment: "Ravi 500 kuduthaan" -> balance 740', async () => {
  const { engine, bal } = setup();
  const r = await engine.handle('Ravi 500 kuduthaan');
  assert.match(r.en, /Ravi anna paid ₹500\. Balance ₹740\. Correct\?/);
  assert.equal(r.lang, 'ta');
  await engine.handle('ok');
  assert.equal(bal('c3'), 740);
});

test('5. queries', async () => {
  const { engine } = setup();
  const r = await engine.handle('Who owes more than two thousand?');
  assert.deepEqual(r.list.map((c) => c.name), ['Selvi akka', 'Fatima didi']);
  const b = await engine.handle('Lakshmi akka evvalavu baaki?');
  assert.match(b.en, /Lakshmi akka owes ₹1,718/);
});

test('6. undo last entry', async () => {
  const { engine, bal } = setup();
  await engine.handle('Lakshmi akka two kilo rice');
  await engine.handle('yes');
  assert.equal(bal('c1'), 1838);
  const u = await engine.handle('last entry delete pannu');
  assert.equal(u.status, 'pending');
  assert.match(u.en, /Delete Lakshmi akka ₹120 credit/);
  const d = await engine.handle('sari');
  assert.equal(d.status, 'saved');
  assert.equal(bal('c1'), 1718);
});

test('7. reminder builds an itemised wa.me link', async () => {
  const { engine } = setup();
  await engine.handle('Lakshmi akka two kilo rice one milk');
  await engine.handle('sari');
  const r = await engine.handle('Send reminder to Lakshmi akka');
  assert.equal(r.status, 'info');
  assert.match(r.link, /^https:\/\/wa\.me\/919876501001\?text=/);
  assert.match(r.bill, /Ponni rice/);
  assert.match(r.bill, /₹1,865/);
  assert.match(r.bill, /வணக்கம்/); // Lakshmi akka prefers Tamil
});

test('misheard name still lands on the right account', async () => {
  const { engine, bal } = setup();
  await engine.handle('Lechumi akka rendu kilo arisi');
  await engine.handle('sari');
  assert.equal(bal('c1'), 1838);
});

test('two matching customers -> ask which', async () => {
  const { engine, bal } = setup();
  const r = await engine.handle('Lakshmi one kilo sugar');
  assert.match(r.en, /Lakshmi akka or Lakshmi Murugan\?/);
  const r2 = await engine.handle('Murugan');
  assert.match(r2.en, /Lakshmi Murugan, 1 kilo Sugar, ₹45/);
  await engine.handle('yes');
  assert.equal(bal('c2'), 995);
});

test('unknown customer -> add with phone by voice', async () => {
  const { engine, store } = setup();
  const r = await engine.handle('Selvam two kilo atta udhaar');
  assert.match(r.en, /New customer Selvam\. Add\?/);
  const p = await engine.handle('yes');
  assert.match(p.en, /Phone number for Selvam/);
  const rb = await engine.handle('nine eight four one two three four five six seven');
  assert.match(rb.en, /Added Selvam\. Selvam, 2 kilo Atta, ₹110/);
  await engine.handle('sari');
  const c = store.state.customers.find((x) => x.name === 'Selvam');
  assert.equal(c.phone, '9841234567');
  assert.equal(store.balance(c.id), 110);
});

test('unknown item -> ask price and save it to the price list', async () => {
  const { engine, store, bal } = setup();
  const r = await engine.handle('Lakshmi akka half kilo kadalai paruppu');
  assert.match(r.en, /Price for Kadalai Paruppu, per kilo\?/);
  const r2 = await engine.handle('120');
  assert.match(r2.en, /₹60\. Total due ₹1,778/);
  await engine.handle('sari');
  assert.equal(bal('c1'), 1778);
  assert.ok(store.state.items.some((i) => i.name === 'Kadalai Paruppu' && i.price === 120));
});

test('large entry needs a second confirmation', async () => {
  const { engine, bal } = setup();
  const r = await engine.handle('Fatima 20 kilo rice and 2 litre oil udhaar');
  assert.match(r.en, /₹1,520/);
  await engine.handle('no, rice 50 kilo');
  const big = await engine.handle('haan');
  assert.equal(big.status, 'pending');
  assert.match(big.en, /₹3,320\. That is large\. Confirm\?/);
  assert.equal(bal('c5'), 2100);
  await engine.handle('haan');
  assert.equal(bal('c5'), 2100 + 3320);
});

test('low confidence -> "Sorry, say again?", then editable text with suggestions', async () => {
  const { engine } = setup();
  const a = await engine.handle('');
  assert.equal(a.status, 'error');
  assert.equal(a.en, 'Sorry, say again?');
  const b = await engine.handle('blah lechmi something');
  assert.equal(b.status, 'error');
  assert.equal(b.editable, 'blah lechmi something');
  assert.ok(b.chips.some((c) => c.to === 'lakshmi'));
});

test('quantity without unit uses the item default unit', async () => {
  const { engine } = setup();
  const r = await engine.handle('Selvi three eggs');
  assert.match(r.en, /3 Eggs, ₹21/);
});
