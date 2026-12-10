import test from 'node:test';
import assert from 'node:assert/strict';
import { createTilt, MAX_TILT } from '../public/js/landing/tilt.js';

// A stand-in element: an EventTarget with a 400 × 300 box at (100, 50) and a style that records CSS variables.
function fakeEl() {
  const el = Object.assign(new EventTarget(), {
    vars: /** @type {Record<string,string>} */ ({}),
    getBoundingClientRect: () => ({ left: 100, top: 50, width: 400, height: 300 }),
  });
  el.style = { setProperty: (k, v) => { el.vars[k] = v; }, removeProperty: (k) => { delete el.vars[k]; } };
  return el;
}
const fakeWin = (matches) => ({ matchMedia: (q) => ({ matches: matches(q) }) });
const desktop = fakeWin((q) => /hover: hover/.test(q));
const move = (el, x, y) => el.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: x, clientY: y }));

test('on a desktop pointer the counter tilts towards the pointer, at most MAX_TILT degrees, and settles on leave', () => {
  const el = fakeEl();
  assert.equal(createTilt({ el, win: desktop }), true);
  move(el, 500, 50); // top-right corner
  assert.deepEqual(el.vars, { '--rx': `${MAX_TILT}deg`, '--ry': `${MAX_TILT}deg` });
  move(el, 300, 200); // centre
  assert.deepEqual(el.vars, { '--rx': '0deg', '--ry': '0deg' });
  move(el, 100, 350); // bottom-left
  assert.deepEqual(el.vars, { '--rx': `${-MAX_TILT}deg`, '--ry': `${-MAX_TILT}deg` });
  el.dispatchEvent(new Event('pointerleave'));
  assert.deepEqual(el.vars, {});
});

test('no tilt on touch screens or when the reader asked for reduced motion', () => {
  for (const win of [fakeWin(() => false), fakeWin((q) => /hover: hover|reduce/.test(q))]) {
    const el = fakeEl();
    assert.equal(createTilt({ el, win }), false);
    move(el, 500, 50);
    assert.deepEqual(el.vars, {});
  }
  assert.equal(createTilt({ el: null, win: desktop }), false);
});
