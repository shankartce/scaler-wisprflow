import test from 'node:test';
import assert from 'node:assert/strict';
import { isEcho, dropEcho, acceptBargeIn } from '../public/js/app/barge-in.js';
import { seedData } from '../public/js/data.js';
import { voiceStats } from '../public/js/metrics.js';

const state = seedData();
const EN = 'Lakshmi akka, 2 kilo Ponni rice, 147 rupees. Correct?';
const TA = 'லக்ஷ்மி அக்கா, 2 கிலோ Ponni rice, 147 ₹. சரியா?';
const HI = 'Fatima didi, 2 kilo Ponni rice, 120 ₹. ठीक है?';

test('isEcho: words that all come from the read-back are Munshi hearing itself', () => {
  assert.equal(isEcho('correct', EN), true);
  assert.equal(isEcho('Ponni rice 147 rupees correct', EN), true);
  assert.equal(isEcho('சரியா', TA), true);
  assert.equal(isEcho('ठीक है', HI), true);
  assert.equal(isEcho('sari', EN), false);
  assert.equal(isEcho('சரி', TA), false, 'the owner\'s "sari" is not the read-back\'s "sariya"');
  assert.equal(isEcho('haan', HI), false);
  assert.equal(isEcho('', EN), false);
});

test('dropEcho strips the read-back tail heard before the owner\'s answer', () => {
  assert.equal(dropEcho('correct sari', EN), 'sari');
  assert.equal(dropEcho('rupees correct no', EN), 'no');
  assert.equal(dropEcho('correct', EN), '');
  assert.equal(dropEcho('sari', EN), 'sari');
  assert.equal(dropEcho('சரியா சரி', TA), 'சரி');
});

test('acceptBargeIn takes only a clear yes, no or cancel that is not an echo', () => {
  assert.equal(acceptBargeIn('sari', { spoken: EN, state }), 'sari');
  assert.equal(acceptBargeIn('correct sari', { spoken: EN, state }), 'sari');
  assert.equal(acceptBargeIn('haan', { spoken: HI, state }), 'haan');
  assert.equal(acceptBargeIn('சரி', { spoken: TA, state }), 'சரி');
  assert.equal(acceptBargeIn('illa', { spoken: TA, state }), 'illa');
  assert.equal(acceptBargeIn('cancel', { spoken: EN, state }), 'cancel');
  assert.equal(acceptBargeIn('correct', { spoken: EN, state }), null, 'its own "Correct?" never saves');
  assert.equal(acceptBargeIn('ठीक है', { spoken: HI, state }), null);
  assert.equal(acceptBargeIn('milk two', { spoken: EN, state }), null, 'a correction waits for the read-back to end');
  assert.equal(acceptBargeIn('Lakshmi akka', { spoken: EN, state }), null);
  assert.equal(acceptBargeIn('', { spoken: EN, state }), null);
});

test('voiceStats counts answers given while Munshi was speaking', () => {
  const s = voiceStats([{ type: 'barge_in' }, { type: 'barge_in' }, { type: 'command', engine: 'chrome' }]);
  assert.equal(s.bargeIns, 2);
});
