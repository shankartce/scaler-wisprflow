import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const pub = (p) => new URL(`../public${p}`, import.meta.url);
const manifest = JSON.parse(readFileSync(pub('/manifest.webmanifest'), 'utf8'));

test('manifest: installs the app at /app with PNG and maskable icons, shortcuts and screenshots', () => {
  assert.equal(manifest.id, '/app');
  assert.equal(manifest.start_url, '/app');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  const sizes = (purpose) => manifest.icons.filter((i) => (i.purpose || 'any') === purpose && i.type === 'image/png').map((i) => i.sizes);
  assert.ok(sizes('any').includes('192x192') && sizes('any').includes('512x512'));
  assert.ok(sizes('maskable').includes('512x512'));
  assert.deepEqual(manifest.shortcuts.map((s) => s.url), ['/app#home', '/app#customers']);
  assert.ok(manifest.screenshots.length >= 2 && manifest.screenshots.every((s) => s.form_factor === 'narrow'));
});

test('manifest: every icon and screenshot file exists, and pages link the iOS icon', () => {
  const files = [...manifest.icons, ...manifest.screenshots, ...manifest.shortcuts.flatMap((s) => s.icons || [])].map((i) => i.src);
  for (const src of files) assert.ok(existsSync(pub(src)), src);
  for (const page of ['/index.html', '/landing.html']) {
    const html = readFileSync(pub(page), 'utf8');
    const touch = /<link rel="apple-touch-icon" href="([^"]+)">/.exec(html);
    assert.ok(touch && existsSync(pub(touch[1])), `${page} apple-touch-icon`);
    for (const m of html.matchAll(/<link rel="apple-touch-startup-image" [^>]*href="([^"]+)"/g)) assert.ok(existsSync(pub(m[1])), m[1]);
    assert.match(html, /<meta name="apple-mobile-web-app-title" content="BolKhata">/);
  }
});
