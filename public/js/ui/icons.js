// Small line icons for buttons (24×24, drawn with currentColor so they take the button's text colour).
// Decorative: every icon is aria-hidden and sits next to words that say the same thing.

const icon = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

export const ICONS = {
  yes: icon('<path d="M4.5 12.5l5 5L19.5 7"/>'),
  no: icon('<path d="M6 6l12 12M18 6L6 18"/>'),
  undo: icon('<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
  earpiece: icon('<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="14" width="4.5" height="6.5" rx="1.6"/><rect x="16.5" y="14" width="4.5" height="6.5" rx="1.6"/>'),
  install: icon('<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5"/><path d="M5 19h14"/>'),
  mic: icon('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>'),
  typed: icon('<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M11 10h.01M15 10h.01M8 14h8"/>'),
  wispr: icon('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>'),
  tap: icon('<path d="M9 11V5.5a1.5 1.5 0 0 1 3 0V11m0-1.5a1.5 1.5 0 0 1 3 0V11m0-.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-.5A5.5 5.5 0 0 1 6 17.5L4.5 14a1.5 1.5 0 0 1 2.6-1.4L9 15"/>'),
  voice: icon('<path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4"/>'),
  send: icon('<path d="M5 12h13M13 6l6 6-6 6"/>'),
};

/** Munshi's face in the chat: the ledger-and-pen logo on a cream disc. */
export const AVATAR = '<svg class="avatar" viewBox="0 0 40 40" width="32" height="32" aria-hidden="true"><circle cx="20" cy="20" r="20" fill="#f7f5ef"/><rect x="9" y="8" width="18" height="24" rx="2.5" fill="#fff" stroke="#22306b" stroke-opacity=".25"/><path d="M13 8v24" stroke="#c0392b" stroke-width="1.2"/><path d="M16 13h8M16 17h8M16.5 13h2c4.5 0 4.5 8 0 8H16l7 7" fill="none" stroke="#22306b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M33 6c-5 2-8 7-8.5 13.5L24 24l2.5-4.2C31 17 33 12 33 6z" fill="#d9a441"/></svg>';
