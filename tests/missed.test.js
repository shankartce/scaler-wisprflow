import test from 'node:test';
import assert from 'node:assert/strict';
import { createMissedLog, MISSED_KEPT } from '../public/js/missed.js';
import { missedCard } from '../public/js/ui/screens/settings.js';
import { createStore } from '../public/js/data.js';
import { createEngine } from '../public/js/engine.js';
import { createCommandRunner } from '../public/js/app/record-command.js';

const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

test('the missed log keeps the newest 50 on this phone and survives a reload', () => {
  const storage = memStorage();
  const log = createMissedLog({ storage, now: () => 1 });
  for (let i = 0; i < MISSED_KEPT + 5; i++) log.add({ heard: `x${i}` });
  assert.equal(log.list().length, MISSED_KEPT);
  assert.equal(log.list()[0].heard, `x${MISSED_KEPT + 4}`, 'newest first');
  assert.equal(createMissedLog({ storage }).list().length, MISSED_KEPT);
  log.clear();
  assert.equal(createMissedLog({ storage }).list().length, 0);
});

test('unreadable storage starts an empty log instead of failing', () => {
  const log = createMissedLog({ storage: { getItem: () => '{bad', setItem: () => { throw new Error('full'); } } });
  log.add({ heard: 'hmm' });
  assert.equal(log.list().length, 1);
});

test('jsonl gives eval rows to fill in', () => {
  const log = createMissedLog();
  log.add({ heard: 'kuduthutaan 500', mode: 'idle', lang: 'ta', alts: ['kuduthaan 500'] });
  log.add({ heard: 'yesh', mode: 'undo', lang: 'en' });
  const rows = log.jsonl().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(rows[0], { utterance: 'kuduthutaan 500', lang: 'ta', alts: ['kuduthaan 500'], expected: {} });
  assert.equal(rows[1].mode, 'undo');
});

test('a "Sorry, say again" is logged with what was heard and the mode; a good command is not', async () => {
  const store = createStore({ backend: { load: () => null, save: () => {} } });
  const engine = createEngine({ store });
  const got = [];
  const runner = createCommandRunner({ engine, store, onMissed: (m) => got.push(m) });
  await runner.run('Lakshmi akka two kilo rice');
  await runner.run('sari');
  await runner.run('blorp zzz', { alts: ['blop'] });
  assert.equal(got.length, 1);
  assert.deepEqual([got[0].heard, got[0].mode, got[0].alts], ['blorp zzz', 'idle', ['blop']]);
});

test('missedCard escapes what was heard and hides itself when empty', () => {
  assert.equal(missedCard([]), '');
  const html = missedCard([{ ts: Date.now(), heard: '<img src=x>', mode: 'undo' }]);
  assert.match(html, /Not understood \(1\)/);
  assert.ok(!html.includes('<img'));
  assert.match(html, /&lt;img/);
});

test('a miss that only caught the name is logged too, so the parser can learn the rest', async () => {
  const store = createStore({ backend: { load: () => null, save: () => {} } });
  const engine = createEngine({ store });
  const got = [];
  const runner = createCommandRunner({ engine, store, onMissed: (m) => got.push(m) });
  const r = await runner.run('Lakshmi akka blorp zzz');
  assert.equal(r.status, 'pending');
  assert.deepEqual(got.map((m) => [m.heard, m.mode]), [['Lakshmi akka blorp zzz', 'idle']]);
});
