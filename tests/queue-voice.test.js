import test from 'node:test';
import assert from 'node:assert/strict';
import { queueIntent } from '../public/js/app/queue-voice.js';
import { createStore } from '../public/js/data.js';
import { createEngine } from '../public/js/engine.js';
import { createCommandRunner } from '../public/js/app/record-command.js';

test('queue words in three languages and scripts', () => {
  for (const t of ['next', 'skip', 'Next one', 'adutha', 'agla', 'aage', 'அடுத்த']) assert.equal(queueIntent(t), 'next', t);
  for (const t of ['back', 'previous', 'peeche']) assert.equal(queueIntent(t), 'back', t);
  for (const t of ['send', 'anuppu', 'bhejo', 'send it']) assert.equal(queueIntent(t), 'send', t);
  for (const t of ['Lakshmi akka two kilo rice', 'sari', '', 'send reminder to Lakshmi akka and Ravi anna now']) {
    assert.equal(queueIntent(t), null, t);
  }
});

test('the runner lets a screen handle its own voice commands, but never mid-dialogue', async () => {
  const store = createStore({ backend: { load: () => null, save: () => {} } });
  const engine = createEngine({ store });
  const replies = [];
  const runner = createCommandRunner({ engine, store, onReply: (r) => replies.push(r),
    intercept: (t) => (queueIntent(t) ? { status: 'info', text: 'moved', en: 'moved', lang: 'en' } : null) });
  assert.equal((await runner.run('next')).en, 'moved');
  await runner.run('Lakshmi akka two kilo rice');
  const r = await runner.run('next');
  assert.notEqual(r.en, 'moved', 'a pending entry keeps the engine in charge');
  assert.equal(store.balance('c1'), 1718);
});
