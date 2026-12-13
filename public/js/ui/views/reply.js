// The reply card on the home screen: what Munshi heard and answered, the draft being confirmed, and its
// buttons, lists and links. Pure: (reply) → html.

import { esc } from '../dom.js';
import { rupees, formatQty, unitLabel } from '../../numbers.js';
import { ICONS } from '../icons.js';

// Engine modes that wait for a yes or no; any other pending reply is a question (no Yes / No buttons).
export const YES_NO_MODES = new Set(['confirm', 'large', 'undo', 'newCustomer', 'priceChange']);

/** @param {any} r */
export function replyCard(r) {
  if (!r) {
    return `<section class="reply ready" id="reply"><span class="state">Ready</span>
      <p class="main">Tap the mic (or press the earpiece) and say: "Lakshmi akka, two kilo ponni rice, one Aavin milk, udhaar."</p></section>`;
  }
  const yesNo = r.status === 'pending' && (!r.mode || YES_NO_MODES.has(r.mode));
  const label = { saved: 'Saved', pending: yesNo ? 'Waiting for confirmation' : 'Question', info: 'Answer', error: 'Not understood' }[r.status] || '';
  // A fresh save can be undone with one tap, from the card's top row; it runs the usual "cancel last entry"
  // read-back, so it still needs a Yes before anything changes (no Undo after an undo: that reply has no entry).
  const undo = r.status === 'saved' && r.entry
    ? `<button class="btn secondary undo" data-say="Cancel last entry">${ICONS.undo}Undo</button>` : '';
  let html = `<section class="reply ${r.status}" id="reply" data-status="${r.status}">
    <div class="reply-head"><span class="state">${label}</span>${undo}</div>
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
  if (yesNo) {
    html += `<div class="actions confirm"><button class="btn" data-say="yes">${ICONS.yes}Yes / Sari</button>
      <button class="btn secondary" data-say="no">${ICONS.no}No</button>
      <button class="btn secondary" data-say="cancel">Cancel</button></div>`;
  } else if (r.status === 'pending') {
    html += `<div class="actions"><button class="btn secondary" data-say="cancel">Cancel</button></div>`;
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
