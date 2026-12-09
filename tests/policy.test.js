import test from 'node:test';
import assert from 'node:assert/strict';
import * as policy from '../public/js/core/policy.js';
import * as engine from '../public/js/engine.js';

const { pickParse, isConfident, MIN_CONFIDENCE, LARGE_AMOUNT } = policy;

test('thresholds keep their values', () => {
  assert.equal(MIN_CONFIDENCE, 0.7);
  assert.equal(LARGE_AMOUNT, 3000);
  assert.equal(isConfident({ confidence: 0.7 }), true);
  assert.equal(isConfident({ confidence: 0.69 }), false);
  assert.equal(isConfident(null), false);
});

test('rules win when the llm parse is less confident', () => {
  const rules = { intent: 'credit', confidence: 0.9, lang: 'en', src: 'rules' };
  assert.equal(pickParse(rules, { intent: 'credit', confidence: 0.85 }), rules);
});

test('an exact tie at or above 0.7 goes to the llm parse (behaviour kept from app.js)', () => {
  const rules = { intent: 'credit', confidence: 0.9, lang: 'en', src: 'rules' };
  const llm = { intent: 'credit', confidence: 0.9, src: 'llm' };
  assert.equal(pickParse(rules, llm), llm);
});

test('a more confident llm parse wins and takes the rules language', () => {
  const rules = { intent: 'credit', confidence: 0.6, lang: 'ta' };
  const llm = { intent: 'credit', confidence: 0.9 };
  const out = pickParse(rules, llm);
  assert.equal(out, llm);
  assert.equal(out.lang, 'ta');
});

test('an unknown llm parse falls back to rules when they are confident', () => {
  const rules = { intent: 'credit', confidence: 0.8, lang: 'en' };
  assert.equal(pickParse(rules, { intent: 'unknown', confidence: 0.99 }), rules);
});

test("both weak: the llm parse is returned (today's behaviour)", () => {
  const llm = { intent: 'unknown', confidence: 0.2 };
  assert.equal(pickParse({ intent: 'credit', confidence: 0.5, lang: 'en' }, llm), llm);
});

test('engine re-exports the same thresholds', () => {
  assert.equal(engine.MIN_CONFIDENCE, policy.MIN_CONFIDENCE);
  assert.equal(engine.LARGE_AMOUNT, policy.LARGE_AMOUNT);
});
