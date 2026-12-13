// Voice mode: a full-screen conversation with Munshi, like an AI assistant's voice mode, within Munshi's rule
// that the mic is never always listening. The orb is a push-to-talk button (tap to talk, tap again to finish, or
// hold), and it opens by itself only for the usual 6 s reply window after a question. Pure view: (vm) → html.

import { esc } from '../dom.js';
import { rupees } from '../../numbers.js';
import { ICONS } from '../icons.js';
import { YES_NO_MODES } from './reply.js';
import { micLabel } from './home.js';

/**
 * The orb's look: 'listening', 'window' (the reply window: a draining ring), 'thinking', 'speaking' or 'idle'.
 * @param {{ micState: string, replyWindow?: boolean, speaking?: boolean }} s
 */
export function orbState({ micState, replyWindow = false, speaking = false }) {
  if (micState === 'listening') return replyWindow ? 'window' : 'listening';
  if (micState === 'processing' || micState === 'slow') return 'thinking';
  return speaking ? 'speaking' : 'idle';
}

/** One line under the reply: what this entry adds and the balance after it. */
function draftLine(d) {
  const what = d.kind === 'payment' ? `Payment ${rupees(d.total)}` : `This entry ${rupees(d.total)}`;
  return `<p class="voice-draft">${what} · New balance ${esc(d.customer)} <b>${rupees(d.balanceAfter)}</b></p>`;
}

/**
 * @param {{ micState?: string, replyWindow?: boolean, mode?: string, speaking?: boolean, heard?: string,
 *   reply?: any }} vm  `mode`: the engine's mode now ('idle' when no question is open).
 */
export function voiceView({ micState = 'idle', replyWindow = false, mode = 'idle', speaking = false, heard = '', reply = null }) {
  const open = Boolean(reply && reply.status === 'pending' && mode !== 'idle'); // a question Munshi still waits on
  const label = micLabel({ state: micState, replyWindow, mode, pending: open });
  const yesNo = open && YES_NO_MODES.has(mode);
  const buttons = yesNo
    ? `<button class="btn yes" type="button" data-say="yes">${ICONS.yes}Yes / Sari</button>
       <button class="btn secondary" type="button" data-say="no">${ICONS.no}No</button>`
    : open ? '<button class="btn secondary" type="button" data-say="cancel">Cancel</button>' : '';
  const said = reply
    ? `<p class="voice-reply" id="voice-reply">${esc(reply.text)}</p>
       ${reply.lang !== 'en' && reply.en ? `<p class="voice-sub">${esc(reply.en)}</p>` : ''}
       ${open && reply.draft ? draftLine(reply.draft) : ''}`
    : '<p class="voice-reply" id="voice-reply">Tap the circle and speak. Munshi reads it back before saving anything.</p>';
  return `<div class="voice-top"><span class="voice-title">Munshi · voice</span>
      <button class="voice-close" id="voice-close" type="button" aria-label="Close voice mode">${ICONS.no}</button></div>
    <div class="voice-captions" aria-live="polite">
      <p class="voice-heard${heard ? '' : ' empty'}" id="voice-heard">${esc(heard)}</p>
      ${said}
    </div>
    <button class="orb ${orbState({ micState, replyWindow, speaking })}" id="orb" type="button" aria-label="${esc(label)}"><span class="orb-core" aria-hidden="true"></span></button>
    <p class="voice-status" id="voice-status">${esc(label)}</p>
    <div class="voice-actions">${buttons}</div>`;
}
