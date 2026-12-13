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

// ---------------------------------------------------------------- pilot tracking (Task 3)
const lastSaved = (store) => store.state.entries.filter((e) => e.type !== 'opening').at(-1);

test('first-time confirm records outcome, source and transcript', async () => {
  const { engine } = setup();
  await engine.handle('Lakshmi akka two kilo ponni rice one aavin milk udhaar', { source: 'earpiece' });
  const r = await engine.handle('sari');
  assert.equal(r.entry.outcome, 'first_time');
  assert.equal(r.entry.source, 'earpiece');
  assert.equal(r.entry.transcript, 'Lakshmi akka two kilo ponni rice one aavin milk udhaar');
  assert.equal(r.entry.parser, 'rules');
  assert.equal(typeof r.entry.confidence, 'number');
});

test('voice correction before sari counts as corrected', async () => {
  const { engine, store } = setup();
  await engine.handle('Lakshmi akka two kilo ponni rice one aavin milk', { source: 'wispr' });
  await engine.handle('no, milk two');
  await engine.handle('haan');
  const e = lastSaved(store);
  assert.equal(e.outcome, 'corrected');
  assert.equal(e.source, 'wispr', 'source comes from the first command of the draft');
});

test('saying no before confirming counts as corrected', async () => {
  const { engine, store } = setup();
  await engine.handle('Ravi paid 500 cash');
  await engine.handle('no');
  await engine.handle('400');
  await engine.handle('sari');
  assert.equal(lastSaved(store).outcome, 'corrected');
});

test('disambiguation counts as corrected', async () => {
  const { engine, store } = setup();
  await engine.handle('Lakshmi one kilo sugar');
  await engine.handle('Murugan');
  await engine.handle('yes');
  assert.equal(lastSaved(store).outcome, 'corrected');
});

test('new item price question does not count as corrected', async () => {
  const { engine, store } = setup();
  await engine.handle('Lakshmi akka half kilo kadalai paruppu');
  await engine.handle('120');
  await engine.handle('sari');
  assert.equal(lastSaved(store).outcome, 'first_time');
});

test('large-amount second confirmation does not count as corrected', async () => {
  const { engine, store } = setup();
  await engine.handle('Fatima 50 kilo rice udhaar');
  await engine.handle('sari');
  await engine.handle('sari');
  assert.equal(lastSaved(store).outcome, 'first_time');
});

test('undo voids instead of deleting', async () => {
  const { engine, store, bal } = setup();
  await engine.handle('Ravi paid 500 cash');
  await engine.handle('sari');
  assert.equal(bal('c3'), 740);
  await engine.handle('cancel last entry');
  await engine.handle('sari');
  const e = store.state.entries.find((x) => x.type === 'payment');
  assert.ok(e, 'entry is kept');
  assert.ok(e.voidedAt);
  assert.equal(e.outcome, 'undone');
  assert.equal(bal('c3'), 1240);
});

test('a parse passed in meta is used instead of parsing again', async () => {
  const store = createStore({ backend: { load: () => null, save: () => {} } });
  let calls = 0;
  const engine = createEngine({ store, parse: async () => { calls++; return { intent: 'unknown', confidence: 0 }; } });
  const parsed = { intent: 'payment', customer: 'Ravi', items: [], amount: 300, method: 'cash', confidence: 0.9, source: 'gemini-audio' };
  const r = await engine.handle('ravi three hundred', { source: 'earpiece', parsed });
  assert.equal(calls, 0);
  assert.equal(r.status, 'pending');
  const s = await engine.handle('sari');
  assert.equal(s.entry.parser, 'gemini-audio');
  assert.equal(s.entry.amount, 300);
});

test('unconfirmed item asks price and confirms it in place', async () => {
  const store = createStore({ backend: { load: () => null, save: () => {} }, mode: 'pilot' });
  const engine = createEngine({ store });
  const c = store.addCustomer({ name: 'Lakshmi', honorific: 'akka' });
  const sugar = store.addItem({ name: 'Sugar', aliases: ['sakkarai'], unit: 'kg', price: null, priceStatus: 'unconfirmed' });
  const r = await engine.handle('Lakshmi akka two kilo sugar udhaar');
  assert.equal(r.status, 'pending');
  assert.match(r.en, /Price for Sugar, per kilo\?/);
  const r2 = await engine.handle('45');
  assert.match(r2.en, /₹90/);
  assert.doesNotMatch(r2.en, /NaN/);
  assert.equal(store.item(sugar.id).priceStatus, 'confirmed');
  assert.equal(store.item(sugar.id).price, 45);
  assert.equal(store.state.items.length, 1, 'no duplicate item created');
  await engine.handle('sari');
  assert.equal(store.balance(c.id), 90);
  assert.equal(lastSaved(store).outcome, 'first_time');
});

test('a correction adding an unconfirmed item still asks its price', async () => {
  const store = createStore({ backend: { load: () => null, save: () => {} }, mode: 'pilot' });
  const engine = createEngine({ store });
  store.addCustomer({ name: 'Ravi', honorific: 'anna' });
  store.addItem({ name: 'Atta', aliases: [], unit: 'kg', price: 55 });
  store.addItem({ name: 'Sugar', aliases: [], unit: 'kg', price: null, priceStatus: 'unconfirmed' });
  await engine.handle('Ravi anna one kilo atta udhaar');
  const r = await engine.handle('add one kilo sugar');
  assert.doesNotMatch(r.en, /NaN/);
  assert.match(r.en, /Price for Sugar/);
});

// ---------------------------------------------------------------- opening balances (pilot onboarding)
test('opening balance by voice: asks the date, reads back, saves a dated opening entry', async () => {
  const { createStore: mk } = await import('../public/js/data.js');
  const { createEngine: eng } = await import('../public/js/engine.js');
  const store = mk({ backend: { load: () => null, save: () => {} } });
  const engine = eng({ store });
  const before = store.balance('c1');
  let r = await engine.handle('Lakshmi akka old balance 1700', { source: 'earpiece' });
  assert.equal(r.status, 'pending');
  assert.equal(engine.mode, 'askOpeningDate');
  assert.match(r.en, /Since when/);
  r = await engine.handle('12 November');
  assert.equal(engine.mode, 'confirm');
  assert.match(r.en, /old balance ₹1,700 from 12 November/);
  r = await engine.handle('sari');
  assert.equal(r.status, 'saved');
  const e = store.lastEntry();
  assert.equal(e.type, 'opening');
  assert.equal(e.amount, 1700);
  assert.equal(new Date(e.ts + 330 * 60000).toISOString().slice(5, 10), '11-12');
  assert.equal(e.source, 'earpiece');
  assert.equal(e.outcome, 'first_time');
  assert.equal(store.balance('c1'), before + 1700);
});

test('opening balance: unclear date re-asks once, then uses today with a warning', async () => {
  const { createStore: mk } = await import('../public/js/data.js');
  const { createEngine: eng } = await import('../public/js/engine.js');
  const store = mk({ backend: { load: () => null, save: () => {} } });
  const engine = eng({ store });
  await engine.handle('Ravi pazhaya baaki 500');
  let r = await engine.handle('blah');
  assert.equal(engine.mode, 'askOpeningDate');
  r = await engine.handle('blah blah');
  assert.equal(engine.mode, 'confirm');
  assert.match(r.en, /used today/);
  r = await engine.handle('sari');
  assert.equal(r.status, 'saved');
  assert.equal(store.lastEntry().outcome, 'corrected', 're-asking counts as not first time');
});

test('opening balance: a future date gets a "that date is in the future" reply, never a hang', async () => {
  const { createStore: mk } = await import('../public/js/data.js');
  const { createEngine: eng } = await import('../public/js/engine.js');
  const store = mk({ backend: { load: () => null, save: () => {} } });
  const engine = eng({ store });
  const before = store.balance('c1');
  await engine.handle('Lakshmi akka old balance 1700');
  let r = await engine.handle('20 December 2099');
  assert.equal(r.status, 'pending');
  assert.equal(engine.mode, 'askOpeningDate');
  assert.match(r.en, /in the future/);
  await engine.handle('12 November');
  r = await engine.handle('20 December 2099');
  assert.equal(r.status, 'pending', 'in the confirm step too');
  assert.equal(engine.mode, 'confirm');
  assert.match(r.en, /in the future/);
  r = await engine.handle('sari');
  assert.equal(r.status, 'saved');
  assert.equal(new Date(store.lastEntry().ts + 330 * 60000).toISOString().slice(5, 10), '11-12');
  assert.equal(store.balance('c1'), before + 1700);
});

test('opening balance confirm: items said by mistake do not crash, the draft stays', async () => {
  const { createStore: mk } = await import('../public/js/data.js');
  const { createEngine: eng } = await import('../public/js/engine.js');
  const store = mk({ backend: { load: () => null, save: () => {} } });
  const engine = eng({ store });
  await engine.handle('Lakshmi akka old balance 1700');
  await engine.handle('12 November');
  const r = await engine.handle('two kilo rice');
  assert.equal(r.status, 'pending');
  assert.equal(engine.mode, 'confirm');
  assert.equal((await engine.handle('sari')).status, 'saved');
  assert.equal(store.lastEntry().amount, 1700);
});

test('opening balance over ₹3000 needs the second confirmation', async () => {
  const { createStore: mk } = await import('../public/js/data.js');
  const { createEngine: eng } = await import('../public/js/engine.js');
  const store = mk({ backend: { load: () => null, save: () => {} } });
  const engine = eng({ store });
  await engine.handle('Fatima didi purana baki 4500');
  await engine.handle('2 mahine pehle');
  let r = await engine.handle('haan');
  assert.equal(engine.mode, 'large');
  r = await engine.handle('haan');
  assert.equal(r.status, 'saved');
  assert.equal(store.lastEntry().amount, 4500);
});

test('"cancel last entry" undoes a just-recorded opening balance', async () => {
  const store = createStore({ backend: { load: () => null, save: () => {} } });
  const engine = createEngine({ store });
  const before = store.balance('c3');
  await engine.handle('Ravi anna old balance 800');
  await engine.handle('10 days ago');
  await engine.handle('sari');
  assert.equal(store.balance('c3'), before + 800);
  await engine.handle('Cancel last entry');
  const r = await engine.handle('sari');
  assert.equal(r.status, 'saved');
  assert.equal(store.balance('c3'), before);
});

test('an item priced ₹0 (or with no price) asks for its price instead of billing ₹0', async () => {
  const store = createStore({ backend: { load: () => null, save: () => {} }, mode: 'pilot' });
  const engine = createEngine({ store });
  const c = store.addCustomer({ name: 'Lakshmi', honorific: 'akka' });
  const dal = store.addItem({ name: 'Dal', aliases: [], unit: 'kg', price: 100 });
  store.updateItem(dal.id, { price: 0 }); // e.g. a ₹0 copy synced from elsewhere, still marked confirmed
  const r = await engine.handle('Lakshmi akka one kilo dal udhaar');
  assert.equal(r.status, 'pending');
  assert.match(r.en, /Price for Dal, per kilo\?/);
  await engine.handle('120');
  await engine.handle('sari');
  assert.equal(store.balance(c.id), 120);
});

// ------------------------------------------------------------------ Collections Copilot

test('8. "who should I chase today" gives Munshi\'s brief in English, Tamil and Hindi; balances unchanged', async () => {
  const { engine, store, bal } = setup();
  const total = () => store.customersByDue().reduce((a, c) => a + c.balance, 0);
  const before = total();
  const en = await engine.handle('Munshi, who should I chase today?');
  assert.equal(en.status, 'info');
  assert.equal(en.text, 'Chase 3 today: Selvi akka ₹2,450, 20 days; Fatima didi ₹2,100, 11 days; Lakshmi akka ₹1,718, 12 days.');
  assert.deepEqual(en.list.map((c) => c.id), ['c4', 'c5', 'c1']);
  assert.deepEqual(en.brief.map((r) => r.tone), ['normal', 'gentle', 'gentle']);
  const ta = await engine.handle('yaar kitta baaki kekkanum');
  assert.equal(ta.lang, 'ta');
  assert.equal(ta.text, 'இன்று 3 பேரிடம் கேளுங்கள்: Selvi akka ₹2,450, 20 நாள்; Fatima didi ₹2,100, 11 நாள்; Lakshmi akka ₹1,718, 12 நாள்.');
  const hi = await engine.handle('aaj kisse paise maangne hain');
  assert.equal(hi.lang, 'hi');
  assert.equal(hi.text, 'आज 3 लोगों से माँगिए: Selvi akka ₹2,450, 20 दिन; Fatima didi ₹2,100, 11 दिन; Lakshmi akka ₹1,718, 12 दिन.');
  assert.equal(total(), before);
  assert.equal(bal('c4'), 2450);
});

test('chase with nobody overdue says so; "who to remind" with no name is the brief, a name is still a reminder', async () => {
  const { engine, store } = setup();
  assert.match((await engine.handle('who to remind today')).en, /^Chase 3 today/);
  assert.equal((await engine.handle('send reminder to Lakshmi akka')).en, 'WhatsApp bill ready for Lakshmi akka, ₹1,718 due.');
  for (const c of ['c1', 'c2', 'c3', 'c4', 'c5']) store.addEntry({ customerId: c, type: 'payment', amount: 1 });
  const r = await engine.handle('who should I chase today');
  assert.equal(r.en, 'No one to chase today.');
  assert.deepEqual(r.list, []);
});

test('"Munshi, ..." before a command is ignored: the same read-back and balance', async () => {
  const { engine, bal } = setup();
  const r = await engine.handle('Munshi, Lakshmi akka, two kilo ponni rice, one Aavin milk, udhaar');
  assert.equal(r.en, 'Lakshmi akka, 2 kilo Ponni rice, 1 Aavin milk, ₹147. Total due ₹1,865. Correct?');
  await engine.handle('sari');
  assert.equal(bal('c1'), 1865);
});

// Field report: saying "Yes" made Munshi say "cancelled". A native-script yes now works in every yes/no step,
// and a reply Munshi can't read asks again instead of cancelling.
test('undo: a Tamil-script "yes" (எஸ்) voids the entry', async () => {
  const { engine, bal } = setup();
  await engine.handle('Lakshmi akka two kilo rice');
  await engine.handle('ஓகே');
  assert.equal(bal('c1'), 1838);
  await engine.handle('cancel last entry');
  const d = await engine.handle('எஸ்');
  assert.equal(d.status, 'saved');
  assert.equal(bal('c1'), 1718);
});

test('undo: an unclear reply asks yes or no again and keeps the question open', async () => {
  const { engine, bal } = setup();
  await engine.handle('Lakshmi akka two kilo rice');
  await engine.handle('sari');
  await engine.handle('last entry delete pannu');
  const q = await engine.handle('blah');
  assert.equal(q.status, 'pending');
  assert.equal(q.en, 'Say yes to go ahead, or no to cancel.');
  assert.equal(engine.mode, 'undo');
  assert.equal(bal('c1'), 1838, 'nothing changed on an unclear reply');
  const d = await engine.handle('ஆமாம்');
  assert.equal(d.status, 'saved');
  assert.equal(bal('c1'), 1718);
});

test('undo: "no" still cancels', async () => {
  const { engine, bal } = setup();
  await engine.handle('Lakshmi akka two kilo rice');
  await engine.handle('sari');
  await engine.handle('cancel last entry');
  const n = await engine.handle('வேண்டாம்');
  assert.equal(n.en, 'Cancelled. Nothing saved.');
  assert.equal(bal('c1'), 1838);
});

test('new customer: "ஓகே" adds them, an unclear reply asks again', async () => {
  const { engine, store } = setup();
  await engine.handle('Selvam two kilo atta udhaar');
  const q = await engine.handle('hmm what');
  assert.equal(q.en, 'Say yes to go ahead, or no to cancel.');
  assert.equal(engine.mode, 'newCustomer');
  const p = await engine.handle('ஓகே');
  assert.match(p.en, /Phone number for Selvam/);
  await engine.handle('skip');
  const s = await engine.handle('theek hai');
  assert.equal(s.status, 'saved');
  const c = store.state.customers.find((x) => x.name === 'Selvam');
  assert.equal(store.balance(c.id), 110);
});

test('large entry: "हाँ जी" passes both confirmations, an unclear reply re-asks', async () => {
  const { engine, bal } = setup();
  await engine.handle('Fatima 50 kilo rice and 2 litre oil udhaar');
  const big = await engine.handle('yes boss');
  assert.match(big.en, /That is large\. Confirm\?/);
  const q = await engine.handle('umm Selvaraj');
  assert.equal(q.en, 'Say yes to go ahead, or no to cancel.');
  assert.equal(engine.mode, 'large');
  assert.equal(bal('c5'), 2100);
  const s = await engine.handle('हाँ जी');
  assert.equal(s.status, 'saved');
  assert.equal(bal('c5'), 2100 + 3320);
});

test('confirm: repeated and polite yeses save ("sari sari sari", "saringka")', async () => {
  const { engine, bal } = setup();
  await engine.handle('Lakshmi akka two kilo rice');
  assert.equal((await engine.handle('sari sari sari')).status, 'saved');
  await engine.handle('Ravi 500 kuduthaan');
  assert.equal((await engine.handle('saringka')).status, 'saved');
  assert.equal(bal('c1'), 1838);
});

test('"aavin paal" (brand + Tamil alias) is Aavin milk, priced from the list', async () => {
  const { engine, bal } = setup();
  const r = await engine.handle('லட்சுமி அக்கா ரெண்டு கிலோ பொன்னி அரிசி ஒரு ஆவின் பால்');
  assert.match(r.en, /₹147\. Total due ₹1,865\. Correct\?/);
  await engine.handle('சரி');
  assert.equal(bal('c1'), 1865);
});

test('Hindi-script payment and query end to end', async () => {
  const { engine, bal } = setup();
  const r = await engine.handle('रवि ने पाँच सौ दिए');
  assert.equal(r.status, 'pending');
  await engine.handle('हाँ जी');
  assert.equal(bal('c3'), 740);
  const q = await engine.handle('रवि अन्ना कितना बाकी है');
  assert.match(q.en, /₹740/);
});

test('open a customer by voice in three languages: balance spoken, page opened, nothing saved', async () => {
  for (const t of ['Lakshmi akka account kaatu', 'open Ravi anna', 'Fatima didi ka khata dikhao', 'show Selvi akka']) {
    const { engine, store } = setup();
    const before = store.state.entries.length;
    const r = await engine.handle(t);
    assert.equal(r.status, 'info', t);
    assert.equal(r.navigate.screen, 'customer', t);
    assert.ok(store.customer(r.navigate.id), t);
    assert.equal(store.state.entries.length, before, t);
  }
  const { engine } = setup();
  const r = await engine.handle('Lakshmi akka account kaatu');
  assert.equal(r.navigate.id, 'c1');
  assert.equal(r.en, 'Lakshmi akka owes ₹1,718.');
});

test('change a price by voice: read back old -> new, saved only on a yes', async () => {
  const { engine, store } = setup();
  const r = await engine.handle('rice price 65');
  assert.equal(r.status, 'pending');
  assert.equal(r.en, 'Ponni rice: ₹60 to ₹65 per kilo. Correct?');
  assert.equal(store.item('i1').price, 60, 'not before the yes');
  const s = await engine.handle('சரி');
  assert.equal(s.status, 'saved');
  assert.equal(store.item('i1').price, 65);
  const c = await engine.handle('Lakshmi akka two kilo rice');
  assert.match(c.en, /₹130\. Total due ₹1,848/, 'the new price is used');
});

test('change a price: Tamil and Hindi phrasing, a corrected number, and "no" keeps the old price', async () => {
  const { engine, store } = setup();
  assert.equal((await engine.handle('arisi vilai 62')).status, 'pending');
  const n = await engine.handle('63');
  assert.match(n.en, /Ponni rice ₹63 per kilo\. Correct\?/);
  await engine.handle('haan');
  assert.equal(store.item('i1').price, 63);
  await engine.handle('chawal ka rate 70');
  assert.equal((await engine.handle('vendaam')).en, 'Cancelled. Nothing saved.');
  assert.equal(store.item('i1').price, 63);
  await engine.handle('milk price 30');
  const q = await engine.handle('hmm');
  assert.equal(q.en, 'Say yes to go ahead, or no to cancel.');
  assert.equal(store.item('i2').price, 27);
});

test('a price for an item not on the list asks again instead of guessing', async () => {
  const { engine, store } = setup();
  const r = await engine.handle('kadalai paruppu price 120');
  assert.equal(r.status, 'error');
  assert.equal(store.state.items.length, 15);
});

// A miss that still caught a known name keeps the name and asks only for the rest (docs/superpowers/specs/2026-12-13-ux-polish-list.md #2).
test('name heard, rest missed: ask for the rest, then save a credit with that customer', async () => {
  const { engine, bal, store } = setup();
  const a = await engine.handle('Lakshmi akka blah blah');
  assert.equal(a.status, 'pending');
  assert.equal(a.en, 'I heard Lakshmi akka. What was taken, or how much was paid?');
  assert.equal(engine.mode, 'heardCustomer');
  const b = await engine.handle('two kilo ponni rice');
  assert.equal(b.en, 'Lakshmi akka, 2 kilo Ponni rice, ₹120. Total due ₹1,838. Correct?');
  assert.equal(bal('c1'), 1718, 'nothing saved before confirmation');
  const c = await engine.handle('sari');
  assert.equal(c.status, 'saved');
  assert.equal(bal('c1'), 1838);
  assert.equal(store.lastEntry().outcome, 'corrected', 'a say-again before the save counts as corrected');
});

test('name heard, rest missed: a payment follow-up in Tamil script', async () => {
  const { engine, bal } = setup();
  const a = await engine.handle('லட்சுமி அக்கா ஏதோ ஏதோ');
  assert.equal(a.text, 'Lakshmi akka என்று கேட்டேன். என்ன வாங்கினார், அல்லது எவ்வளவு கொடுத்தார்?');
  const b = await engine.handle('500 கொடுத்தாங்க');
  assert.equal(b.status, 'pending');
  assert.match(b.en, /Lakshmi akka paid ₹500/);
  await engine.handle('சரி');
  assert.equal(bal('c1'), 1218);
});

test('name heard, rest missed: Hindi reply, and a Ravi payment', async () => {
  const { engine, bal } = setup();
  const a = await engine.handle('लक्ष्मी अक्का कुछ कुछ');
  assert.equal(a.text, 'मैंने Lakshmi akka सुना. क्या लिया, या कितने दिए?');
  const r = await setup().engine.handle('Ravi anna something something');
  assert.equal(r.en, 'I heard Ravi anna. What was taken, or how much was paid?');
  const { engine: e2, bal: bal2 } = setup();
  await e2.handle('Ravi anna something something');
  const p = await e2.handle('paid 500');
  assert.match(p.en, /Ravi anna paid ₹500\. Balance ₹740/);
  await e2.handle('haan');
  assert.equal(bal2('c3'), 740);
  assert.equal(bal('c1'), 1718);
});

test('name heard: a shared first name is not guessed, and no name keeps the plain say-again', async () => {
  const { engine } = setup();
  assert.equal((await engine.handle('Lakshmi blah blah')).en, 'Sorry, say again?');
  engine.reset();
  assert.equal((await engine.handle('blah blah xyz')).en, 'Sorry, say again?');
  engine.reset();
  assert.equal((await engine.handle('Raju anna blah')).en, 'Sorry, say again?');
});

test('name heard: a full new command, cancel, or a second miss', async () => {
  const { engine, bal } = setup();
  await engine.handle('Lakshmi akka blah blah');
  const other = await engine.handle('Ravi 500 kuduthaan');
  assert.match(other.en, /Ravi anna paid ₹500/, 'another customer named: that command wins');
  engine.reset();
  await engine.handle('Lakshmi akka blah blah');
  assert.equal((await engine.handle('cancel')).status, 'info');
  assert.equal(engine.mode, 'idle');
  engine.reset();
  await engine.handle('Lakshmi akka blah blah');
  const miss = await engine.handle('hmm hmm');
  assert.equal(miss.status, 'error');
  assert.equal(miss.editable, 'hmm hmm', 'the second miss opens the editable text, as before');
  assert.equal(engine.mode, 'idle');
  assert.equal(bal('c1'), 1718);
  assert.equal(bal('c3'), 1240);
});

// ---------------------------------------------------------------- finale edge cases (2026-12-13)

test('duplicate guard: the same credit confirmed again within 2 min asks first; yes saves it twice', async () => {
  const { engine, bal } = setup();
  await engine.handle('Lakshmi akka two kilo ponni rice');
  assert.equal((await engine.handle('sari')).status, 'saved');
  assert.equal(bal('c1'), 1838);
  await engine.handle('Lakshmi akka two kilo ponni rice');
  const d = await engine.handle('sari');
  assert.equal(d.status, 'pending');
  assert.equal(d.mode, 'duplicate');
  assert.equal(d.en, 'Lakshmi akka already has this same entry from a moment ago. Save it again?');
  assert.equal(bal('c1'), 1838, 'nothing saved on the duplicate question');
  assert.equal((await engine.handle('mm')).en, 'Say yes to go ahead, or no to cancel.', 'unclear re-asks');
  assert.equal((await engine.handle('haan')).status, 'saved');
  assert.equal(bal('c1'), 1958);
});

test('duplicate guard: "no" cancels the repeat and keeps one entry (ta and hi replies)', async () => {
  const { engine, bal } = setup();
  await engine.handle('Ravi 500 kuduthaan');
  await engine.handle('sari');
  assert.equal(bal('c3'), 740);
  await engine.handle('Ravi 500 kuduthaan');
  const d = await engine.handle('sari');
  assert.equal(d.mode, 'duplicate');
  assert.equal(d.lang, 'ta');
  assert.match(d.text, /மீண்டும் சேமிக்கவா\?/);
  assert.equal((await engine.handle('venam')).status, 'info');
  assert.equal(bal('c3'), 740);
  await engine.handle('Ravi ne 500 diye');
  const h = await engine.handle('haan');
  assert.equal(h.lang, 'hi');
  assert.match(h.text, /फिर से सेव करूँ\?/);
});

test('duplicate guard: different items, an undone entry or an old entry do not ask', async () => {
  const { store, engine, bal } = setup();
  await engine.handle('Lakshmi akka two kilo ponni rice'); await engine.handle('sari');
  await engine.handle('Lakshmi akka one kilo ponni rice');
  assert.equal((await engine.handle('sari')).status, 'saved', 'different quantity');
  await engine.handle('cancel last entry'); await engine.handle('sari');
  await engine.handle('Lakshmi akka one kilo ponni rice');
  assert.equal((await engine.handle('sari')).status, 'saved', 'the matching entry was undone');
  store.state.entries.forEach((e) => { e.ts -= 3 * 60 * 1000; });
  await engine.handle('Lakshmi akka one kilo ponni rice');
  assert.equal((await engine.handle('sari')).status, 'saved', 'older than 2 minutes');
  assert.equal(bal('c1'), 1718 + 120 + 60 + 60);
});

test('grams said for an item sold per packet asks how many packets instead of guessing', async () => {
  const { engine, bal } = setup();
  const q = await engine.handle('Lakshmi akka 200 grams butter');
  assert.equal(q.status, 'pending');
  assert.equal(q.mode, 'askQty');
  assert.equal(q.en, 'Amul butter is sold per packet. How many packets?');
  assert.equal((await engine.handle('hmm')).mode, 'askQty', 're-asks on no number');
  const r = await engine.handle('two');
  assert.match(r.en, /2 Amul butter, ₹116\. Total due ₹1,834\. Correct\?/);
  await engine.handle('sari');
  assert.equal(bal('c1'), 1834);
});

test('grams on a per-kilo item still convert, and ml on a packet item asks (ta, hi)', async () => {
  const { engine, bal } = setup();
  const r = await engine.handle('Lakshmi akka 500 grams sugar');
  assert.match(r.en, /₹23\./);
  await engine.handle('cancel');
  const ta = await engine.handle('Lakshmi akka paal 500 ml kudu');
  assert.equal(ta.mode, 'askQty');
  assert.match(ta.text, /எத்தனை/);
  await engine.handle('cancel');
  const hi = await engine.handle('Fatima didi ko 200 gram makhan udhaar');
  assert.equal(hi.mode, 'askQty');
  assert.match(hi.text, /कितने/);
  assert.equal(bal('c1'), 1718);
});

test('"yes do it" / "haan kar do" at Correct? is a yes, not the number two', async () => {
  for (const yes of ['yes do it', 'haan kar do', 'ok go ahead', 'sari pannunga', 'haan save karo']) {
    const { engine, bal } = setup();
    await engine.handle('Lakshmi akka two kilo ponni rice');
    const r = await engine.handle(yes);
    assert.equal(r.status, 'saved', yes);
    assert.equal(bal('c1'), 1838, yes);
  }
});
