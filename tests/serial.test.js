import test from 'node:test';
import assert from 'node:assert/strict';
import { createSerial } from '../public/js/serial.js';

const tick = () => new Promise((r) => setTimeout(r, 5));

test('commands run one at a time, in the order they arrived', async () => {
  const serial = createSerial();
  const log = [];
  const job = (name) => async () => { log.push(name + ':start'); await tick(); log.push(name + ':end'); return name; };
  const results = await Promise.all([serial(job('a')), serial(job('b')), serial(job('c'))]);
  assert.deepEqual(results, ['a', 'b', 'c']);
  assert.deepEqual(log, ['a:start', 'a:end', 'b:start', 'b:end', 'c:start', 'c:end']);
});

test('a failing command does not block the next one', async () => {
  const serial = createSerial();
  await assert.rejects(serial(async () => { throw new Error('boom'); }));
  assert.equal(await serial(async () => 'next'), 'next');
});
