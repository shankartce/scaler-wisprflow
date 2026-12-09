// Offline-first sync. The phone's store is the source of truth; every local write goes into an
// outbox that is pushed to Supabase when online, and changes made elsewhere (the admin page,
// another phone) are pulled by `updatedAt`. Entries are append-only, so the only field that can
// change after creation is the void/outcome state, and a void is never undone by a merge.

const TABLES = ['customers', 'items', 'entries', 'events', 'settings'];
const PULL_OVERLAP_MS = 60000;
const PAGE = 1000;
const PULL_TABLES = ['customers', 'items', 'entries', 'settings'];

/** Known columns per table (camelCase); anything else on a record stays local. */
const COLUMNS = {
  customers: ['id', 'shopId', 'name', 'honorific', 'phone', 'lang', 'updatedAt'],
  items: ['id', 'shopId', 'name', 'aliases', 'unit', 'price', 'priceStatus', 'deletedAt', 'updatedAt'],
  entries: ['id', 'shopId', 'customerId', 'type', 'items', 'amount', 'method', 'ts', 'source', 'outcome',
    'transcript', 'confidence', 'parser', 'deviceId', 'recordedBy', 'voidedAt', 'voidReason', 'note', 'updatedAt'],
  events: ['id', 'shopId', 'type', 'source', 'ts', 'deviceId', 'updatedAt'],
};

const snake = (k) => k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
const camel = (k) => k.replace(/_([a-z])/g, (_, c) => c.toUpperCase());

/** Local record → database row (snake_case, every known column present so bulk upserts share keys). */
export function toRow(table, rec) {
  if (table === 'settings') {
    const { shopId, updatedAt, ...data } = rec;
    return { shop_id: shopId, data, updated_at: updatedAt };
  }
  const row = {};
  for (const k of COLUMNS[table]) row[snake(k)] = rec[k] === undefined ? null : rec[k];
  return row;
}

/** Database row → local record (camelCase, nulls dropped except voidedAt). */
export function fromRow(table, row) {
  if (table === 'settings') return { shopId: row.shop_id, updatedAt: row.updated_at, ...(row.data || {}) };
  /** @type {Record<string, any>} */
  const rec = {};
  for (const [k, v] of Object.entries(row)) {
    const key = camel(k);
    if (v === null && key !== 'voidedAt') continue;
    rec[key] = v;
  }
  if (table === 'entries' && !('voidedAt' in rec)) rec.voidedAt = null;
  return rec;
}

const recordKey = (change) => change.table + ':' + (change.table === 'settings' ? 'settings' : change.record.id);

/**
 * Persistent queue of local changes. A newer change to the same record replaces the queued one and
 * gets a new sequence number, so acknowledging a push removes only what was actually sent.
 * Rows the server refuses for good are moved to `rejected` (kept, never silently lost).
 */
export function createOutbox(backend) {
  let items = [];
  let rejected = [];
  let seq = 0;
  try {
    const raw = JSON.parse(backend.load() || '[]');
    if (Array.isArray(raw)) items = raw; // format before sequence numbers
    else { items = raw.items || []; rejected = raw.rejected || []; seq = raw.seq || 0; }
  } catch { items = []; }
  for (const c of items) if (!c.seq) c.seq = ++seq;
  seq = Math.max(seq, ...items.map((c) => c.seq));
  const save = () => backend.save(JSON.stringify({ items, rejected, seq }));
  return {
    push(change) {
      const key = recordKey(change);
      const i = items.findIndex((c) => recordKey(c) === key);
      if (i >= 0) items.splice(i, 1);
      items.push({ seq: ++seq, table: change.table, record: JSON.parse(JSON.stringify(change.record)) });
      save();
    },
    peek(n) { return items.slice(0, n); },
    /** Remove the changes with these sequence numbers (a change re-queued meanwhile has a new one). */
    ack(seqs) {
      const done = new Set(seqs);
      items = items.filter((c) => !done.has(c.seq));
      save();
    },
    reject(s, error) {
      const i = items.findIndex((c) => c.seq === s);
      if (i < 0) return;
      rejected.push({ ...items[i], error: String(error).slice(0, 300), at: Date.now() });
      items.splice(i, 1);
      if (rejected.length > 200) rejected = rejected.slice(-200);
      save();
    },
    has(table) { return items.some((c) => c.table === table); },
    get size() { return items.length; },
    get rejected() { return rejected.slice(); },
  };
}

/** Pick the surviving copy when a local and a remote copy of the same record differ. */
export function mergeRecord(table, local, remote) {
  if (!local) return remote;
  if (!remote) return local;
  const newer = (remote.updatedAt || 0) > (local.updatedAt || 0) ? remote : local;
  if (table === 'items') {
    // A deletion, or a price staff confirmed, is never undone by a device whose clock runs ahead.
    if (remote.deletedAt || (local.priceStatus === 'unconfirmed' && remote.priceStatus === 'confirmed' && remote.price > 0)) {
      return { ...local, ...remote };
    }
  }
  if (table !== 'entries') return newer === remote ? { ...local, ...remote } : local;
  // Entries are immutable apart from void/outcome: keep the local body, the earliest void,
  // and the newest outcome.
  const voids = [local, remote].filter((x) => x.voidedAt != null).sort((a, b) => a.voidedAt - b.voidedAt);
  const merged = { ...local, updatedAt: Math.max(local.updatedAt || 0, remote.updatedAt || 0) };
  merged.voidedAt = voids.length ? voids[0].voidedAt : null;
  if (voids.length && voids[0].voidReason !== undefined) merged.voidReason = voids[0].voidReason;
  if (newer.outcome !== undefined) merged.outcome = newer.outcome;
  return merged;
}

const isAuthError = (err) => err && (err.status === 401 || err.status === 403);
/** A 4xx that will fail the same way on every retry (bad row, too large), not a network or auth problem. */
const isRowError = (err) => err && err.status >= 400 && err.status < 500 && ![401, 403, 408, 429].includes(err.status);

/**
 * `fullPull`: ignore the saved pull cursor and pull everything (after the local ledger was found unreadable).
 */
export function createSync({ store, remote, outbox, cursor, batch = 100, fullPull = false, onStatus = /** @type {(status: object) => void} */ (() => {}) }) {
  let marks = {};
  try { marks = fullPull ? {} : JSON.parse(cursor.load() || '{}'); } catch { marks = {}; }
  const status = { pending: outbox.size, lastError: null, lastSyncAt: null, pulledAt: null, running: false, authExpired: false, rejected: outbox.rejected.length };
  const emit = () => { status.pending = outbox.size; status.rejected = outbox.rejected.length; onStatus({ ...status }); };
  const fail = (err) => {
    status.lastError = String(err && err.message || err);
    if (isAuthError(err)) status.authExpired = true;
    emit();
  };

  store.onChange((change) => { outbox.push(change); emit(); });

  async function send(changes) {
    const byTable = new Map();
    for (const c of changes) {
      if (!byTable.has(c.table)) byTable.set(c.table, []);
      byTable.get(c.table).push(c.record);
    }
    for (const t of TABLES) if (byTable.has(t)) await remote.upsert(t, byTable.get(t));
  }

  async function pushOnce() {
    const changes = outbox.peek(batch);
    if (!changes.length) return 0;
    try {
      await send(changes);
    } catch (err) {
      if (!isRowError(err)) { fail(err); return 0; }
      // Something in the batch is refused: send one by one and set aside only the rows that fail.
      let done = 0;
      for (const c of changes) {
        try {
          await send([c]);
          outbox.ack([c.seq]);
        } catch (e) {
          if (!isRowError(e)) { fail(e); return done; }
          outbox.reject(c.seq, e && e.message || e);
        }
        done++;
      }
      status.lastError = null;
      emit();
      return done;
    }
    outbox.ack(changes.map((c) => c.seq));
    status.lastError = null;
    status.authExpired = false;
    emit();
    return changes.length;
  }

  async function pullOnce() {
    let applied = 0;
    try {
      for (const t of PULL_TABLES) {
        const rows = await remote.since(t, marks[t] || 0);
        for (const r of rows) {
          if (t === 'settings') {
            // A local settings change is waiting to be pushed: skip this row without moving the cursor
            // past it, so it is applied by a later pull instead of being lost.
            if (outbox.has('settings')) continue;
            store.applyRemote('settings', r);
            applied++;
            marks[t] = Math.max(marks[t] || 0, r.syncedAt || 0);
            continue;
          }
          marks[t] = Math.max(marks[t] || 0, r.syncedAt || 0);
          const local = (store.state[t] || []).find((x) => x.id === r.id);
          store.applyRemote(t, mergeRecord(t, local, r));
          applied++;
        }
        cursor.save(JSON.stringify(marks));
      }
      status.lastError = null;
      status.authExpired = false;
      status.pulledAt = Date.now();
    } catch (err) {
      status.lastError = String(err && err.message || err);
      if (isAuthError(err)) status.authExpired = true;
    }
    emit();
    return applied;
  }

  let inFlight = null;
  /** Push then pull. A call during a running sync joins it instead of returning early. */
  function syncNow() {
    if (!inFlight) inFlight = runSync().finally(() => { inFlight = null; });
    return inFlight;
  }

  async function runSync() {
    status.running = true;
    try {
      let pushed = 0;
      for (let n = await pushOnce(); n > 0; n = await pushOnce()) pushed += n;
      if (status.authExpired) return { pushed, pulled: 0 }; // needs a fresh sign-in first
      const pulled = await pullOnce();
      if (!status.lastError) status.lastSyncAt = Date.now();
      return { pushed, pulled };
    } finally {
      status.running = false;
      emit();
    }
  }

  let timer = null;
  return {
    pushOnce, pullOnce, syncNow,
    get status() { return { ...status, pending: outbox.size }; },
    start({ intervalMs = 30000 } = {}) {
      if (timer) return;
      syncNow();
      timer = setInterval(syncNow, intervalMs);
    },
    stop() { clearInterval(timer); timer = null; },
  };
}

/** Remote backed by Supabase PostgREST, authorised as the signed-in shop (RLS by shop_id). */
export function supabaseRemote({ url, anonKey, getToken, fetch = globalThis.fetch.bind(globalThis) }) {
  const base = String(url).replace(/\/+$/, '') + '/rest/v1/';
  const headers = async (extra = {}) => ({
    apikey: anonKey,
    authorization: `Bearer ${await getToken()}`,
    'content-type': 'application/json',
    ...extra,
  });
  const httpError = async (what, res) => {
    /** @type {Error & { status?: number }} */
    const err = new Error(`${what}: HTTP ${res.status} ${await res.text().catch(() => '')}`.trim());
    err.status = res.status;
    return err;
  };
  return {
    async upsert(table, records) {
      const key = table === 'settings' ? 'shop_id' : 'id';
      const res = await fetch(`${base}${table}?on_conflict=${key}`, {
        method: 'POST',
        headers: await headers({ prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify(records.map((r) => toRow(table, r))),
      });
      if (!res.ok) throw await httpError(`upsert ${table}`, res);
    },
    /**
     * Rows changed since `after` by the server's clock (synced_at, set by a trigger), re-reading
     * PULL_OVERLAP_MS before it so a slow transaction that committed late is not skipped. Pages
     * by (synced_at, key) so rows sharing one timestamp are never cut off at a page boundary.
     */
    async since(table, after) {
      const key = table === 'settings' ? 'shop_id' : 'id';
      const from = Math.max(0, (Number(after) || 0) - PULL_OVERLAP_MS);
      const out = [];
      let last = null;
      for (;;) {
        const filter = last
          ? 'or=' + encodeURIComponent(`(synced_at.gt.${last.at},and(synced_at.eq.${last.at},${key}.gt.${last.key}))`)
          : `synced_at=gte.${from}`;
        const res = await fetch(`${base}${table}?${filter}&order=synced_at.asc,${key}.asc&limit=${PAGE}`, { headers: await headers() });
        if (!res.ok) throw await httpError(`pull ${table}`, res);
        const rows = await res.json();
        out.push(...rows.map((row) => fromRow(table, row)));
        if (rows.length < PAGE) return out;
        const tail = rows[rows.length - 1];
        last = { at: tail.synced_at, key: tail[key] };
      }
    },
  };
}
