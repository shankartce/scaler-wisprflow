import test from 'node:test';
import assert from 'node:assert/strict';
import { voiceView, orbState } from '../public/js/ui/views/voice.js';

const EVIL = '<img src=x onerror=alert(1)>';
const PENDING = { status: 'pending', mode: 'confirm', text: 'Lakshmi akka, ₹120. Correct?', en: 'Lakshmi akka, ₹120. Correct?', lang: 'en',
  draft: { kind: 'credit', customer: 'Lakshmi akka', total: 120, balanceAfter: 1838, lines: [] } };

test('the orb shows what the mic is doing', () => {
  assert.equal(orbState({ micState: 'idle' }), 'idle');
  assert.equal(orbState({ micState: 'listening' }), 'listening');
  assert.equal(orbState({ micState: 'listening', replyWindow: true }), 'window');
  assert.equal(orbState({ micState: 'processing' }), 'thinking');
  assert.equal(orbState({ micState: 'slow' }), 'thinking');
  assert.equal(orbState({ micState: 'idle', speaking: true }), 'speaking');
  assert.equal(orbState({ micState: 'listening', speaking: true }), 'listening', 'listening wins: the owner is talking');
});

test('before the first command: an invitation, the idle orb, no answer buttons', () => {
  const html = voiceView({});
  assert.match(html, /<button class="orb idle" id="orb" type="button" aria-label="Tap to speak">/);
  assert.match(html, /Tap the circle and speak/);
  assert.match(html, /id="voice-close"/);
  assert.doesNotMatch(html, /data-say/);
});

test('a read-back waiting for yes: big Yes / Sari and No, the bill line, and "Tap to answer"', () => {
  const html = voiceView({ reply: PENDING, mode: 'confirm', heard: 'Lakshmi akka two kilo ponni rice' });
  assert.match(html, /data-say="yes">[\s\S]*?Yes \/ Sari<\/button>/);
  assert.match(html, /data-say="no"/);
  assert.match(html, /This entry ₹120 · New balance Lakshmi akka <b>₹1,838<\/b>/);
  assert.match(html, /id="voice-heard">Lakshmi akka two kilo ponni rice</);
  assert.match(html, /id="voice-status">Tap to answer</);
});

test('the reply window shows the draining ring and says it is listening for yes / no', () => {
  const html = voiceView({ reply: PENDING, mode: 'confirm', micState: 'listening', replyWindow: true });
  assert.match(html, /class="orb window"/);
  assert.match(html, /id="voice-status">Listening for yes \/ no…</);
});

test('a question offers Cancel only; an answered or expired question offers nothing', () => {
  const ask = { status: 'pending', mode: 'askItems', text: 'What did Lakshmi akka take?', lang: 'en' };
  const q = voiceView({ reply: ask, mode: 'askItems' });
  assert.match(q, /data-say="cancel"/);
  assert.doesNotMatch(q, /data-say="yes"/);
  assert.doesNotMatch(voiceView({ reply: PENDING, mode: 'idle' }), /data-say/, 'the engine no longer waits (expired)');
  assert.doesNotMatch(voiceView({ reply: { status: 'saved', text: 'Saved.', lang: 'en' } }), /data-say/);
});

test('captions show the reply in its language with English under it, escaped', () => {
  const html = voiceView({ reply: { status: 'error', text: EVIL, en: 'Sorry, say again?', lang: 'ta' }, heard: EVIL });
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /<p class="voice-sub">Sorry, say again\?<\/p>/);
});
