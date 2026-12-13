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
  const lines = [];
  let buf = '';
  child.stdout.on('data', (d) => {
    buf += String(d);
    const parts = buf.split(/\r?\n/);
    buf = parts.pop();
    lines.push(...parts.filter(Boolean));
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start')), 5000);
    child.stdout.on('data', (d) => { if (String(d).includes('running')) { clearTimeout(timer); resolve(); } });
    child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`server exited ${code}`)); });
  });
  return { url: `http://127.0.0.1:${port}`, stop: () => child.kill(), lines };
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

test('/api/interest answers 503 with no Supabase, so the landing form can say sign-ups open soon; GET is refused', async () => {
  const srv = await startServer({});
  try {
    const res = await post(`${srv.url}/api/interest`, { shopName: 'Murugan Stores', phone: '9876543210', lang: 'ta', role: 'owner' });
    assert.equal(res.status, 503);
    assert.equal((await fetch(`${srv.url}/api/interest`)).status, 405);
    // Sign-up bodies never reach the access log.
    assert.ok(!srv.lines.some((l) => l.includes('9876543210')));
  } finally { srv.stop(); }
});

const waitFor = async (fn, ms = 2000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) return v;
    await new Promise((r) => setTimeout(r, 20));
  }
};

test('an oversized body gets 413 on every POST route, never 500', async () => {
  const srv = await startServer({ GEMINI_API_KEY: 'test-key-not-real' });
  try {
    const big = 'x'.repeat(3_000_000);
    // Several concurrent uploads per route: closing the socket before the body is read races the client's
    // upload (ECONNRESET, "fetch failed"), and a single request only loses that race now and then.
    const paths = ['/api/parse', '/api/tts', '/api/login', '/api/admin/shops', '/api/interest', '/api/transcribe-parse'];
    for (let round = 0; round < 4; round++) {
      await Promise.all(paths.map(async (path) => {
        const res = await fetch(`${srv.url}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: big });
        assert.equal(res.status, 413, path);
      }));
    }
  } finally { srv.stop(); }
});

test('every response carries a request id and one JSON log line', async () => {
  const srv = await startServer({});
  try {
    const res = await fetch(`${srv.url}/api/health?x=1`);
    const id = res.headers.get('x-request-id');
    assert.ok(id && id.length >= 8);
    const echoed = await fetch(`${srv.url}/api/health`, { headers: { 'x-request-id': 'test-req-12345678' } });
    assert.equal(echoed.headers.get('x-request-id'), 'test-req-12345678');
    const line = await waitFor(() => srv.lines.map((l) => { try { return JSON.parse(l); } catch { return null; } })
      .find((j) => j && j.id === id));
    assert.ok(line, 'one JSON line for the request');
    assert.equal(line.path, '/api/health');
    assert.equal(line.status, 200);
    assert.equal(line.method, 'GET');
    assert.equal(typeof line.ms, 'number');
  } finally { srv.stop(); }
});

test('health reports version, uptime and what is configured', async () => {
  const srv = await startServer({});
  try {
    const h = await (await fetch(`${srv.url}/api/health`)).json();
    assert.equal(h.ok, true);
    assert.equal(h.version, '1.0.0');
    assert.equal(typeof h.uptimeS, 'number');
    assert.equal(h.supabase, false);
    assert.equal(h.signIn, false);
  } finally { srv.stop(); }
});

test('GET / serves the landing page; /app and /app/ serve the app with absolute asset paths', async () => {
  const srv = await startServer({});
  try {
    const landing = await (await fetch(`${srv.url}/`)).text();
    assert.match(landing, /<body class="landing"/);
    for (const path of ['/app', '/app/', '/app?x=1', '/app#customers']) {
      const res = await fetch(`${srv.url}${path}`);
      assert.equal(res.status, 200, path);
      const html = await res.text();
      assert.match(html, /<main id="view"/, path);
      assert.match(html, /src="\/js\/app\.js"/, path);
      assert.match(html, /href="\/styles\.css"/, path);
      assert.doesNotMatch(html, /(src|href)="(?!\/|https?:|#)/, `${path}: every asset path is absolute`);
    }
  } finally { srv.stop(); }
});

test('health reports the cloud ear (stt), and a Groq key alone turns /api/transcribe-parse on', async () => {
  const none = await startServer({});
  try {
    assert.equal((await (await fetch(`${none.url}/api/health`)).json()).stt, 'off');
    assert.equal((await post(`${none.url}/api/transcribe-parse`, {})).status, 503);
  } finally { none.stop(); }
  const gem = await startServer({ GEMINI_API_KEY: 'test-key-not-real', GROQ_API_KEY: 'g' });
  try {
    assert.equal((await (await fetch(`${gem.url}/api/health`)).json()).stt, 'gemini', 'Gemini unless STT_PROVIDER=groq');
  } finally { gem.stop(); }
  const groq = await startServer({ GEMINI_API_KEY: 'test-key-not-real', GROQ_API_KEY: 'g', STT_PROVIDER: 'groq' });
  try {
    const h = await (await fetch(`${groq.url}/api/health`)).json();
    assert.equal(h.stt, 'groq');
    assert.equal(h.llm, 'gemini');
  } finally { groq.stop(); }
  const only = await startServer({ GROQ_API_KEY: 'g' });
  try {
    const h = await (await fetch(`${only.url}/api/health`)).json();
    assert.deepEqual([h.llm, h.stt], ['off', 'groq']);
    assert.equal((await post(`${only.url}/api/transcribe-parse`, {})).status, 400, 'on, and asks for audio');
    assert.equal((await post(`${only.url}/api/parse`, { transcript: 'x' })).status, 503, 'text parse still needs Gemini');
  } finally { only.stop(); }
});
