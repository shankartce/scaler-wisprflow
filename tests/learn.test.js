import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../public/js/data.js';
import { createEngine } from '../public/js/engine.js';
import { learnAliases, MAX_ALIASES } from '../public/js/core/learn.js';
import { resolveCustomer, resolveItem } from '../public/js/match.js';

function setup() {
  const store = createStore({ backend: { load: () => null, save: () => {} } });
  return { store, engine: createEngine({ store }) };
}

test('a fixed name is learned on the confirmed save, and the next time it matches at once', async () => {
  const { store, engine } = setup();
  assert.equal(resolveCustomer('lukku', store.state.customers).status, 'unknown');
  await engine.handle('Lakshmi akka two kilo rice', { source: 'typed', fixes: [{ from: 'lukku', to: 'lakshmi akka' }] });
  const s = await engine.handle('sari');
  assert.equal(s.status, 'saved');
  assert.match(s.en, /I will remember "lukku" means Lakshmi akka\./);
  assert.deepEqual(store.customer('c1').aliases, ['lukku']);
  const r = await engine.handle('lukku one milk');
  assert.match(r.en, /^Lakshmi akka, 1 Aavin milk, ₹27\./);
  await engine.handle('sari');
  assert.equal(store.balance('c1'), 1718 + 120 + 27);
});

test('a fixed item word is learned too, and used by the rule parser offline', async () => {
  const { store, engine } = setup();
  assert.equal(resolveItem('nellu', store.state.items), null);
  await engine.handle('Ravi anna two kilo ponni rice', { fixes: [{ from: 'nellu', to: 'ponni rice' }] });
  await engine.handle('haan');
  assert.ok(store.item('i1').aliases.includes('nellu'));
  const r = await engine.handle('Ravi anna one kilo nellu');
  assert.match(r.en, /1 kilo Ponni rice, ₹60/);
});

test('nothing is learned without a yes', async () => {
  const { store, engine } = setup();
  await engine.handle('Lakshmi akka two kilo rice', { fixes: [{ from: 'lukku', to: 'lakshmi akka' }] });
  await engine.handle('cancel');
  assert.equal(store.customer('c1').aliases, undefined);
});

test('never an alias that already points at another customer, a number, or past the limit', () => {
  const { store } = setup();
  const none = learnAliases({ store, customerId: 'c1', fixes: [{ from: 'lakshmi', to: 'lakshmi akka' }, { from: '500', to: 'lakshmi akka' }] });
  assert.deepEqual(none, [], '"lakshmi" also means Lakshmi Murugan');
  for (let i = 0; i < MAX_ALIASES + 3; i++) {
    learnAliases({ store, customerId: 'c4', fixes: [{ from: `zq${'x'.repeat(i)}w`, to: 'selvi akka' }] });
  }
  assert.equal(store.customer('c4').aliases.length, MAX_ALIASES);
  assert.deepEqual(learnAliases({ store, customerId: 'c3', fixes: [{ from: 'ravi', to: 'ravi anna' }] }), [], 'the name itself');
});

test('the customer page lists learned words, escaped, each with a forget button', async () => {
  const { detailView } = await import('../public/js/ui/screens/customers.js');
  const { store } = setup();
  store.updateCustomer('c1', { aliases: ['lukku', '<b>x'] });
  const html = detailView({ store, customer: store.customer('c1') });
  assert.match(html, /Also heard as: .*lukku/);
  assert.match(html, /data-unlearn="1"/);
  assert.ok(!html.includes('<b>x'));
});

test('learned customer words stay on the phone: not sent to the server, kept when a newer server copy merges', async () => {
  const { toRow, mergeRecord } = await import('../public/js/sync.js');
  const local = { id: 'x', name: 'Lakshmi', aliases: ['lukku'], updatedAt: 1 };
  assert.equal('aliases' in toRow('customers', local), false);
  const merged = mergeRecord('customers', local, { id: 'x', name: 'Lakshmi', phone: '9', updatedAt: 2 });
  assert.deepEqual([merged.aliases, merged.phone], [['lukku'], '9']);
});
