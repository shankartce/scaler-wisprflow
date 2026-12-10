import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const sw = readFileSync(join(PUBLIC, 'sw.js'), 'utf8');
const SHELL = Function(`return ${/const SHELL = (\[[\s\S]*?\]);/.exec(sw)[1]}`)();

/** Every module the app loads, following static imports from app.js. */
function appModules() {
  const seen = new Set();
  const visit = (file) => {
    const url = '/' + relative(PUBLIC, file).split(/[\\/]/).join('/');
    if (seen.has(url)) return;
    seen.add(url);
    for (const m of readFileSync(file, 'utf8').matchAll(/^\s*import\s[^'"]*['"](\.{1,2}\/[^'"]+)['"]/gm)) visit(join(dirname(file), m[1]));
  };
  visit(join(PUBLIC, 'js', 'app.js'));
  return [...seen];
}

test('every file in the service worker shell exists', () => {
  for (const path of SHELL) assert.ok(existsSync(join(PUBLIC, path)), path);
});

test('every module the app imports is in the shell, so the installed app opens offline', () => {
  const missing = appModules().filter((m) => !SHELL.includes(m));
  assert.deepEqual(missing, []);
});

test('landing-only assets stay out of the shell (the runtime cache keeps them after the first visit)', () => {
  assert.deepEqual(SHELL.filter((p) => /^\/(fonts\/|js\/landing\/|landing\.css)/.test(p)), []);
  assert.ok(SHELL.includes('/landing.html'), 'the landing page itself opens offline');
});
