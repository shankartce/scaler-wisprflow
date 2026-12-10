import test from 'node:test';
import assert from 'node:assert/strict';
import { createInstall, isStandalone } from '../public/js/install.js';

/** A fake window: an EventTarget with the navigator and matchMedia bits createInstall reads. */
function fakeWin({ ua = 'Mozilla/5.0 (Linux; Android 13) Chrome/120', standalone = false, iosStandalone = false } = {}) {
  const win = new EventTarget();
  Object.assign(win, {
    navigator: { userAgent: ua, platform: 'Linux armv8l', maxTouchPoints: 5, standalone: iosStandalone },
    matchMedia: (q) => ({ matches: standalone && q === '(display-mode: standalone)' }),
  });
  return /** @type {any} */ (win);
}
/** A beforeinstallprompt event whose prompt() the test can answer. */
function promptEvent(outcome) {
  const e = new Event('beforeinstallprompt', { cancelable: true });
  let shown = 0;
  Object.assign(e, { prompt: () => { shown++; }, userChoice: Promise.resolve({ outcome }), shown: () => shown });
  return /** @type {any} */ (e);
}
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile Safari/604.1';

test('install: unsupported until Chrome offers the prompt, then prompt', () => {
  const win = fakeWin();
  const inst = createInstall({ win });
  assert.equal(inst.state(), 'unsupported');
  const changes = [];
  inst.onChange((s) => changes.push(s));
  const e = promptEvent('accepted');
  win.dispatchEvent(e);
  assert.equal(e.defaultPrevented, true, 'the mini-infobar is held back for our own button');
  assert.equal(inst.state(), 'prompt');
  assert.deepEqual(changes, ['prompt']);
});

test('install: prompt() shows Chrome\'s dialog once and reports the choice', async () => {
  for (const outcome of ['accepted', 'dismissed']) {
    const win = fakeWin();
    const inst = createInstall({ win });
    const e = promptEvent(outcome);
    win.dispatchEvent(e);
    assert.equal(await inst.prompt(), outcome);
    assert.equal(e.shown(), 1);
    assert.equal(inst.state(), 'unsupported', 'a used prompt cannot be shown again');
    assert.equal(await inst.prompt(), null);
  }
});

test('install: appinstalled and standalone both mean installed', () => {
  const win = fakeWin();
  const inst = createInstall({ win });
  win.dispatchEvent(promptEvent('accepted'));
  win.dispatchEvent(new Event('appinstalled'));
  assert.equal(inst.state(), 'installed');
  assert.equal(createInstall({ win: fakeWin({ standalone: true }) }).state(), 'installed');
  assert.equal(createInstall({ win: fakeWin({ ua: IPHONE, iosStandalone: true }) }).state(), 'installed');
});

test('install: an iPhone gets the Add to Home Screen instructions', () => {
  assert.equal(createInstall({ win: fakeWin({ ua: IPHONE }) }).state(), 'ios');
  assert.equal(isStandalone(fakeWin()), false);
  assert.equal(isStandalone(fakeWin({ standalone: true })), true);
});
