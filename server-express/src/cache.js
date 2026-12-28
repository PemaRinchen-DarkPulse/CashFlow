/**
 * Whole GET answers kept in memory per signed-in user, so reopening the app does not repeat the
 * database round trips. A change by a user forgets everything held for that user: a balance depends
 * on transactions, debts, moves and transfers, so nothing smaller is safe. Held for minutes, and only
 * as much as fits the byte budget (least recently used goes first). Not shared between servers.
 */
function createCache(ttlSeconds = 300, maxMegabytes = 24) {
  const ttl = ttlSeconds * 1000;
  const maxBytes = maxMegabytes * 1024 * 1024;
  const entries = new Map(); // A Map keeps insertion order, so the first key is the least recently used.
  // Counts each user's changes, so an answer read before a change cannot be stored after it.
  const generations = new Map();
  let bytes = 0;

  const generation = (userId) => generations.get(userId) ?? 0;
  const keyOf = (userId, at, path) => `${userId}\n${at}\n${path}`;
  const weight = (key, entry) => entry.body.length + 2 * key.length;

  function drop(key) {
    bytes -= weight(key, entries.get(key));
    entries.delete(key);
  }

  return {
    enabled: ttl > 0 && maxBytes > 0,
    generation,

    changed(userId) {
      generations.set(userId, generation(userId) + 1);
      for (const key of entries.keys()) {
        if (key.startsWith(`${userId}\n`)) drop(key);
      }
    },

    get(userId, at, path) {
      const key = keyOf(userId, at, path);
      const held = entries.get(key);
      if (!held) return null;
      if (held.expiresAt <= Date.now()) {
        drop(key);
        return null;
      }
      entries.delete(key);
      entries.set(key, held);
      return held;
    },

    put(userId, at, path, body) {
      const key = keyOf(userId, at, path);
      const entry = { body, expiresAt: Date.now() + ttl };
      const size = weight(key, entry);
      if (size > maxBytes || generation(userId) !== at) return;
      if (entries.has(key)) drop(key);
      entries.set(key, entry);
      bytes += size;
      for (const oldest of entries.keys()) {
        if (bytes <= maxBytes) break;
        drop(oldest);
      }
    },
  };
}

/** Sign-in routes under /api/auth are never kept: /me is how the app learns a session has ended. */
function cacheReads(cache) {
  return (req, res, next) => {
    const { userId, method, path } = req;
    if (!cache.enabled || !userId || !path.startsWith('/api/') || path.startsWith('/api/auth/')) return next();
    if (method === 'OPTIONS' || method === 'HEAD') return next();

    if (method !== 'GET') {
      // Cleared before the change and again before the answer leaves, whether it succeeded or not.
      cache.changed(userId);
      const end = res.end;
      res.end = function (...args) {
        cache.changed(userId);
        return end.apply(this, args);
      };
      return next();
    }

    const key = req.originalUrl;
    const at = cache.generation(userId);
    const held = cache.get(userId, at, key);
    if (held) return res.set('X-Cache', 'HIT').type('application/json').send(held.body);

    const json = res.json;
    res.json = function (data) {
      if (this.statusCode === 200) cache.put(userId, at, key, Buffer.from(JSON.stringify(data)));
      return json.call(this, data);
    };
    return next();
  };
}

module.exports = { createCache, cacheReads };
