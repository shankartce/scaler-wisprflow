import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldOpenApp } from '../public/js/landing/route.js';

test('shouldOpenApp is true in standalone mode and false in a browser', () => {
  assert.equal(shouldOpenApp({ standalone: true, hasSession: false }), true);
  assert.equal(shouldOpenApp({ standalone: true, hasSession: true }), true);
  assert.equal(shouldOpenApp({ standalone: false, hasSession: true }), false); // a banner, not a redirect
  assert.equal(shouldOpenApp({ standalone: false, hasSession: false }), false);
});
