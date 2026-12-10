import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createDictationWatcher } from '../public/js/dictation.js';

class FakeInput extends EventTarget { constructor() { super(); this.value = ''; } }
const key = (input, k = 'a', keyCode = 229) => {
  const e = new Event('keydown', { cancelable: true });
  e.key = k; e.keyCode = keyCode;
  input.dispatchEvent(e);
  return e;
};
const type = (input, value) => { input.value = value; input.dispatchEvent(new Event('input')); };

function setup(opts = {}) {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 0 });
  const input = new FakeInput();
  const calls = [];
  const w = createDictationWatcher({ input, onSubmit: (text, source) => calls.push({ text, source }), ...opts });
  return { input, calls, w };
}

test('dictated text in bursts submits once with the final value', (t) => {
  t.after(() => mock.timers.reset());
  const { input, calls } = setup();
  type(input, 'Lakshmi');
  mock.timers.tick(300);
  type(input, 'Lakshmi akka two kilo rice');
  mock.timers.tick(699);
  assert.equal(calls.length, 0, 'waits for 700 ms of quiet after the last burst');
  mock.timers.tick(1);
  assert.deepEqual(calls, [{ text: 'Lakshmi akka two kilo rice', source: 'wispr' }]);
  assert.equal(input.value, '');
  mock.timers.tick(5000);
  assert.equal(calls.length, 1);
});

test('typed text does not auto-submit; Enter submits it as typed', (t) => {
  t.after(() => mock.timers.reset());
  const { input, calls } = setup();
  key(input, 'Unidentified', 229);
  mock.timers.tick(10);
  type(input, 'Ravi 500');
  mock.timers.tick(2000);
  assert.equal(calls.length, 0);
  const e = key(input, 'Enter', 13);
  assert.equal(e.defaultPrevented, true);
  assert.deepEqual(calls, [{ text: 'Ravi 500', source: 'typed' }]);
  assert.equal(input.value, '');
});

test('dictation while the mic reply window is open still submits', (t) => {
  t.after(() => mock.timers.reset());
  const { input, calls } = setup();
  type(input, 'sari');
  mock.timers.tick(700);
  assert.deepEqual(calls, [{ text: 'sari', source: 'wispr' }]);
});

test('typing right after a dictation cancels the auto-submit; Enter keeps source wispr', (t) => {
  t.after(() => mock.timers.reset());
  const { input, calls } = setup();
  type(input, 'Lakshmi akka rice');
  mock.timers.tick(300);
  key(input);
  type(input, 'Lakshmi akka rice 2');
  mock.timers.tick(2000);
  assert.equal(calls.length, 0);
  key(input, 'Enter', 13);
  assert.deepEqual(calls, [{ text: 'Lakshmi akka rice 2', source: 'wispr' }]);
});

test('poll mode detects a value change that fired no events', (t) => {
  t.after(() => mock.timers.reset());
  const { input, calls } = setup({ pollMs: 250 });
  input.value = 'Ravi 500 kuduthaan'; // set by the dictation app with no input event
  mock.timers.tick(250);
  mock.timers.tick(700);
  assert.deepEqual(calls, [{ text: 'Ravi 500 kuduthaan', source: 'wispr' }]);
  assert.equal(input.value, '');
  mock.timers.tick(2000);
  assert.equal(calls.length, 1, 'clearing the box is not a new dictation');
});

test('poll mode ignores typed changes', (t) => {
  t.after(() => mock.timers.reset());
  const { input, calls } = setup({ pollMs: 250 });
  key(input);
  input.value = 'R'; // keyboard that fires keydown but the poll sees the value first
  mock.timers.tick(250);
  mock.timers.tick(2000);
  assert.equal(calls.length, 0);
});

test('whitespace-only dictation is not submitted; dispose stops everything', (t) => {
  t.after(() => mock.timers.reset());
  const { input, calls, w } = setup({ pollMs: 250 });
  type(input, '   ');
  mock.timers.tick(700);
  assert.equal(calls.length, 0);
  w.dispose();
  type(input, 'Lakshmi');
  mock.timers.tick(2000);
  assert.equal(calls.length, 0);
});

test('submit() sends the current text (Go button)', (t) => {
  t.after(() => mock.timers.reset());
  const { input, calls, w } = setup();
  key(input);
  type(input, 'Selvam two kilo atta');
  w.submit();
  assert.deepEqual(calls, [{ text: 'Selvam two kilo atta', source: 'typed' }]);
  w.submit();
  assert.equal(calls.length, 1, 'empty box submits nothing');
});

test('keyboard composition (suggestion taps) counts as typing, not dictation', (t) => {
  t.after(() => mock.timers.reset());
  const { input, calls } = setup();
  mock.timers.tick(1000);
  input.dispatchEvent(new Event('compositionend'));
  type(input, 'Lakshmi ');
  const e = new Event('input'); e.isComposing = true;
  input.value = 'Lakshmi akka'; input.dispatchEvent(e);
  mock.timers.tick(2000);
  assert.equal(calls.length, 0);
});

test('text in the box survives a screen re-render: dictation still auto-submits once, as wispr', (t) => {
  t.after(() => mock.timers.reset());
  const { input, calls, w } = setup();
  type(input, 'Ravi 500 kuduthaan'); // dictated while the previous command was still "Thinking…"
  mock.timers.tick(300);
  const snap = w.snapshot();
  w.dispose();
  const fresh = new FakeInput(); // renderHome() replaced the box
  createDictationWatcher({ input: fresh, onSubmit: (text, source) => calls.push({ text, source }), resume: snap });
  assert.equal(fresh.value, 'Ravi 500 kuduthaan');
  mock.timers.tick(700);
  assert.deepEqual(calls, [{ text: 'Ravi 500 kuduthaan', source: 'wispr' }]);
  assert.equal(fresh.value, '');
});

test('typed text survives a re-render and still waits for Enter', (t) => {
  t.after(() => mock.timers.reset());
  const { input, calls, w } = setup();
  key(input); type(input, 'Ravi 5');
  const snap = w.snapshot();
  w.dispose();
  const fresh = new FakeInput();
  createDictationWatcher({ input: fresh, onSubmit: (text, source) => calls.push({ text, source }), resume: snap, pollMs: 250 });
  assert.equal(fresh.value, 'Ravi 5');
  mock.timers.tick(5000);
  assert.equal(calls.length, 0, 'the restored value is not mistaken for dictation');
  key(fresh, 'Enter', 13);
  assert.deepEqual(calls, [{ text: 'Ravi 5', source: 'typed' }]);
});

test('text the app puts in the box (a customer chip) is not dictation; dictation after it submits the whole line', (t) => {
  t.after(() => mock.timers.reset());
  const { input, calls, w } = setup({ pollMs: 250 });
  w.setText('Lakshmi akka ');
  assert.equal(input.value, 'Lakshmi akka ');
  mock.timers.tick(3000);
  assert.equal(calls.length, 0, 'the poller does not mistake the chip text for dictation');
  assert.deepEqual(w.snapshot(), { value: 'Lakshmi akka ', dictated: false, pending: false });
  input.value = 'Lakshmi akka two kilo rice'; // Wispr Flow appends without events
  mock.timers.tick(250);
  mock.timers.tick(700);
  assert.deepEqual(calls, [{ text: 'Lakshmi akka two kilo rice', source: 'wispr' }]);
});

test('setText cancels a pending auto-submit and typed text after it still waits for Enter', (t) => {
  t.after(() => mock.timers.reset());
  const { input, calls, w } = setup({ pollMs: 250 });
  type(input, 'Ravi');
  w.setText('Selvi akka ');
  mock.timers.tick(2000);
  assert.equal(calls.length, 0);
  key(input, 'Unidentified', 229);
  mock.timers.tick(10);
  type(input, 'Selvi akka 200');
  mock.timers.tick(2000);
  assert.equal(calls.length, 0);
  key(input, 'Enter', 13);
  assert.deepEqual(calls, [{ text: 'Selvi akka 200', source: 'typed' }]);
});
