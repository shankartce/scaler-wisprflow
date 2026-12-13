import test from 'node:test';
import assert from 'node:assert/strict';
import { createChatLog, CHAT_KEPT, dayKey } from '../public/js/app/chat-log.js';

const memStorage = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), m };
};
const at = (d, h = 10, min = 0) => new Date(2026, 11, d, h, min).getTime();

test('dayKey is the local calendar day', () => {
  assert.equal(dayKey(at(13, 0, 1)), '2026-12-13');
  assert.equal(dayKey(at(13, 23, 59)), '2026-12-13');
  assert.equal(dayKey(at(14, 0, 0)), '2026-12-14');
});

test('owner and Munshi messages are kept in order and survive a reload', () => {
  const storage = memStorage();
  let t = at(13);
  const log = createChatLog({ storage, now: () => t });
  log.addOwner('Lakshmi akka two kilo ponni rice', 'earpiece');
  t += 1000;
  log.addMunshi({ status: 'pending', mode: 'confirm', text: 'Correct?', en: 'Correct?', lang: 'en', draft: { kind: 'credit', total: 120 } });
  const again = createChatLog({ storage, now: () => t });
  const list = again.list();
  assert.equal(list.length, 2);
  assert.deepEqual(list.map((m) => m.role), ['owner', 'munshi']);
  assert.equal(list[0].text, 'Lakshmi akka two kilo ponni rice');
  assert.equal(list[0].source, 'earpiece');
  assert.equal(list[1].reply.status, 'pending');
  assert.equal(list[1].reply.draft.total, 120);
  assert.notEqual(list[0].id, list[1].id);
});

test('a Munshi message keeps only what a bubble shows (no engine internals)', () => {
  const log = createChatLog({ now: () => at(13) });
  const m = log.addMunshi({
    status: 'saved', text: 'Saved.', en: 'Saved.', lang: 'ta', mode: 'idle',
    entry: { id: 'e1', customerId: 'c1', type: 'credit', amount: 147, items: [{ name: 'x' }] },
    navigate: { screen: 'customer', id: 'c1' }, speech: 'long spoken text', secret: 'x',
  });
  assert.deepEqual(Object.keys(m.reply).sort(), ['en', 'entry', 'lang', 'mode', 'status', 'text']);
  assert.deepEqual(m.reply.entry, { id: 'e1' });
});

test('a new Munshi reply settles the earlier pending one', () => {
  const log = createChatLog({ now: () => at(13) });
  log.addMunshi({ status: 'pending', mode: 'confirm', text: 'Correct?', lang: 'en' });
  log.addOwner('sari', 'chip');
  log.addMunshi({ status: 'saved', text: 'Saved.', lang: 'en' });
  const [first, , last] = log.list();
  assert.equal(first.settled, true);
  assert.equal(last.settled, undefined);
});

test('the thread starts fresh on a new local day', () => {
  const storage = memStorage();
  let t = at(13, 22);
  const log = createChatLog({ storage, now: () => t });
  log.addOwner('hello', 'typed');
  assert.equal(log.rollover(), false);
  assert.equal(log.list().length, 1);
  t = at(14, 7);
  assert.equal(log.rollover(), true);
  assert.equal(log.list().length, 0);
  assert.equal(createChatLog({ storage, now: () => t }).list().length, 0);
  // Opening the app on a later day drops yesterday's thread without a rollover call.
  const s2 = memStorage();
  createChatLog({ storage: s2, now: () => at(13) }).addOwner('old', 'typed');
  assert.equal(createChatLog({ storage: s2, now: () => at(15) }).list().length, 0);
});

test(`only the newest ${CHAT_KEPT} messages are kept`, () => {
  const log = createChatLog({ now: () => at(13) });
  for (let i = 0; i < CHAT_KEPT + 7; i++) log.addOwner(`m${i}`, 'typed');
  const list = log.list();
  assert.equal(list.length, CHAT_KEPT);
  assert.equal(list[0].text, 'm7');
});

test('unreadable or wrong-shaped stored data starts an empty thread, and a throwing storage keeps memory only', () => {
  for (const raw of ['{not json', '42', '{"day":"2026-12-13","messages":"x"}', 'null']) {
    const storage = memStorage();
    storage.setItem('bolkhata.chat', raw);
    assert.deepEqual(createChatLog({ storage, now: () => at(13) }).list(), [], raw);
  }
  const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); } };
  const log = createChatLog({ storage: broken, now: () => at(13) });
  log.addOwner('still works', 'typed');
  assert.equal(log.list().length, 1);
});

test('clear empties the thread on the phone', () => {
  const storage = memStorage();
  const log = createChatLog({ storage, now: () => at(13) });
  log.addOwner('x', 'typed');
  log.clear();
  assert.equal(log.list().length, 0);
  assert.equal(createChatLog({ storage, now: () => at(13) }).list().length, 0);
});
