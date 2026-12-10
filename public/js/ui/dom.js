// Small DOM and formatting helpers shared by every screen (and the admin page). Nothing here touches the DOM
// at load time, so views that import it run under node --test.

/** @param {string} sel @param {ParentNode} [root] @returns {any} */
export const $ = (sel, root = document) => root.querySelector(sel);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmtTime = (ts) => new Date(ts).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
export const LANG_NAME = { en: 'English', ta: 'Tamil', hi: 'Hindi' };
export const langLabel = (l) => ({ 'en-IN': 'English (India)', 'ta-IN': 'Tamil', 'hi-IN': 'Hindi' }[l] || l);

export const TABS = ['home', 'customers', 'prices', 'settings'];
/** The tab a URL hash names ("#customers" from the home-screen shortcut), or null. */
export const tabFromHash = (hash) => { const t = String(hash || '').replace(/^#/, ''); return TABS.includes(t) ? t : null; };
