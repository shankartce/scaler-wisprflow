// Customers screen: the list (highest due first), one customer's detail, and the reminder queue.
// Views are pure (vm → html). Bind functions attach the same listeners as before, scoped to `root`;
// screen state and navigation stay in app.js and arrive as `deps` callbacks.

import { esc, fmtTime, LANG_NAME } from '../dom.js';
import { rupees, lineLabel } from '../../numbers.js';
import { buildBill, buildBillSpeech, buildSlip, waLink, closingLine } from '../../whatsapp.js';
import { SLIP_EVENT } from '../../core/slips.js';
import { lastPaymentTs, daysSince, withRunningBalance } from '../../core/insights.js';
import { searchCustomers } from '../../core/search.js';
import { TONE_LABEL, entryRow } from '../views/home.js';
import { ART, emptyNote } from '../illustrations.js';

/** Red only when the customer owes money: 'credit' (owes), 'settled' (nothing due) or 'advance' (paid ahead). */
export function balanceClass(balance) {
  return balance > 0 ? 'credit' : balance < 0 ? 'advance' : 'settled';
}

/** "paid today", "paid yesterday", "paid 12 days ago" or "never paid". */
export function paidText(store, customerId, now = Date.now()) {
  const ts = lastPaymentTs(store, customerId);
  if (ts == null) return 'never paid';
  const d = daysSince(ts, now);
  return d === 0 ? 'paid today' : d === 1 ? 'paid yesterday' : `paid ${d} days ago`;
}

// ------------------------------------------------------------------ list

/**
 * The list half: the reminders button, search and every customer, highest due first. `selected` marks the
 * customer open beside the list in the laptop layout.
 * @param {{ store: any, due: any[], now?: number, selected?: string | null }} vm
 */
export function customerListView({ store, due, now = Date.now(), selected = null }) {
  const list = store.customersByDue();
  return `
    ${due.length ? `<div class="actions" style="margin-bottom:10px"><button class="btn wa" id="send-reminders">Send reminders (${due.length})</button></div>` : ''}
    <h2>Customers · highest due first</h2>
    <input id="cust-search" type="search" placeholder="Search name or phone" aria-label="Search customers" autocomplete="off">
    <div class="list" id="cust-list">${list.map((c) => `
      <a class="row click" href="#" data-open="${esc(c.id)}" data-id="${esc(c.id)}"${c.id === selected ? ' aria-current="true"' : ''}><div><div class="t">${esc(store.displayName(c))}</div>
      <div class="s">${esc(c.phone || 'no phone')} · ${esc(paidText(store, c.id, now))}</div></div>
      <div class="amt ${balanceClass(c.balance)}">${rupees(c.balance)}</div></a>`).join('')}</div>
    ${list.length ? '' : emptyNote(ART.noCustomers, 'No customers yet. Add one below, or say an entry with a new name and Munshi asks to add them.', ' id="no-customers"')}
    ${emptyNote(ART.noMatch, 'No customer matches', ' id="no-match" hidden')}`;
}

/** The rest of the Customers screen: the last 5 entries and "Add customer". @param {{ store: any }} vm */
export function customerExtrasView({ store }) {
  const recent = store.recentEntries(5);
  return `
    <h2>Last 5 entries</h2>
    <div class="list" id="recent">${recent.length ? recent.map((e) => entryRow(store, e)).join('') : emptyNote(ART.noEntries, 'No entries yet today. Speak your first udhaar.')}</div>
    <h2>Add customer</h2>
    <form id="addcust" class="list" style="padding:14px">
      <div class="field"><label for="nc-name">Name</label><input id="nc-name" required placeholder="e.g. Selvam"></div>
      <div class="field"><label for="nc-hon">Honorific (optional)</label><input id="nc-hon" placeholder="akka / anna / bhaiya / didi"></div>
      <div class="field"><label for="nc-phone">Phone</label><input id="nc-phone" inputmode="tel" placeholder="10-digit mobile"></div>
      <div class="field"><label for="nc-lang">Bill language</label><select id="nc-lang"><option value="ta">Tamil</option><option value="hi">Hindi</option><option value="en">English</option></select></div>
      <button class="btn" type="submit">Add customer</button>
    </form>`;
}

/** The phone's Customers screen: the list, then the extras. @param {{ store: any, due: any[], now?: number }} vm */
export function customersView({ store, due, now = Date.now() }) {
  return customerListView({ store, due, now }) + customerExtrasView({ store });
}

/**
 * The laptop layout (app/layout.js): the list on the left; on the right the open customer, the reminder queue,
 * or the extras when nobody is open.
 * @param {{ list: string, pane: string }} parts
 */
export function customersSplitView({ list, pane }) {
  return `<div class="split"><section class="pane list-pane" aria-label="Customers">${list}</section><section class="pane detail-pane" id="detail-pane" aria-label="Customer">${pane}</section></div>`;
}

/**
 * @param {ParentNode} root
 * @param {{ store: any, startReminders: () => void, rerender: () => void }} deps
 */
export function bindCustomers(root, { store, startReminders, rerender }) {
  const $ = (sel) => /** @type {any} */ (root.querySelector(sel));
  $('#send-reminders')?.addEventListener('click', () => startReminders());
  // Filter in place (no re-render), so the search box keeps focus and the caret.
  $('#cust-search')?.addEventListener('input', (e) => {
    const matches = /** @type {any[]} */ (searchCustomers(store.state.customers, e.target.value));
    const shown = new Set(matches.map((c) => c.id));
    const rows = /** @type {any[]} */ (Array.from(root.querySelectorAll('#cust-list .row')));
    for (const row of rows) row.hidden = !shown.has(row.dataset.id);
    $('#no-match').hidden = rows.some((row) => !row.hidden);
  });
  $('#addcust')?.addEventListener('submit', (e) => {
    e.preventDefault();
    store.addCustomer({ name: $('#nc-name').value.trim(), honorific: $('#nc-hon').value.trim().toLowerCase(), phone: $('#nc-phone').value.replace(/\D/g, ''), lang: $('#nc-lang').value });
    rerender();
  });
}

// ------------------------------------------------------------------ detail

/** @param {{ store: any, customer: any }} vm */
export function detailView({ store, customer: c }) {
  const entries = withRunningBalance(store.entriesFor(c.id));
  const bal = store.balance(c.id);
  return `
    <button class="back" id="back">← Customers</button>
    <div class="detail-head">
      <div class="t" style="font-size:22px;font-weight:750">${esc(store.displayName(c))}</div>
      <div class="s">${esc(c.phone || 'no phone')} · bills in ${esc(LANG_NAME[c.lang] || c.lang)}</div>
      ${(c.aliases || []).length ? `<div class="s learned">Also heard as: ${c.aliases.map((a, i) => `<span class="chip">${esc(a)} <button class="x" data-unlearn="${i}" aria-label="Forget ${esc(a)}">✕</button></span>`).join(' ')}</div>` : ''}
      <div class="big${bal > 0 ? '' : ' ' + balanceClass(bal)}">${rupees(bal)}</div><div class="s">${bal > 0 ? 'balance due' : bal < 0 ? 'paid in advance' : 'nothing due'}</div>
      <div class="actions">
        ${bal > 0 && c.phone ? `<a class="btn wa" data-track="reminder_text" href="${esc(waLink(c.phone, buildBill(store, c)))}" target="_blank" rel="noopener">WhatsApp reminder</a>` : ''}
      </div>
    </div>
    <h2>Entries and payments</h2>
    <div class="list">${entries.map((e) => `
      <div class="row"><div><div class="t">${e.type === 'payment' ? 'Payment' + (e.method ? ' · ' + esc(e.method) : '') : e.type === 'opening' ? 'Opening balance' : 'Credit'}</div>
        <div class="s">${esc(fmtTime(e.ts))}</div>
        ${(e.items || []).map((i) => `<div class="s">• ${esc(lineLabel(i))}${i.price != null ? ` × ${rupees(i.price)}` : ''} = ${rupees(i.amount)}</div>`).join('')}
        <div class="s bal">balance ${rupees(e.balanceAfter)}</div>
      </div><div class="amt ${e.type === 'payment' ? 'payment' : 'credit'}">${e.type === 'payment' ? '-' : '+'}${rupees(e.amount)}</div></div>`).join('') || '<div class="empty-note">No entries</div>'}</div>
    <h2>Edit</h2>
    <form id="editcust" class="list" style="padding:14px">
      <div class="field"><label for="ec-phone">Phone</label><input id="ec-phone" inputmode="tel" value="${esc(c.phone)}"></div>
      <div class="field"><label for="ec-lang">Bill language</label><select id="ec-lang">${['ta', 'hi', 'en'].map((l) => `<option value="${l}" ${c.lang === l ? 'selected' : ''}>${LANG_NAME[l]}</option>`).join('')}</select></div>
      <button class="btn" type="submit">Save</button>
    </form>`;
}

/**
 * @param {ParentNode} root
 * @param {{ store: any, customer: any, back: () => void, track: (type: string, extra?: object) => void, rerender: () => void }} deps
 */
export function bindDetail(root, { store, customer: c, back, track, rerender }) {
  const $ = (sel) => /** @type {any} */ (root.querySelector(sel));
  $('#back').addEventListener('click', () => back());
  $('[data-track]')?.addEventListener('click', (e) => track(e.currentTarget.dataset.track, { customerId: c.id }));
  // Learned words (core/learn.js) can be forgotten here.
  root.querySelectorAll('[data-unlearn]').forEach((b) => b.addEventListener('click', () => {
    const i = Number(/** @type {HTMLElement} */ (b).dataset.unlearn);
    store.updateCustomer(c.id, { aliases: (c.aliases || []).filter((_, k) => k !== i) });
    rerender();
  }));
  $('#editcust').addEventListener('submit', (e) => {
    e.preventDefault();
    store.updateCustomer(c.id, { phone: $('#ec-phone').value.replace(/\D/g, ''), lang: $('#ec-lang').value });
    rerender();
  });
}

// ------------------------------------------------------------------ reminders
// One customer at a time; nothing is sent without the owner's tap (wa.me text, optional voice note via Web Share).

/**
 * Queue items may carry a `tone` and `days` (from Munshi's brief); the bill's closing line follows the tone.
 * The slips queue (kind 'slips', core/slips.js) shows today's slip instead.
 * @param {{ store: any, reminders: { kind?: 'reminders' | 'slips', list: any[], i: number, voice: Record<string, File>, now?: number }, voiceOk: boolean }} vm
 */
export function remindersView({ store, reminders, voiceOk }) {
  if (reminders.kind === 'slips') return slipsView({ store, reminders });
  const { list, i } = reminders;
  const item = list[i];
  if (!item) {
    return `<button class="back" id="back">← Customers</button>
      <div class="detail-head done">${ART.remindersDone}<div class="t" style="font-size:20px;font-weight:750">All reminders done</div>
      <div class="s">${list.length} customer(s) in the queue.</div></div>`;
  }
  const c = item.customer;
  const voiceReady = reminders.voice[c.id];
  return `
    <button class="back" id="back">← Customers</button>
    <div class="detail-head">
      <div class="s">Reminder ${i + 1} of ${list.length}</div>
      <div class="t" style="font-size:22px;font-weight:750">${esc(store.displayName(c))}</div>
      <div class="big">${rupees(item.balance)}</div><div class="s">balance due · bill in ${esc(LANG_NAME[c.lang] || c.lang)}${item.tone ? ` · tone: ${TONE_LABEL[item.tone]}` : ''}</div>
      <div class="actions">
        ${item.hasPhone
          ? `<a class="btn wa" id="rq-text" href="${esc(waLink(c.phone, buildBill(store, c, { tone: item.tone, days: item.days })))}" target="_blank" rel="noopener">Send bill</a>
             ${voiceOk ? `<button class="btn secondary" id="rq-voice">${voiceReady ? 'Share voice note' : '+ Voice note'}</button>` : ''}`
          : '<button class="btn secondary" id="rq-add">Add number</button>'}
        <button class="btn secondary" id="rq-next">Next →</button>
      </div>
      ${item.tone && item.tone !== 'gentle' ? `<p class="note" id="rq-tone">The bill ends: “${esc(closingLine(c.lang, item.tone, item.days, ''))}”</p>` : ''}
      <p class="note" id="rq-msg"></p>
    </div>`;
}

/** The end-of-day slips queue (core/slips.js): one itemised slip per customer served today, sent on a tap. */
function slipsView({ store, reminders }) {
  const { list, i } = reminders;
  const item = list[i];
  if (!item) {
    return `<button class="back" id="back">← Customers</button>
      <div class="detail-head done">${ART.remindersDone}<div class="t" style="font-size:20px;font-weight:750">All slips done</div>
      <div class="s">${list.length} customer(s) served today.</div></div>`;
  }
  const c = item.customer;
  const slip = buildSlip(store, c, reminders.now ?? Date.now());
  return `
    <button class="back" id="back">← Customers</button>
    <div class="detail-head">
      <div class="s">Slip ${i + 1} of ${list.length}</div>
      <div class="t" style="font-size:22px;font-weight:750">${esc(store.displayName(c))}</div>
      <div class="big">${rupees(item.balance)}</div><div class="s">balance · today ${item.credit ? `+${rupees(item.credit)}` : ''}${item.credit && item.paid ? ' · ' : ''}${item.paid ? `paid ${rupees(item.paid)}` : ''} · in ${esc(LANG_NAME[c.lang] || c.lang)}</div>
      <pre class="slip">${esc(slip)}</pre>
      <div class="actions">
        ${item.hasPhone
          ? `<a class="btn wa" id="rq-text" href="${esc(waLink(c.phone, slip))}" target="_blank" rel="noopener">Send slip</a>`
          : '<button class="btn secondary" id="rq-add">Add number</button>'}
        <button class="btn secondary" id="rq-next">Next →</button>
      </div>
      <p class="note" id="rq-msg"></p>
    </div>`;
}

/**
 * @param {ParentNode} root
 * @param {{ store: any, reminders: { kind?: 'reminders' | 'slips', list: any[], i: number, voice: Record<string, File>, now?: number }, back: () => void,
 *   next: () => void, addNumber: (customer: any) => void, track: (type: string, extra?: object) => void,
 *   tts: (req: { text: string, lang: string }) => Promise<Blob>, share: (data: { files: File[] }) => Promise<void>,
 *   rerender: () => void }} deps
 */
export function bindReminders(root, { store, reminders, back, next, addNumber, track, tts, share, rerender }) {
  const $ = (sel) => /** @type {any} */ (root.querySelector(sel));
  $('#back').addEventListener('click', () => back());
  const item = reminders.list[reminders.i];
  if (!item) return;
  const c = item.customer;
  $('#rq-next').addEventListener('click', () => next());
  const slips = reminders.kind === 'slips';
  const sent = slips ? { customerId: c.id } : { customerId: c.id, tone: item.tone };
  $('#rq-text')?.addEventListener('click', () => track(slips ? SLIP_EVENT : 'reminder_text', sent));
  $('#rq-add')?.addEventListener('click', () => addNumber(c));
  $('#rq-voice')?.addEventListener('click', async () => {
    const msg = $('#rq-msg');
    // Two taps: the first prepares the audio, the second shares it (sharing needs a fresh tap).
    if (!reminders.voice[c.id]) {
      msg.textContent = 'Preparing the voice note…';
      try {
        const wav = await tts({ text: buildBillSpeech(store, c, { tone: item.tone, days: item.days }), lang: c.lang });
        reminders.voice[c.id] = new File([wav], `bill-${c.name.replace(/\W+/g, '-')}.wav`, { type: 'audio/wav' });
        rerender();
        $('#rq-msg').textContent = 'Ready. Tap "Share voice note" and pick the customer in WhatsApp.';
      } catch {
        msg.textContent = 'Voice note is not available right now. The text bill still works.';
      }
      return;
    }
    try {
      await share({ files: [reminders.voice[c.id]] });
      track('reminder_voice', sent);
      msg.textContent = 'Shared.';
    } catch { msg.textContent = 'Not shared.'; }
  });
}
