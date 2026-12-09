// The home screen: setup card, reply card, mic, command box, today's numbers, last entries and example
// phrases. Pure views: the voice, dictation and focus wiring stays in app.js.

import { esc, fmtTime, langLabel } from '../dom.js';
import { rupees, formatQty, unitLabel } from '../../numbers.js';
import { replyCard } from './reply.js';
import { ART, emptyNote } from '../illustrations.js';
import { ICONS } from '../icons.js';
import { recentCustomers, todayTotals, chaseList } from '../../core/insights.js';

/** A pilot shop with this many real entries no longer needs the examples open. */
export const EXAMPLES_FOLD_AT = 10;

export const MIC_SVG = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z"/></svg>';

/** Example phrases shown as chips under "Try saying". */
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
];

/** First-run setup for a pilot shop ('' once setup is done, and always in the demo). */
export function setupCard({ store, contactsSupported }) {
  if (store.mode !== 'pilot' || store.state.settings.onboarded) return '';
  const nc = store.state.customers.length;
  const ni = store.state.items.length;
  return `<section class="reply" id="setup">${ART.setup}<span class="state">Set up your shop</span>
    <p class="main">Three quick steps. You can also do them later from Settings.</p>
    <div class="actions">
      ${contactsSupported ? `<button class="btn" id="setup-contacts">1. Pick customers from contacts${nc ? ` (${nc})` : ''}</button>` : ''}
      <button class="btn ${ni ? 'secondary' : ''}" id="setup-items">${contactsSupported ? '2' : '1'}. Add starter item list${ni ? ` (${ni})` : ''}</button>
    </div>
    <p class="note">Old dues: say "<b>Lakshmi akka old balance 1700</b>" and then when it is from ("12 November" or "3 maasam munnaadi").
      Prices: the first time an item is used, BolKhata asks its price once.</p>
    <p class="note" id="setup-msg"></p>
    <div class="actions"><button class="btn secondary" id="setup-done">Done with setup</button></div>
  </section>`;
}

/** One row of "Last 5 entries". */
export function entryRow(store, e) {
  const c = store.customer(e.customerId);
  const nm = c ? store.displayName(c) : 'Unknown';
  const what = e.type === 'payment' ? `Paid${e.method ? ' · ' + e.method : ''}`
    : e.type === 'opening' ? 'Opening balance'
      : (e.items || []).map((i) => `${formatQty(i.qty)} ${unitLabel(i.unit, i.qty)} ${i.name}`).join(', ');
  const sign = e.type === 'payment' ? '-' : '+';
  return `<a class="row click" href="#" data-open="${esc(e.customerId)}"><div><div class="t">${esc(nm)}</div>
    <div class="s">${esc(what)} · ${esc(fmtTime(e.ts))}</div></div>
    <div class="amt ${e.type === 'payment' ? 'payment' : 'credit'}">${sign}${rupees(e.amount)}</div></a>`;
}

/** "Chase today": the biggest dues that have gone unpaid longest ('' when nobody is overdue). */
export function chaseCard(store, now = Date.now()) {
  const list = chaseList(store, now);
  if (!list.length) return '';
  return `<section class="chase" aria-label="Customers to chase today"><h2>Chase today</h2>
    ${list.map((c) => `<a class="row click" href="#" data-open="${esc(c.id)}"><div><div class="t">${esc(c.name)}</div>
      <div class="days">not paid for ${c.days} days</div></div><div class="amt credit">${rupees(c.balance)}</div></a>`).join('')}
  </section>`;
}

/**
 * @param {{ store: any, reply: any, transcript: string, contactsSupported: boolean, speechSupported: boolean,
 *   ttsSupported: boolean, earpiece: { supported: boolean, armed: boolean }, now?: number }} vm
 */
export function homeView({ store, reply, transcript, contactsSupported, speechSupported, ttsSupported, earpiece, now = Date.now() }) {
  const recent = store.recentEntries(5);
  const today = todayTotals(store, now);
  const noMic = !speechSupported;
  const recentCust = recentCustomers(store);
  const ownEntries = store.state.entries.filter((e) => e.type !== 'opening' && !e.voidedAt).length;
  const examplesOpen = store.mode !== 'pilot' || ownEntries < EXAMPLES_FOLD_AT;
  return `
    ${setupCard({ store, contactsSupported })}
    ${replyCard(reply)}
    ${noMic ? '<div class="warn">This browser has no speech recognition. Use Chrome on Android or desktop, or type below.</div>' : ''}
    <div class="mic-wrap">
      ${earpiece.supported && !noMic ? `<button class="btn earpiece-btn ${earpiece.armed ? 'armed' : ''}" id="shopday">${ICONS.earpiece}${earpiece.armed ? 'Earpiece ready · tap to stop' : 'Start shop day'}</button>` : ''}
      <button class="mic" id="mic" aria-label="Tap to speak">${MIC_SVG}<span id="mic-label">Tap to speak</span></button>
      <p class="mic-hint">Tap to talk, tap again to finish · ${esc(langLabel(store.state.settings.recogLang))}${ttsSupported ? '' : ' · no voice output on this browser'}</p>
      <div class="transcript ${transcript ? '' : 'empty'}" id="transcript">${esc(transcript || 'What you say appears here')}</div>
    </div>
    ${recentCust.length ? `<div class="chips recent" aria-label="Recent customers">${recentCust.map((c) => `<button class="chip" data-prefill="${esc(c.name)} ">${esc(c.name)}</button>`).join('')}</div>` : ''}
    <form class="typebox" id="typeform" autocomplete="off">
      <input id="typein" type="text" inputmode="text" autocomplete="off" placeholder="Type, or dictate with Wispr Flow…" aria-label="Type or dictate a command">
      <button class="btn" type="submit">Go</button>
    </form>
    <div class="stats">
      <div class="stat"><div class="k">Credit today</div><div class="v" id="today-credit">${rupees(today.credit)}</div></div>
      <div class="stat collected"><div class="k">Collected today</div><div class="v" id="today-collected">${rupees(today.collected)}</div></div>
      <div class="stat due"><div class="k">Total due</div><div class="v" id="total-due">${rupees(today.due)}</div></div>
    </div>
    ${chaseCard(store, now)}
    <h2>Last 5 entries</h2>
    <div class="list" id="recent">${recent.length ? recent.map((e) => entryRow(store, e)).join('') : emptyNote(ART.noEntries, 'No entries yet today. Speak your first udhaar.')}</div>
    <details class="try"${examplesOpen ? ' open' : ''}><summary>Try saying</summary><div class="chips">${TRY.map((t) => `<button class="chip" data-say="${esc(t)}">${esc(t)}</button>`).join('')}</div></details>
  `;
}
