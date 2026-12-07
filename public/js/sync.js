// Offline-first sync. The phone's store is the source of truth; every local write goes into an
// outbox that is pushed to Supabase when online, and changes made elsewhere (the admin page,
// another phone) are pulled by `updatedAt`. Entries are append-only, so the only field that can
// change after creation is the void/outcome state, and a void is never undone by a merge.

const TABLES = ['customers', 'items', 'entries', 'events', 'settings'];
const PULL_TABLES = ['customers', 'items', 'entries', 'settings'];

/** Known columns per table (camelCase); anything else on a record stays local. */
const COLUMNS = {
  customers: ['id', 'shopId', 'name', 'honorific', 'phone', 'lang', 'updatedAt'],
  items: ['id', 'shopId', 'name', 'aliases', 'unit', 'price', 'priceStatus', 'updatedAt'],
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

/** Persistent queue of local changes. A newer change to the same record replaces the queued one. */
export function createOutbox(backend) {
  let items = [];
  try { items = JSON.parse(backend.load() || '[]'); } catch { items = []; }
  const save = () => backend.save(JSON.stringify(items));
  return {
    push(change) {
      const key = recordKey(change);
      const i = items.findIndex((c) => recordKey(c) === key);
      if (i >= 0) items.splice(i, 1);
      items.push({ table: change.table, record: JSON.parse(JSON.stringify(change.record)) });
      save();
    },
    peek(n) { return items.slice(0, n); },
    drop(n) { items.splice(0, n); save(); },
    has(table) { return items.some((c) => c.table === table); },
    get size() { return items.length; },
  };
}

/** Pick the surviving copy when a local and a remote copy of the same record differ. */
export function mergeRecord(table, local, remote) {
  if (!local) return remote;
  if (!remote) return local;
  const newer = (remote.updatedAt || 0) > (local.updatedAt || 0) ? remote : local;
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

export function createSync({ store, remote, outbox, cursor, batch = 100, onStatus = () => {} }) {
  let marks = {};
  try { marks = JSON.parse(cursor.load() || '{}'); } catch { marks = {}; }
  const status = { pending: outbox.size, lastError: null, lastSyncAt: null, running: false };
  const emit = () => { status.pending = outbox.size; onStatus({ ...status }); };

  store.onChange((change) => { outbox.push(change); emit(); });

  async function pushOnce() {
    const changes = outbox.peek(batch);
    if (!changes.length) return 0;
    const byTable = new Map();
    for (const c of changes) {
      if (!byTable.has(c.table)) byTable.set(c.table, []);
      byTable.get(c.table).push(c.record);
    }
    try {
      for (const t of TABLES) if (byTable.has(t)) await remote.upsert(t, byTable.get(t));
    } catch (err) {
      status.lastError = String(err && err.message || err);
      emit();
      return 0;
    }
    outbox.drop(changes.length);
    status.lastError = null;
    emit();
    return changes.length;
  }

  async function pullOnce() {
    let applied = 0;
    try {
      for (const t of PULL_TABLES) {
        const rows = await remote.since(t, marks[t] || 0);
        for (const r of rows) {
          marks[t] = Math.max(marks[t] || 0, r.updatedAt || 0);
          if (t === 'settings') {
            if (!outbox.has('settings')) { store.applyRemote('settings', r); applied++; }
            continue;
          }
          const local = (store.state[t] || []).find((x) => x.id === r.id);
          store.applyRemote(t, mergeRecord(t, local, r));
          applied++;
        }
        cursor.save(JSON.stringify(marks));
      }
      status.lastError = null;
    } catch (err) {
      status.lastError = String(err && err.message || err);
    }
    emit();
    return applied;
  }

  async function syncNow() {
    if (status.running) return { pushed: 0, pulled: 0 };
    status.running = true;
    try {
      let pushed = 0;
      for (let n = await pushOnce(); n > 0; n = await pushOnce()) pushed += n;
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
  return {
    async upsert(table, records) {
      const key = table === 'settings' ? 'shop_id' : 'id';
      const res = await fetch(`${base}${table}?on_conflict=${key}`, {
        method: 'POST',
        headers: await headers({ prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify(records.map((r) => toRow(table, r))),
      });
      if (!res.ok) throw new Error(`upsert ${table}: HTTP ${res.status} ${await res.text()}`);
    },
    async since(table, after) {
      const res = await fetch(`${base}${table}?updated_at=gt.${Number(after) || 0}&order=updated_at.asc&limit=1000`, {
        headers: await headers(),
      });
      if (!res.ok) throw new Error(`pull ${table}: HTTP ${res.status}`);
      return (await res.json()).map((row) => fromRow(table, row));
    },
  };
}
