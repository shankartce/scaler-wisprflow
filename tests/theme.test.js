import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { THEMES, THEME_COLORS, resolveTheme, applyTheme, watchSystemTheme } from '../public/js/ui/theme.js';

// A stand-in for document: <html> with a dataset and style, and an optional <meta name="theme-color">.
function fakeDoc({ meta = true } = {}) {
  const html = { dataset: {}, style: {} };
  const themeMeta = meta ? { content: '#1c8160', setAttribute(k, v) { this[k] = v; } } : null;
  return { documentElement: html, querySelector: (sel) => (sel === 'meta[name="theme-color"]' ? themeMeta : null), themeMeta };
}
const mql = (matches) => {
  const listeners = [];
  return { matches, addEventListener: (type, fn) => listeners.push([type, fn]), removeEventListener: (type, fn) => {
    const i = listeners.findIndex(([t, f]) => t === type && f === fn); if (i >= 0) listeners.splice(i, 1);
  }, listeners };
};

test('the theme setting offers follow-the-phone, light and dark', () => {
  assert.deepEqual(THEMES, ['system', 'light', 'dark']);
});

test('resolveTheme: an explicit choice wins, "system" follows the phone, anything else is system', () => {
  assert.equal(resolveTheme('light', true), 'light');
  assert.equal(resolveTheme('dark', false), 'dark');
  assert.equal(resolveTheme('system', true), 'dark');
  assert.equal(resolveTheme('system', false), 'light');
  assert.equal(resolveTheme(undefined, true), 'dark');
  assert.equal(resolveTheme('purple', false), 'light');
});

test('applyTheme marks <html>, sets color-scheme and the browser bar colour', () => {
  const doc = fakeDoc();
  assert.equal(applyTheme(doc, 'dark', mql(false)), 'dark');
  assert.equal(doc.documentElement.dataset.theme, 'dark');
  assert.equal(doc.documentElement.style.colorScheme, 'dark');
  assert.equal(doc.themeMeta.content, THEME_COLORS.dark);

  assert.equal(applyTheme(doc, 'system', mql(false)), 'light');
  assert.equal(doc.documentElement.dataset.theme, 'light');
  assert.equal(doc.documentElement.style.colorScheme, 'light');
  assert.equal(doc.themeMeta.content, THEME_COLORS.light);
});

test('applyTheme keeps the light bar colour the app shipped with and works without a meta tag or matchMedia', () => {
  assert.equal(THEME_COLORS.light, '#1c8160');
  const doc = fakeDoc({ meta: false });
  assert.equal(applyTheme(doc, 'system', null), 'light');
  assert.equal(doc.documentElement.dataset.theme, 'light');
});

test('watchSystemTheme re-applies when the phone switches, and stops when disposed', () => {
  const m = mql(false);
  let calls = 0;
  const stop = watchSystemTheme(m, () => { calls += 1; });
  assert.equal(m.listeners.length, 1);
  m.listeners[0][1]();
  assert.equal(calls, 1);
  stop();
  assert.equal(m.listeners.length, 0);
  assert.doesNotThrow(() => watchSystemTheme(null, () => {})());
});

// The stylesheet: every colour token is redefined for dark, and surfaces use tokens instead of raw white.
const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const block = (selector) => {
  const at = css.indexOf(`${selector} {`);
  assert.ok(at >= 0, `missing ${selector} block`);
  return css.slice(at, css.indexOf('\n}', at));
};
const colourTokens = (text) => [...text.matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\))/g)].map((m) => m[1]);

test('styles.css redefines every colour token for html[data-theme="dark"]', () => {
  const light = colourTokens(block(':root'));
  const dark = new Set(colourTokens(block('html[data-theme="dark"]')));
  assert.ok(light.length >= 10);
  const missing = light.filter((t) => !dark.has(t));
  assert.deepEqual(missing, [], `dark theme is missing ${missing.join(', ')}`);
});

test('surfaces in styles.css use colour tokens, not a hard-coded white background', () => {
  const rules = css.slice(css.indexOf('\n}', css.indexOf(':root {')));
  const outside = rules.replace(/html\[data-theme="dark"\] \{[\s\S]*?\n\}/, '');
  const raw = [...outside.matchAll(/background(?:-color)?:\s*(#fff(?:fff)?|white)\b/gi)].map((m) => m[0]);
  assert.deepEqual(raw, []);
});
