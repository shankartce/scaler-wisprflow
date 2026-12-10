// Small HTTP helpers shared by the server routes (Node standard library only).
import { readFile, stat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { extname, join, normalize } from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

export function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  const payload = isBuf || typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, {
    'content-type': isBuf || typeof body === 'string' ? headers['content-type'] || 'text/plain' : 'application/json; charset=utf-8',
    'cache-control': 'no-cache',
    ...headers,
  });
  res.end(payload);
}

/**
 * Read a request body up to `limit` bytes. A larger body rejects with an Error whose `status` is 413.
 * The rest of the body is drained (not destroyed), so the client still receives the 413 response.
 * @param {import('node:http').IncomingMessage} req
 * @param {number} [limit]
 * @returns {Promise<string>}
 */
export function readBody(req, limit = 100_000) {
  return new Promise((ok, fail) => {
    let size = 0; let over = false; const chunks = [];
    const tooLarge = () => { over = true; chunks.length = 0; fail(Object.assign(new Error('too large'), { status: 413 })); };
    if (Number(req.headers && req.headers['content-length']) > limit) tooLarge();
    req.on('data', (c) => {
      if (over) return;
      size += c.length;
      if (size > limit) tooLarge(); else chunks.push(c);
    });
    req.on('end', () => { if (!over) ok(Buffer.concat(chunks).toString('utf8')); });
    req.on('error', fail);
  });
}

/**
 * Wrap a request handler: every response gets an `x-request-id` header (the caller's, if well formed) and
 * one JSON access-log line when it finishes. Bodies, headers and IPs are never logged.
 */
export function withRequestLog(handler, { log = (line) => console.log(line), now = Date.now } = {}) {
  return (req, res) => {
    const start = now();
    const given = String(req.headers['x-request-id'] || '');
    const id = /^[\w-]{8,64}$/.test(given) ? given : randomUUID();
    res.setHeader('x-request-id', id);
    res.on('finish', () => {
      let path = '';
      try { path = new URL(req.url, 'http://localhost').pathname; } catch { path = '?'; }
      log(JSON.stringify({ t: new Date().toISOString(), id, method: req.method, path, status: res.statusCode, ms: now() - start }));
    });
    return handler(req, res);
  };
}

export async function serveStatic(req, res, pathname, ROOT) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || !extname(rel)) rel = '/index.html'; // single-page app
  const file = normalize(join(ROOT, rel));
  if (!file.startsWith(ROOT)) return send(res, 403, 'Forbidden');
  try {
    const st = await stat(file);
    if (!st.isFile()) throw new Error('not a file');
    const body = await readFile(file);
    return send(res, 200, body, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
  } catch {
    return send(res, 404, 'Not found');
  }
}
