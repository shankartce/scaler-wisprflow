// Staff admin page: sign in as a staff user (Supabase email + password; RLS lets staff read and
// write every shop), create shops, import customers and opening balances, fill prices, record
// check-ins, read pilot metrics and copy the Wispr Flow dictionary list.

import { toRow, fromRow } from './sync.js';
import { refreshIfNeeded } from './session.js';
import { computeMetrics } from './metrics.js';
import { parseCustomerCsv, importBatch, importGate, wisprDictionary, metricsCsv, interestTable } from './admin-data.js';
import { istDate } from './dates.js';
import { esc } from './ui/dom.js';

const KEY = 'bolkhata.staff';
const $ = (sel) => document.querySelector(sel);
const pct = (v) => (v == null ? '–' : `${Math.round(v * 100)}%`);
const inr = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');

let cfg = {};
let session = null;
let data = null; // { shops, entries, events, checkins }
let current = null; // { shop, tab }

// ------------------------------------------------------------------ Supabase access (as staff)
async function token() {
  session = await refreshIfNeeded(session, { supabaseUrl: cfg.supabaseUrl, anonKey: cfg.supabaseAnonKey });
  localStorage.setItem(KEY, JSON.stringify(session));
  return session.accessToken;
}

async function api(path, { method = 'GET', body, prefer, range } = {}) {
  const res = await fetch(`${cfg.supabaseUrl.replace(/\/+$/, '')}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: cfg.supabaseAnonKey,
      authorization: `Bearer ${await token()}`,
      'content-type': 'application/json',
      ...(prefer ? { prefer } : {}),
      ...(range ? { range } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${path.split('?')[0]}: HTTP ${res.status} ${await res.text()}`);
  return res.status === 204 || method !== 'GET' && !prefer?.includes('representation') ? null : res.json();
}

/** Read every row (Supabase returns at most 1000 per request). */
async function all(path) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const rows = await api(path, { range: `${from}-${from + 999}` });
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

async function load() {
  const [shops, entries, events, checkins, customers, items] = await Promise.all([
    all('shops?select=*&order=code'),
    all('entries?select=*&order=id'),
    all('events?select=id,shop_id,type,source,ts&type=eq.command&order=id'),
    all('checkins?select=*&order=created_at'),
    all('customers?select=*&order=name'),
    all('items?select=*&deleted_at=is.null&order=name'),
  ]);
  data = {
    shops,
    entries: entries.map((r) => fromRow('entries', r)),
    events: events.map((r) => ({ shopId: r.shop_id, type: r.type, source: r.source, ts: r.ts })),
    checkins: checkins.map((r) => ({
      id: r.id, shopId: r.shop_id, kind: r.kind, weekStart: r.week_start, notebookCount: r.notebook_count,
      bolkhataCount: r.bolkhata_count, disputes: r.disputes, notes: r.notes, createdAt: r.created_at,
    })),
    customers: customers.map((r) => fromRow('customers', r)),
    items: items.map((r) => fromRow('items', r)),
    // Read on its own: until migration 002 is applied the table is missing, and that must not break the page.
    interest: await api('interest?select=*&order=created_at.desc&limit=500').catch(() => null),
  };
}

const forShop = (list, id) => list.filter((x) => x.shopId === id);
const shopMetrics = (shop) => computeMetrics({
  entries: forShop(data.entries, shop.id), events: forShop(data.events, shop.id), checkins: forShop(data.checkins, shop.id),
});

// ------------------------------------------------------------------ screens
function renderSignIn(msg = '') {
  $('#who').hidden = true;
  if (!cfg.supabaseUrl) {
    $('#view').innerHTML = '<h2>Admin is not set up</h2><p class="note">The server has no SUPABASE_URL / SUPABASE_ANON_KEY yet.</p>';
    return;
  }
  $('#view').innerHTML = `<h2>Staff sign-in</h2>
    <form id="login" class="list" style="padding:14px">
      <div class="field"><label for="em">Email</label><input id="em" type="email" required autocomplete="username"></div>
      <div class="field"><label for="pw">Password</label><input id="pw" type="password" required autocomplete="current-password"></div>
      <p class="note err">${esc(msg)}</p>
      <button class="btn" type="submit">Sign in</button>
    </form>`;
  $('#login').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await fetch(`${cfg.supabaseUrl.replace(/\/+$/, '')}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: { apikey: cfg.supabaseAnonKey, 'content-type': 'application/json' },
        body: JSON.stringify({ email: $('#em').value.trim(), password: $('#pw').value }),
      });
      if (!res.ok) return renderSignIn('Wrong email or password.');
      const j = await res.json();
      if (!j.user || !j.user.app_metadata || j.user.app_metadata.role !== 'staff') return renderSignIn('This account is not a staff account.');
      session = { accessToken: j.access_token, refreshToken: j.refresh_token, expiresAt: Date.now() + j.expires_in * 1000, email: j.user.email };
      localStorage.setItem(KEY, JSON.stringify(session));
      start();
    } catch { renderSignIn('No connection.'); }
  });
}

function renderShops(msg = '') {
  current = null;
  const rows = data.shops.map((s) => {
    const m = shopMetrics(s);
    const week = forShop(data.entries, s.id).filter((e) => !e.voidedAt && e.type !== 'opening' && e.ts > Date.now() - 7 * 86400000).length;
    return `<tr><td><a href="#" data-shop="${esc(s.id)}">${esc(s.code)}</a></td><td>${esc(s.name || '')}</td>
      <td class="r">${week}</td><td class="r">${pct(m.firstTimeRate)}</td><td class="r">${m.dailyActiveLast7}/7</td>
      <td class="r">${inr(m.overdue30.amount)}</td></tr>`;
  }).join('');
  $('#view').innerHTML = `
    <p class="note">${esc(msg)}</p>
    <h2>Shops (${data.shops.length})</h2>
    <table class="grid"><tr><th>Code</th><th>Name</th><th class="r">Entries 7d</th><th class="r">First time</th><th class="r">Active days</th><th class="r">Overdue 30d+</th></tr>${rows || '<tr><td colspan="6">No shops yet</td></tr>'}</table>
    <div class="actions"><button class="btn secondary" id="export">Export metrics CSV</button><button class="btn secondary" id="reload">Refresh</button><button class="btn secondary" id="logout">Sign out</button></div>
    <h2>Pilot sign-ups${data.interest ? ` (${data.interest.length})` : ''}</h2>
    ${interestTable(data.interest)}
    <h2>Create shop</h2>
    <form id="create" class="list" style="padding:14px" autocomplete="off">
      <div class="field"><label for="c-code">Shop code (3–12 letters/digits)</label><input id="c-code" required></div>
      <div class="field"><label for="c-pin">4-digit PIN</label><input id="c-pin" inputmode="numeric" maxlength="4" required></div>
      <div class="field"><label for="c-name">Shop name</label><input id="c-name"></div>
      <div class="field"><label for="c-owner">Owner name</label><input id="c-owner"></div>
      <div class="field"><label for="c-lang">Language</label><select id="c-lang"><option value="ta">Tamil</option><option value="hi">Hindi</option><option value="en">English</option></select></div>
      <p class="note" id="c-msg"></p>
      <button class="btn" type="submit">Create shop</button>
    </form>`;
  $('#view').querySelectorAll('[data-shop]').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault();
    renderShop(data.shops.find((s) => s.id === a.dataset.shop), 'customers');
  }));
  $('#reload').addEventListener('click', refresh);
  $('#logout').addEventListener('click', () => { localStorage.removeItem(KEY); session = null; renderSignIn(); });
  $('#export').addEventListener('click', () => {
    const csv = metricsCsv(data.shops.map((s) => ({ code: s.code, name: s.name, metrics: shopMetrics(s) })));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `munshi-pilot-metrics-${istDate(Date.now())}.csv`;
    a.click();
  });
  $('#create').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('#c-msg');
    msg.textContent = 'Creating…';
    const res = await fetch('/api/admin/shops', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${await token()}` },
      body: JSON.stringify({ code: $('#c-code').value.trim(), pin: $('#c-pin').value.trim(), name: $('#c-name').value.trim(), ownerName: $('#c-owner').value.trim(), lang: $('#c-lang').value }),
    });
    const j = await res.json().catch(() => ({}));
    if (res.status !== 201) { msg.textContent = j.error || `Failed (HTTP ${res.status})`; return; }
    await refresh(`Shop ${j.code} created. Give the owner the code and PIN.`);
  });
}

const TABS = [['customers', 'Customers'], ['prices', 'Prices'], ['checkins', 'Check-ins'], ['metrics', 'Metrics'], ['wispr', 'Wispr list']];

function renderShop(shop, tab, msg = '') {
  current = { shop, tab };
  const body = { customers: customersTab, prices: pricesTab, checkins: checkinsTab, metrics: metricsTab, wispr: wisprTab }[tab](shop);
  $('#view').innerHTML = `<button class="back" id="back">← Shops</button>
    <h2>${esc(shop.code)} · ${esc(shop.name || '')}</h2>
    <div class="subtabs">${TABS.map(([k, l]) => `<button class="btn secondary small ${k === tab ? 'active' : ''}" data-tab="${k}">${l}</button>`).join('')}</div>
    <p class="note">${esc(msg)}</p>${body.html}`;
  $('#back').addEventListener('click', () => renderShops());
  $('#view').querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => renderShop(shop, b.dataset.tab)));
  body.bind && body.bind();
}

function balance(shopId, customerId) {
  return forShop(data.entries, shopId).filter((e) => e.customerId === customerId && !e.voidedAt)
    .reduce((s, e) => s + (e.type === 'payment' ? -e.amount : e.amount), 0);
}

// A CSV batch that was not fully saved is kept (fixed UUIDs, importGate) so Retry re-sends the same rows.
// While one is pending, a new import is refused: a re-paste would mint new ids and duplicate customers.
const postRows = (table, rows) => api(`${table}?on_conflict=id`, {
  method: 'POST', body: rows.map((x) => toRow(table, x)), prefer: 'resolution=merge-duplicates,return=minimal',
});

async function sendImport(shop, batch, { retry = false } = {}) {
  const gate = importGate(localStorage, shop.id);
  try { if (!retry) gate.start(batch); } catch (err) {
    renderShop(shop, 'customers', err.message);
    return;
  }
  document.querySelectorAll('#csv-go, #csv-retry, #csv-discard').forEach((b) => { b.disabled = true; });
  const r = await importBatch(batch, postRows);
  if (!r.ok) {
    const what = r.failedAt === 'entries' ? 'Customers were saved but their old dues were not' : 'Nothing was saved';
    renderShop(shop, 'customers', `${what}: ${r.error}`); // shows Retry / Discard; import stays off
    return;
  }
  gate.finish();
  await refresh(`Imported ${batch.customers.length} customer(s) and ${batch.entries.length} opening balance(s).`);
}

function customersTab(shop) {
  const cs = forShop(data.customers, shop.id);
  const pending = importGate(localStorage, shop.id).pending;
  return {
    html: `<table class="grid"><tr><th>Customer</th><th>Phone</th><th>Lang</th><th class="r">Balance</th></tr>
      ${cs.map((c) => `<tr><td>${esc(c.name)} ${esc(c.honorific || '')}</td><td>${esc(c.phone || '')}</td><td>${esc(c.lang || '')}</td><td class="r">${inr(balance(shop.id, c.id))}</td></tr>`).join('') || '<tr><td colspan="4">No customers yet</td></tr>'}</table>
      <h2>Import customers and old dues</h2>
      <p class="note">One customer per line: <code>name,honorific,phone,lang,opening,oldest_date</code> — e.g.
        <code>Lakshmi,akka,9876501001,ta,1700,12/11/2026</code>. The date is when the oldest unpaid purchase was.</p>
      <textarea class="csv" id="csv" spellcheck="false"></textarea>
      <div id="csv-out" class="note">${pending ? `<span class="err">An earlier import of ${pending.customers.length} customer(s) was not fully saved.</span><br>
        <button class="btn" id="csv-retry">Retry saving</button> <button class="btn secondary" id="csv-discard">Discard it</button>` : ''}</div>
      <div class="actions"><button class="btn" id="csv-go" ${pending ? 'disabled' : ''}>Check and import</button></div>`,
    bind() {
      $('#csv-retry')?.addEventListener('click', () => sendImport(shop, pending, { retry: true }));
      $('#csv-discard')?.addEventListener('click', () => {
        if (!confirm('Discard the unsaved import? Customers already saved stay; their old dues must be entered again.')) return;
        importGate(localStorage, shop.id).discard();
        refresh('Discarded. The customer list is reloaded, so a new paste is checked against what was saved.'); // fresh phones for the duplicate check
      });
      $('#csv-go').addEventListener('click', async () => {
        const r = parseCustomerCsv($('#csv').value, { shopId: shop.id, existing: cs });
        const out = $('#csv-out');
        if (r.errors.length) {
          out.innerHTML = `<span class="err">Fix these lines first (nothing was imported):</span><br>${r.errors.map((e) => `Line ${e.line}: ${esc(e.error)}`).join('<br>')}`;
          return;
        }
        if (!r.customers.length) { out.textContent = 'Nothing to import.'; return; }
        await sendImport(shop, r);
      });
    },
  };
}

function pricesTab(shop) {
  const items = forShop(data.items, shop.id);
  const unpriced = items.filter((i) => i.priceStatus === 'unconfirmed');
  return {
    html: `<p class="note">${unpriced.length} item(s) without a price. Prices save when you leave the box.</p>
      <table class="grid"><tr><th>Item</th><th>Unit</th><th class="r">Price ₹</th></tr>
      ${[...unpriced, ...items.filter((i) => i.priceStatus !== 'unconfirmed')].map((i) => `<tr><td>${esc(i.name)}</td><td>${esc(i.unit)}</td>
        <td class="r"><input data-item="${esc(i.id)}" type="number" min="0" step="0.5" style="width:90px" value="${esc(i.price ?? '')}" placeholder="price?"></td></tr>`).join('') || '<tr><td colspan="3">No items yet (the shop adds the starter list from the phone)</td></tr>'}</table>`,
    bind() {
      $('#view').querySelectorAll('[data-item]').forEach((inp) => inp.addEventListener('change', async () => {
        const price = Number(inp.value);
        if (!(price > 0)) return;
        try {
          await api(`items?id=eq.${encodeURIComponent(inp.dataset.item)}`, { method: 'PATCH', body: { price, price_status: 'confirmed', updated_at: Date.now() } });
          const it = data.items.find((x) => x.id === inp.dataset.item);
          Object.assign(it, { price, priceStatus: 'confirmed' });
          inp.style.outline = '2px solid var(--green)';
        } catch (err) { alert(err.message); }
      }));
    },
  };
}

function checkinsTab(shop) {
  const list = forShop(data.checkins, shop.id);
  return {
    html: `<table class="grid"><tr><th>Kind</th><th>Week</th><th class="r">Notebook</th><th class="r">Munshi</th><th class="r">Disputes</th><th>Notes</th></tr>
      ${list.map((c) => `<tr><td>${esc(c.kind)}</td><td>${esc(c.weekStart || String(c.createdAt || '').slice(0, 10))}</td><td class="r">${esc(c.notebookCount ?? '')}</td><td class="r">${esc(c.bolkhataCount ?? '')}</td><td class="r">${esc(c.disputes ?? '')}</td><td>${esc(c.notes || '')}</td></tr>`).join('') || '<tr><td colspan="6">No check-ins yet</td></tr>'}</table>
      <h2>Weekly check-in</h2>
      <form id="wk" class="list" style="padding:14px">
        <div class="field"><label for="wk-start">Week starting</label><input id="wk-start" type="date" required></div>
        <div class="field"><label for="wk-nb">Credit sales in the notebook (spot-check)</label><input id="wk-nb" type="number" min="0" required></div>
        <div class="field"><label for="wk-bk">The same sales found in Munshi</label><input id="wk-bk" type="number" min="0" required></div>
        <div class="field"><label for="wk-d">Disputes the owner reports this week</label><input id="wk-d" type="number" min="0" required></div>
        <div class="field"><label for="wk-n">Notes (who records udhaar, problems)</label><input id="wk-n"></div>
        <button class="btn" type="submit">Save weekly check-in</button>
      </form>
      <h2>Baseline (at onboarding)</h2>
      <form id="bl" class="list" style="padding:14px">
        <div class="field"><label for="bl-d">Month-end disputes in a typical month</label><input id="bl-d" type="number" min="0" required></div>
        <div class="field"><label for="bl-n">Notes (notebook habits, who gives credit)</label><input id="bl-n"></div>
        <button class="btn" type="submit">Save baseline</button>
      </form>`,
    bind() {
      const save = async (row) => {
        try {
          await api('checkins', { method: 'POST', body: { shop_id: shop.id, ...row }, prefer: 'return=minimal' });
          await refresh();
          renderShop(shop, 'checkins', 'Saved.');
        } catch (err) { alert(err.message); }
      };
      $('#wk').addEventListener('submit', (e) => {
        e.preventDefault();
        const nb = Number($('#wk-nb').value);
        const bk = Number($('#wk-bk').value);
        if (bk > nb) { alert('Munshi count cannot be more than the notebook count for the spot-check.'); return; }
        save({ kind: 'weekly', week_start: $('#wk-start').value, notebook_count: nb, bolkhata_count: bk, disputes: Number($('#wk-d').value), notes: $('#wk-n').value.trim() || null });
      });
      $('#bl').addEventListener('submit', (e) => {
        e.preventDefault();
        save({ kind: 'baseline', disputes: Number($('#bl-d').value), notes: $('#bl-n').value.trim() || null });
      });
    },
  };
}

const PARSER_LABELS = {
  'gemini-audio': 'Gemini audio', 'groq-whisper': 'Groq Whisper',
  rules: 'Rules (Chrome or typed)', 'gemini-text': 'Gemini text (Chrome or typed)', unknown: 'Not recorded (older)',
};

function metricsTab(shop) {
  const m = shopMetrics(shop);
  const src = ['earpiece', 'wispr', 'typed', 'chip'];
  return {
    html: `<table class="grid">
      <tr><td>Entries recorded (excl. opening balances)</td><td class="r">${m.entries}</td></tr>
      <tr><td>Correct first time (target ≥ 95%)</td><td class="r">${pct(m.firstTimeRate)}</td></tr>
      <tr><td>Credit sales recorded, latest spot-check (target ≥ 80%)</td><td class="r">${pct(m.recordedRate)}</td></tr>
      <tr><td>Days used in the last 7</td><td class="r">${m.dailyActiveLast7}</td></tr>
      <tr><td>Unpaid for more than 30 days</td><td class="r">${inr(m.overdue30.amount)} · ${m.overdue30.customers} customer(s)</td></tr>
      <tr><td>Disputes: baseline → latest week</td><td class="r">${m.disputes.baseline ?? '–'} → ${m.disputes.latestWeek ?? '–'}</td></tr>
      </table>
      <h2>By voice mode</h2>
      <table class="grid"><tr><th>Source</th><th class="r">Entries</th><th class="r">Correct first time</th></tr>
      ${src.map((s) => `<tr><td>${s}</td><td class="r">${m.bySource[s].count}</td><td class="r">${pct(m.bySource[s].firstTimeRate)}</td></tr>`).join('')}</table>
      <h2>By ear (who heard it)</h2>
      <table class="grid"><tr><th>Parser</th><th class="r">Entries</th><th class="r">First time</th><th class="r">Corrected</th><th class="r">Undone</th></tr>
      ${Object.entries(m.byParser).map(([k, p]) => `<tr><td>${esc(PARSER_LABELS[k] || k)}</td><td class="r">${p.count}</td><td class="r">${pct(p.firstTimeRate)}</td><td class="r">${pct(p.correctedRate)}</td><td class="r">${pct(p.undoneRate)}</td></tr>`).join('') || '<tr><td colspan="5">No entries yet</td></tr>'}</table>
      <p class="note">Active days: ${esc(m.activeDays.slice(-14).join(', ') || 'none yet')}</p>`,
  };
}

function wisprTab(shop) {
  const words = wisprDictionary(forShop(data.customers, shop.id), forShop(data.items, shop.id));
  return {
    html: `<p class="note">Add these to Wispr Flow's dictionary on the shop's phone (Wispr Flow → Dictionary), so names and brands are spelled right.</p>
      <textarea class="csv" id="wl" readonly>${esc(words)}</textarea>
      <div class="actions"><button class="btn" id="wl-copy">Copy list</button></div>`,
    bind() {
      $('#wl-copy').addEventListener('click', async () => {
        try { await navigator.clipboard.writeText($('#wl').value); $('#wl-copy').textContent = 'Copied'; } catch { $('#wl').select(); }
      });
    },
  };
}

// ------------------------------------------------------------------ boot
async function refresh(msg = '') {
  try {
    await load();
    if (current) renderShop(data.shops.find((s) => s.id === current.shop.id) || current.shop, current.tab, msg);
    else renderShops(msg);
  } catch (err) {
    if (/HTTP 401/.test(err.message)) { localStorage.removeItem(KEY); return renderSignIn('Session expired. Sign in again.'); }
    $('#view').innerHTML = `<p class="err">${esc(err.message)}</p><button class="btn" id="retry">Retry</button>`;
    $('#retry').addEventListener('click', () => refresh());
  }
}

async function start() {
  $('#who').hidden = false;
  $('#who').textContent = session.email || 'staff';
  $('#view').innerHTML = '<p class="note">Loading…</p>';
  await refresh();
}

(async () => {
  try { cfg = await (await fetch('/api/config')).json(); } catch { cfg = {}; }
  try { session = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { session = null; }
  if (session && cfg.supabaseUrl) start(); else renderSignIn();
})();
