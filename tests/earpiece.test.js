import test from 'node:test';
import assert from 'node:assert/strict';
import { createEarpieceTrigger, silentWav } from '../public/js/earpiece.js';

function fakes() {
  const handlers = {};
  const mediaSession = {
    playbackState: 'none',
    metadata: null,
    setActionHandler(a, fn) { handlers[a] = fn; },
  };
  const audio = { plays: 0, paused: true, loop: false, play() { this.plays++; this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; } };
  let t = 0;
  const presses = [];
  const trig = createEarpieceTrigger({ mediaSession, makeAudio: () => audio, onPress: (a) => presses.push(a), now: () => t });
  return { handlers, mediaSession, audio, trig, presses, at: (ms) => { t = ms; } };
}

test('arm plays the looping silent audio and registers 4 handlers', async () => {
  const f = fakes();
  await f.trig.arm();
  assert.equal(f.audio.plays, 1);
  assert.equal(f.audio.loop, true);
  assert.deepEqual(Object.keys(f.handlers).filter((k) => f.handlers[k]).sort(), ['nexttrack', 'pause', 'play', 'previoustrack']);
  assert.equal(f.mediaSession.playbackState, 'playing');
  assert.equal(f.trig.armed, true);
});

test('two presses 100 ms apart call onPress once', async () => {
  const f = fakes();
  await f.trig.arm();
  f.at(1000); f.handlers.pause();
  f.at(1100); f.handlers.play();
  assert.equal(f.presses.length, 1);
});

test('presses 700 ms apart call it twice, and the audio keeps playing', async () => {
  const f = fakes();
  await f.trig.arm();
  f.at(1000); f.audio.paused = true; f.handlers.pause();
  f.at(1700); f.handlers.nexttrack();
  assert.equal(f.presses.length, 2);
  assert.equal(f.audio.paused, false, 'a pause press restarts the silent loop so the next press still arrives');
  assert.equal(f.mediaSession.playbackState, 'playing');
});

test('disarm sets the handlers to null and stops the audio', async () => {
  const f = fakes();
  await f.trig.arm();
  f.trig.disarm();
  for (const a of ['play', 'pause', 'nexttrack', 'previoustrack']) assert.equal(f.handlers[a], null);
  assert.equal(f.audio.paused, true);
  assert.equal(f.trig.armed, false);
});

test('arm rejects when audio cannot play (no user gesture) and stays disarmed', async () => {
  const handlers = {};
  const trig = createEarpieceTrigger({
    mediaSession: { setActionHandler: (a, fn) => { handlers[a] = fn; } },
    makeAudio: () => ({ play: () => Promise.reject(new Error('NotAllowedError')), pause() {} }),
    onPress: () => {},
  });
  await assert.rejects(trig.arm(), /NotAllowed/);
  assert.equal(trig.armed, false);
});

test('silentWav is a valid 1 s mono 16-bit WAV', async () => {
  const buf = new Uint8Array(await silentWav().arrayBuffer());
  const txt = (o) => String.fromCharCode(...buf.slice(o, o + 4));
  assert.equal(txt(0), 'RIFF');
  assert.equal(txt(8), 'WAVE');
  assert.equal(buf.length, 44 + 8000 * 2);
});
