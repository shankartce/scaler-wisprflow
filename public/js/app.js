// BolKhata UI: five screens, push-to-talk mic, spoken read-back, colour-coded reply card.

import { createStore, localBackend } from './data.js';
import { loadSession, saveSession, login, refreshIfNeeded, logout } from './session.js';
import { createSync, createOutbox, supabaseRemote } from './sync.js';
import { createEngine } from './engine.js';
import { parseRules, replaceWord } from './parser.js';
import { rupees, formatQty, unitLabel } from './numbers.js';
import { buildBill, buildBillSpeech, dueCustomers, waLink } from './whatsapp.js';
import { createClipRecorder } from './clip.js';
import { createEarpieceTrigger } from './earpiece.js';
import { createDictationWatcher } from './dictation.js';
import { createSerial } from './serial.js';
import { importContacts, loadStarterItems, starterListReady } from './onboarding.js';
import { say } from './replies.js';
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

let session = loadSession(localStorage);
const store = session
  ? createStore({ mode: 'pilot', shopId: session.shopId, deviceId: deviceId(), backend: localBackend('bolkhata.pilot.' + session.shopId) })
  : createStore();
store.onPersist(paintPersist);
setInterval(() => { if (!store.persist.ok) store.retrySave(); paintPersist(); }, 30000);
if (store.mode === 'demo' && !store.state.settings.shopName) store.state.settings.shopName = 'Annai Stores';
if (store.state.settings.autoListen == null) store.state.settings.autoListen = true;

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
  loadConfig().then((cfg) => {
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

/** Server config (Supabase URL + anon key), cached so a pilot phone can boot offline. */
async function loadConfig() {
  try {
    const res = await fetch('/api/config');
    const cfg = await res.json();
    localStorage.setItem('bolkhata.config', JSON.stringify(cfg));
    return cfg;
  } catch {
    try { return JSON.parse(localStorage.getItem('bolkhata.config') || '{}'); } catch { return {}; }
  }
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

let llm = { on: false, model: null };

/** Parse with Gemini when the server has a key; otherwise (or on any failure) use the rules. */
async function parse(text) {
  const rules = parseRules(text, store.state);
  if (!llm.on) return rules;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    const res = await fetch('/api/parse', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: ctrl.signal,
      body: JSON.stringify({
        transcript: text,
        customers: store.state.customers.map((c) => ({ name: c.name, honorific: c.honorific })),
        items: store.state.items.map((i) => ({ name: i.name, aliases: i.aliases, unit: i.unit })),
      }),
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const out = await res.json();
    out.lang = rules.lang;
    // Keep whichever parse is more confident; rules win ties (they are deterministic).
    if (out.intent === 'unknown' || (out.confidence ?? 0) < Math.max(0.7, rules.confidence)) {
      return rules.confidence >= 0.7 ? rules : out;
    }
    return out;
  } catch {
    return rules;
  }
}

const engine = createEngine({ store, parse });

// ------------------------------------------------------------------ helpers
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = (ts) => new Date(ts).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const LANG_NAME = { en: 'English', ta: 'Tamil', hi: 'Hindi' };

let tab = 'home';
let detailId = null;
let lastReply = null;
let transcript = '';
let micState = 'idle';
let dictationWatcher = null;
let autoWindow = false; // true while the mic is open only for a short "sari / no" reply

const MIC_SVG = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z"/></svg>';

const TRY = [
  'Lakshmi akka, two kilo ponni rice, one Aavin milk, udhaar',
  'sari',
  'Ravi 500 kuduthaan',
  'Who owes more than two thousand?',
  'Lakshmi akka evvalavu baaki?',
  'Lechumi akka half kilo kadalai paruppu',
  'Selvam two kilo atta udhaar',
  'Cancel last entry',
  'Send reminder to Lakshmi akka',
];

// ------------------------------------------------------------------ voice
// A short audio clip is recorded with each new spoken command (when Gemini is on). If the browser's
// transcript parses with low confidence, the clip goes to /api/transcribe-parse instead.
// clipMode 'concurrent': record alongside recognition. 'retry': this phone cannot share the mic, so
// a low-confidence command gets "say again" and the next press records a clip only.
const clip = typeof MediaRecorder !== 'undefined' && navigator.mediaDevices ? createClipRecorder() : null;
let listenSource = 'earpiece';
let retryClipNext = false;
let clipOnly = false; // a retry-mode clip is recording without recognition
let clipOnlyTimer = null;
const clipMode = () => store.state.settings.clipMode || 'concurrent';
const uiLang = () => ({ 'ta-IN': 'ta', 'hi-IN': 'hi' }[store.state.settings.recogLang] || 'en');
const lowConfidence = (texts) => !texts.some((t) => t && parseRules(t, store.state).confidence >= 0.7);

/** Start listening for a new command (mic button, space bar or earpiece). */
function startListening(source = 'earpiece') {
  if (!recognizer || recognizer.active || clipOnly) return;
  stopSpeaking();
  beep();
  autoWindow = false;
  listenSource = source;
  if (retryClipNext && clip && llm.on) {
    retryClipNext = false;
    clipOnly = true;
    micState = 'listening'; paintMic();
    clip.start().then(() => { clipOnlyTimer = setTimeout(stopListening, 7000); })
      .catch(() => { clipOnly = false; micState = 'idle'; paintMic(); });
    return;
  }
  recognizer.start();
  if (clip && llm.on && engine.mode === 'idle' && clipMode() === 'concurrent') clip.start().catch(() => {});
}

function stopListening() {
  if (clipOnly) {
    clearTimeout(clipOnlyTimer);
    clipOnly = false;
    micState = 'processing'; paintMic();
    clip.stop().then(async (blob) => {
      const r = blob ? await transcribeParse(blob) : null;
      if (r && r.transcript) return run(r.transcript, [], true, listenSource, r);
      micState = 'idle';
      showReply({ status: 'error', ...say('sorry', uiLang()) }, true);
    });
    return;
  }
  if (recognizer && recognizer.active) recognizer.stop();
}

const isListening = () => clipOnly || Boolean(recognizer && recognizer.active);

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

async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Send a clip to Gemini for transcript + parse. Resolves null on any failure (rules stay in charge). */
async function transcribeParse(blob) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 9000);
    const res = await fetch('/api/transcribe-parse', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: ctrl.signal,
      body: JSON.stringify({
        audio: await blobToBase64(blob),
        mimeType: blob.type,
        customers: store.state.customers.map((c) => ({ name: c.name, honorific: c.honorific })),
        items: store.state.items.map((i) => ({ name: i.name, aliases: i.aliases, unit: i.unit })),
      }),
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const r = await res.json();
    r.lang = parseRules(r.transcript || '', store.state).lang;
    return r;
  } catch { return null; }
}

const recognizer = createRecognizer({
  getLang: () => store.state.settings.recogLang || 'en-IN',
  onInterim: (t) => { transcript = t; const el = $('#transcript'); if (el) { el.textContent = t || 'Listening…'; el.classList.toggle('empty', !t); } },
  onFinal: async (t, alts) => {
    const wasAuto = autoWindow;
    autoWindow = false;
    const blob = clip && clip.active ? await clip.stop() : null;
    if (!t && wasAuto) { micState = 'idle'; paintMic(); return; } // reply window closed in silence
    if (!wasAuto && engine.mode === 'idle' && llm.on && lowConfidence([t, ...alts])) {
      if (blob) {
        micState = 'processing'; paintMic();
        const r = await transcribeParse(blob);
        if (r && r.transcript) return run(r.transcript, [], true, listenSource, r);
      } else if (clip && clipMode() === 'retry') {
        retryClipNext = true;
        micState = 'idle';
        transcript = t;
        const lang = parseRules(t || '', store.state).lang || 'en';
        return showReply({ status: 'error', heard: t, ...say('sorry', lang) }, true);
      }
    }
    run(t, alts, true, listenSource);
  },
  onState: (st) => { micState = st; paintMic(); },
  onError: (err) => {
    micState = 'idle'; paintMic();
    if (autoWindow) { autoWindow = false; return; } // reply window lost the mic (e.g. Wispr Flow is recording): stay quiet
    if (err === 'audio-capture' && clip && clip.active) {
      // This phone cannot record and recognise at once: switch to retry mode for good.
      clip.abort();
      store.setSetting('clipMode', 'retry');
      showReply({ status: 'error', ...say('micBusy', uiLang()) }, true);
      return;
    }
    const msg = err === 'not-allowed' ? 'Microphone permission was denied. Allow it in the browser, or type below.'
      : err === 'network' ? 'Speech recognition needs internet. Type below meanwhile.' : `Mic error: ${err}`;
    showReply({ status: 'error', text: msg, en: msg, lang: 'en' }, false);
  },
});

function paintMic() {
  const mic = $('#mic');
  if (!mic) return;
  mic.classList.toggle('listening', micState === 'listening');
  mic.classList.toggle('processing', micState === 'processing');
  $('#mic-label').textContent = micState === 'listening' ? 'Listening… tap to finish' : micState === 'processing' ? 'Thinking…' : 'Tap to speak';
}

/**
 * Handle one utterance or typed command. `source` says how it arrived (earpiece | wispr | typed | chip);
 * the on-screen mic counts as 'earpiece' (the built-in speech mode).
 */
const serial = createSerial();
/** Commands are queued: one finishes (reply shown) before the next one starts. */
function run(...args) {
  return serial(() => runNow(...args));
}

async function runNow(text, alts = [], fromMic = false, source = fromMic ? 'earpiece' : 'typed', parsed = null) {
  if (!fromMic && recognizer && recognizer.active) { recognizer.abort(); autoWindow = false; }
  if (!fromMic && clip && clip.active) { clip.abort(); clipOnly = false; }
  transcript = text;
  let input = text;
  // If the top guess makes no sense, try the recogniser's other guesses before giving up.
  if (engine.mode === 'idle' && alts.length && parseRules(text, store.state).confidence < 0.7) {
    const better = alts.find((a) => parseRules(a, store.state).confidence >= 0.7);
    if (better) input = better;
  }
  micState = 'processing'; paintMic();
  lastSource = source;
  if (engine.mode === 'idle' && store.mode === 'pilot') store.addEvent({ type: 'command', source });
  const reply = await engine.handle(input, parsed ? { source, parsed } : { source });
  micState = 'idle';
  reply.heard = input;
  showReply(reply, true);
}

async function showReply(reply, voice) {
  lastReply = reply;
  if (tab === 'home') renderHome(); else render();
  if (reply.link && reply.status === 'info' && store.state.settings.autoOpenWa) {
    window.open(reply.link, '_blank', 'noopener');
  }
  if (voice && store.state.settings.speak !== false) {
    await speak(reply);
    // One short reply window after a question, so the owner can say "sari" without touching the phone.
    if (reply.status === 'pending' && store.state.settings.autoListen && recognizer && !recognizer.active && lastReply === reply) {
      beep(660);
      autoWindow = true;
      recognizer.start({ autoStopMs: 6000, continuous: false });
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

function setupCard() {
  if (store.mode !== 'pilot' || store.state.settings.onboarded) return '';
  const nc = store.state.customers.length;
  const ni = store.state.items.length;
  return `<section class="reply" id="setup"><span class="state">Set up your shop</span>
    <p class="main">Three quick steps. You can also do them later from Settings.</p>
    <div class="actions">
      ${contactsSupported() ? `<button class="btn" id="setup-contacts">1. Pick customers from contacts${nc ? ` (${nc})` : ''}</button>` : ''}
      <button class="btn ${ni ? 'secondary' : ''}" id="setup-items">${contactsSupported() ? '2' : '1'}. Add starter item list${ni ? ` (${ni})` : ''}</button>
    </div>
    <p class="note">Old dues: say "<b>Lakshmi akka old balance 1700</b>" and then when it is from ("12 November" or "3 maasam munnaadi").
      Prices: the first time an item is used, BolKhata asks its price once.</p>
    <p class="note" id="setup-msg"></p>
    <div class="actions"><button class="btn secondary" id="setup-done">Done with setup</button></div>
  </section>`;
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
function replyCard(r) {
  if (!r) {
    return `<section class="reply" id="reply"><span class="state">Ready</span>
      <p class="main">Tap the mic (or press the earpiece) and say: "Lakshmi akka, two kilo ponni rice, one Aavin milk, udhaar."</p></section>`;
  }
  const label = { saved: 'Saved', pending: 'Waiting for confirmation', info: 'Answer', error: 'Not understood' }[r.status] || '';
  let html = `<section class="reply ${r.status}" id="reply" data-status="${r.status}">
    <span class="state">${label}</span>
    <p class="main" id="reply-text">${esc(r.text)}</p>
    ${r.lang !== 'en' && r.en ? `<p class="sub">${esc(r.en)}</p>` : ''}`;

  if (r.draft && r.status === 'pending') {
    const d = r.draft;
    html += '<table class="lines">';
    if (d.kind === 'payment') {
      html += `<tr><td>Payment received</td><td class="r">-${rupees(d.total)}</td></tr>`;
    } else {
      for (const l of d.lines) {
        html += `<tr><td>${esc(formatQty(l.qty))} ${esc(unitLabel(l.unit, l.qty))} ${esc(l.name)} <small>@ ${rupees(l.price)}</small></td><td class="r">${rupees(l.amount)}</td></tr>`;
      }
      html += `<tr class="total"><td>This entry</td><td class="r">${rupees(d.total)}</td></tr>`;
    }
    html += `<tr><td>New balance · ${esc(d.customer)}</td><td class="r"><b>${rupees(d.balanceAfter)}</b></td></tr></table>`;
  }
  if (r.status === 'pending') {
    html += `<div class="actions"><button class="btn" data-say="yes">✓ Yes / Sari</button>
      <button class="btn secondary" data-say="no">✗ No</button>
      <button class="btn secondary" data-say="cancel">Cancel</button></div>`;
  }
  if (r.list && r.list.length) {
    html += '<table class="lines">' + r.list.map((c) =>
      `<tr><td><a href="#" data-open="${esc(c.id)}">${esc(c.name)}</a></td><td class="r">${rupees(c.balance)}</td></tr>`).join('') + '</table>';
  }
  if (r.link) {
    html += `<div class="actions"><a class="btn wa" href="${esc(r.link)}" target="_blank" rel="noopener">Open WhatsApp bill</a></div>`;
  }
  if (r.links && r.links.length) {
    html += '<div class="actions">' + r.links.map((l) =>
      `<a class="btn wa small" href="${esc(l.link)}" target="_blank" rel="noopener">${esc(l.name)} · ${rupees(l.balance)}</a>`).join('') + '</div>';
  }
  if (r.editable != null) {
    html += `<textarea class="edit-box" id="edit-box" aria-label="Edit what was heard">${esc(r.editable)}</textarea>
      ${r.chips && r.chips.length ? `<div class="chips">${r.chips.map((c, i) => `<button class="chip" data-chip="${i}">${esc(c.to)}</button>`).join('')}</div>` : ''}
      <div class="actions"><button class="btn" id="edit-run">Use this text</button></div>`;
  } else if (r.chips && r.chips.length) {
    html += `<div class="chips">${r.chips.map((c) => `<button class="chip" data-say="${esc(c.to)}">${esc(c.to)}</button>`).join('')}</div>`;
  }
  return html + '</section>';
}

let lastSource = null;
function renderHome() {
  // Keep the command box focused across re-renders in Wispr mode, so its bubble stays available.
  const keepFocus = document.activeElement?.id === 'typein' || lastSource === 'wispr';
  // Text dictated or typed while the previous command was being handled survives the re-render.
  const resume = dictationWatcher ? dictationWatcher.snapshot() : null;
  const recent = store.recentEntries(5);
  const totalDue = store.customersByDue().reduce((a, c) => a + Math.max(0, c.balance), 0);
  const noMic = !speechSupported;
  $('#view').innerHTML = `
    ${setupCard()}
    ${replyCard(lastReply)}
    ${noMic ? '<div class="warn">This browser has no speech recognition. Use Chrome on Android or desktop, or type below.</div>' : ''}
    <div class="mic-wrap">
      ${earpiece.supported && !noMic ? `<button class="btn earpiece-btn ${earpiece.armed ? 'armed' : ''}" id="shopday">${earpiece.armed ? '🎧 Earpiece ready · tap to stop' : 'Start shop day 🎧'}</button>` : ''}
      <button class="mic" id="mic" aria-label="Tap to speak">${MIC_SVG}<span id="mic-label">Tap to speak</span></button>
      <p class="mic-hint">Tap to talk, tap again to finish · ${esc(langLabel(store.state.settings.recogLang))}${ttsSupported ? '' : ' · no voice output on this browser'}</p>
      <div class="transcript ${transcript ? '' : 'empty'}" id="transcript">${esc(transcript || 'What you say appears here')}</div>
    </div>
    <form class="typebox" id="typeform" autocomplete="off">
      <input id="typein" type="text" inputmode="text" autocomplete="off" placeholder="Type, or dictate with Wispr Flow…" aria-label="Type or dictate a command">
      <button class="btn" type="submit">Go</button>
    </form>
    <div class="stats">
      <div class="stat"><div class="k">Today's credit</div><div class="v" id="today-credit">${rupees(store.todaysCredit())}</div></div>
      <div class="stat"><div class="k">Total due</div><div class="v" id="total-due">${rupees(totalDue)}</div></div>
    </div>
    <h2>Last 5 entries</h2>
    <div class="list" id="recent">${recent.length ? recent.map(entryRow).join('') : '<div class="empty-note">No entries yet today. Speak your first udhaar.</div>'}</div>
    <div class="try"><h2>Try saying</h2><div class="chips">${TRY.map((t) => `<button class="chip" data-say="${esc(t)}">${esc(t)}</button>`).join('')}</div></div>
  `;
  bindMic();
  paintMic();
  $('#shopday')?.addEventListener('click', toggleShopDay);
  bindSetup(renderHome);
  // Dictated text (Wispr Flow) submits itself after 700 ms of quiet; typed text waits for Enter / Go.
  if (dictationWatcher) dictationWatcher.dispose();
  dictationWatcher = createDictationWatcher({
    input: $('#typein'),
    onSubmit: (text, source) => run(text, [], false, source),
    pollMs: 250,
    resume,
  });
  $('#typeform').addEventListener('submit', (e) => {
    e.preventDefault();
    dictationWatcher.submit();
  });
  if (keepFocus) $('#typein').focus({ preventScroll: true });
  const editRun = $('#edit-run');
  if (editRun) editRun.addEventListener('click', () => run($('#edit-box').value));
  document.querySelectorAll('[data-chip]').forEach((b) => b.addEventListener('click', () => {
    const chip = lastReply.chips[Number(b.dataset.chip)];
    const box = $('#edit-box');
    const fixed = chip.from ? replaceWord(box.value, chip.from, chip.to) : null;
    box.value = fixed ?? `${box.value} ${chip.to}`.trim();
  }));
}

function entryRow(e) {
  const c = store.customer(e.customerId);
  const nm = c ? store.displayName(c) : 'Unknown';
  const what = e.type === 'payment' ? `Paid${e.method ? ' · ' + e.method : ''}`
    : e.type === 'opening' ? 'Opening balance'
      : (e.items || []).map((i) => `${formatQty(i.qty)} ${unitLabel(i.unit, i.qty)} ${i.name}`).join(', ');
  const sign = e.type === 'payment' ? '-' : '+';
  return `<div class="row click" data-open="${esc(e.customerId)}"><div><div class="t">${esc(nm)}</div>
    <div class="s">${esc(what)} · ${esc(fmtTime(e.ts))}</div></div>
    <div class="amt ${e.type === 'payment' ? 'payment' : 'credit'}">${sign}${rupees(e.amount)}</div></div>`;
}

const langLabel = (l) => ({ 'en-IN': 'English (India)', 'ta-IN': 'Tamil', 'hi-IN': 'Hindi' }[l] || l);

// ------------------------------------------------------------------ reminders
// One customer at a time; nothing is sent without the owner's tap (wa.me text, optional voice note via Web Share).
let reminders = null; // { list: dueCustomers(), i, voice: { [customerId]: File } }
const track = (type) => { if (store.mode === 'pilot') store.addEvent({ type }); };
const canShareFiles = () => {
  try { return Boolean(navigator.canShare && navigator.canShare({ files: [new File([''], 'bill.wav', { type: 'audio/wav' })] })); } catch { return false; }
};

function renderReminders() {
  const { list, i } = reminders;
  const item = list[i];
  if (!item) {
    $('#view').innerHTML = `<button class="back" id="back">← Customers</button>
      <div class="detail-head"><div class="t" style="font-size:20px;font-weight:750">All reminders done</div>
      <div class="s">${list.length} customer(s) in the queue.</div></div>`;
    $('#back').addEventListener('click', () => { reminders = null; renderCustomers(); });
    return;
  }
  const c = item.customer;
  const voiceReady = reminders.voice[c.id];
  const voiceOk = llm.on && canShareFiles();
  $('#view').innerHTML = `
    <button class="back" id="back">← Customers</button>
    <div class="detail-head">
      <div class="s">Reminder ${i + 1} of ${list.length}</div>
      <div class="t" style="font-size:22px;font-weight:750">${esc(store.displayName(c))}</div>
      <div class="big">${rupees(item.balance)}</div><div class="s">balance due · bill in ${esc(LANG_NAME[c.lang] || c.lang)}</div>
      <div class="actions">
        ${item.hasPhone
          ? `<a class="btn wa" id="rq-text" href="${esc(waLink(c.phone, buildBill(store, c)))}" target="_blank" rel="noopener">Send bill</a>
             ${voiceOk ? `<button class="btn secondary" id="rq-voice">${voiceReady ? 'Share voice note' : '+ Voice note'}</button>` : ''}`
          : '<button class="btn secondary" id="rq-add">Add number</button>'}
        <button class="btn secondary" id="rq-next">Next →</button>
      </div>
      <p class="note" id="rq-msg"></p>
    </div>`;
  $('#back').addEventListener('click', () => { reminders = null; renderCustomers(); });
  $('#rq-next').addEventListener('click', () => { reminders.i++; renderReminders(); });
  $('#rq-text')?.addEventListener('click', () => track('reminder_text'));
  $('#rq-add')?.addEventListener('click', () => { reminders = null; detailId = c.id; renderDetail(); });
  $('#rq-voice')?.addEventListener('click', async () => {
    const msg = $('#rq-msg');
    // Two taps: the first prepares the audio, the second shares it (sharing needs a fresh tap).
    if (!reminders.voice[c.id]) {
      msg.textContent = 'Preparing the voice note…';
      try {
        const res = await fetch('/api/tts', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text: buildBillSpeech(store, c), lang: c.lang }),
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        reminders.voice[c.id] = new File([await res.blob()], `bill-${c.name.replace(/\W+/g, '-')}.wav`, { type: 'audio/wav' });
        renderReminders();
        $('#rq-msg').textContent = 'Ready. Tap "Share voice note" and pick the customer in WhatsApp.';
      } catch {
        msg.textContent = 'Voice note is not available right now. The text bill still works.';
      }
      return;
    }
    try {
      await navigator.share({ files: [reminders.voice[c.id]] });
      track('reminder_voice');
      msg.textContent = 'Shared.';
    } catch { msg.textContent = 'Not shared.'; }
  });
}

// ------------------------------------------------------------------ customers
function renderCustomers() {
  if (reminders) return renderReminders();
  const list = store.customersByDue();
  const due = dueCustomers(store);
  $('#view').innerHTML = `
    ${due.length ? `<div class="actions" style="margin-bottom:10px"><button class="btn wa" id="send-reminders">Send reminders (${due.length})</button></div>` : ''}
    <h2>Customers · highest due first</h2>
    <div class="list">${list.map((c) => `
      <div class="row click" data-open="${esc(c.id)}"><div><div class="t">${esc(store.displayName(c))}</div>
      <div class="s">${esc(c.phone || 'no phone')} · ${esc(LANG_NAME[c.lang] || c.lang)}</div></div>
      <div class="amt credit">${rupees(c.balance)}</div></div>`).join('')}</div>
    <h2>Add customer</h2>
    <form id="addcust" class="list" style="padding:14px">
      <div class="field"><label for="nc-name">Name</label><input id="nc-name" required placeholder="e.g. Selvam"></div>
      <div class="field"><label for="nc-hon">Honorific (optional)</label><input id="nc-hon" placeholder="akka / anna / bhaiya / didi"></div>
      <div class="field"><label for="nc-phone">Phone</label><input id="nc-phone" inputmode="tel" placeholder="10-digit mobile"></div>
      <div class="field"><label for="nc-lang">Bill language</label><select id="nc-lang"><option value="ta">Tamil</option><option value="hi">Hindi</option><option value="en">English</option></select></div>
      <button class="btn" type="submit">Add customer</button>
    </form>`;
  $('#send-reminders')?.addEventListener('click', () => { reminders = { list: dueCustomers(store), i: 0, voice: {} }; renderReminders(); });
  $('#addcust').addEventListener('submit', (e) => {
    e.preventDefault();
    store.addCustomer({ name: $('#nc-name').value.trim(), honorific: $('#nc-hon').value.trim().toLowerCase(), phone: $('#nc-phone').value.replace(/\D/g, ''), lang: $('#nc-lang').value });
    renderCustomers();
  });
}

function renderDetail() {
  const c = store.customer(detailId);
  if (!c) { detailId = null; return renderCustomers(); }
  const entries = store.entriesFor(c.id);
  const bal = store.balance(c.id);
  $('#view').innerHTML = `
    <button class="back" id="back">← Customers</button>
    <div class="detail-head">
      <div class="t" style="font-size:22px;font-weight:750">${esc(store.displayName(c))}</div>
      <div class="s">${esc(c.phone || 'no phone')} · bills in ${esc(LANG_NAME[c.lang] || c.lang)}</div>
      <div class="big">${rupees(bal)}</div><div class="s">balance due</div>
      <div class="actions">
        ${bal > 0 && c.phone ? `<a class="btn wa" data-track="reminder_text" href="${esc(waLink(c.phone, buildBill(store, c)))}" target="_blank" rel="noopener">WhatsApp reminder</a>` : ''}
      </div>
    </div>
    <h2>Entries and payments</h2>
    <div class="list">${entries.map((e) => `
      <div class="row"><div><div class="t">${e.type === 'payment' ? 'Payment' + (e.method ? ' · ' + esc(e.method) : '') : e.type === 'opening' ? 'Opening balance' : 'Credit'}</div>
        <div class="s">${esc(fmtTime(e.ts))}</div>
        ${(e.items || []).map((i) => `<div class="s">• ${esc(formatQty(i.qty))} ${esc(unitLabel(i.unit, i.qty))} ${esc(i.name)} × ${rupees(i.price)} = ${rupees(i.amount)}</div>`).join('')}
      </div><div class="amt ${e.type === 'payment' ? 'payment' : 'credit'}">${e.type === 'payment' ? '-' : '+'}${rupees(e.amount)}</div></div>`).join('') || '<div class="empty-note">No entries</div>'}</div>
    <h2>Edit</h2>
    <form id="editcust" class="list" style="padding:14px">
      <div class="field"><label for="ec-phone">Phone</label><input id="ec-phone" inputmode="tel" value="${esc(c.phone)}"></div>
      <div class="field"><label for="ec-lang">Bill language</label><select id="ec-lang">${['ta', 'hi', 'en'].map((l) => `<option value="${l}" ${c.lang === l ? 'selected' : ''}>${LANG_NAME[l]}</option>`).join('')}</select></div>
      <button class="btn" type="submit">Save</button>
    </form>`;
  $('#back').addEventListener('click', () => { detailId = null; renderCustomers(); });
  document.querySelector('[data-track]')?.addEventListener('click', (e) => track(e.currentTarget.dataset.track));
  $('#editcust').addEventListener('submit', (e) => {
    e.preventDefault();
    store.updateCustomer(c.id, { phone: $('#ec-phone').value.replace(/\D/g, ''), lang: $('#ec-lang').value });
    renderDetail();
  });
}

// ------------------------------------------------------------------ prices
function renderPrices() {
  const units = ['kg', 'litre', 'packet', 'piece'];
  $('#view').innerHTML = `
    <h2>Price list</h2>
    ${store.state.items.some((i) => i.priceStatus === 'unconfirmed') ? `<p class="note">${store.state.items.filter((i) => i.priceStatus === 'unconfirmed').length} item(s) have no price yet. Fill them here, or BolKhata asks the first time each is used.</p>` : ''}
    <p class="note">Aliases are the words people actually say: Tamil, Hindi, English or brand names. Changes save instantly.</p>
    <div class="list" id="prices">${store.state.items.map((it) => `
      <div class="price-row" data-id="${esc(it.id)}">
        <input class="name" data-f="name" value="${esc(it.name)}" aria-label="Item name">
        <input data-f="price" type="number" min="0" step="0.5" value="${esc(it.price)}" placeholder="price?" aria-label="Price">
        <input class="aliases" data-f="aliases" value="${esc((it.aliases || []).join(', '))}" aria-label="Aliases" placeholder="aliases, comma separated">
        <div class="meta"><select data-f="unit" aria-label="Unit">${units.map((u) => `<option ${u === it.unit ? 'selected' : ''}>${u}</option>`).join('')}</select>
          <span class="note">${it.priceStatus === 'unconfirmed' ? `<b>price not set</b> · per ${esc(it.unit)}` : `₹${esc(it.price)} per ${esc(it.unit)}`}</span>
          <button class="btn danger small" data-del="${esc(it.id)}" aria-label="Delete ${esc(it.name)}">Delete</button></div>
      </div>`).join('')}</div>
    <h2>Add item</h2>
    <form id="additem" class="list" style="padding:14px">
      <div class="field"><label for="ni-name">Item</label><input id="ni-name" required placeholder="e.g. Kadalai paruppu"></div>
      <div class="field"><label for="ni-alias">Aliases</label><input id="ni-alias" placeholder="chana dal, bengal gram"></div>
      <div class="field"><label for="ni-unit">Unit</label><select id="ni-unit">${units.map((u) => `<option>${u}</option>`).join('')}</select></div>
      <div class="field"><label for="ni-price">Price (₹)</label><input id="ni-price" type="number" min="0" step="0.5" required></div>
      <button class="btn" type="submit">Add item</button>
    </form>`;
  $('#prices').addEventListener('change', (e) => {
    const row = e.target.closest('.price-row');
    const f = e.target.dataset.f;
    if (!row || !f) return;
    let v = e.target.value;
    if (f === 'price') {
      const p = Number(v);
      if (p > 0) store.confirmPrice(row.dataset.id, p);
      renderPrices();
      return;
    }
    if (f === 'aliases') v = v.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
    store.updateItem(row.dataset.id, { [f]: v });
    renderPrices();
  });
  $('#prices').addEventListener('click', (e) => {
    const id = e.target.dataset.del;
    if (id && confirm('Delete this item?')) { store.removeItem(id); renderPrices(); }
  });
  $('#additem').addEventListener('submit', (e) => {
    e.preventDefault();
    store.addItem({
      name: $('#ni-name').value.trim(),
      aliases: $('#ni-alias').value.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean),
      unit: $('#ni-unit').value, price: $('#ni-price').value,
    });
    renderPrices();
  });
}

// ------------------------------------------------------------------ settings
function renderSettings() {
  const st = store.state.settings;
  $('#view').innerHTML = `
    <h2>Recognition language</h2>
    <div class="list" style="padding:14px">
      <div class="field"><label for="s-lang">Speech recognition</label>
        <select id="s-lang">${['en-IN', 'ta-IN', 'hi-IN'].map((l) => `<option value="${l}" ${st.recogLang === l ? 'selected' : ''}>${langLabel(l)} (${l})</option>`).join('')}</select></div>
      <p class="note">en-IN handles mixed Tanglish/Hinglish best. ta-IN and hi-IN return native script, which BolKhata transliterates before parsing.</p>
    </div>
    <h2>Voice</h2>
    <div class="list">
      <label class="toggle">Speak replies aloud <input type="checkbox" id="s-speak" ${st.speak !== false ? 'checked' : ''}></label>
      <label class="toggle">Listen for "sari / no" after a question <input type="checkbox" id="s-auto" ${st.autoListen ? 'checked' : ''}></label>
      <label class="toggle">Open WhatsApp automatically for reminders <input type="checkbox" id="s-wa" ${st.autoOpenWa ? 'checked' : ''}></label>
    </div>
    <p class="note">Voices on this device: Tamil ${hasVoice('ta') ? '✓' : '✗ (English fallback)'} · Hindi ${hasVoice('hi') ? '✓' : '✗ (English fallback)'} · Mic ${speechSupported ? '✓' : '✗'}</p>
    <h2>Shop</h2>
    <div class="list" style="padding:14px"><div class="field"><label for="s-shop">Shop name on WhatsApp bills</label><input id="s-shop" value="${esc(st.shopName || '')}"></div></div>
    <h2>AI parser</h2>
    <div class="list" style="padding:14px">
      <p class="note" id="llm-status">${llm.on ? `Gemini (<code>${esc(llm.model)}</code>) parses transcripts. Rules take over automatically if it fails or is slow.` : 'Gemini key not set: using the built-in rule-based parser (works offline from the AI, no cost). Set <code>GEMINI_API_KEY</code> on the server to enable LLM parsing.'}</p>
    </div>
    ${shopCard()}
    <h2>Data</h2>
    <div class="list" style="padding:14px">
      <p class="note">${store.mode === 'pilot' ? 'Saved on this phone first, then backed up to the BolKhata server when online.' : 'Demo: all data stays on this phone (localStorage).'}</p>
      <div class="actions"><button class="btn secondary" id="s-export">Export backup</button>${store.mode === 'demo' ? '<button class="btn danger" id="s-reset">Reset demo data</button>' : ''}</div>
    </div>`;
  bindShopCard();
  $('#s-lang').addEventListener('change', (e) => store.setSetting('recogLang', e.target.value));
  $('#s-speak').addEventListener('change', (e) => store.setSetting('speak', e.target.checked));
  $('#s-auto').addEventListener('change', (e) => store.setSetting('autoListen', e.target.checked));
  $('#s-wa').addEventListener('change', (e) => store.setSetting('autoOpenWa', e.target.checked));
  $('#s-shop').addEventListener('change', (e) => store.setSetting('shopName', e.target.value.trim()));
  $('#s-export').addEventListener('click', () => {
    const blob = new Blob([store.exportJSON()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `bolkhata-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  });
  $('#s-reset')?.addEventListener('click', () => {
    if (!confirm('Reset all customers, prices and entries to the demo data?')) return;
    store.reset();
    store.state.settings.shopName = 'Annai Stores';
    store.state.settings.autoListen = true;
    engine.reset();
    lastReply = null; transcript = '';
    renderSettings();
  });
}

// ------------------------------------------------------------------ shop sign-in
const LOGIN_ERRORS = {
  'wrong-pin': 'Wrong shop code or PIN.',
  locked: 'Too many tries. Wait 15 minutes and try again.',
  'not-a-shop': 'This account is not a shop account.',
  'bad-request': 'Shop code is 3–12 letters or digits; PIN is 4 digits.',
  offline: 'No internet. Sign-in needs a connection once.',
  unavailable: 'Shop sign-in is not available on this server yet.',
};

function shopCard() {
  if (store.mode === 'pilot') {
    const pending = sync ? sync.status.pending : 0;
    return `<h2>Setup</h2><div class="list" style="padding:14px">
      <div class="actions">${contactsSupported() ? '<button class="btn secondary" id="setup-contacts">Pick customers from contacts</button>' : ''}
      <button class="btn secondary" id="setup-items">Add starter item list</button></div><p class="note" id="setup-msg"></p></div>
      <h2>Shop</h2><div class="list" style="padding:14px">
      <p class="note">Signed in as a pilot shop. ${pending ? `${pending} change(s) waiting to sync.` : 'Everything is synced.'}</p>
      <div class="actions"><button class="btn secondary" id="s-sync">Sync now</button><button class="btn secondary" id="s-logout">Sign out</button></div></div>`;
  }
  return `<h2>Shop sign-in</h2>
    <form id="s-login" class="list" style="padding:14px" autocomplete="off">
      <p class="note">Pilot shops: sign in with the shop code and PIN from your BolKhata field staff.</p>
      <div class="field"><label for="s-code">Shop code</label><input id="s-code" autocapitalize="none" required></div>
      <div class="field"><label for="s-pin">PIN</label><input id="s-pin" type="password" inputmode="numeric" maxlength="4" required></div>
      <p class="note" id="s-login-msg"></p>
      <button class="btn" type="submit">Sign in</button>
    </form>`;
}

function bindShopCard() {
  bindSetup(renderSettings);
  $('#s-login')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('#s-login-msg');
    msg.textContent = 'Signing in…';
    try {
      const s = await login($('#s-code').value.trim().toLowerCase(), $('#s-pin').value.trim());
      saveSession(localStorage, s);
      location.reload();
    } catch (err) {
      msg.textContent = LOGIN_ERRORS[err.message] || 'Sign-in failed.';
    }
  });
  $('#s-sync')?.addEventListener('click', async () => { await sync.syncNow(); renderSettings(); });
  $('#s-logout')?.addEventListener('click', () => {
    const pending = sync ? sync.status.pending : 0;
    if (!confirm(pending ? `${pending} change(s) have not synced yet. They stay on this phone and sync after you sign in again. Sign out?` : 'Sign out of this shop?')) return;
    sync && sync.stop();
    logout(localStorage);
    location.reload();
  });
}

// ------------------------------------------------------------------ routing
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
  if (clip && clip.active) { clip.abort(); clipOnly = false; micState = 'idle'; }
  render();
});

// Delegated clicks: spoken-command chips, yes/no buttons, customer links.
document.getElementById('view').addEventListener('click', (e) => {
  const say = e.target.closest('[data-say]');
  if (say) { e.preventDefault(); stopSpeaking(); run(say.dataset.say, [], false, 'chip'); return; }
  const open = e.target.closest('[data-open]');
  if (open) { e.preventDefault(); detailId = open.dataset.open; tab = 'customers'; render(); }
});

fetch('/api/health').then((r) => r.json()).then((h) => {
  llm = { on: h.llm === 'gemini', model: h.model };
  const badge = $('#engine-badge');
  badge.textContent = llm.on ? 'Gemini + rules' : 'rules · no key';
  badge.classList.toggle('on', llm.on);
  if (tab === 'settings') renderSettings();
}).catch(() => {});

render();
paintSync();
paintPersist();

// Keep the app shell available offline (service workers need localhost or HTTPS).
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

// Expose for automated browser tests and debugging.
window.bolkhata = { store, engine, run, sync };
