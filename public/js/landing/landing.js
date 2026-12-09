// Landing page wiring: the language switch, the install button, the "continue to your shop" banner and the
// installed-copy redirect. No scroll handlers: every scroll effect is CSS (landing.css).
import { copyFor, pickLang, applyCopy } from './copy.js';
import { shouldOpenApp } from './route.js';
import { createInstall, isStandalone } from '../install.js';
import { loadSession } from '../session.js';
import { createTilt } from './tilt.js';

const LANG_KEY = 'bolkhata.landingLang';

if (shouldOpenApp({ standalone: isStandalone(window), hasSession: false })) location.replace('/app');

/** @param {'en'|'ta'|'hi'} lang */
function setLang(lang) {
  document.documentElement.lang = lang;
  applyCopy(document, copyFor(lang));
  for (const b of /** @type {HTMLButtonElement[]} */ (Array.from(document.querySelectorAll('[data-lang]')))) {
    b.setAttribute('aria-pressed', String(b.dataset.lang === lang));
  }
  try { localStorage.setItem(LANG_KEY, lang); } catch { /* private mode: the choice lasts this visit */ }
}

let saved = null;
try { saved = localStorage.getItem(LANG_KEY); } catch { /* storage blocked */ }
const first = pickLang(saved, navigator.language);
if (first !== 'en') setLang(first);
document.querySelector('.langs')?.addEventListener('click', (e) => {
  const b = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-lang]'));
  if (b) setLang(/** @type {any} */ (b.dataset.lang));
});

// A browser that holds a pilot shop's session gets a way straight back to the ledger.
try { if (loadSession(localStorage)) /** @type {HTMLElement} */ (document.getElementById('session-banner')).hidden = false; } catch { /* no storage */ }

// Install: our own button when Chrome offers the prompt, the Share steps on an iPhone, nothing otherwise.
const install = createInstall({ win: window });
const installBtn = /** @type {HTMLButtonElement} */ (document.getElementById('install'));
const iosNote = /** @type {HTMLElement} */ (document.getElementById('install-ios'));
const paintInstall = () => {
  const s = install.state();
  installBtn.hidden = s !== 'prompt';
  iosNote.hidden = s !== 'ios';
};
install.onChange(paintInstall);
paintInstall();
installBtn.addEventListener('click', () => { install.prompt(); });

// Desktop pointers lean the counter (khata and phone) a few degrees; touch and reduced motion skip it.
createTilt({ el: document.querySelector('.stage'), win: window });

// The same service worker as the app: the landing page opens offline, and "Try the demo" is instant.
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
