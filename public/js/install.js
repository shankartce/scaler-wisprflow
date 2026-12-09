// Install controller: one place that knows how this browser installs BolKhata.
// Android Chrome fires `beforeinstallprompt`; we keep it and show our own "Install BolKhata" button instead of
// the browser's mini-infobar. iPhones have no prompt, so they get the Share → Add to Home Screen steps.
// Every browser object arrives through `win`, so this runs under node --test with a fake window.

/** @typedef {'prompt'|'ios'|'installed'|'unsupported'} InstallState */

/** True when the page runs as an installed app (Android display mode, or the iOS home-screen flag). */
export function isStandalone(win) {
  return Boolean(win.navigator.standalone) || Boolean(win.matchMedia && win.matchMedia('(display-mode: standalone)').matches);
}

/** iPhone or iPad (iPadOS reports a Mac platform with touch). */
export function isIOS(win) {
  const nav = win.navigator;
  return /iphone|ipad|ipod/i.test(nav.userAgent || '') || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
}

/**
 * @param {{ win: any }} deps
 * @returns {{ state: () => InstallState, prompt: () => Promise<'accepted'|'dismissed'|null>,
 *   onChange: (fn: (s: InstallState) => void) => () => void }}
 */
export function createInstall({ win }) {
  /** @type {any} */
  let deferred = null;
  let installed = isStandalone(win);
  const ios = isIOS(win);
  /** @type {Set<(s: InstallState) => void>} */
  const listeners = new Set();
  /** @returns {InstallState} */
  const state = () => (installed ? 'installed' : deferred ? 'prompt' : ios ? 'ios' : 'unsupported');
  const emit = () => { for (const fn of listeners) fn(state()); };

  win.addEventListener('beforeinstallprompt', (/** @type {any} */ e) => { e.preventDefault(); deferred = e; emit(); });
  win.addEventListener('appinstalled', () => { installed = true; deferred = null; emit(); });

  return {
    state,
    async prompt() {
      if (!deferred) return null;
      const e = deferred;
      deferred = null; // Chrome allows one prompt() per event
      e.prompt();
      const { outcome } = await e.userChoice;
      emit();
      return outcome;
    },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
