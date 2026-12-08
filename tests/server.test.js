import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const SERVER = fileURLToPath(new URL('../server.js', import.meta.url));

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

/** Start server.js with the given env; resolves once it is listening. */
async function startServer(env) {
  const port = await freePort();
  const child = spawn(process.execPath, [SERVER], {
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, PORT: String(port), ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start')), 5000);
    child.stdout.on('data', (d) => { if (String(d).includes('running')) { clearTimeout(timer); resolve(); } });
    child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`server exited ${code}`)); });
  });
  return { url: `http://127.0.0.1:${port}`, stop: () => child.kill() };
}

const post = (url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('/api/parse and /api/transcribe-parse are rate limited per IP (429 before any Gemini call)', async () => {
  // A fake key turns the LLM routes on; the empty bodies are rejected (400) before Gemini is called.
  const srv = await startServer({ GEMINI_API_KEY: 'test-key-not-real', LLM_RATE_LIMIT: '2' });
  try {
    assert.equal((await post(`${srv.url}/api/parse`, {})).status, 400);
    assert.equal((await post(`${srv.url}/api/transcribe-parse`, {})).status, 400);
    const third = await post(`${srv.url}/api/parse`, {});
    assert.equal(third.status, 429, 'the two routes share one budget per IP');
    assert.equal((await post(`${srv.url}/api/transcribe-parse`, {})).status, 429);
    assert.equal((await fetch(`${srv.url}/api/health`)).status, 200, 'other routes are not limited');
  } finally { srv.stop(); }
});

test('with no env vars the server starts in demo mode and the LLM routes answer 503', async () => {
  const srv = await startServer({});
  try {
    assert.equal((await post(`${srv.url}/api/parse`, { transcript: 'x' })).status, 503);
    assert.equal((await fetch(`${srv.url}/`)).status, 200);
    assert.deepEqual(await (await fetch(`${srv.url}/api/config`)).json(), {});
  } finally { srv.stop(); }
});
