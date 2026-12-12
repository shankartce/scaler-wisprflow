// Light and dark look for the app (a phone-only setting, like Large text). The choice lives on <html> as
// data-theme="light"|"dark", so styles.css swaps its colour tokens in one place. "system" follows the phone's
// own dark mode and updates when the phone switches. The browser deps (document, matchMedia) are parameters
// so this runs under node --test.

/** The Settings choices, in the order the picker shows them. */
export const THEMES = /** @type {const} */ (['system', 'light', 'dark']);

/** The browser bar (meta theme-color) for each look: the light one is the colour the app always shipped with. */
export const THEME_COLORS = { light: '#1c8160', dark: '#10201a' };

/**
 * @param {string|undefined} setting 'system' | 'light' | 'dark' (anything else counts as 'system')
 * @param {boolean} prefersDark whether the phone is in dark mode
 * @returns {'light'|'dark'}
 */
export function resolveTheme(setting, prefersDark) {
  if (setting === 'light' || setting === 'dark') return setting;
  return prefersDark ? 'dark' : 'light';
}

/**
 * Put the resolved look on <html> and the browser bar.
 * @param {{ documentElement: any, querySelector: (sel: string) => any }} doc
 * @param {string|undefined} setting
 * @param {{ matches: boolean }|null|undefined} darkQuery matchMedia('(prefers-color-scheme: dark)')
 * @returns {'light'|'dark'}
 */
export function applyTheme(doc, setting, darkQuery) {
  const theme = resolveTheme(setting, Boolean(darkQuery && darkQuery.matches));
  doc.documentElement.dataset.theme = theme;
  doc.documentElement.style.colorScheme = theme; // native controls (select, checkbox, scrollbars) follow
  const meta = doc.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLORS[theme]);
  return theme;
}

/**
 * Call `onChange` whenever the phone switches between light and dark. Returns a function that stops watching.
 * @param {{ addEventListener?: Function, removeEventListener?: Function }|null|undefined} darkQuery
 * @param {() => void} onChange
 */
export function watchSystemTheme(darkQuery, onChange) {
  if (!darkQuery || !darkQuery.addEventListener) return () => {};
  const listener = () => onChange();
  darkQuery.addEventListener('change', listener);
  return () => darkQuery.removeEventListener('change', listener);
}
