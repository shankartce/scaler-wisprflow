import test from 'node:test';
import assert from 'node:assert/strict';
import { createLayout, WIDE_QUERY } from '../public/js/app/layout.js';

/** A fake window.matchMedia: one query list whose `matches` the test flips. */
function fakeMedia(matches = false) {
  const listeners = new Set();
  const mql = {
    media: '', get matches() { return matches; },
    addEventListener: (type, fn) => { if (type === 'change') listeners.add(fn); },
    removeEventListener: (type, fn) => listeners.delete(fn),
  };
  const queries = [];
  return {
    queries,
    matchMedia: (q) => { queries.push(q); mql.media = q; return mql; },
    set(v) { matches = v; for (const fn of listeners) fn({ matches: v }); },
  };
}

test('the wide layout starts at 1024 px', () => {
  assert.equal(WIDE_QUERY, '(min-width: 1024px)');
  const m = fakeMedia(false);
  createLayout({ matchMedia: m.matchMedia });
  assert.deepEqual(m.queries, [WIDE_QUERY]);
});

test('wide() follows the media query, and onChange fires when the window crosses 1024 px', () => {
  const m = fakeMedia(false);
  const layout = createLayout({ matchMedia: m.matchMedia });
  assert.equal(layout.wide(), false);
  const seen = [];
  layout.onChange((wide) => seen.push(wide));
  m.set(true);
  assert.equal(layout.wide(), true);
  m.set(false);
  assert.deepEqual(seen, [true, false]);
});

test('with no matchMedia (tests, old browsers) the layout is the phone one', () => {
  const layout = createLayout({});
  assert.equal(layout.wide(), false);
  layout.onChange(() => assert.fail('never fires'));
  assert.equal(createLayout().wide(), false);
});

test('an old Safari query list with only addListener still reports changes', () => {
  let fn = null;
  let matches = false;
  const layout = createLayout({ matchMedia: () => ({ get matches() { return matches; }, addListener: (f) => { fn = f; } }) });
  const seen = [];
  layout.onChange((w) => seen.push(w));
  matches = true; fn({ matches: true });
  assert.deepEqual(seen, [true]);
});

test('styles.css switches to the laptop layout at the same width as WIDE_QUERY', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.ok(css.includes(`@media ${WIDE_QUERY} {`), 'the laptop shell');
  assert.ok(css.includes('@media (max-width: 1023px) {'), 'the phone-only keyboard rule ends where the laptop begins');
  assert.match(css, /body\.app \{[^}]*grid-template-columns: var\(--rail-w\)/, 'the sidebar applies to the ledger app only, not /admin');
});
