// The home screen as a chat with Munshi: the thread (views/chat.js), a row of chips and the composer.
// Pure views: the voice, dictation and focus wiring stays in app.js.

import { esc, fmtTime, langLabel } from '../dom.js';
import { rupees, lineLabel } from '../../numbers.js';
import { YES_NO_MODES } from './reply.js';
import { ICONS } from '../icons.js';
import { recentCustomers } from '../../core/insights.js';
import { threadView, todayPanel } from './chat.js';

export { setupCard, chaseCard, TONE_LABEL } from './chat.js';

/** A pilot shop with this many real entries no longer needs the examples once the day's chat has begun. */
export const EXAMPLES_FOLD_AT = 10;

export const MIC_SVG = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z"/></svg>';

/**
 * What the big mic button says. `replyWindow`: the mic opened by itself for a short answer after a question
 * (app.js, 6 s); `pending`: a question is waiting and the mic is off, so the owner taps to answer.
 * @param {{ state: string, replyWindow?: boolean, mode?: string, pending?: boolean }} m
 */
export function micLabel({ state, replyWindow = false, mode = '', pending = false }) {
  if (state === 'processing') return 'Thinking…';
  if (state === 'slow') return 'Still checking… slow internet';
  if (state === 'listening') {
    if (!replyWindow) return 'Listening… tap to finish';
    return YES_NO_MODES.has(mode) ? 'Listening for yes / no…' : 'Listening for your answer…';
  }
  return pending ? 'Tap to answer' : 'Tap to speak';
}

/** Example phrases shown as chips after "Try saying". */
export const TRY = [
  'Lakshmi akka, two kilo ponni rice, one Aavin milk, udhaar',
  'sari',
  'Ravi 500 kuduthaan',
  'Who owes more than two thousand?',
  'Lakshmi akka evvalavu baaki?',
  'Lechumi akka half kilo kadalai paruppu',
  'Selvam two kilo atta udhaar',
  'Cancel last entry',
  'Send reminder to Lakshmi akka',
  'Who should I chase today?',
];

/** One row of "Last 5 entries". */
export function entryRow(store, e) {
  const c = store.customer(e.customerId);
  const nm = c ? store.displayName(c) : 'Unknown';
  const what = e.type === 'payment' ? `Paid${e.method ? ' · ' + e.method : ''}`
    : e.type === 'opening' ? 'Opening balance'
      : (e.items || []).map(lineLabel).join(', ');
  const sign = e.type === 'payment' ? '-' : '+';
  return `<a class="row click" href="#" data-open="${esc(e.customerId)}"><div><div class="t">${esc(nm)}</div>
    <div class="s">${esc(what)} · ${esc(fmtTime(e.ts))}</div></div>
    <div class="amt ${e.type === 'payment' ? 'payment' : 'credit'}">${sign}${rupees(e.amount)}</div></a>`;
}

/** The row above the composer: "Start shop day", recent customers, and example phrases while they help. */
export function chipRow({ store, speechSupported, earpiece, messages = [] }) {
  const recentCust = recentCustomers(store);
  const ownEntries = store.state.entries.filter((e) => e.type !== 'opening' && !e.voidedAt).length;
  const examples = store.mode !== 'pilot' || ownEntries < EXAMPLES_FOLD_AT || !messages.length;
  const shopDay = earpiece.supported && speechSupported
    ? `<button class="chip shopday${earpiece.armed ? ' armed' : ''}" id="shopday" type="button">${ICONS.earpiece}${earpiece.armed ? 'Earpiece ready · tap to stop' : 'Start shop day'}</button>` : '';
  const recent = recentCust.map((c) => `<button class="chip person" type="button" data-prefill="${esc(c.name)} ">${esc(c.name)}</button>`).join('');
  const tries = examples ? `<span class="chips-label">Try saying</span>${TRY.map((t) => `<button class="chip" data-say="${esc(t)}">${esc(t)}</button>`).join('')}` : '';
  return `${shopDay}${recent}${tries}`;
}

/**
 * The home screen: today's conversation with Munshi, then the composer (type or dictate, the mic, voice mode).
 * @param {{ store: any, messages?: any[], engineMode?: string, transcript?: string, micState?: string,
 *   contactsSupported: boolean, speechSupported: boolean, ttsSupported: boolean,
 *   earpiece: { supported: boolean, armed: boolean }, now?: number, reply?: any, wide?: boolean }} vm
 *   `wide` (app/layout.js): the chat and composer on the left, the Today panel on the right.
 */
export function homeView(vm) {
  const { store, messages = [], speechSupported, ttsSupported } = vm;
  const noMic = !speechSupported;
  const html = `
    <div class="thread" id="thread" aria-live="off">${threadView(vm)}</div>
    <div class="composer" id="composer">
      ${noMic ? '<div class="warn">This browser has no speech recognition. Use Chrome on Android or desktop, or type below.</div>' : ''}
      <div class="chiprow" id="chiprow">${chipRow({ ...vm, messages })}</div>
      <form class="typebox" id="typeform" autocomplete="off">
        <input id="typein" type="text" inputmode="text" autocomplete="off" placeholder="Message Munshi…" aria-label="Type or dictate a command">
        <button class="btn send" type="submit" aria-label="Send">${ICONS.send}</button>
        <button class="mic" id="mic" type="button" aria-label="Tap to speak">${MIC_SVG}</button>
        <button class="voice-btn" id="voice-mode" type="button" aria-label="Voice mode"${noMic ? ' disabled' : ''}>${ICONS.voice}</button>
      </form>
      <p class="mic-hint"><span id="mic-label">Tap to speak</span> · ${esc(langLabel(store.state.settings.recogLang))}${ttsSupported ? '' : ' · no voice output on this browser'}</p>
    </div>
    <p class="sr-only" id="announce" role="status"></p>
  `;
  return vm.wide ? `
    <div class="home-grid"><div class="home-main">${html}</div>${todayPanel(vm)}</div>` : html;
}
