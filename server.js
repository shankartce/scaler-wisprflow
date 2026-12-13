// Munshi server: serves the web app and a few small APIs. Zero npm dependencies
// (Node standard library only), so `docker compose up` cannot fail on npm.
//
//   GET  /api/health  -> { ok, llm: "gemini" | "off", model, stt: "gemini" | "groq" | "off", version, uptimeS, supabase, signIn }
//
//   Every response carries an x-request-id header and writes one JSON access-log line to stdout.
//   A request body over a route's limit gets 413 on every route.
//   POST /api/parse   -> { intent, customer, items:[{name,qty,unit}], amount, confidence }
//                        503 { error: "key not set" } when GEMINI_API_KEY is empty;
//                        the browser then uses its built-in rule-based parser.
//   POST /api/login   -> shop code + PIN sign-in (503 when Supabase is not configured)
//   POST /api/transcribe-parse -> { audio (base64), mimeType, customers, items } → parse + transcript
//                        STT_PROVIDER=gemini (default: Gemini audio) | groq (Groq Whisper, then Gemini text parse;
//                        intent null without a Gemini key). 503 no key, 429 rate limit, 413 over 1.5 MB, 502 failure
//   POST /api/tts     -> { text, lang } → audio/wav voice-note bill (503 no key, 429 rate limit, 502 failure)
//   POST /api/admin/shops -> staff only (Bearer token): create a shop + its sign-in (201/400/403/409/503)
//   POST /api/interest -> pilot sign-up from the landing page (201/204 honeypot/400 {field}/429/503 without Supabase)
//   GET  /admin       -> staff admin page
//   GET  /            -> landing page (public/landing.html); GET /app -> the ledger app (public/index.html)
//   GET  /api/config  -> { supabaseUrl, supabaseAnonKey } for pilot sync, or {} (demo only)

import http from 'node:http';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { send, readBody, serveStatic, withRequestLog } from './server/http.js';
import { LLM_ON, GEMINI_MODEL, callGemini, callGeminiAudio } from './server/gemini.js';
import { GROQ_ON, callGroqWhisper } from './server/groq.js';
import { resolveStt, transcribeClip } from './server/stt.js';
import { createSupabase, supabaseConfigured } from './server/supabase.js';
import { createLoginHandler, memoryFailures, supabaseFailures } from './server/auth.js';
import { createLimiter } from './server/limiter.js';
import { callGeminiTts, TTS_MAX_CHARS } from './server/tts.js';
import { createAdminHandler } from './server/admin.js';
import { createInterestHandler } from './server/interest.js';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), 'public');
const PORT = Number(process.env.PORT) || 3000;
const PIN_PEPPER = (process.env.PIN_PEPPER || '').trim();
const VERSION = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;
const STARTED = Date.now();
const STT = resolveStt({ requested: process.env.STT_PROVIDER, geminiOn: LLM_ON, groqOn: GROQ_ON });

const supabase = supabaseConfigured()
  ? createSupabase({
    url: process.env.SUPABASE_URL,
    anonKey: process.env.SUPABASE_ANON_KEY,
    serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  })
  : null;
const ttsLimiter = createLimiter({ max: 60 }); // voice notes per IP per 15 min (each call costs money)
// Gemini parses per IP per 15 min, shared by /api/parse and /api/transcribe-parse. Generous, because many shops can sit behind one
// carrier NAT address; over the limit the phone silently uses its rule parser.
const llmLimiter = createLimiter({ max: Number(process.env.LLM_RATE_LIMIT) || 600 });
const createShop = createAdminHandler({ supabase, pepper: PIN_PEPPER });
// Pilot sign-ups: 5 per IP per 15 min (counted only once a sign-up passes the checks).
const submitInterest = createInterestHandler({ supabase, limiter: createLimiter({ max: 5 }) });
// Wrong-PIN log lives in Supabase (survives restarts and free-tier sleeps); in memory only without it.
const login = createLoginHandler({ supabase, pepper: PIN_PEPPER, failures: supabase ? supabaseFailures(supabase) : memoryFailures() });

/** Client IP: Render's proxy appends it as the last x-forwarded-for entry (earlier ones can be spoofed). */
function clientIp(req) {
  const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean);
  return xff.length ? xff[xff.length - 1] : req.socket.remoteAddress || 'ip';
}

async function readJson(req, limit) {
  const raw = await readBody(req, limit);
  try { return JSON.parse(raw || '{}'); } catch { return null; }
}

const server = http.createServer(withRequestLog(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  try {
    if (pathname === '/api/health') {
      return send(res, 200, {
        ok: true, llm: LLM_ON ? 'gemini' : 'off', model: LLM_ON ? GEMINI_MODEL : null, stt: STT,
        version: VERSION, uptimeS: Math.round((Date.now() - STARTED) / 1000),
        supabase: Boolean(supabase), signIn: Boolean(supabase && PIN_PEPPER),
      });
    }
    if (pathname === '/api/parse') {
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
      if (!LLM_ON) return send(res, 503, { error: 'key not set', detail: 'GEMINI_API_KEY is not set; using the built-in rule parser.' });
      if (!llmLimiter.hit(clientIp(req))) return send(res, 429, { error: 'too many requests, using the rule parser' });
      const body = await readJson(req);
      if (!body || !body.transcript) return send(res, 400, { error: 'transcript required' });
      try {
        const parsed = await callGemini(body.transcript, body.customers, body.items);
        return send(res, 200, parsed);
      } catch (err) {
        console.warn('[parse] Gemini failed, client will fall back to rules:', err.message);
        return send(res, 502, { error: 'llm failed', detail: err.message });
      }
    }
    if (pathname === '/api/transcribe-parse') {
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
      if (STT === 'off') return send(res, 503, { error: 'key not set' });
      if (!llmLimiter.hit(clientIp(req))) return send(res, 429, { error: 'too many requests, using the rule parser' });
      if (Number(req.headers['content-length']) > 1_500_000) return send(res, 413, { error: 'clip too large' });
      let body;
      try { body = await readJson(req, 1_500_000); } catch { return send(res, 413, { error: 'clip too large' }); }
      if (!body || typeof body.audio !== 'string' || !body.audio) return send(res, 400, { error: 'audio required' });
      try {
        return send(res, 200, await transcribeClip({ stt: STT, llmOn: LLM_ON, body, callGeminiAudio, callGemini, callGroqWhisper }));
      } catch (err) {
        console.warn(`[transcribe-parse] ${STT} failed:`, err.message);
        return send(res, 502, { error: 'llm failed', detail: err.message });
      }
    }
    if (pathname === '/api/tts') {
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
      if (!LLM_ON) return send(res, 503, { error: 'key not set' });
      const body = await readJson(req, 10_000);
      const text = body && typeof body.text === 'string' ? body.text.trim() : '';
      if (!text || text.length > TTS_MAX_CHARS) return send(res, 400, { error: `text required, at most ${TTS_MAX_CHARS} characters` });
      if (!ttsLimiter.hit(clientIp(req))) return send(res, 429, { error: 'too many voice notes, try later' });
      try {
        const wav = await callGeminiTts({ text, lang: body.lang });
        return send(res, 200, wav, { 'content-type': 'audio/wav' });
      } catch (err) {
        console.warn('[tts] failed:', err.message);
        return send(res, 502, { error: 'tts failed', detail: err.message });
      }
    }
    if (pathname === '/api/config') {
      return send(res, 200, supabase ? { supabaseUrl: process.env.SUPABASE_URL, supabaseAnonKey: process.env.SUPABASE_ANON_KEY } : {});
    }
    if (pathname === '/api/login') {
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
      const r = await login(await readJson(req, 2_000), clientIp(req));
      return send(res, r.status, r.json);
    }
    if (pathname === '/api/interest') {
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
      const r = await submitInterest(await readJson(req, 4_000), clientIp(req));
      return r.status === 204 ? (res.writeHead(204), res.end()) : send(res, r.status, r.json);
    }
    if (pathname === '/api/admin/shops') {
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
      const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
      const r = await createShop(token, await readJson(req, 4_000));
      return send(res, r.status, r.json);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    if (pathname === '/admin' || pathname === '/admin/') return serveStatic(req, res, '/admin.html', ROOT);
    // The landing page is the front door; the ledger app lives at /app (asset paths in index.html are absolute,
    // so /app/ and deep links load it too). Any other path without an extension still opens the app.
    if (pathname === '/') return serveStatic(req, res, '/landing.html', ROOT);
    if (pathname === '/app' || pathname === '/app/') return serveStatic(req, res, '/index.html', ROOT);
    return serveStatic(req, res, pathname, ROOT);
  } catch (err) {
    if (err && err.status === 413) return send(res, 413, { error: 'too large' });
    console.error(err);
    return send(res, 500, { error: 'server error' });
  }
}));

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Munshi running on http://localhost:${PORT}  (LLM parser: ${LLM_ON ? 'Gemini ' + GEMINI_MODEL : 'off - rule-based parser'}; voice: ${STT}; shop sign-in: ${supabase && PIN_PEPPER ? 'on' : 'off'})`);
});
