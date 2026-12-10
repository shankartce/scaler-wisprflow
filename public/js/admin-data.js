// Pure helpers for the staff admin page: customer CSV import, the Wispr Flow dictionary list
// and the metrics CSV export. No DOM or network here, so they are unit-tested.

import { parseSpokenDate } from './dates.js';
import { esc } from './ui/dom.js';

const LANGS = ['ta', 'hi', 'en'];
const HEADER = /^\s*name\s*,/i;

/**
 * Lines: name,honorific,phone,lang,opening,oldest_date(DD/MM/YYYY).
 * Returns { customers, entries, errors: [{ line, error }] } — rows with an error are skipped and reported.
 * Opening balances become `opening` entries dated by oldest_date, source 'typed', outcome 'first_time'.
 */
export function parseCustomerCsv(text, { shopId, now = Date.now(), uuid = () => crypto.randomUUID(), existing = [] } = {}) {
  const customers = [];
  const entries = [];
  const errors = [];
  const phones = new Set(existing.map((c) => String(c.phone || '').replace(/\D/g, '').slice(-10)).filter((p) => p.length === 10));
  const lines = String(text || '').split(/\r?\n/);
  lines.forEach((raw, i) => {
    const line = i + 1;
    if (!raw.trim() || HEADER.test(raw)) return;
    const [name = '', honorific = '', phoneRaw = '', langRaw = '', openingRaw = '', dateRaw = ''] = raw.split(',').map((x) => x.trim());
    const fail = (error) => errors.push({ line, error });
    if (!name) return fail('name is missing');
    const digits = phoneRaw.replace(/\D/g, '');
    const phone = digits ? digits.slice(-10) : '';
    if (digits && digits.length < 10) return fail('phone needs 10 digits');
    if (phone && phones.has(phone)) return fail('a customer with this phone already exists');
    const lang = (langRaw || 'ta').toLowerCase();
    if (!LANGS.includes(lang)) return fail('lang must be ta, hi or en');
    let opening = null;
    let ts = null;
    if (openingRaw) {
      opening = Number(openingRaw);
      if (!(opening > 0)) return fail('opening must be a number above 0');
      if (!dateRaw) return fail('oldest_date is needed with an opening balance');
      ts = /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(dateRaw) ? parseSpokenDate(dateRaw, now) : null;
      if (ts == null) return fail('oldest_date must be a past date as DD/MM/YYYY');
    }
    const c = { id: uuid(), shopId, name, honorific: honorific.toLowerCase(), phone, lang, updatedAt: now };
    customers.push(c);
    if (phone) phones.add(phone);
    if (opening != null) {
      entries.push({
        id: uuid(), shopId, customerId: c.id, type: 'opening', items: [], amount: opening, method: null, ts,
        source: 'typed', outcome: 'first_time', transcript: null, confidence: null, parser: null,
        deviceId: 'admin', recordedBy: 'staff', voidedAt: null, voidReason: null, note: 'admin CSV import', updatedAt: now,
      });
    }
  });
  return { customers, entries, errors };
}

/**
 * Send a parsed CSV batch: customers, then their opening entries. Rows carry fixed UUIDs and are
 * upserted, so re-sending the same batch after a failure never duplicates anything.
 * post(table, rows) throws on failure. Returns { ok, failedAt: 'customers'|'entries'|null, error }.
 */
export async function importBatch(batch, post) {
  for (const table of ['customers', 'entries']) {
    const rows = batch[table] || [];
    if (!rows.length) continue;
    try { await post(table, rows); } catch (err) {
      return { ok: false, failedAt: table, error: String(err && err.message || err) };
    }
  }
  return { ok: true, failedAt: null, error: null };
}

/**
 * One unsaved CSV batch per shop, kept in storage (localStorage) so Retry re-sends the same ids even
 * after a reload. start() refuses a second batch while one is pending: a re-paste would mint new ids
 * and duplicate every customer (the schema has no unique phone).
 */
export function importGate(storage, shopId) {
  const key = `bolkhata.import.${shopId}`;
  const read = () => { try { return JSON.parse(storage.getItem(key) || 'null'); } catch { return null; } };
  return {
    get pending() { return read(); },
    start(batch) {
      if (read()) throw new Error('An earlier import is not fully saved: retry or discard it first.');
      storage.setItem(key, JSON.stringify(batch));
    },
    finish() { storage.removeItem(key); },
    discard() { storage.removeItem(key); },
  };
}

/** Words for Wispr Flow's dictionary: customer display names, then item names and aliases. */
export function wisprDictionary(customers, items) {
  const out = [];
  const seen = new Set();
  const add = (w) => {
    const v = String(w || '').trim();
    if (v && !seen.has(v.toLowerCase())) { seen.add(v.toLowerCase()); out.push(v); }
  };
  for (const c of customers || []) add(c.honorific ? `${c.name} ${c.honorific}` : c.name);
  for (const it of items || []) add(it.name);
  for (const it of items || []) for (const a of it.aliases || []) add(a);
  return out.join('\n');
}

const cell = (v) => {
  if (v == null) return '';
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const round = (v) => (v == null ? null : Math.round(v * 1000) / 1000);

/** rows: [{ code, name, metrics: computeMetrics(...) }] → CSV text. */
export function metricsCsv(rows) {
  const head = ['code', 'name', 'entries', 'first_time_rate'];
  for (const s of ['earpiece', 'wispr', 'typed', 'chip']) head.push(`${s}_count`, `${s}_rate`);
  head.push('active_days_last7', 'overdue30_amount', 'overdue30_customers', 'recorded_rate', 'disputes_baseline', 'disputes_latest_week');
  const lines = [head.join(',')];
  for (const { code, name, metrics: m } of rows) {
    const vals = [code, name, m.entries, round(m.firstTimeRate)];
    for (const s of ['earpiece', 'wispr', 'typed', 'chip']) vals.push(m.bySource[s].count, round(m.bySource[s].firstTimeRate));
    vals.push(m.dailyActiveLast7, m.overdue30.amount, m.overdue30.customers, round(m.recordedRate), m.disputes.baseline, m.disputes.latestWeek);
    lines.push(vals.map(cell).join(','));
  }
  return lines.join('\n');
}

/**
 * The "Pilot sign-ups" table for the admin page, rows already newest first. Every field goes through esc.
 * rows is null when the interest table could not be read (migration 002 not applied yet).
 * @param {Array<{ created_at: string, shop_name: string, area: string|null, phone: string, lang: string, role: string, note: string|null }>|null} rows
 */
export function interestTable(rows) {
  if (!rows) return '<p class="note">Sign-ups could not be read. Has migration 002 (interest table) been applied?</p>';
  if (!rows.length) return '<p class="note">No sign-ups yet.</p>';
  return `<table class="grid"><tr><th>Date</th><th>Shop</th><th>Area</th><th>Phone</th><th>Lang</th><th>Role</th><th>Note</th></tr>${rows.map((r) => {
    const tel = String(r.phone || '').replace(/\D/g, '');
    return `<tr><td>${esc(String(r.created_at || '').slice(0, 10))}</td><td>${esc(r.shop_name)}</td><td>${esc(r.area || '')}</td>
      <td><a href="tel:${tel}">${esc(r.phone)}</a></td><td>${esc(r.lang)}</td><td>${esc(r.role)}</td><td>${esc(r.note || '')}</td></tr>`;
  }).join('')}</table>`;
}
