import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COPY, LANGS, copyFor, pickLang } from '../public/js/landing/copy.js';

const html = readFileSync(new URL('../public/landing.html', import.meta.url), 'utf8');
const keys = (attr) => [...html.matchAll(new RegExp(`${attr}="([^"]+)"`, 'g'))].map((m) => m[1]);
const used = [...keys('data-i18n'), ...keys('data-i18n-aria'), ...keys('data-i18n-placeholder')];
// Keys the landing scripts pick at run time (the sign-up form's messages).
const scripts = ['landing.js', 'signup.js'].map((f) => readFileSync(new URL(`../public/js/landing/${f}`, import.meta.url), 'utf8')).join('\n');

test('every text key on the landing page exists, non-empty, in English, Tamil and Hindi', () => {
  assert.ok(used.length > 20, 'the page is translated through data-i18n keys');
  for (const lang of LANGS) {
    for (const key of new Set([...used, ...Object.keys(COPY.en)])) assert.ok(String(COPY[lang][key] || '').trim(), `${lang}.${key}`);
  }
});

test('no copy key is unused, and the page ships the English text as its default', () => {
  for (const key of Object.keys(COPY.en)) assert.ok(used.includes(key) || scripts.includes(`'${key}'`), `unused key ${key}`);
  for (const m of html.matchAll(/data-i18n="([^"]+)"[^>]*>([^<]*)</g)) {
    assert.equal(m[2].trim(), COPY.en[m[1]].replace(/&/g, '&amp;'), `default English for ${m[1]}`);
  }
});

test('the landing copy states the pilot facts and nothing invented', () => {
  const en = Object.values(COPY.en).join(' ');
  assert.match(en, /50 shops/);
  assert.match(en, /Tamil Nadu/);
  assert.match(en, /₹3,000/);
  assert.match(en, /8 weeks/);
  // The quoted read-backs are the app's real replies for the demo data.
  assert.match(en, /Lakshmi akka, 2 kilo Ponni rice, 1 Aavin milk, ₹147\. Total due ₹1,865\. Correct\?/);
  for (const lang of LANGS) assert.doesNotMatch(Object.values(COPY[lang]).join(' '), /\d+ ?%|lakh users|guarantee/i, lang);
});

test('copyFor falls back to English and pickLang trusts only known languages', () => {
  assert.equal(copyFor('ta').heroTitle, COPY.ta.heroTitle);
  assert.equal(copyFor('xx').heroTitle, COPY.en.heroTitle);
  assert.equal(pickLang('hi', 'en-IN'), 'hi');
  assert.equal(pickLang(null, 'ta-IN'), 'ta');
  assert.equal(pickLang('<x>', 'fr-FR'), 'en');
});

test('applyCopy writes the text, aria labels and placeholders a language needs', async () => {
  const { applyCopy } = await import('../public/js/landing/copy.js');
  const el = (attrs) => ({ dataset: attrs, textContent: 'old', attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } });
  const text = el({ i18n: 'heroTitle' });
  const aria = el({ i18nAria: 'langGroup' });
  const ph = el({ i18nPlaceholder: 'heroNote' });
  const root = { querySelectorAll: (sel) => ({ '[data-i18n]': [text], '[data-i18n-aria]': [aria], '[data-i18n-placeholder]': [ph] }[sel] || []) };
  applyCopy(/** @type {any} */ (root), COPY.ta);
  assert.equal(text.textContent, COPY.ta.heroTitle);
  assert.equal(aria.attrs['aria-label'], COPY.ta.langGroup);
  assert.equal(ph.attrs.placeholder, COPY.ta.heroNote);
});

test("the landing page's Munshi's-brief quotes are the app's real replies for the demo data", async () => {
  const { createStore } = await import('../public/js/data.js');
  const { createEngine } = await import('../public/js/engine.js');
  for (const lang of LANGS) {
    const engine = createEngine({ store: createStore({ backend: { load: () => null, save: () => {} } }) });
    const r = await engine.handle(COPY[lang].collectOwner);
    assert.equal(r.text, COPY[lang].collectApp, lang);
  }
});
