// The day's rate: several rates in one confirm, and "Today's rates" for items whose price keeps moving.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRules } from '../public/js/parser.js';
import { seedData, createStore } from '../public/js/data.js';
import { createEngine } from '../public/js/engine.js';
import { movingRates } from '../public/js/core/insights.js';
import { dayCard } from '../public/js/ui/views/chat.js';

const data = seedData();
const rates = (t) => parseRules(t, data).items.map((i) => [i.name, i.amount]);

function setup(now = () => Date.now()) {
  const store = createStore({ backend: { load: () => null, save: () => {} } });
  const engine = createEngine({ store, now });
  return { store, engine };
}

test('parser reads several rates in one sentence', () => {
  assert.equal(parseRules('tomato rate 40 onion 35', data).intent, 'price');
  assert.deepEqual(rates('tomato rate 40 onion 35'), [['tomato', 40], ['onion', 35]]);
  assert.deepEqual(rates('today rate tomato 40, onion 35'), [['tomato', 40], ['onion', 35]]);
  assert.deepEqual(rates('inniku vilai thakkali 40 vengayam 35'), [['thakkali', 40], ['vengayam', 35]]);
  assert.deepEqual(rates('aaj ka bhav tamatar 40 pyaaz 35'), [['tamatar', 40], ['pyaaz', 35]]);
});

test('one rate still reads as before', () => {
  const r = parseRules('tomato rate 40', data);
  assert.equal(r.intent, 'price');
  assert.equal(r.amount, 40);
});

test('several rates: one read-back, saved only on a yes', async () => {
  const { engine, store } = setup();
  const r = await engine.handle('today rate tomato 40, onion 35');
  assert.equal(r.mode, 'priceChange');
  assert.equal(r.en, 'New rates: Tomato ₹40, Onion ₹35. Correct?');
  assert.equal(store.item('i11').price, 30, 'nothing changes before the yes');
  const s = await engine.handle('sari');
  assert.equal(s.status, 'saved');
  assert.equal(s.en, 'Saved new rates: Tomato ₹40, Onion ₹35.');
  assert.equal(store.item('i11').price, 40);
  assert.equal(store.item('i10').price, 35);
});

test('several rates: no cancels, an unclear reply asks again, Tamil and Hindi read back', async () => {
  const a = setup();
  await a.engine.handle('tomato rate 40 onion 35');
  assert.equal((await a.engine.handle('hmm')).mode, 'priceChange');
  await a.engine.handle('illa');
  assert.equal(a.store.item('i11').price, 30);
  const ta = setup();
  const t = await ta.engine.handle('inniku vilai thakkali 40 vengayam 35');
  assert.equal(t.text, 'புதிய விலை: Tomato ₹40, Onion ₹35. சரியா?');
  const hi = setup();
  const h = await hi.engine.handle('aaj ka bhav tamatar 40 pyaaz 35');
  assert.equal(h.text, 'नए रेट: Tomato ₹40, Onion ₹35. सही है?');
});

test('a rate change never touches entries already saved', async () => {
  const { engine, store } = setup();
  await engine.handle('Lakshmi akka 2 kilo tomato'); await engine.handle('sari');
  await engine.handle('tomato rate 40 onion 35'); await engine.handle('sari');
  const e = store.state.entries.at(-1);
  assert.equal(e.items[0].price, 30);
  assert.equal(e.amount, 60);
  assert.equal(store.balance('c1'), 1718 + 60);
});

test('movingRates lists items whose price changed twice in 30 days; the day card shows them before the first sale', async () => {
  let t = new Date(2026, 11, 1, 9).getTime();
  const { engine, store } = setup(() => t);
  await engine.handle('tomato rate 35'); await engine.handle('sari');
  await engine.handle('rice rate 62'); await engine.handle('sari');
  t += 2 * 86400000;
  await engine.handle('tomato rate 40'); await engine.handle('sari');
  const now = new Date(2026, 11, 4, 8).getTime();
  assert.deepEqual(movingRates(store, now).map((i) => [i.name, i.price]), [['Tomato', 40]]);
  assert.match(dayCard({ store, now }), /Today's rates[\s\S]*Tomato ₹40/);
  assert.deepEqual(movingRates(store, now + 31 * 86400000), [], 'old changes fall away');
  // After the first sale of the day the row goes.
  store.addEntry({ customerId: 'c1', type: 'credit', items: [], amount: 40, ts: now });
  assert.doesNotMatch(dayCard({ store, now: now + 1000 }), /Today's rates/);
});

test('a rate chip prefills the command box with "<item> rate "', async () => {
  const t = new Date(2026, 11, 1, 9).getTime();
  const { engine, store } = setup(() => t);
  for (const p of [35, 40]) { await engine.handle(`tomato rate ${p}`); await engine.handle('sari'); }
  assert.match(dayCard({ store, now: t + 1000 }), /data-prefill="tomato rate "/);
});
