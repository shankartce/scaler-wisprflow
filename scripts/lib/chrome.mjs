// Headless Chrome over the DevTools protocol, with no dependencies (dev scripts only: needs a local Chrome).
// Used by smoke-browser.mjs and make-icons.mjs. Env: CHROME_PATH (default: the usual Windows install path).
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Start headless Chrome and attach to its first page.
 * @param {{ port: number, onEvent?: (msg: any) => void }} opts
 * @returns {Promise<{ send: (method: string, params?: object) => Promise<any>,
 *   evaluate: (expr: string) => Promise<any>, close: () => void }>}
 */
export async function launchChrome({ port, onEvent = () => {} }) {
  const profile = mkdtempSync(join(tmpdir(), 'bk-chrome-'));
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });
  let targets = [];
  for (let i = 0; i < 50; i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); if (targets.some((t) => t.type === 'page')) break; } catch { /* not up yet */ }
    await sleep(200);
  }
  const page = targets.find((t) => t.type === 'page');
  if (!page) { chrome.kill(); throw new Error('Chrome did not start (set CHROME_PATH)'); }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); return; }
    onEvent(msg);
  });
  const send = (method, params = {}) => new Promise((r) => { const n = ++id; pending.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true });
    if (r.result.exceptionDetails) throw new Error('eval failed: ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text) + '\n' + expr);
    return r.result.result.value;
  };
  return { send, evaluate, close: () => { try { ws.close(); } catch { /* closed */ } chrome.kill(); } };
}
