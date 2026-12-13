// The home screen as a conversation: Munshi's first message of the day (greeting, today's numbers, who to chase),
// then what the owner said and what Munshi answered, then "Munshi is thinking". Pure views: (vm) → html, every
// user value through esc. The thread itself lives in app/chat-log.js (phone-only).

import { esc } from '../dom.js';
import { rupees } from '../../numbers.js';
import { say } from '../../replies.js';
import { replyCard } from './reply.js';
import { ART } from '../illustrations.js';
import { ICONS, AVATAR } from '../icons.js';
import { todayTotals, movingRates, soldToday } from '../../core/insights.js';
import { copilotBrief, reasonText, reminderEffect } from '../../core/collections.js';
import { slipCustomers, SLIP_HOUR } from '../../core/slips.js';

/** The thread shows this many recent messages; older ones of the day fold under "Earlier today". */
export const SHOWN = 60;

export const TONE_LABEL = { gentle: 'Gentle', normal: 'This week', firm: 'Firm' };

const SOURCE = {
  earpiece: ['mic', 'Spoken'],
  wispr: ['wispr', 'Wispr Flow'],
  typed: ['typed', 'Typed'],
  chip: ['tap', 'Tapped'],
};

/** 'greet_morning' before noon, 'greet_afternoon' before 5 pm, then 'greet_evening' (the phone's local time). */
export function greetingKey(now = Date.now()) {
  const h = new Date(now).getHours();
  return h < 12 ? 'greet_morning' : h < 17 ? 'greet_afternoon' : 'greet_evening';
}

/** The owner's language for Munshi's own words in the chat: the recognition language ('ta-IN' → 'ta'). */
export function chatLang(store) {
  const l = String(store.state.settings.recogLang || 'en').slice(0, 2);
  return ['en', 'ta', 'hi'].includes(l) ? l : 'en';
}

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
      Prices: the first time an item is used, Munshi asks its price once.</p>
    <p class="note" id="setup-msg"></p>
    <div class="actions"><button class="btn secondary" id="setup-done">Done with setup</button></div>
  </section>`;
}

/**
 * "Munshi's brief" (Collections Copilot): who to collect from today, why, and in what tone, with one button
 * that opens the reminder queue for them. '' when nobody is due a reminder. Nothing is sent from here.
 */
export function chaseCard(store, now = Date.now()) {
  const list = copilotBrief(store, now);
  if (!list.length) return '';
  const effect = reminderEffect(store, now);
  return `<section class="chase brief" aria-label="Munshi's brief: who to collect from today"><h2>Munshi's brief</h2>
    ${list.map((c) => `<a class="row click" href="#" data-open="${esc(c.id)}"><div><div class="t">${esc(c.name)}</div>
      <div class="days">${esc(reasonText(c))}</div></div><div class="end"><span class="tone ${esc(c.tone)}">${TONE_LABEL[c.tone]}</span><div class="amt credit">${rupees(c.balance)}</div></div></a>`).join('')}
    <div class="brief-foot"><button class="btn wa" id="brief-remind" type="button">Remind ${list.length === 1 ? 'them' : `these ${list.length}`}</button>
    ${effect.recovered > 0 ? `<p class="note" id="brief-effect">After your reminders: ${rupees(effect.recovered)} collected from ${effect.customers} customer${effect.customers === 1 ? '' : 's'} (30 days).</p>` : ''}</div>
  </section>`;
}

/** "Today's rates" before the first sale: the prices that keep moving, each a tap away from a change. */
export function ratesCard(store, now = Date.now()) {
  if (soldToday(store, now)) return '';
  const list = movingRates(store, now);
  if (!list.length) return '';
  return `<section class="rates" aria-label="Today's rates"><h2>Today's rates</h2>
    <div class="chips">${list.map((i) => `<button class="chip" type="button" data-prefill="${esc(i.name.toLowerCase())} rate ">${esc(i.name)} ${rupees(i.price)}</button>`).join('')}</div>
    <p class="note">Changed? Tap one, or say "${esc(list[0].name.toLowerCase())} rate ${list[0].price + 5}".</p></section>`;
}

/** From the evening: "Send today's slips (n)", one itemised WhatsApp per customer served today. */
export function slipsCard(store, now = Date.now()) {
  if (new Date(now).getHours() < SLIP_HOUR) return '';
  const n = slipCustomers(store, now).length;
  if (!n) return '';
  return `<section class="slips-offer" aria-label="Today's slips"><button class="btn wa" id="slips-start" type="button">Send today's slips (${n})</button>
    <p class="note">Each customer checks today's lines the same day, so nobody doubts an entry later.</p></section>`;
}

/** The day card's content: greeting, today's three numbers, today's rates, the slips offer and the brief. */
function dayCardBody({ store, now }) {
  const g = say(greetingKey(now), chatLang(store));
  const today = todayTotals(store, now);
  return `<p class="greet">${esc(g.text)}</p>${g.lang !== 'en' ? `<p class="sub">${esc(g.en)}</p>` : ''}
      <div class="stats">
        <div class="stat"><div class="k">Credit today</div><div class="v" id="today-credit">${rupees(today.credit)}</div></div>
        <div class="stat collected"><div class="k">Collected today</div><div class="v" id="today-collected">${rupees(today.collected)}</div></div>
        <div class="stat due"><div class="k">Total due</div><div class="v" id="total-due">${rupees(today.due)}</div></div>
      </div>
      ${ratesCard(store, now)}
      ${slipsCard(store, now)}
      ${chaseCard(store, now)}`;
}

/** Munshi's first message of the day: a greeting, today's three numbers and the brief (computed live). */
export function dayCard({ store, now = Date.now(), contactsSupported = false }) {
  const setup = setupCard({ store, contactsSupported });
  return `${setup ? `<div class="msg munshi">${AVATAR}${setup}</div>` : ''}
    <div class="msg munshi day">${AVATAR}<section class="bubble day-card" aria-label="Today">
      ${dayCardBody({ store, now })}
    </section></div>`;
}

/**
 * The laptop layout's "Today" panel beside the chat (app/layout.js): the day card's content, and the setup card
 * in an unfinished pilot shop. The thread leaves the day card out then, so every id appears once.
 * @param {{ store: any, now?: number, contactsSupported?: boolean }} vm
 */
export function todayPanel({ store, now = Date.now(), contactsSupported = false }) {
  return `<aside class="today-panel" id="today-panel" aria-label="Today">${setupCard({ store, contactsSupported })}
    <section class="day-card">
      ${dayCardBody({ store, now })}
    </section></aside>`;
}

/** What the owner said, typed or tapped, on the right, with a small mark for how it arrived. */
export function ownerBubble(m) {
  const [icon, label] = SOURCE[m.source] || SOURCE.typed;
  return `<div class="msg owner"><p class="bubble">${esc(m.text)}</p><span class="src" title="${label}">${ICONS[icon]}<span class="sr-only">${label}</span></span></div>`;
}

/** Munshi's answer on the left: the reply card inside a bubble, buttons only when `live` (see replyCard). */
export function munshiBubble(m, { live = false, stale = false } = {}) {
  return `<div class="msg munshi${live ? ' live' : ''}">${AVATAR}${replyCard(m.reply, { live, stale })}</div>`;
}

/** The owner's words while the mic listens (#transcript, filled by the recogniser), hidden otherwise. */
export function heardBubble(text = '', show = false) {
  return `<div class="msg owner heard" id="heard"${show ? '' : ' hidden'}><p class="bubble${text ? '' : ' empty'}" id="transcript">${esc(text || 'Listening…')}</p></div>`;
}

/** "Munshi is thinking": three dots, and in words when the internet is slow. '' state hides it. */
export function typingBubble(state = '') {
  const slow = state === 'slow';
  return `<div class="msg munshi typing${slow ? ' slow' : ''}" id="typing"${state ? '' : ' hidden'}>${AVATAR}<div class="bubble"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="typing-text${slow ? '' : ' sr-only'}" id="typing-text">${slow ? 'Still checking… slow internet' : 'Munshi is thinking'}</span></div></div>`;
}

/**
 * The whole thread. Only the newest Munshi reply is live; it is stale when it asked a question the engine no
 * longer remembers (engineMode 'idle', e.g. after a reload).
 * @param {{ store: any, messages?: any[], engineMode?: string, now?: number, contactsSupported?: boolean,
 *   micState?: string, transcript?: string, wide?: boolean }} vm  `wide`: the day card is in the Today panel instead.
 */
export function threadView({ store, messages = [], engineMode = 'idle', now = Date.now(), contactsSupported = false, micState = 'idle', transcript = '', wide = false }) {
  let lastMunshi = -1;
  messages.forEach((m, i) => { if (m.role === 'munshi') lastMunshi = i; });
  const one = (m, i) => {
    if (m.role === 'owner') return ownerBubble(m);
    const live = i === lastMunshi;
    return munshiBubble(m, { live, stale: live && m.reply.status === 'pending' && engineMode === 'idle' });
  };
  const cut = Math.max(0, messages.length - SHOWN);
  const earlier = messages.slice(0, cut).map((m, i) => one(m, i)).join('');
  const recent = messages.slice(cut).map((m, i) => one(m, i + cut)).join('');
  // Before the first command, the old "Ready" card is Munshi's opening line (it also carries #reply).
  const intro = lastMunshi < 0 ? `<div class="msg munshi live">${AVATAR}${replyCard(null)}</div>` : '';
  return `${wide ? '' : dayCard({ store, now, contactsSupported })}
    ${earlier ? `<details class="earlier"><summary>Earlier today (${cut})</summary>${earlier}</details>` : ''}
    ${intro}${recent}
    ${heardBubble(transcript, micState === 'listening')}
    ${typingBubble(micState === 'processing' || micState === 'slow' ? micState : '')}`;
}
