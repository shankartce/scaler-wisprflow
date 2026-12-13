// Munshi app: the composition root. It builds the store, sync, API adapter, parser, engine and command
// runner, owns the voice controls (push-to-talk mic, earpiece, Wispr Flow dictation, spoken read-back) and
// routes between the screens in ui/ (each screen renders a pure view and binds its own listeners).

import { createStore, localBackend } from './data.js';
import { loadSession, saveSession, login, refreshIfNeeded, logout } from './session.js';
import { createSync, createOutbox, supabaseRemote } from './sync.js';
import { createEngine } from './engine.js';
import { parseRules, replaceWord } from './parser.js';
import { dueCustomers } from './whatsapp.js';
import { copilotBrief } from './core/collections.js';
import { createClipRecorder, MAX_CLIP_MS } from './clip.js';
import { createEarpieceTrigger } from './earpiece.js';
import { createDictationWatcher } from './dictation.js';
import { importContacts, loadStarterItems, starterListReady } from './onboarding.js';
import { say } from './replies.js';
import { $, tabFromHash } from './ui/dom.js';
import { createInstall } from './install.js';
import { homeView, micLabel } from './ui/views/home.js';
import { customersView, bindCustomers, detailView, bindDetail, remindersView, bindReminders } from './ui/screens/customers.js';
import { pricesView, bindPrices } from './ui/screens/prices.js';
import { settingsView, bindSettings } from './ui/screens/settings.js';
import { applyTheme, watchSystemTheme } from './ui/theme.js';
import { createApi, catalogueFor } from './adapters/api.js';
import { createHybridParser } from './app/parse.js';
import { createCommandRunner, isLowConfidence } from './app/record-command.js';
import { createCloudVoice, wantsCloud } from './app/cloud-voice.js';
import { voiceStats } from './metrics.js';
import { createMissedLog } from './missed.js';
import { queueIntent } from './app/queue-voice.js';
import { createRecognizer, speak, stopSpeaking, beep, speechSupported, ttsSupported, hasVoice } from './speech.js';

// ------------------------------------------------------------------ boot
// No session → the public demo (seeded data in this browser). A shop session → pilot mode: an
// empty per-shop store on this phone, synced to Supabase in the background through an outbox.
function deviceId() {
  let id = null;
  try { id = localStorage.getItem('bolkhata.device'); } catch { /* no storage */ }
  if (!id) {
    id = crypto.randomUUID();
    try { localStorage.setItem('bolkhata.device', id); } catch { /* keep in memory */ }
  }
  return id;
}

// A write this phone's storage refuses (usually because it is full) is never silent: the entry stays in memory,
// still goes to the server through the outbox, and a banner says so until a retry succeeds.
let outboxSaved = true;
function paintPersist() {
  const b = document.getElementById('persist-banner');
  if (!b) return;
  const lang = { 'ta-IN': 'ta', 'hi-IN': 'hi' }[store.state.settings.recogLang] || 'en';
  b.hidden = store.persist.ok && outboxSaved;
  b.textContent = say('notSaved', lang).text;
}

const api = createApi({ fetch: globalThis.fetch.bind(globalThis), storage: localStorage });
// Install button in Settings: Chrome's prompt can arrive at any time, so Settings re-renders when it does.
const install = createInstall({ win: window });
install.onChange(() => { if (tab === 'settings') renderSettings(); });

let session = loadSession(localStorage);
const store = session
  ? createStore({ mode: 'pilot', shopId: session.shopId, deviceId: deviceId(), backend: localBackend('bolkhata.pilot.' + session.shopId) })
  : createStore();
store.onPersist(paintPersist);
setInterval(() => { if (!store.persist.ok) store.retrySave(); paintPersist(); }, 30000);
if (store.mode === 'demo' && !store.state.settings.shopName) store.setSetting('shopName', 'Annai Stores');
if (store.state.settings.autoListen == null) store.setSetting('autoListen', true);

let sync = null;
let syncStatus = null;
if (store.mode === 'pilot') {
  // The outbox subscribes now, so nothing written before the server config arrives is missed.
  let remoteImpl = null;
  const notReady = () => Promise.reject(new Error('offline'));
  const remote = {
    upsert: (t, rows) => (remoteImpl ? remoteImpl.upsert(t, rows) : notReady()),
    since: (t, after) => (remoteImpl ? remoteImpl.since(t, after) : notReady()),
  };
  sync = createSync({
    store, remote,
    outbox: createOutbox(outboxBackend('bolkhata.outbox.' + session.shopId)),
    cursor: localBackend('bolkhata.cursor.' + session.shopId),
    fullPull: store.recovered,
    onStatus: (st) => { syncStatus = st; paintSync(); },
  });
  store.addEvent({ type: 'app_open' });
  api.config().then((cfg) => {
    if (!cfg.supabaseUrl) return;
    const getToken = async () => {
      session = await refreshIfNeeded(session, { supabaseUrl: cfg.supabaseUrl, anonKey: cfg.supabaseAnonKey });
      saveSession(localStorage, session);
      return session.accessToken;
    };
    remoteImpl = supabaseRemote({ url: cfg.supabaseUrl, anonKey: cfg.supabaseAnonKey, getToken });
    sync.start();
  });
  window.addEventListener('online', () => sync.syncNow());
  window.addEventListener('offline', paintSync);
}

/** The outbox's localStorage, reporting whether its last write was kept (see paintPersist). */
function outboxBackend(key) {
  const b = localBackend(key);
  return { load: b.load, save: (s) => { outboxSaved = b.save(s); paintPersist(); return outboxSaved; } };
}

function paintSync() {
  const b = document.getElementById('sync-badge');
  if (!b) return;
  b.hidden = store.mode !== 'pilot';
  const pending = sync ? sync.status.pending : 0;
  const offline = !navigator.onLine || (syncStatus && syncStatus.lastError);
  const expired = syncStatus && syncStatus.authExpired;
  const rejected = syncStatus ? syncStatus.rejected || 0 : 0;
  b.textContent = expired ? 'sign in again' : pending > 0 ? `${pending} waiting` : offline ? 'offline' : rejected ? `${rejected} not synced` : 'synced';
  b.title = expired ? 'Your shop sign-in expired. Settings → Shop sign-in (entries are kept on this phone).'
    : rejected ? 'Some entries were refused by the server. They are kept on this phone; tell field staff.' : 'Sync';
  b.classList.toggle('on', pending === 0 && !offline && !expired && !rejected);
  b.onclick = expired ? () => document.querySelector('.tabs button[data-tab="settings"]')?.click() : null;
}

/** @type {{ on: boolean, model: string|null, stt: 'gemini'|'groq'|'off' }} */
let llm = { on: false, model: null, stt: 'off' };

/** Parse with Gemini when the server has a key; otherwise (or on any failure) use the rules. */
const parse = createHybridParser({
  parseRules, api, getState: () => store.state, llmOn: () => llm.on,
  connection: /** @type {any} */ (navigator).connection || null, // 2G: rules straight away
  // Gemini is slow and the rules were unsure: say so instead of a silent wait.
  onSlow: () => { if (micState === 'processing') { micState = 'slow'; paintMic(); } },
});

const engine = createEngine({ store, parse });

// ------------------------------------------------------------------ screen state
let tab = tabFromHash(location.hash) || 'home'; // a home-screen shortcut opens /app#customers
let detailId = null;
/** Tap-to-fix chips applied to the editable transcript, sent with its Run (core/learn.js). */
let editFixes = [];
let lastReply = null;
let transcript = '';
let micState = 'idle';
let dictationWatcher = null;
let autoWindow = false; // true while the mic is open only for a short "sari / no" reply

// ------------------------------------------------------------------ voice
// Cloud voice (app/cloud-voice.js): when the server has a cloud ear (Gemini audio or Groq Whisper) and this phone
// chose "Accurate", every press records a clip alongside Chrome's recogniser and the clip is what Munshi hears.
// Chrome's words show live and answer when the cloud is slow (3 s budget), offline or fails; a clear "sari / no" in
// a yes/no step stays on Chrome. Otherwise ("Phone first", no key, offline) Chrome hears first and a clip goes to
// the cloud only when its transcript makes no sense, as before.
// clipMode 'concurrent': record alongside recognition. 'retry': this phone cannot share the mic. With the cloud
// ear on, such a phone records the clip only; with it off, a low-confidence command gets "say again" and the next
// press records a clip only.
const clip = typeof MediaRecorder !== 'undefined' && navigator.mediaDevices ? createClipRecorder() : null;
let listenSource = 'earpiece';
let retryClipNext = false;
let clipOnly = false; // a clip is recording without recognition
let clipOnlyTimer = null;
let cloudPress = false; // this recording's clip is the primary ear
let clipReady = Promise.resolve(); // this recording's clip.start(), which may still be opening the mic
const clipMode = () => store.state.settings.clipMode || 'concurrent';
const uiLang = () => ({ 'ta-IN': 'ta', 'hi-IN': 'hi' }[store.state.settings.recogLang] || 'en');
const sttOn = () => llm.stt !== 'off';

const cloud = createCloudVoice({
  api, getState: () => store.state,
  enabled: () => Boolean(clip) && sttOn() && store.state.settings.voiceEngine !== 'phone' && navigator.onLine !== false,
  connection: /** @type {any} */ (navigator).connection || null,
  onSlow: () => { if (micState === 'processing') { micState = 'slow'; paintMic(); } },
});

/** Record a clip only (this phone cannot run the recogniser at the same time). */
function startClipOnly(capMs) {
  clipOnly = true;
  micState = 'listening'; paintMic();
  clipReady = clip.start();
  clipReady.then(() => { if (clipOnly) clipOnlyTimer = setTimeout(stopListening, capMs); })
    .catch(() => { clipOnly = false; micState = 'idle'; paintMic(); });
}

/** Start listening for a new command (mic button, space bar or earpiece). */
function startListening(source = 'earpiece') {
  if (!recognizer || recognizer.active || clipOnly) return;
  stopSpeaking();
  beep();
  autoWindow = false;
  listenSource = source;
  cloudPress = cloud.available();
  if (cloudPress) {
    if (clipMode() === 'retry') return startClipOnly(MAX_CLIP_MS);
    recognizer.start();
    clipReady = clip.start();
    clipReady.catch(() => { cloudPress = false; });
    return;
  }
  if (retryClipNext && clip && sttOn()) {
    retryClipNext = false;
    return startClipOnly(7000);
  }
  recognizer.start();
  if (clip && sttOn() && engine.mode === 'idle' && clipMode() === 'concurrent') clip.start().catch(() => {});
}

function stopListening() {
  if (clipOnly) {
    clearTimeout(clipOnlyTimer);
    clipOnly = false;
    micState = 'processing'; paintMic();
    // Released before the mic opened: wait for it, so the recorder is never left running.
    clipReady.then(() => clip.stop(), () => null).then(async (blob) => {
      const heard = blob ? await cloud.resolve({ blob, chromeText: '', engineMode: engine.mode }) : null;
      if (heard && heard.text) return runHeard(heard, []);
      micState = 'idle';
      showReply({ status: 'error', ...say('sorry', uiLang()) }, true);
    });
    return;
  }
  if (recognizer && recognizer.active) recognizer.stop();
}

const isListening = () => clipOnly || Boolean(recognizer && recognizer.active);

/**
 * Run what was heard. A cloud transcript carries its own parse for a new command; Chrome's carries its alternatives.
 * @param {{ text: string, parsed: any, engine: string, latencyMs: number, fellBack: boolean }} heard
 * @param {string[]} alts Chrome's other guesses (used only when Chrome's text is the one run)
 */
function runHeard(heard, alts) {
  const voice = { engine: heard.engine, latencyMs: heard.latencyMs, fellBack: heard.fellBack };
  if (heard.engine === 'chrome') return runner.run(heard.text, { alts, fromMic: true, source: listenSource, voice });
  return runner.run(heard.text, { fromMic: true, source: listenSource, voice, ...(heard.parsed ? { parsed: heard.parsed } : {}) });
}

// One earpiece press starts listening; a press while listening stops (and submits) it.
const earpiece = createEarpieceTrigger({
  onPress: () => {
    if (!recognizer) return;
    if (isListening()) return stopListening();
    if (tab !== 'home') { tab = 'home'; detailId = null; render(); }
    startListening('earpiece');
  },
});

async function toggleShopDay() {
  if (earpiece.armed) { earpiece.disarm(); renderHome(); return; }
  try {
    await earpiece.arm();
    renderHome();
    showReply({ status: 'info', ...say('earpieceArmed', uiLang()) }, true);
  } catch {
    showReply({ status: 'error', text: 'This browser cannot use the earpiece button. Tap the big button to speak.', en: 'This browser cannot use the earpiece button. Tap the big button to speak.', lang: 'en' }, false);
  }
}

const recognizer = createRecognizer({
  getLang: () => store.state.settings.recogLang || 'en-IN',
  onInterim: (t) => { transcript = t; const el = $('#transcript'); if (el) { el.textContent = t || 'Listening…'; el.classList.toggle('empty', !t); } },
  onFinal: async (t, alts) => {
    if (clipOnly) return; // the recogniser lost the mic to the clip: the clip is the ear now (stopListening runs it)
    const wasAuto = autoWindow;
    autoWindow = false;
    if (cloudPress) await clipReady.catch(() => {}); // a very short press: let the clip open, then stop it
    const blob = clip && clip.active ? await clip.stop() : null;
    if (!t && wasAuto) { micState = 'idle'; paintMic(); return; } // reply window closed in silence
    const mode = engine.mode;
    if (cloudPress && blob && wantsCloud({ engineMode: mode, chromeText: t, alts, state: store.state })) {
      micState = 'processing'; paintMic();
      return runHeard(await cloud.resolve({ blob, chromeText: t, alts, engineMode: mode }), alts);
    }
    if (!cloudPress && !wasAuto && mode === 'idle' && sttOn() && isLowConfidence([t, ...alts], store.state)) {
      if (blob) {
        micState = 'processing'; paintMic();
        return runHeard(await cloud.resolve({ blob, chromeText: t, alts, engineMode: mode }), alts);
      } else if (clip && clipMode() === 'retry') {
        retryClipNext = true;
        micState = 'idle';
        transcript = t;
        const lang = parseRules(t || '', store.state).lang || 'en';
        return showReply({ status: 'error', heard: t, ...say('sorry', lang) }, true);
      }
    }
    runHeard({ text: t, parsed: null, engine: 'chrome', latencyMs: 0, fellBack: false }, alts);
  },
  onState: (st) => {
    if (clipOnly && st === 'idle') return; // the clip is still recording
    micState = st; paintMic();
  },
  onError: (err) => {
    if (autoWindow) { // reply window lost the mic (e.g. Wispr Flow is recording): stay quiet
      autoWindow = false;
      if (clip && clip.active) clip.abort();
      micState = 'idle'; paintMic();
      return;
    }
    if (err === 'audio-capture' && clip && cloudPress) {
      // This phone cannot record and recognise at once (retry mode from now on). The clip has the mic and the
      // cloud is the ear anyway: keep recording, no "say again". The clip may still be opening the mic.
      store.setSetting('clipMode', 'retry');
      clipOnly = true;
      micState = 'listening'; paintMic();
      clipReady.then(() => { if (clipOnly) clipOnlyTimer = setTimeout(stopListening, MAX_CLIP_MS); }, () => {
        clipOnly = false;
        micState = 'idle'; paintMic();
        showReply({ status: 'error', ...say('micBusy', uiLang()) }, true);
      });
      return;
    }
    if (err === 'audio-capture' && clip && clip.active) {
      // This phone cannot record and recognise at once: switch to retry mode for good.
      store.setSetting('clipMode', 'retry');
      clip.abort();
      micState = 'idle'; paintMic();
      showReply({ status: 'error', ...say('micBusy', uiLang()) }, true);
      return;
    }
    micState = 'idle'; paintMic();
    const msg = err === 'not-allowed' ? 'Microphone permission was denied. Allow it in the browser, or type below.'
      : err === 'network' ? 'Speech recognition needs internet. Type below meanwhile.' : `Mic error: ${err}`;
    showReply({ status: 'error', text: msg, en: msg, lang: 'en' }, false);
  },
});

function paintMic() {
  const mic = $('#mic');
  if (!mic) return;
  const listening = micState === 'listening';
  mic.classList.toggle('listening', listening);
  mic.classList.toggle('processing', micState === 'processing' || micState === 'slow');
  mic.classList.toggle('window', listening && autoWindow); // the 6 s reply window: a draining bar (CSS)
  const label = micLabel({ state: micState, replyWindow: autoWindow, mode: engine.mode, pending: lastReply?.status === 'pending' });
  $('#mic-label').textContent = label;
  mic.setAttribute('aria-label', label);
}

/**
 * Handle one utterance or typed command (app/record-command.js). `source` says how it arrived
 * (earpiece | wispr | typed | chip); the on-screen mic counts as 'earpiece' (the built-in speech mode).
 */
const missed = createMissedLog({ storage: localStorage });
const runner = createCommandRunner({
  engine,
  store,
  onMissed: (m) => missed.add(m),
  intercept: (text) => queueVoice(text),
  before: ({ text, fromMic, source }) => {
    if (!fromMic && recognizer && recognizer.active) { recognizer.abort(); autoWindow = false; }
    if (!fromMic && clip && clip.active) { clip.abort(); clipOnly = false; clearTimeout(clipOnlyTimer); }
    transcript = text;
    micState = 'processing'; paintMic();
    lastSource = source;
  },
  onReply: (reply) => {
    micState = 'idle';
    showReply(reply, true);
  },
});

async function showReply(reply, voice) {
  lastReply = reply;
  // "Lakshmi akka account kaatu": open that customer's page (the balance is still spoken).
  if (reply.navigate && reply.navigate.screen === 'customer' && store.customer(reply.navigate.id)) {
    tab = 'customers'; detailId = reply.navigate.id; reminders = null; render();
  } else if (tab === 'home') renderHome(); else render();
  if (reply.link && reply.status === 'info' && store.state.settings.autoOpenWa) {
    window.open(reply.link, '_blank', 'noopener');
  }
  if (voice && store.state.settings.speak !== false) {
    await speak(reply);
    // One short reply window after a question, so the owner can say "sari" without touching the phone.
    if (reply.status === 'pending' && store.state.settings.autoListen && recognizer && !recognizer.active && lastReply === reply) {
      beep(660);
      autoWindow = true;
      // The clip records too, so an unclear reply can still go to the cloud ear (a clear "sari" stays on Chrome).
      cloudPress = cloud.available() && clipMode() === 'concurrent';
      recognizer.start({ autoStopMs: 6000, continuous: false });
      if (cloudPress) { clipReady = clip.start(); clipReady.catch(() => { cloudPress = false; }); }
    }
  }
}

function bindMic() {
  const mic = $('#mic');
  if (!mic) return;
  if (!recognizer) { mic.disabled = true; return; }
  let downAt = 0;
  let toggleMode = false;
  const start = (e) => {
    e.preventDefault();
    stopSpeaking();
    if (isListening()) {
      if (toggleMode) { toggleMode = false; stopListening(); }
      return;
    }
    downAt = Date.now();
    startListening('earpiece');
  };
  const end = (e) => {
    e.preventDefault();
    if (!isListening() || toggleMode) return;
    if (Date.now() - downAt < 350) { toggleMode = true; setTimeout(() => { if (isListening() && toggleMode) { toggleMode = false; stopListening(); } }, 15000); return; }
    stopListening();
  };
  mic.addEventListener('pointerdown', start);
  mic.addEventListener('pointerup', end);
  mic.addEventListener('pointercancel', end);
  mic.addEventListener('contextmenu', (e) => e.preventDefault());
}

// Desktop: hold the space bar to talk.
document.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || e.repeat || tab !== 'home' || !recognizer) return;
  if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(document.activeElement?.tagName)) return;
  e.preventDefault(); startListening('earpiece');
});
document.addEventListener('keyup', (e) => {
  if (e.code !== 'Space' || !isListening()) return;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  e.preventDefault(); stopListening();
});

// ------------------------------------------------------------------ setup (pilot shops start empty)
const contactsSupported = () => 'contacts' in navigator && 'select' in navigator.contacts;

async function pickContacts() {
  const picked = await navigator.contacts.select(['name', 'tel'], { multiple: true });
  return importContacts(store, picked);
}

async function addStarterList() {
  if (!starterListReady(store, sync && sync.status)) {
    if (sync) await sync.syncNow();
    if (!starterListReady(store, sync && sync.status)) throw new Error('not synced');
  }
  const res = await fetch('/data/starter-items.json');
  return loadStarterItems(store, await res.json());
}


function bindSetup(rerender) {
  const msg = () => $('#setup-msg');
  $('#setup-contacts')?.addEventListener('click', async () => {
    try {
      const r = await pickContacts();
      rerender();
      if (msg()) msg().textContent = `Added ${r.added} customer(s)${r.skipped ? `, skipped ${r.skipped} (already saved or no name)` : ''}.`;
    } catch { if (msg()) msg().textContent = 'Contacts were not shared.'; }
  });
  $('#setup-items')?.addEventListener('click', async () => {
    try {
      const r = await addStarterList();
      rerender();
      if (msg()) msg().textContent = `Added ${r.added} items without prices.`;
    } catch (err) {
      const notSynced = err && err.message === 'not synced';
      if (msg()) msg().textContent = notSynced && sync && sync.status.authExpired
        ? 'Your sign-in has expired. Sign in again in Settings, then add the list.'
        : notSynced
          ? 'Connect to the internet once so this phone sees what is already saved, then add the list.'
          : 'Could not load the starter list. Try again when online.';
    }
  });
  $('#setup-done')?.addEventListener('click', () => { store.setSetting('onboarded', true); rerender(); });
}

// ------------------------------------------------------------------ home

let lastSource = null;
function renderHome() {
  // Keep the command box focused across re-renders in Wispr mode, so its bubble stays available.
  const keepFocus = document.activeElement?.id === 'typein' || lastSource === 'wispr';
  // Text dictated or typed while the previous command was being handled survives the re-render.
  const resume = dictationWatcher ? dictationWatcher.snapshot() : null;
  $('#view').innerHTML = homeView({
    store, reply: lastReply, transcript, contactsSupported: contactsSupported(), speechSupported, ttsSupported, earpiece,
  });
  bindMic();
  paintMic();
  $('#shopday')?.addEventListener('click', toggleShopDay);
  $('#brief-remind')?.addEventListener('click', startBriefReminders);
  bindSetup(renderHome);
  // Dictated text (Wispr Flow) submits itself after 700 ms of quiet; typed text waits for Enter / Go.
  if (dictationWatcher) dictationWatcher.dispose();
  dictationWatcher = createDictationWatcher({
    input: $('#typein'),
    onSubmit: (text, source) => runner.run(text, { source }),
    pollMs: 250,
    resume,
  });
  $('#typeform').addEventListener('submit', (e) => {
    e.preventDefault();
    dictationWatcher.submit();
  });
  if (keepFocus) $('#typein').focus({ preventScroll: true });
  const editRun = $('#edit-run');
  if (editRun) editRun.addEventListener('click', () => { const fixes = editFixes; editFixes = []; runner.run($('#edit-box').value, { fixes }); });
  document.querySelectorAll('[data-chip]').forEach((b) => b.addEventListener('click', () => {
    const chip = lastReply.chips[Number(b.dataset.chip)];
    const box = $('#edit-box');
    const fixed = chip.from ? replaceWord(box.value, chip.from, chip.to) : null;
    if (fixed) editFixes.push({ from: chip.from, to: chip.to }); // learned on a confirmed save (core/learn.js)
    box.value = fixed ?? `${box.value} ${chip.to}`.trim();
  }));
}


// ------------------------------------------------------------------ screens (ui/screens/*)
// Screen state lives here; each screen module renders a view and binds its listeners to #view.
let reminders = null; // { list: dueCustomers(), i, voice: { [customerId]: File } }
// Reminder events (with a customer) are kept in the demo too: Munshi's brief snoozes whoever was just reminded.
const track = (type, extra = {}) => { if (store.mode === 'pilot' || extra.customerId) store.addEvent({ type, ...extra }); };

/** "Remind these" on Munshi's brief: the reminder queue for the brief's customers, each with its tone. */
function startBriefReminders() {
  const list = copilotBrief(store, Date.now()).map((r) => {
    const customer = store.customer(r.id);
    return { customer, balance: r.balance, hasPhone: String(customer.phone || '').replace(/\D/g, '').length >= 10, tone: r.tone, days: r.days };
  });
  reminders = { list, i: 0, voice: {} };
  detailId = null; tab = 'customers'; render();
}
const canShareFiles = () => {
  try { return Boolean(navigator.canShare && navigator.canShare({ files: [new File([''], 'bill.wav', { type: 'audio/wav' })] })); } catch { return false; }
};

/** Voice in the reminder queue (app/queue-voice.js): move through it by voice; sending stays a tap. */
function queueVoice(text) {
  if (!reminders || tab !== 'customers' || detailId) return null;
  const q = queueIntent(text);
  if (!q) return null;
  const lng = engine.lang;
  if (q === 'next') reminders.i = Math.min(reminders.i + 1, reminders.list.length);
  if (q === 'back') reminders.i = Math.max(reminders.i - 1, 0);
  const cur = reminders.list[reminders.i];
  if (q === 'send' && cur) {
    setTimeout(() => { const b = $('#rq-text') || $('#rq-add'); if (b) { b.classList.add('pulse'); b.focus(); } }, 0);
    return { status: 'info', mode: 'idle', ...say('queueTapSend', lng) };
  }
  if (!cur) return { status: 'info', mode: 'idle', ...say('queueDone', lng) };
  return { status: 'info', mode: 'idle', ...say('queueAt', lng, { name: store.displayName(cur.customer), amount: cur.balance }) };
}

function renderReminders() {
  const root = $('#view');
  root.innerHTML = remindersView({ store, reminders, voiceOk: llm.on && canShareFiles() });
  bindReminders(root, {
    store, reminders, track,
    back: () => { reminders = null; renderCustomers(); },
    next: () => { reminders.i++; renderReminders(); },
    addNumber: (c) => { reminders = null; detailId = c.id; renderDetail(); },
    tts: (req) => api.tts(req),
    share: (data) => navigator.share(data),
    rerender: renderReminders,
  });
}

function renderCustomers() {
  if (reminders) return renderReminders();
  const root = $('#view');
  root.innerHTML = customersView({ store, due: dueCustomers(store), now: Date.now() });
  bindCustomers(root, {
    store,
    startReminders: () => { reminders = { list: dueCustomers(store), i: 0, voice: {} }; renderReminders(); },
    rerender: renderCustomers,
  });
}

function renderDetail() {
  const c = store.customer(detailId);
  if (!c) { detailId = null; return renderCustomers(); }
  const root = $('#view');
  root.innerHTML = detailView({ store, customer: c });
  bindDetail(root, { store, customer: c, track, back: () => { detailId = null; renderCustomers(); }, rerender: renderDetail });
}

function renderPrices() {
  const root = $('#view');
  root.innerHTML = pricesView({ store });
  bindPrices(root, { store, rerender: renderPrices, confirm: (m) => confirm(m) });
}

function renderSettings() {
  const root = $('#view');
  root.innerHTML = settingsView({
    store, llm: { ...llm, skipping: llm.on && parse.skipping(), voiceSkipping: sttOn() && cloud.skipping(), voice: voiceStats(store.state.events) }, voices: { ta: hasVoice('ta'), hi: hasVoice('hi') }, speechSupported,
    contactsSupported: contactsSupported(), pendingSync: sync ? sync.status.pending : 0, install: install.state(),
    missed: missed.list(),
  });
  bindSettings(root, {
    store,
    bindSetup: () => bindSetup(renderSettings),
    signIn: async (code, pin) => {
      const s = await login(code, pin);
      saveSession(localStorage, s);
      location.reload();
    },
    syncNow: () => sync.syncNow(),
    pendingSync: () => (sync ? sync.status.pending : 0),
    signOut: () => { sync && sync.stop(); logout(localStorage); location.reload(); },
    resetDemo: () => {
      store.reset();
      store.setSetting('shopName', 'Annai Stores');
      store.setSetting('autoListen', true);
      engine.reset();
      lastReply = null; transcript = '';
    },
    rerender: renderSettings,
    confirm: (m) => confirm(m),
    applyLook,
    installApp: () => install.prompt(),
    missedJsonl: () => missed.jsonl(),
    clearMissed: () => missed.clear(),
  });
}

// ------------------------------------------------------------------ routing
/** Phone-only look settings (Large text, Theme) live on <html>, so every screen picks them up. */
const darkQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
function applyLook() {
  document.documentElement.classList.toggle('large-text', Boolean(store.state.settings.largeText));
  applyTheme(document, store.state.settings.theme, darkQuery);
}
watchSystemTheme(darkQuery, applyLook); // "Same as phone" follows the phone's own switch

function render() {
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  if (tab !== 'home' && dictationWatcher) { dictationWatcher.dispose(); dictationWatcher = null; }
  if (tab === 'home') return renderHome();
  if (tab === 'customers') return detailId ? renderDetail() : renderCustomers();
  if (tab === 'prices') return renderPrices();
  return renderSettings();
}

document.querySelector('.tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tab]');
  if (!b) return;
  tab = b.dataset.tab; detailId = null; reminders = null;
  if (recognizer && recognizer.active) { recognizer.abort(); autoWindow = false; micState = 'idle'; }
  if (clip && clip.active) { clip.abort(); clipOnly = false; clearTimeout(clipOnlyTimer); micState = 'idle'; }
  // A short cross-fade between tabs where the browser supports View Transitions (never with reduced motion).
  const doc = /** @type {any} */ (document);
  if (doc.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) doc.startViewTransition(render);
  else render();
});

// Delegated clicks: spoken-command chips, yes/no buttons, customer links.
document.getElementById('view').addEventListener('click', (e) => {
  const say = e.target.closest('[data-say]');
  if (say) { e.preventDefault(); stopSpeaking(); runner.run(say.dataset.say, { source: 'chip' }); return; }
  // Recent-customer chip: start the command with the name and let the owner type or dictate the rest. It goes
  // through the dictation watcher, whose poller would otherwise take the new text for dictation and submit it.
  const prefill = e.target.closest('[data-prefill]');
  if (prefill) {
    e.preventDefault();
    const box = /** @type {HTMLInputElement} */ ($('#typein'));
    if (dictationWatcher) dictationWatcher.setText(prefill.dataset.prefill); else box.value = prefill.dataset.prefill;
    box.focus({ preventScroll: true });
    box.setSelectionRange(box.value.length, box.value.length);
    return;
  }
  const open = e.target.closest('[data-open]');
  if (open) { e.preventDefault(); detailId = open.dataset.open; tab = 'customers'; render(); }
});

api.health().then((h) => {
  if (!h) return; // server unreachable: keep the rules
  llm = { on: h.llm, model: h.model, stt: h.stt };
  if (tab === 'settings') renderSettings();
}).catch(() => {});

applyLook();
render();
paintSync();
paintPersist();

// Keep the app shell available offline (service workers need localhost or HTTPS).
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

// Expose for automated browser tests and debugging.
window.bolkhata = { store, engine, run: (text, opts) => runner.run(text, opts), sync };
