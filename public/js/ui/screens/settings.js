// Settings screen: recognition language, voice, shop name, AI parser status, shop sign-in (or the pilot
// shop's setup and sync), and data export/reset. The view is pure (vm → html); bindSettings attaches the
// same listeners as before, scoped to `root`, with sign-in, sync and reset supplied by app.js.

import { esc, langLabel, fmtTime } from '../dom.js';
import { THEMES } from '../theme.js';

const THEME_LABELS = { system: 'Same as phone', light: 'Light', dark: 'Dark' };

export const LOGIN_ERRORS = {
  'wrong-pin': 'Wrong shop code or PIN.',
  locked: 'Too many tries. Wait 15 minutes and try again.',
  'not-a-shop': 'This account is not a shop account.',
  'bad-request': 'Shop code is 3–12 letters or digits; PIN is 4 digits.',
  offline: 'No internet. Sign-in needs a connection once.',
  unavailable: 'Shop sign-in is not available on this server yet.',
};

/** @param {{ store: any, pendingSync: number, contactsSupported: boolean }} vm */
export function shopCard({ store, pendingSync, contactsSupported }) {
  if (store.mode === 'pilot') {
    const pending = pendingSync;
    return `<h2>Setup</h2><div class="list" style="padding:14px">
      <div class="actions">${contactsSupported ? '<button class="btn secondary" id="setup-contacts">Pick customers from contacts</button>' : ''}
      <button class="btn secondary" id="setup-items">Add starter item list</button></div><p class="note" id="setup-msg"></p></div>
      <h2>Shop</h2><div class="list" style="padding:14px">
      <p class="note">Signed in as a pilot shop. ${pending ? `${pending} change(s) waiting to sync.` : 'Everything is synced.'}</p>
      <div class="actions"><button class="btn secondary" id="s-sync">Sync now</button><button class="btn secondary" id="s-logout">Sign out</button></div></div>`;
  }
  return `<h2>Shop sign-in</h2>
    <form id="s-login" class="list" style="padding:14px" autocomplete="off">
      <p class="note">Pilot shops: sign in with the shop code and PIN from your Munshi field staff.</p>
      <div class="field"><label for="s-code">Shop code</label><input id="s-code" autocapitalize="none" required></div>
      <div class="field"><label for="s-pin">PIN</label><input id="s-pin" type="password" inputmode="numeric" maxlength="4" required></div>
      <p class="note" id="s-login-msg"></p>
      <button class="btn" type="submit">Sign in</button>
    </form>`;
}

/** "Install Munshi" (Chrome offers it), the iPhone steps, or nothing (installed, or no way to install). */
export function installCard(install) {
  if (install === 'prompt') {
    return `<h2>App</h2><div class="list" style="padding:14px">
      <p class="note">Put Munshi on the home screen: it opens like an app and works with no signal.</p>
      <div class="actions"><button class="btn" id="s-install">Install Munshi</button></div></div>`;
  }
  if (install === 'ios') {
    return `<h2>App</h2><div class="list" style="padding:14px">
      <p class="note">To put Munshi on the home screen: tap Share, then Add to Home Screen.</p></div>`;
  }
  return '';
}

/**
 * @param {{ store: any, llm: { on: boolean, model: string|null, skipping?: boolean, stt?: 'gemini'|'groq'|'off',
 *     voiceSkipping?: boolean, voice?: { spoken: number, cloud: number, medianMs: number|null, fallbackRate: number|null } },
 *   voices: { ta: boolean, hi: boolean },
 *   speechSupported: boolean, contactsSupported: boolean, pendingSync: number,
 *   install?: 'prompt'|'ios'|'installed'|'unsupported', missed?: Array<{ ts: number, heard: string, mode: string }> }} vm
 */
export function settingsView({ store, llm, voices, speechSupported, contactsSupported, pendingSync, install, missed = [] }) {
  const st = store.state.settings;
  return `
    ${installCard(install)}
    <h2>Recognition language</h2>
    <div class="list" style="padding:14px">
      <div class="field"><label for="s-lang">Speech recognition</label>
        <select id="s-lang">${['en-IN', 'ta-IN', 'hi-IN'].map((l) => `<option value="${l}" ${st.recogLang === l ? 'selected' : ''}>${langLabel(l)} (${l})</option>`).join('')}</select></div>
      <p class="note">en-IN handles mixed Tanglish/Hinglish best. ta-IN and hi-IN return native script, which Munshi transliterates before parsing.</p>
    </div>
    <h2>Voice</h2>
    <div class="list">
      <label class="toggle">Speak replies aloud <input type="checkbox" id="s-speak" ${st.speak !== false ? 'checked' : ''}></label>
      <label class="toggle">Listen for "sari / no" after a question <input type="checkbox" id="s-auto" ${st.autoListen ? 'checked' : ''}></label>
      <label class="toggle"><span>Answer while Munshi is speaking<br><small class="note">Always on with the earpiece. On the speaker, try it in a quiet moment first.</small></span> <input type="checkbox" id="s-barge" ${st.bargeIn ? 'checked' : ''}></label>
      <label class="toggle">Open WhatsApp automatically for reminders <input type="checkbox" id="s-wa" ${st.autoOpenWa ? 'checked' : ''}></label>
      <label class="toggle">Large text (this phone only) <input type="checkbox" id="s-large" ${st.largeText ? 'checked' : ''}></label>
    </div>
    <h2>Look</h2>
    <div class="list" style="padding:14px">
      <div class="field"><label for="s-theme">Theme (this phone only)</label>
        <select id="s-theme">${THEMES.map((t) => `<option value="${t}" ${(st.theme || 'system') === t ? 'selected' : ''}>${THEME_LABELS[t]}</option>`).join('')}</select></div>
      <p class="note">Dark is easier on the eyes at night and saves battery on many phones.</p>
    </div>
    <p class="note">Voices on this device: Tamil ${voices.ta ? '✓' : '✗ (English fallback)'} · Hindi ${voices.hi ? '✓' : '✗ (English fallback)'} · Mic ${speechSupported ? '✓' : '✗'}</p>
    ${missedCard(missed)}
    <h2>Shop</h2>
    <div class="list" style="padding:14px"><div class="field"><label for="s-shop">Shop name on WhatsApp bills</label><input id="s-shop" value="${esc(st.shopName || '')}"></div></div>
    <h2>Voice understanding</h2>
    <div class="list" style="padding:14px">
      <p class="note" id="llm-status">${llm.on ? 'Smart understanding is on. If the internet is slow, Munshi still understands you on this phone.' : 'Munshi understands you on this phone, even without internet.'}</p>
      ${hearingField(st, llm)}
      <details class="team"><summary>For the Munshi team</summary>
        <p class="note">${llm.on ? `Gemini (<code>${esc(llm.model)}</code>) parses transcripts. Rules take over automatically if it fails or is slow.${llm.skipping ? ' <strong>Slow network: offline understanding for now</strong> (Gemini is skipped for 5 minutes after two failures in a row, or on 2G).' : ''}` : 'Gemini key not set: using the built-in rule-based parser (no cost). Set <code>GEMINI_API_KEY</code> on the server to enable LLM parsing.'}</p>
        ${hearingTeamNote(st, llm)}
      </details>
    </div>
    ${shopCard({ store, pendingSync, contactsSupported })}
    <h2>Data</h2>
    <div class="list" style="padding:14px">
      <p class="note">${store.mode === 'pilot' ? 'Saved on this phone first, then backed up to the Munshi server when online.' : 'Demo: all data stays on this phone.'}</p>
      <p class="note">Today's chat with Munshi stays on this phone only and starts fresh each morning. Clearing it changes no entry.</p>
      <div class="actions"><button class="btn secondary" id="s-chat-clear">Clear today's chat</button><button class="btn secondary" id="s-export">Export backup</button>${store.mode === 'demo' ? '<button class="btn danger" id="s-reset">Reset demo data</button>' : ''}</div>
    </div>`;
}

const EAR_LABELS = { gemini: 'Gemini audio', groq: 'Groq Whisper' };

/**
 * "Hearing": whether spoken commands go to the cloud ear (accurate, needs data) or stay on the phone's recogniser.
 * Shown only when the server has a cloud ear. Phone-only setting `voiceEngine`: 'cloud' (default) | 'phone'.
 * @param {any} st @param {{ stt?: string }} llm
 */
export function hearingField(st, llm) {
  if (!llm.stt || llm.stt === 'off') return '';
  const v = st.voiceEngine === 'phone' ? 'phone' : 'cloud';
  return `<div class="field"><label for="s-hearing">Hearing (this phone only)</label>
        <select id="s-hearing"><option value="cloud" ${v === 'cloud' ? 'selected' : ''}>Accurate (online)</option><option value="phone" ${v === 'phone' ? 'selected' : ''}>Phone first (less data)</option></select></div>
      <p class="note">Accurate sends each spoken command to Munshi's server to hear names and numbers better. Phone first uses this phone's own speech recognition and asks the server only when it is unsure.</p>`;
}

/** @param {any} st @param {{ stt?: string, voiceSkipping?: boolean, voice?: any }} llm */
function hearingTeamNote(st, llm) {
  if (!llm.stt || llm.stt === 'off') return '';
  const v = llm.voice;
  const pct = (r) => `${Math.round(r * 100)}%`;
  const stats = v && v.spoken ? ` Spoken commands on this phone: ${v.spoken}, heard by the cloud: ${v.cloud}${v.medianMs != null ? `, median ${(v.medianMs / 1000).toFixed(1)} s` : ''}${v.fallbackRate != null ? `, fell back to the phone: ${pct(v.fallbackRate)}` : ''}.` : '';
  return `<p class="note">Cloud ear: ${esc(EAR_LABELS[llm.stt] || llm.stt)}${st.voiceEngine === 'phone' ? ' (only when the phone is unsure)' : ' (every spoken command; Chrome answers if it is slow or offline)'}.${llm.voiceSkipping ? ' <strong>Slow network: phone recognition for now</strong> (5 minutes).' : ''}${stats}</p>`;
}

/**
 * "Not understood": what Munshi heard when it said "Sorry, say again" (this phone only), newest first.
 * @param {Array<{ ts: number, heard: string, mode: string }>} missed
 */
export function missedCard(missed) {
  if (!missed.length) return '';
  const rows = missed.slice(0, 5).map((m) => `<li><span class="sub">${esc(fmtTime(m.ts))}${m.mode !== 'idle' ? ` · ${esc(m.mode)}` : ''}</span> “${esc(m.heard || '…')}”</li>`).join('');
  return `
    <h2>Not understood (${missed.length})</h2>
    <div class="list" style="padding:14px">
      <ul class="missed">${rows}</ul>
      <p class="note">Kept on this phone only. Copy them for the Munshi team to teach the parser.</p>
      <div class="actions"><button class="btn secondary" id="s-missed-copy">Copy</button><button class="btn secondary" id="s-missed-clear">Clear</button></div>
    </div>`;
}

/**
 * @param {ParentNode} root
 * @param {{ store: any, bindSetup: () => void, signIn: (code: string, pin: string) => Promise<void>,
 *   syncNow: () => Promise<void>, pendingSync: () => number, signOut: () => void, resetDemo: () => void,
 *   rerender: () => void, confirm: (message: string) => boolean, applyLook?: () => void,
 *   installApp?: () => Promise<unknown>, missedJsonl?: () => string, clearMissed?: () => void,
 *   clearChat?: () => void }} deps
 */
export function bindSettings(root, { store, bindSetup, signIn, syncNow, pendingSync, signOut, resetDemo, rerender, confirm, applyLook = () => {}, installApp = async () => null, missedJsonl = () => '', clearMissed = () => {}, clearChat = () => {} }) {
  const $ = (sel) => /** @type {any} */ (root.querySelector(sel));
  bindSetup();
  $('#s-install')?.addEventListener('click', async () => { await installApp(); rerender(); });
  $('#s-login')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('#s-login-msg');
    msg.textContent = 'Signing in…';
    try {
      await signIn($('#s-code').value.trim().toLowerCase(), $('#s-pin').value.trim());
    } catch (err) {
      msg.textContent = LOGIN_ERRORS[err.message] || 'Sign-in failed.';
    }
  });
  $('#s-sync')?.addEventListener('click', async () => { await syncNow(); rerender(); });
  $('#s-logout')?.addEventListener('click', () => {
    const pending = pendingSync();
    if (!confirm(pending ? `${pending} change(s) have not synced yet. They stay on this phone and sync after you sign in again. Sign out?` : 'Sign out of this shop?')) return;
    signOut();
  });
  $('#s-lang').addEventListener('change', (e) => store.setSetting('recogLang', e.target.value));
  $('#s-speak').addEventListener('change', (e) => store.setSetting('speak', e.target.checked));
  $('#s-auto').addEventListener('change', (e) => store.setSetting('autoListen', e.target.checked));
  $('#s-barge')?.addEventListener('change', (e) => store.setSetting('bargeIn', e.target.checked));
  $('#s-hearing')?.addEventListener('change', (e) => { store.setSetting('voiceEngine', e.target.value); rerender(); });
  $('#s-wa').addEventListener('change', (e) => store.setSetting('autoOpenWa', e.target.checked));
  $('#s-large').addEventListener('change', (e) => { store.setSetting('largeText', e.target.checked); applyLook(); });
  $('#s-theme')?.addEventListener('change', (e) => { store.setSetting('theme', e.target.value); applyLook(); });
  $('#s-shop').addEventListener('change', (e) => store.setSetting('shopName', e.target.value.trim()));
  $('#s-export').addEventListener('click', () => {
    const blob = new Blob([store.exportJSON()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `munshi-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  });
  $('#s-missed-copy')?.addEventListener('click', async (e) => {
    try { await navigator.clipboard.writeText(missedJsonl()); e.target.textContent = 'Copied'; } catch { e.target.textContent = 'Copy failed'; }
  });
  $('#s-missed-clear')?.addEventListener('click', () => { clearMissed(); rerender(); });
  $('#s-chat-clear')?.addEventListener('click', () => {
    if (!confirm("Clear today's chat on this phone? Entries are not changed.")) return;
    clearChat();
    rerender();
  });
  $('#s-reset')?.addEventListener('click', () => {
    if (!confirm('Reset all customers, prices and entries to the demo data?')) return;
    resetDemo();
    applyLook(); // the reset clears phone-only look settings such as Large text and Theme
    rerender();
  });
}
