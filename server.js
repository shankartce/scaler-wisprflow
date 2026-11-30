// BolKhata server: serves the web app and an optional LLM parsing endpoint.
// Zero dependencies (Node standard library only), so `docker compose up` cannot fail on npm.
//
//   GET  /api/health  -> { ok, llm: "gemini" | "off", model }
//   POST /api/parse   -> { intent, customer, items:[{name,qty,unit}], amount, confidence }
//                        503 { error: "key not set" } when GEMINI_API_KEY is empty;
//                        the browser then uses its built-in rule-based parser.

import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), 'public');
const PORT = Number(process.env.PORT) || 3000;
const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim();
const GEMINI_MODEL = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
const LLM_TIMEOUT_MS = 6000;
const LLM_ON = GEMINI_API_KEY.length > 0 && !/your-gemini-api-key/i.test(GEMINI_API_KEY);

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

const INTENTS = ['credit', 'payment', 'query', 'undo', 'reminder', 'confirm', 'deny', 'cancel', 'correction', 'name', 'number', 'unknown'];
const UNITS = ['kg', 'g', 'litre', 'ml', 'packet', 'piece', 'dozen'];

function buildPrompt(transcript, customers, items) {
  const cust = (customers || []).slice(0, 200).map((c) => c.honorific ? `${c.name} (${c.honorific})` : c.name).join('; ');
  const its = (items || []).slice(0, 300).map((i) => `${i.name} [${(i.aliases || []).join(', ')}] per ${i.unit}`).join('; ');
  return `You parse what an Indian kirana (grocery) shop owner says into JSON for a credit (udhaar) book.
The owner mixes Tamil, Hindi and English (Tanglish/Hinglish), uses brand names and honorifics
(akka, anna, bhaiya, didi), and says numbers in any of the three languages:
onnu/oru/ek=1, rendu/do=2, moonu/teen=3, naalu/chaar=4, anju/paanch=5, arai/aadha/half=0.5,
kaal/paav/quarter=0.25, dedh=1.5, dhai=2.5, "saade teen"=3.5, nooru/sau=100, aayiram/hazaar=1000.
The transcript comes from speech recognition and may be misheard ("Lechumi" for Lakshmi,
"to kilo" for two kilo) or written in Tamil/Devanagari script.

Saved customers: ${cust || 'none'}
Saved items (name [aliases] per unit): ${its || 'none'}

Return ONLY a JSON object with these keys:
{"intent": one of ${INTENTS.join('|')},
 "customer": the customer's name as spoken, corrected to the saved spelling if clearly the same person, keep the honorific if spoken, else null,
 "items": [{"name": saved item name if it matches an alias, otherwise the spoken item name, "qty": number or null, "unit": one of ${UNITS.join('|')} or null}],
 "amount": number or null (payment amount; the threshold for "who owes more than N"; a rupee amount for credit given without items),
 "method": "cash" | "UPI" | "card" | null,
 "all": true if a reminder is for everyone, else false,
 "remove": true if the owner asks to remove the listed items from the pending entry,
 "confidence": 0 to 1}

Intent guide: credit = items/amount given on credit ("udhaar", "kadan", "likh do", or just items for a customer);
payment = customer paid ("paid", "kuduthaan", "diya", "jama"); query = balances ("evvalavu baaki", "kitna baaki",
"who owes more than 2000"); undo = cancel/delete the last entry ("last entry delete pannu");
reminder = send WhatsApp reminder/bill; confirm = yes/sari/haan/ok; deny = no/illa/nahi;
cancel = abandon; correction = changes to the pending entry without a customer ("milk two", "no, rice 3 kilo");
name = only a customer name; number = only a number. Never calculate prices or totals.
Use confidence below 0.7 when the sentence is unclear or not about the shop.

Transcript: ${JSON.stringify(String(transcript).slice(0, 500))}`;
}

function sanitize(out) {
  const o = typeof out === 'object' && out ? out : {};
  const num = (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
  return {
    intent: INTENTS.includes(o.intent) ? o.intent : 'unknown',
    customer: typeof o.customer === 'string' && o.customer.trim() ? o.customer.trim() : null,
    items: Array.isArray(o.items) ? o.items.slice(0, 30).map((i) => ({
      name: String((i && i.name) || '').trim(),
      qty: num(i && i.qty),
      unit: i && UNITS.includes(i.unit) ? i.unit : null,
    })).filter((i) => i.name) : [],
    amount: num(o.amount),
    method: ['cash', 'UPI', 'card'].includes(o.method) ? o.method : null,
    all: Boolean(o.all),
    remove: Boolean(o.remove),
    confidence: Math.max(0, Math.min(1, num(o.confidence) ?? 0.5)),
    source: 'gemini',
  };
}

async function callGemini(transcript, customers, items) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), LLM_TIMEOUT_MS);
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: buildPrompt(transcript, customers, items) }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json', maxOutputTokens: 512 },
      }),
    });
    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
    const json = JSON.parse(text.replace(/^```(?:json)?|```$/g, '').trim());
    return sanitize(json);
  } finally {
    clearTimeout(timer);
  }
}

function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  const payload = isBuf || typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, {
    'content-type': isBuf || typeof body === 'string' ? headers['content-type'] || 'text/plain' : 'application/json; charset=utf-8',
    'cache-control': 'no-cache',
    ...headers,
  });
  res.end(payload);
}

function readBody(req, limit = 100_000) {
  return new Promise((ok, fail) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { fail(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => ok(Buffer.concat(chunks).toString('utf8')));
    req.on('error', fail);
  });
}

async function serveStatic(req, res, pathname) {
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

const server = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  try {
    if (pathname === '/api/health') {
      return send(res, 200, { ok: true, llm: LLM_ON ? 'gemini' : 'off', model: LLM_ON ? GEMINI_MODEL : null });
    }
    if (pathname === '/api/parse') {
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
      if (!LLM_ON) return send(res, 503, { error: 'key not set', detail: 'GEMINI_API_KEY is not set; using the built-in rule parser.' });
      const body = JSON.parse((await readBody(req)) || '{}');
      if (!body.transcript) return send(res, 400, { error: 'transcript required' });
      try {
        const parsed = await callGemini(body.transcript, body.customers, body.items);
        return send(res, 200, parsed);
      } catch (err) {
        console.warn('[parse] Gemini failed, client will fall back to rules:', err.message);
        return send(res, 502, { error: 'llm failed', detail: err.message });
      }
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    return serveStatic(req, res, pathname);
  } catch (err) {
    console.error(err);
    return send(res, 500, { error: 'server error' });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`BolKhata running on http://localhost:${PORT}  (LLM parser: ${LLM_ON ? 'Gemini ' + GEMINI_MODEL : 'off - rule-based parser'})`);
});
