// Renders BolKhata's install icons and iOS splash screens from public/icon.svg (dev only; needs a local Chrome).
// Run after changing the icon, then commit the PNGs:  node scripts/make-icons.mjs
// - icons/icon-192.png, icon-512.png       the icon as drawn (rounded corners, transparent outside)
// - icons/maskable-512.png                 full-bleed green, the mark shrunk into Android's 80% safe circle
// - icons/apple-touch-icon-180.png         full-bleed green (iOS rounds the corners itself)
// - icons/splash-WxH.png                   iOS launch screens for the three most common iPhone sizes
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launchChrome, sleep } from './lib/chrome.mjs';

const pub = (p) => fileURLToPath(new URL(`../public/${p}`, import.meta.url));
const svg = readFileSync(pub('icon.svg'), 'utf8');
const mark = /<g id="mark">[\s\S]*<\/g>/.exec(svg)[0];
const GREEN = '#1c8160';
const PAPER = '#f7f5ef';
/** The mark on a full-bleed square, scaled about the centre. */
const fullBleed = (scale) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${GREEN}"/>`
  + `<g transform="translate(32 32) scale(${scale}) translate(-32 -32)">${mark}</g></svg>`;

/** Splash screens: [CSS width, CSS height, device pixel ratio] for the iPhone SE/8, 12–15, and Plus/Pro Max. */
export const SPLASH = [[375, 667, 2], [390, 844, 3], [430, 932, 3]];

const page = (body, bg = 'transparent') => `<!doctype html><html><head><style>html,body{margin:0;height:100%;background:${bg}}
  body{display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:system-ui,'Segoe UI',Arial,sans-serif}
  svg{display:block}</style></head><body>${body}</body></html>`;

const jobs = [
  ['icons/icon-192.png', 192, 192, 1, page(svg.replace('<svg ', '<svg width="192" height="192" '))],
  ['icons/icon-512.png', 512, 512, 1, page(svg.replace('<svg ', '<svg width="512" height="512" '))],
  ['icons/maskable-512.png', 512, 512, 1, page(fullBleed(0.72).replace('<svg ', '<svg width="512" height="512" '))],
  ['icons/apple-touch-icon-180.png', 180, 180, 1, page(fullBleed(0.84).replace('<svg ', '<svg width="180" height="180" '))],
  ...SPLASH.map(([w, h, dpr]) => [`icons/splash-${w * dpr}x${h * dpr}.png`, w, h, dpr, page(
    `${svg.replace('<svg ', `<svg width="${Math.round(w * 0.3)}" height="${Math.round(w * 0.3)}" `)}
     <div style="margin-top:20px;font-size:30px;font-weight:800;color:${GREEN};letter-spacing:-.01em">BolKhata</div>
     <div style="margin-top:6px;font-size:16px;color:#5c6670">Speak the udhaar. Hear it back.</div>`, PAPER)]),
];

mkdirSync(pub('icons'), { recursive: true });
const browser = await launchChrome({ port: 9420 });
try {
  await browser.send('Page.enable');
  await browser.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
  for (const [file, w, h, dpr, html] of jobs) {
    await browser.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile: false });
    await browser.send('Page.navigate', { url: 'data:text/html;base64,' + Buffer.from(html).toString('base64') });
    await sleep(300);
    const shot = await browser.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(pub(file), Buffer.from(shot.result.data, 'base64'));
    console.log(file, `${w * dpr}x${h * dpr}`);
  }
} finally { browser.close(); }
