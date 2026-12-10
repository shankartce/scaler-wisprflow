// Landing page routing rule. An installed copy (standalone display) always opens the ledger: copies installed
// before the app moved to /app still start at "/". A browser with a pilot session stays on the landing page
// and gets a "Continue to your shop" banner instead, so the story is never hidden from someone who asked for it.
// landing.html repeats the standalone check inline in <head>, so an installed copy never paints the landing page.
// (isStandalone itself lives in ../install.js.)

/**
 * @param {{ standalone: boolean, hasSession: boolean }} ctx
 * @returns {boolean}
 */
export function shouldOpenApp({ standalone }) {
  return Boolean(standalone);
}
