// Fixed-window rate limiter shared by the server routes (Node standard library only).

/**
 * Fixed-window attempt counter per key (an IP or a shop code). `hit()` returns false once the key is over
 * the limit. At most once per window, keys whose window has ended are deleted, so the map cannot grow
 * without bound on a long-running server.
 * @param {{ max?: number, windowMs?: number, now?: () => number }} [opts]
 */
export function createLimiter({ max = 5, windowMs = 15 * 60 * 1000, now = Date.now } = {}) {
  const hits = new Map();
  let prunedAt = now();
  const prune = (t) => {
    if (t - prunedAt <= windowMs) return;
    prunedAt = t;
    for (const [key, rec] of hits) if (t - rec.start > windowMs) hits.delete(key);
  };
  return {
    /** @param {string} key */
    hit(key) {
      const t = now();
      prune(t);
      const rec = hits.get(key);
      if (!rec || t - rec.start > windowMs) { hits.set(key, { start: t, count: 1 }); return true; }
      rec.count++;
      return rec.count <= max;
    },
    get size() { return hits.size; },
  };
}
