import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../public/js/data.js';
import { createEngine } from '../public/js/engine.js';
import { parseRules } from '../public/js/parser.js';
import { MIN_CONFIDENCE } from '../public/js/core/policy.js';
import { chooseInput, isLowConfidence, createCommandRunner } from '../public/js/app/record-command.js';

const mem = () => ({ load: () => null, save: () => {} });

function setup(store = createStore({ backend: mem() }), parse = (t) => parseRules(t, store.state)) {
  const engine = createEngine({ store, parse });
  const replies = [];
  const before = [];
  const runner = createCommandRunner({ engine, store, before: (x) => before.push(x), onReply: (r) => replies.push(r) });
  return { store, engine, runner, replies, before };
}

test('a confident alternative replaces a misheard top guess', () => {
  const { store } = setup();
  assert.ok(parseRules('hmm', store.state).confidence < MIN_CONFIDENCE);
  assert.equal(chooseInput('hmm', ['what', 'Lakshmi akka two kilo rice'], store.state, 'idle'),
    'Lakshmi akka two kilo rice');
  assert.equal(chooseInput('hmm', [], store.state, 'idle'), 'hmm');
});

test('alternatives are ignored mid-dialogue', () => {
  const { store } = setup();
  assert.equal(chooseInput('hmm', ['Lakshmi akka two kilo rice'], store.state, 'confirm'), 'hmm');
});

test('while a yes/no question is open, a yes or no among the alternatives replaces an unreadable top guess', () => {
  const { store } = setup();
  assert.equal(chooseInput('es pa', ['yes', 'Lakshmi akka two kilo rice'], store.state, 'confirm'), 'es pa');
  assert.equal(chooseInput('Selvaraj', ['ok', 'Selva'], store.state, 'undo'), 'ok');
  assert.equal(chooseInput('hmm', ['no'], store.state, 'large'), 'no');
  assert.equal(chooseInput('no, milk two', ['yes'], store.state, 'confirm'), 'no, milk two', 'a correction is kept');
  assert.equal(chooseInput('hmm', ['yes'], store.state, 'askPhone'), 'hmm', 'not while asking for a number');
});

test('isLowConfidence is true only when no text parses confidently', () => {
  const { store } = setup();
  assert.equal(isLowConfidence(['', 'hmm'], store.state), true);
  assert.equal(isLowConfidence(['hmm', 'Lakshmi akka two kilo rice'], store.state), false);
});

test('the README credit then sari saves with the same replies and balance', async () => {
  const { store, runner, replies, before } = setup();
  const r = await runner.run('Lakshmi akka, two kilo ponni rice, one Aavin milk, udhaar');
  assert.equal(r.status, 'pending');
  assert.match(r.en, /₹147\. Total due ₹1,865\. Correct\?/);
  assert.equal(r.heard, 'Lakshmi akka, two kilo ponni rice, one Aavin milk, udhaar');
  const s = await runner.run('sari', { fromMic: true });
  assert.equal(s.status, 'saved');
  assert.equal(store.balance('c1'), 1865);
  assert.deepEqual(replies, [r, s]);
  assert.deepEqual(before.map((b) => [b.fromMic, b.source]), [[false, 'typed'], [true, 'earpiece']]);
});

test('pilot mode records one command event per new command with its source', async () => {
  const store = createStore({ backend: mem(), mode: 'pilot', shopId: 'S1', deviceId: 'D1' });
  store.addCustomer({ name: 'Ravi', honorific: 'anna' });
  store.addItem({ name: 'Ponni rice', aliases: ['rice'], unit: 'kg', price: 60 });
  const { runner } = setup(store);
  const r = await runner.run('Ravi anna two kilo rice udhaar', { source: 'wispr' });
  assert.equal(r.status, 'pending');
  await runner.run('sari', { source: 'wispr' });
  const commands = store.state.events.filter((e) => e.type === 'command');
  assert.equal(commands.length, 1, 'the follow-up "sari" is part of the same command');
  assert.equal(commands[0].source, 'wispr');
});

test('demo mode records no command events', async () => {
  const { store, runner } = setup();
  await runner.run('Ravi 500 kuduthaan');
  assert.equal(store.state.events.length, 0);
});

test('two commands sent together run one after the other', async () => {
  const store = createStore({ backend: mem() });
  const parse = (t) => new Promise((r) => setTimeout(() => r(parseRules(t, store.state)), 10));
  const { runner, replies } = setup(store, parse);
  const a = runner.run('Lakshmi akka evvalavu baaki?');
  const b = runner.run('Ravi anna evvalavu baaki?');
  await Promise.all([a, b]);
  assert.deepEqual(replies.map((r) => r.heard), ['Lakshmi akka evvalavu baaki?', 'Ravi anna evvalavu baaki?']);
});

test('Undo runs the existing undo dialogue and restores the balance', async () => {
  const { store, runner } = setup();
  await runner.run('Lakshmi akka, two kilo ponni rice, one Aavin milk, udhaar');
  const saved = await runner.run('sari');
  assert.equal(store.balance('c1'), 1865);
  assert.ok(saved.entry, 'the saved reply carries the entry, which is what shows the Undo button');
  const ask = await runner.run('Cancel last entry', { source: 'chip' });
  assert.equal(ask.status, 'pending');
  assert.match(ask.text, /Lakshmi akka/);
  const done = await runner.run('sari', { source: 'chip' });
  assert.equal(done.status, 'saved');
  assert.equal(done.entry, undefined, 'no Undo button after an undo');
  assert.equal(store.balance('c1'), 1718);
  const voided = store.state.entries.find((e) => e.id === saved.entry.id);
  assert.ok(voided.voidedAt);
  assert.equal(voided.outcome, 'undone');
});

test('a spoken command keeps which ear heard it on the phone-only command event (never synced)', async () => {
  const { toRow } = await import('../public/js/sync.js');
  const store = createStore({ backend: mem(), mode: 'pilot', shopId: 'S1', deviceId: 'D1' });
  store.addCustomer({ name: 'Ravi', honorific: 'anna' });
  const missed = [];
  const engine = createEngine({ store, parse: (t) => parseRules(t, store.state) });
  const runner = createCommandRunner({ engine, store, onMissed: (m) => missed.push(m) });
  await runner.run('Ravi anna 500 kuduthaan', { fromMic: true, voice: { engine: 'gemini-audio', latencyMs: 1800, fellBack: false } });
  const ev = store.state.events.find((e) => e.type === 'command');
  assert.deepEqual([ev.engine, ev.latencyMs, ev.fellBack], ['gemini-audio', 1800, false]);
  const row = toRow('events', ev);
  assert.equal('engine' in row || 'latency_ms' in row, false, 'the events table has no such columns');
  await runner.run('cancel');
  await runner.run('hmm mm', { fromMic: true, voice: { engine: 'chrome', latencyMs: 3000, fellBack: true } });
  assert.equal(missed.at(-1).engine, 'chrome');
});
