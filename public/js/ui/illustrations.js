// Small illustrations for empty screens, drawn like ballpoint sketches in a khata: indigo ink lines with a
// touch of BolKhata green and brass. Static strings (no user values), decorative (aria-hidden), about 1 KB each.

const INK = '#22306b';
const GREEN = '#1c8160';
const BRASS = '#d9a441';
const RED = '#c0392b';
const art = (body) => `<svg class="art" viewBox="0 0 120 88" width="120" height="88" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
/** A khata page: paper, ruled lines, the red margin. */
const page = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="#fffdf6"/>`
  + `<path d="${[1, 2, 3, 4].map((i) => `M${x + 3} ${y + (h * i) / 5}h${w - 6}`).join('')}" stroke-opacity=".25" stroke-width="1.4"/>`
  + `<path d="M${x + 12} ${y + 2}v${h - 4}" stroke="${RED}" stroke-width="1.8"/>`;

export const ART = {
  /** No entries yet: an open khata with a pencil ready on it. */
  noEntries: art(`${page(18, 12, 60, 64)}<path d="M72 70l26-30 6 5-26 30-8 3z" fill="${BRASS}" stroke-width="2"/><path d="M96 42l6 5"/>`),
  /** No customers yet: the shop's striped awning over an empty counter. */
  noCustomers: art(`<path d="M16 30h88l-6-16H22z" fill="#fffdf6"/><path d="M38 14l-4 16M60 14v16M82 14l4 16"/>`
    + `<path d="M16 30c0 6 11 6 11 0 0 6 11 6 11 0 0 6 11 6 11 0 0 6 11 6 11 0 0 6 11 6 11 0 0 6 11 6 11 0 0 6 11 6 11 0" fill="${GREEN}" fill-opacity=".18"/>`
    + `<path d="M22 40v34h76V40M14 74h92"/><rect x="44" y="52" width="32" height="22" rx="2" fill="${BRASS}" fill-opacity=".35"/>`),
  /** No search match: a magnifying glass over a ledger line. */
  noMatch: art(`${page(14, 14, 64, 60)}<circle cx="78" cy="44" r="16" fill="#fff" fill-opacity=".85"/><path d="M90 56l14 14" stroke-width="4"/><path d="M72 44h12" stroke="${RED}"/>`),
  /** All reminders done: a speech bubble with a tick. */
  remindersDone: art(`<path d="M24 16h72a8 8 0 0 1 8 8v30a8 8 0 0 1-8 8H52l-16 14v-14H24a8 8 0 0 1-8-8V24a8 8 0 0 1 8-8z" fill="#fffdf6"/><path d="M44 39l10 10 22-22" stroke="${GREEN}" stroke-width="4"/>`),
  /** Pilot setup: shelves with jars, ready to be listed. */
  setup: art(`<path d="M14 32h92M14 60h92M18 20v60M102 20v60"/>`
    + `<rect x="28" y="16" width="14" height="16" rx="3" fill="${BRASS}" fill-opacity=".45"/><rect x="48" y="12" width="14" height="20" rx="3" fill="${GREEN}" fill-opacity=".25"/>`
    + `<rect x="70" y="18" width="18" height="14" rx="3" fill="#fffdf6"/><rect x="30" y="42" width="18" height="18" rx="3" fill="#fffdf6"/>`
    + `<rect x="56" y="46" width="12" height="14" rx="3" fill="${BRASS}" fill-opacity=".45"/><path d="M80 40v16M72 48h16" stroke="${GREEN}" stroke-width="3"/>`),
};

/** The empty-note block used on every screen: illustration first, then the words. */
export const emptyNote = (artSvg, text, attrs = '') => `<div class="empty-note"${attrs}>
      ${artSvg}<p>${text}</p></div>`;
