import test from 'node:test';
import assert from 'node:assert/strict';
import { createLimiter } from '../server/limiter.js';
import { createLimiter as fromAuth } from '../server/auth.js';

test('limiter forgets keys whose window has passed', () => {
  let t = 0;
  const lim = createLimiter({ max: 5, windowMs: 1000, now: () => t });
  for (let i = 0; i < 1000; i++) lim.hit('ip' + i);
  assert.equal(lim.size, 1000);
  t = 1001;
  lim.hit('fresh');
  assert.equal(lim.size, 1);
});

test('limiter allows max hits per window, then refuses', () => {
  const lim = createLimiter({ max: 2 });
  assert.deepEqual([lim.hit('a'), lim.hit('a'), lim.hit('a')], [true, true, false]);
});

test('auth still exports the same limiter', () => {
  assert.equal(fromAuth, createLimiter);
});
