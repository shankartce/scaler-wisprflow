// Zero-dependency browser smoke for Munshi (dev only, not run in CI: it needs a local Chrome).
// Starts `node server.js` from a checkout with no env (demo mode), drives headless Chrome over the DevTools
// protocol through the README demo script and every screen, and writes what the owner would see as JSON.
// Run it on two checkouts and diff the JSON to prove a UI change kept every reply and balance.
//
// Usage: node scripts/smoke-browser.mjs [checkoutDir=.] [port=3210] [out.json=smoke.json] [shot.png]
//          [--width 412 --height 915]   (phone-sized viewport for the screenshot)
//          [--full]                     (screenshot the whole page, not just the viewport)
//          [--large]                    (turn on Settings → Large text before the screenshot)
//          [--screen customers]         (the tab to screenshot; default home)
//          [--manifest-shots public/screenshots]  (save the manifest's Home and Customers screenshots)
// Env:   CHROME_PATH (see scripts/lib/chrome.mjs)
// Exit:  1 when the page logged an error or a step threw.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { launchChrome, sleep } from './lib/chrome.mjs';

const argv = process.argv.slice(2);
const flag = (name) => { const i = argv.indexOf(name); if (i < 0) return null; const v = argv[i + 1]; argv.splice(i, 2); return Number(v); };
const width = flag('--width');
const height = flag('--height');
const bool = (name) => { const i = argv.indexOf(name); if (i < 0) return false; argv.splice(i, 1); return true; };
const full = bool('--full');
const large = bool('--large');
const screenAt = (() => { const i = argv.indexOf('--screen'); if (i < 0) return 'home'; const v = argv[i + 1]; argv.splice(i, 2); return v; })();
const manifestShots = (() => { const i = argv.indexOf('--manifest-shots'); if (i < 0) return null; const v = argv[i + 1]; argv.splice(i, 2); return v; })();
const [dir = '.', port = '3210', outFile = 'smoke.json', shot] = argv;
const dbgPort = Number(port) + 1000;

const server = spawn(process.execPath, ['server.js'], { cwd: resolve(dir), env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, PORT: port }, stdio: ['ignore', 'pipe', 'pipe'] });
await new Promise((r) => server.stdout.once('data', r));
const out = { steps: [], errors: [] };
/** @type {any} */
let browser = null;
let netBytes = 0; // bytes over the wire since the last reset (landing budget)
try {
  browser = await launchChrome({ port: dbgPort, onEvent: (msg) => {
    if (msg.method === 'Network.loadingFinished') netBytes += msg.params.encodedDataLength;
    if (msg.method === 'Runtime.exceptionThrown') out.errors.push('exception: ' + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') out.errors.push('console.error: ' + msg.params.args.map((a) => a.value ?? a.description).join(' '));
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') out.errors.push('log: ' + msg.params.entry.text + ' ' + (msg.params.entry.url || ''));
    if (msg.method === 'Page.javascriptDialogOpening') browser.send('Page.handleJavaScriptDialog', { accept: true });
  } });
  const { send, evaluate } = browser;
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
  if (width && height) await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: `http://localhost:${port}/app` });
  await sleep(1500);

  // Helpers inside the page.
  await evaluate(`
    window.__q = (s) => document.querySelector(s);
    window.__wait = async (fn, ms = 4000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 30)); } return null; };
    window.__tab = async (name) => { document.querySelector('.tabs button[data-tab="' + name + '"]').click(); await new Promise((r) => setTimeout(r, 50)); };
    window.__say = async (text) => {
      const before = document.querySelector('#reply')?.outerHTML;
      const input = document.querySelector('#typein');
      input.value = text;
      document.querySelector('#typeform').requestSubmit();
      await window.__wait(() => document.querySelector('#reply')?.outerHTML !== before && document.querySelector('#mic-label')?.textContent === 'Tap to speak');
      await new Promise((r) => setTimeout(r, 50));
      const r = document.querySelector('#reply');
      return { status: r.dataset.status, text: document.querySelector('#reply-text')?.textContent, rows: [...r.querySelectorAll('table.lines tr')].map((tr) => tr.textContent.replace(/\\s+/g, ' ').trim()), links: [...r.querySelectorAll('a.btn.wa')].map((a) => a.textContent.trim() + ' ' + a.getAttribute('href').slice(0, 40)) };
    };
    return true;`);
  const step = (name, value) => { out.steps.push({ name, value }); };
  // Reset the demo data, quietly: no speech and no reply window in headless Chrome.
  const resetDemo = () => evaluate(`await __tab('settings'); __q('#s-reset').click(); await new Promise((r) => setTimeout(r, 50));
    if (__q('#s-speak').checked) __q('#s-speak').click(); if (__q('#s-auto').checked) __q('#s-auto').click();
    await __tab('home'); return true;`);
  const chase = () => evaluate(`return [...document.querySelectorAll('.chase [data-open]')].map((r) => r.dataset.open);`);
  await evaluate(`window.confirm = () => true;
    // Tap something that answers in the reply card (Undo, Yes) and wait for the new reply.
    window.__tap = async (sel) => {
      const before = __q('#reply').outerHTML;
      __q(sel).click();
      await __wait(() => __q('#reply').outerHTML !== before && __q('#mic-label')?.textContent === 'Tap to speak');
      await new Promise((r) => setTimeout(r, 50));
      return { status: __q('#reply').dataset.status, text: __q('#reply-text')?.textContent };
    };
    return true;`);

  // ---- Counter flow (its own run on fresh demo data, so the README script below starts clean).
  await resetDemo();
  step('counter: chase before any payment', await chase());
  await evaluate(`return await __say('Lakshmi akka, two kilo ponni rice, one Aavin milk, udhaar');`);
  step('counter: saved card has Undo', await evaluate(`await __say('sari'); return Boolean(__q('#reply .undo'));`));
  // A 412 × 915 phone: at the top of the day's chat, Munshi's brief title and its first row show above the composer.
  await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 1, mobile: true });
  step('counter: brief first row above the fold at 412×915', await evaluate(`
    window.scrollTo(0, 0); await new Promise((r) => setTimeout(r, 300));
    const row = __q('.chase .row'); const composer = __q('#composer');
    return Boolean(row && composer) && row.getBoundingClientRect().bottom <= composer.getBoundingClientRect().top;`));
  if (width && height) await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
  else await send('Emulation.clearDeviceMetricsOverride');
  step('counter: Undo asks first', await evaluate(`return await __tap('#reply .undo');`));
  step('counter: Yes undoes it', await evaluate(`const r = await __tap('#reply [data-say="yes"]'); return [r.status, r.text, window.bolkhata.store.balance('c1'), Boolean(__q('#reply .undo'))];`));
  step('counter: no customer chips once the only entry is undone', await evaluate(`return document.querySelectorAll('[data-prefill]').length;`));
  await evaluate(`await __say('Lakshmi akka, two kilo ponni rice, one Aavin milk, udhaar'); return await __say('sari');`);
  step('counter: customer chip fills the box and waits', await evaluate(`
    __q('[data-prefill]').click();
    await new Promise((r) => setTimeout(r, 1500)); // longer than the 700 ms Wispr auto-submit
    return [__q('#typein').value, document.activeElement.id, __q('#reply-text').textContent];`));
  await evaluate(`__q('#typein').value = ''; return true;`);
  await evaluate(`return await __say('Ravi 500 kuduthaan');`);
  await evaluate(`return await __say('sari');`);
  step('counter: Ravi leaves the chase list after paying', await chase());
  step('counter: only the name heard -> a question with Cancel only', await evaluate(`
    const r = await __say('Lakshmi akka blorp zzz');
    const out = [r.status, r.text, __q('#reply .state').textContent, Boolean(__q('#reply [data-say="yes"]')), Boolean(__q('#reply [data-say="cancel"]'))];
    await __say('cancel'); return out;`));
  step('counter: today numbers', await evaluate(`return ['#today-credit', '#today-collected', '#total-due'].map((s) => __q(s).textContent);`));

  // ---- The README script on fresh demo data (identical to the run before the counter UX work).
  await resetDemo();
  step('settings speak/auto off', await evaluate(`const s = window.bolkhata.store.state.settings; return [s.speak, s.autoListen];`));
  step('persist banner hidden', await evaluate(`return __q('#persist-banner') ? __q('#persist-banner').hidden : 'no banner element';`));
  for (const text of ['Lakshmi akka, two kilo ponni rice, one Aavin milk, udhaar', 'sari', 'Ravi 500 kuduthaan', 'sari',
    'Who owes more than two thousand?', 'Cancel last entry', 'sari', 'Lechumi akka half kilo kadalai paruppu', '120', 'sari',
    'Send reminder to Lakshmi akka']) {
    step('say: ' + text, await evaluate(`return await __say(${JSON.stringify(text)});`));
  }
  step('balances', await evaluate(`const s = window.bolkhata.store; return Object.fromEntries(s.state.customers.map((c) => [c.id, s.balance(c.id)]));`));
  step('home stats', await evaluate(`const t = [__q('#today-credit').textContent, __q('#total-due').textContent];
    await __tab('customers'); const n = __q('#recent').children.length; await __tab('home'); return [...t, n];`));

  // ---- The chat: every command and reply of the script is a bubble, only the newest reply can be answered, and
  // the thread is kept on this phone.
  step('chat: owner and Munshi bubbles, one live reply', await evaluate(`return [
    document.querySelectorAll('#thread .msg.owner:not(.heard)').length,
    document.querySelectorAll('#thread .msg.munshi:not(.day):not(.typing)').length,
    document.querySelectorAll('#reply').length, document.querySelectorAll('#thread .reply.old').length];`));
  step('chat: today\'s thread is saved on this phone', await evaluate(`
    const saved = JSON.parse(localStorage.getItem('bolkhata.chat'));
    return [saved.messages.length, saved.messages[0].role, saved.messages[0].text, saved.messages.at(-1).reply.status];`));

  // Chip.
  step('chip', await evaluate(`
    const before = __q('#reply').outerHTML;
    [...document.querySelectorAll('#chiprow .chip')].find((b) => b.dataset.say === 'Lakshmi akka evvalavu baaki?').click();
    await __wait(() => __q('#reply').outerHTML !== before);
    return __q('#reply-text').textContent;`));

  // Customers, detail, reminders.
  step('customers', await evaluate(`await __tab('customers'); return [...document.querySelectorAll('#cust-list .row .t')].map((x) => x.textContent + ' ' + x.closest('.row').querySelector('.amt').textContent);`));
  step('detail', await evaluate(`document.querySelector('#view .row.click').click(); await new Promise((r) => setTimeout(r, 50)); return [__q('.detail-head .t').textContent, __q('.detail-head .big').textContent, document.querySelectorAll('#view .list .row').length, Boolean(__q('a.btn.wa'))];`));
  step('detail edit phone', await evaluate(`__q('#ec-phone').value = '98765 00999'; __q('#editcust').requestSubmit(); await new Promise((r) => setTimeout(r, 50)); return __q('.detail-head .s').textContent;`));
  step('back', await evaluate(`__q('#back').click(); await new Promise((r) => setTimeout(r, 50)); return Boolean(__q('#addcust'));`));
  step('add customer', await evaluate(`__q('#nc-name').value = 'Selvam'; __q('#nc-phone').value = '98765-01009'; __q('#addcust').requestSubmit(); await new Promise((r) => setTimeout(r, 50)); return [...document.querySelectorAll('#view .row .t')].some((x) => x.textContent === 'Selvam');`));
  step('reminders', await evaluate(`
    __q('#send-reminders').click(); await new Promise((r) => setTimeout(r, 50));
    const first = __q('.detail-head .s').textContent + ' | ' + __q('.detail-head .t').textContent;
    __q('#rq-next').click(); await new Promise((r) => setTimeout(r, 50));
    const second = __q('.detail-head .s').textContent + ' | ' + __q('.detail-head .t').textContent;
    __q('#back').click(); await new Promise((r) => setTimeout(r, 50));
    return [first, second, Boolean(__q('#addcust'))];`));

  // Prices.
  step('prices', await evaluate(`
    await __tab('prices');
    const n = document.querySelectorAll('.price-row').length;
    const al = document.querySelector('.price-row [data-f="aliases"]');
    al.value = 'rice, arisi, chawal, test alias'; al.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 50));
    const pr = document.querySelector('.price-row [data-f="price"]');
    pr.value = '62'; pr.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 50));
    __q('#ni-name').value = 'Rava'; __q('#ni-price').value = '48'; __q('#additem').requestSubmit();
    await new Promise((r) => setTimeout(r, 50));
    const item = window.bolkhata.store.state.items[0];
    return [n, document.querySelectorAll('.price-row').length, item.aliases.join('|'), item.price, document.querySelector('.price-row .meta .note').textContent];`));

  // Settings.
  step('settings', await evaluate(`
    await __tab('settings');
    __q('#s-lang').value = 'ta-IN'; __q('#s-lang').dispatchEvent(new Event('change', { bubbles: true }));
    __q('#s-shop').value = 'Test Stores'; __q('#s-shop').dispatchEvent(new Event('change', { bubbles: true }));
    const st = window.bolkhata.store.state.settings;
    return [st.recogLang, st.shopName, Boolean(__q('#s-login')), Boolean(__q('#s-reset')), __q('#llm-status').textContent.slice(0, 30)];`));
  step('no engine badge', await evaluate(`return __q('#engine-badge') === null;`));
  await evaluate(`await __tab('home'); return true;`);
  step('home after tabs', await evaluate(`return [Boolean(__q('#mic')), Boolean(__q('#typein')), __q('#typein').type, __q('.mic-hint').textContent];`));

  // ---- Find a customer: the search filters in place and keeps the box focused.
  const search = (q) => evaluate(`
    const box = __q('#cust-search'); box.focus(); box.value = ${JSON.stringify(q)};
    box.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 50));
    return [[...document.querySelectorAll('#cust-list .row')].filter((r) => !r.hidden).map((r) => r.dataset.id),
      document.activeElement.id, !__q('#no-match').hidden];`);
  await evaluate(`await __tab('customers'); return true;`);
  step('search: laksh', await search('laksh'));
  step('search: lechumi', await search('lechumi'));
  step('search: zzz', await search('zzz'));
  step('search: cleared', await search(''));
  // Keyboard: a customer row takes focus, and a real Enter key press opens it.
  const focused = await evaluate(`const row = __q('#cust-list .row[data-id="c4"]'); row.focus(); return document.activeElement.dataset.id || null;`);
  for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) });
  step('keyboard: Enter on a focused row opens it', [focused, await evaluate(`await new Promise((r) => setTimeout(r, 100));
    const name = __q('.detail-head .t')?.textContent || null; __q('#back')?.click(); await new Promise((r) => setTimeout(r, 50)); return name;`)]);
  step('detail: running balance', await evaluate(`
    document.querySelector('#cust-list .row[data-id="c1"]').click(); await new Promise((r) => setTimeout(r, 50));
    return [...document.querySelectorAll('.row .s.bal')].map((x) => x.textContent);`));

  // ---- Large text on and off again (so a --large screenshot below starts from off).
  step('large text', await evaluate(`
    await __tab('settings'); __q('#s-large').click(); const on = document.documentElement.classList.contains('large-text');
    __q('#s-large').click(); const off = document.documentElement.classList.contains('large-text');
    await __tab('home'); return [on, off];`));
  step('large text: reset demo turns it off', await evaluate(`
    await __tab('settings'); __q('#s-large').click(); const on = document.documentElement.classList.contains('large-text');
    __q('#s-reset').click(); await new Promise((r) => setTimeout(r, 50));
    const after = [document.documentElement.classList.contains('large-text'), __q('#s-large').checked];
    if (__q('#s-speak').checked) __q('#s-speak').click(); if (__q('#s-auto').checked) __q('#s-auto').click();
    await __tab('home'); return [on, ...after];`));

  // ---- Voice mode (opened without the mic: headless Chrome has none): a read-back shows big Yes / No, a tap on Yes
  // saves, and Escape closes it with the mic off.
  step('voice mode: read-back, Yes saves, Escape closes', await evaluate(`
    const button = Boolean(__q('#voice-mode'));
    window.bolkhata.openVoice(false); await new Promise((r) => setTimeout(r, 100));
    const opened = !__q('#voice').hidden && Boolean(__q('#orb'));
    window.bolkhata.run('Ravi 100 kuduthaan', { source: 'typed' });
    await __wait(() => __q('#voice [data-say="yes"]'));
    const asked = [__q('#voice-reply').textContent, __q('.voice-draft')?.textContent || null];
    __q('#voice [data-say="yes"]').click();
    await __wait(() => !__q('#voice [data-say="yes"]') && __q('#mic-label').textContent === 'Tap to speak');
    const saved = [__q('#voice-reply').textContent, window.bolkhata.store.balance('c3')];
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await new Promise((r) => setTimeout(r, 50));
    return [button, opened, asked, saved, __q('#voice').hidden, __q('#mic-label').textContent, __q('#reply-text').textContent];`));

  // ---- The chat fits a small phone: no sideways scroll, the composer sits above the tabs, and while typing the tabs
  // step aside so the composer sits on the keyboard.
  for (const [w, h] of [[360, 800], [412, 915]]) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: true });
    step(`chat: fits ${w}×${h}`, await evaluate(`
      window.scrollTo(0, document.documentElement.scrollHeight); await new Promise((r) => setTimeout(r, 300));
      const c = __q('#composer').getBoundingClientRect(); const t = __q('.tabs').getBoundingClientRect();
      const fits = [document.documentElement.scrollWidth <= innerWidth, c.bottom <= t.top + 1, c.top > innerHeight / 2];
      __q('#typein').focus(); await new Promise((r) => setTimeout(r, 100));
      const typing = [getComputedStyle(__q('.tabs')).display, Math.round(innerHeight - __q('#composer').getBoundingClientRect().bottom)];
      __q('#typein').blur();
      return [...fits, ...typing];`));
  }
  // ---- A 360 px phone keeps "Yes / Sari" on one line (Yes gets the whole row). A sample row, so no entry is made.
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  step('chat: Yes / Sari fits one line at 360 px', await evaluate(`
    const box = document.createElement('div'); box.className = 'reply pending';
    box.innerHTML = '<div class="actions confirm"><button class="btn">✓ Yes / Sari</button><button class="btn">No</button><button class="btn">Cancel</button></div>';
    __q('#thread').append(box); const yes = box.querySelector('.btn').getBoundingClientRect();
    const one = yes.height < 60 && box.querySelector('.btn').scrollWidth <= yes.width; box.remove(); return one;`));

  // ---- Laptops (app/layout.js, >= 1024 px): the tabs are a sidebar that stays while typing, today's numbers sit
  // beside the chat (once), a customer opens beside the list, and no screen scrolls sideways.
  for (const [w, h] of [[1440, 900], [1280, 720]]) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    step(`laptop: layout at ${w}×${h}`, await evaluate(`
      const fits = () => document.documentElement.scrollWidth <= innerWidth && innerWidth === ${w};
      await __tab('home'); await new Promise((r) => setTimeout(r, 200));
      const nav = __q('.tabs').getBoundingClientRect(); const main = __q('#view').getBoundingClientRect();
      const home = [nav.left === 0 && nav.right <= main.left && nav.height > innerHeight / 2,
        document.querySelectorAll('#total-due').length === 1 && Boolean(__q('#today-panel #total-due')) && !__q('#thread .day-card'),
        __q('#composer').getBoundingClientRect().bottom <= innerHeight + 1, fits()];
      __q('#typein').focus(); await new Promise((r) => setTimeout(r, 100));
      const typing = getComputedStyle(__q('.tabs')).display !== 'none';
      __q('#typein').blur();
      await __tab('customers'); __q('#cust-list [data-open="c1"]').click(); await new Promise((r) => setTimeout(r, 100));
      const beside = [__q('#detail-pane .detail-head .t')?.textContent || null, Boolean(__q('.list-pane #cust-list')),
        __q('#cust-list [aria-current="true"]')?.dataset.id || null, fits()];
      __q('#back').click(); await new Promise((r) => setTimeout(r, 50));
      const closed = Boolean(__q('#detail-pane #addcust'));
      await __tab('prices'); const prices = [Boolean(__q('.col-side #additem')), fits()];
      await __tab('settings'); const settings = fits();
      await __tab('home');
      return [...home, typing, ...beside, closed, ...prices, settings];`));
  }

  if (width && height) await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
  else await send('Emulation.clearDeviceMetricsOverride');

  if (shot) {
    if (large) await evaluate(`await __tab('settings'); __q('#s-large').click(); await __tab('home'); window.scrollTo(0, 0); return true;`);
    await evaluate(`await __tab(${JSON.stringify(screenAt)}); window.scrollTo(0, 0); return true;`);
    // A fixed tab bar would be painted mid-page in a full-page capture: put it back in the flow.
    if (full) await evaluate(`const s = document.createElement('style'); s.textContent = '.tabs{position:static!important}'; document.head.append(s); return true;`);
    const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: full });
    writeFileSync(shot, Buffer.from(r.result.data, 'base64'));
  }

  // ---- Installable: Chrome's own check (manifest, icons, service worker) finds nothing missing.
  await evaluate(`await navigator.serviceWorker.ready; await __wait(async () => (await caches.keys()).length > 0); return true;`);
  const manifest = await send('Page.getAppManifest');
  const installErrors = await send('Page.getInstallabilityErrors');
  step('installable: manifest and installability errors', [
    (manifest.result.errors || []).map((e) => e.message), (installErrors.result.installabilityErrors || []).map((e) => e.errorId)]);

  // ---- Manifest screenshots (--manifest-shots public/screenshots): Home and Customers at 412×915, scale 2.
  if (manifestShots) {
    mkdirSync(manifestShots, { recursive: true });
    await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
    for (const name of ['home', 'customers']) {
      // Home scrolls to the newest message as it opens: let that finish, then show the top of the day.
      await evaluate(`await __tab(${JSON.stringify(name)}); await new Promise((r) => setTimeout(r, 800)); window.scrollTo({ top: 0, behavior: 'instant' }); await new Promise((r) => setTimeout(r, 300)); return true;`);
      const r = await send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(`${manifestShots}/${name}.png`, Buffer.from(r.result.data, 'base64'));
    }
  }

  // ---- The chat survives a reload; on a new day it starts fresh with only Munshi's day card. (Navigating drops the
  // page helpers, so these read the page directly.)
  await send('Page.navigate', { url: `http://localhost:${port}/app` }); await sleep(1500);
  const threadNow = `return [document.querySelectorAll('#thread .msg.owner:not(.heard)').length,
    document.querySelectorAll('#thread .msg.munshi:not(.day):not(.typing)').length, Boolean(document.querySelector('#thread .day-card'))];`;
  step('chat: a reload keeps today\'s thread', await evaluate(threadNow));
  await evaluate(`const s = JSON.parse(localStorage.getItem('bolkhata.chat')); s.day = '2000-01-01';
    localStorage.setItem('bolkhata.chat', JSON.stringify(s)); return true;`);
  await send('Page.reload'); await sleep(1500);
  step('chat: a new day starts a fresh thread', await evaluate(threadNow));

  // ---- Landing page: the language switch, its memory across a reload, and no sideways scroll on a 360 px phone.
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 740, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: `http://localhost:${port}/` }); await sleep(1200);
  const landing = (expr) => evaluate(`await document.fonts.ready; ${expr}`);
  const hero = `return [document.documentElement.lang, document.querySelector('#hero-title').textContent,
    document.documentElement.scrollWidth <= innerWidth && innerWidth === 360, document.querySelector('#session-banner').hidden];`;
  step('landing: English by default, no overflow at 360 px', await landing(hero));
  await evaluate(`document.querySelector('[data-lang="ta"]').click(); return true;`);
  step('landing: Tamil switch, no overflow at 360 px', await landing(hero));
  await evaluate(`document.querySelector('[data-lang="hi"]').click(); return true;`);
  step('landing: Hindi, no overflow at 360 px', await landing(hero));
  await evaluate(`document.querySelector('[data-lang="ta"]').click(); return true;`);
  await send('Page.reload'); await sleep(1200);
  step('landing: the language choice survives a reload', await landing(`return document.documentElement.lang;`));
  await evaluate(`document.querySelector('[data-lang="en"]').click(); return document.querySelector('.cta a').getAttribute('href');`);

  // ---- Pilot sign-up form (no Supabase here): a bad number is caught in the browser and its field marked; a good
  // one reaches the server, which answers 503, and the page says sign-ups open soon.
  const signup = (phone) => evaluate(`
    const f = document.querySelector('#signup');
    f.querySelector('#f-shop').value = 'Murugan Stores'; f.querySelector('#f-phone').value = '${phone}';
    f.requestSubmit();
    for (let i = 0; i < 50 && /Sending|^$/.test(document.querySelector('#signup-msg').textContent); i++) await new Promise((r) => setTimeout(r, 50));
    return [document.querySelector('#signup-msg').textContent, document.querySelector('#f-phone').getAttribute('aria-invalid')];`);
  step('landing: sign-up with a bad number marks the phone field', await signup('12345'));
  step('landing: sign-up with no Supabase says sign-ups open soon', await signup('98765 43210'));


  // ---- Landing budgets: a first visit (no HTTP cache, no service worker) on a phone stays under 250 KB, with no
  // long task over 200 ms and no layout shift worth the name (fonts swap into a size-matched fallback).
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Network.setBypassServiceWorker', { bypass: true });
  await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  const budget = {};
  for (const lang of ['en', 'ta', 'hi']) {
  await evaluate(`localStorage.setItem('bolkhata.landingLang', '${lang}'); return true;`);
  netBytes = 0;
  await send('Page.navigate', { url: `http://localhost:${port}/` }); await sleep(2500);
  const perf = await evaluate(`await document.fonts.ready;
    const seen = (type) => new Promise((done) => { const got = []; const o = new PerformanceObserver((l) => got.push(...l.getEntries()));
      o.observe({ type, buffered: true }); setTimeout(() => { o.disconnect(); done(got); }, 300); });
    const longest = Math.max(0, ...(await seen('longtask')).map((e) => e.duration));
    const cls = (await seen('layout-shift')).filter((e) => !e.hadRecentInput).reduce((s, e) => s + e.value, 0);
    return { longTaskMs: Math.round(longest), cls: Math.round(cls * 1000) / 1000 };`);
  budget[lang] = { kb: Math.round(netBytes / 1024), ...perf };
  if (budget[lang].kb > 250 || budget[lang].longTaskMs > 200 || budget[lang].cls > 0.05) out.errors.push(`landing budget (${lang}): ${JSON.stringify(budget[lang])}`);
  }
  await evaluate(`localStorage.setItem('bolkhata.landingLang', 'en'); return true;`);
  step('landing: first-visit budget per language (KB, longest task, layout shift)', budget);
  await send('Network.setCacheDisabled', { cacheDisabled: false });
  await send('Network.setBypassServiceWorker', { bypass: false });

  // ---- An installed copy (old start_url "/") opens the ledger, not the landing page. iOS reports standalone through
  // navigator.standalone, which a script can stand in for.
  const asInstalled = await send('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(navigator, 'standalone', { get: () => true });" });
  await send('Page.navigate', { url: `http://localhost:${port}/` }); await sleep(1500);
  step('landing: an installed copy opening / goes straight to /app', await evaluate('return location.pathname;'));
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: asInstalled.result.identifier });

  // ---- The staff admin page loads with no console errors (no Supabase here, so it explains that instead).
  await send('Page.navigate', { url: `http://localhost:${port}/admin` }); await sleep(1500);
  step('admin: page loads', await evaluate('return [document.title, Boolean(document.querySelector("#view"))];'));

  // ---- Offline: once the service worker has the shell, both the app and the landing page (visited online just above) open with
  // no network.
  // (Last, because navigating away drops the page helpers above.)
  await send('Network.enable');
  await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const offlineAt = async (path) => {
    await send('Page.navigate', { url: `http://localhost:${port}${path}` }); await sleep(800);
    // The landing page's styles and script come from the runtime cache (they are not in SHELL), so a styled hero
    // offline proves the first online visit cached them.
    return evaluate(`return [document.body.className || null, Boolean(document.querySelector('#view')), document.title,
      document.querySelector('.hero') ? getComputedStyle(document.querySelector('.hero')).backgroundImage !== 'none' : null];`);
  };
  step('offline: /app and / open from the service worker', [await offlineAt('/app'), await offlineAt('/')]);
  await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

} catch (err) {
  out.errors.push('driver: ' + (err.stack || err));
} finally {
  browser?.close();
  server.kill();
}
writeFileSync(outFile, JSON.stringify(out, null, 2));
for (const s of out.steps) console.log(s.name.slice(0, 48).padEnd(48), JSON.stringify(s.value).slice(0, 100));
// Chrome blocks navigator.vibrate before the first real tap; that is headless noise, not an app error.
// The offline step's own failed /api calls are expected too, and so is the sign-up step's 503 (no Supabase here).
const errors = out.errors.filter((e) => !/navigator\.vibrate|ERR_INTERNET_DISCONNECTED|503 \(Service Unavailable\) \S*\/api\/interest/.test(e));
console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : `ok: ${out.steps.length} steps, no console errors`);
process.exit(errors.length ? 1 : 0);
