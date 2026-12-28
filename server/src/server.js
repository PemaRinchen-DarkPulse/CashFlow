const dns = require('dns');
const { MongoClient } = require('mongodb');
const { createApp } = require('./app');
const { ensureIndexes } = require('./db');
const { createMailer } = require('./auth/mailer');
const { createPhotoStorage } = require('./storage');
const { createCache } = require('./cache');

/**
 * Node looks up a mongodb+srv address itself, not through the operating system, and the DNS server it
 * picks may refuse, or stay silent for 20 seconds. So the computer's servers and public ones are all
 * asked at once, and the driver is given whichever answers first. Some networks block the public ones,
 * which is why the computer's own are always among them.
 */
async function useWorkingDns(uri) {
  if (!uri.startsWith('mongodb+srv://')) return;
  const host = uri.split('//')[1].split('@').pop().split(/[/?]/)[0];
  const asked = [...new Set([...dns.getServers(), '1.1.1.1', '8.8.8.8'])].map(async (server) => {
    const resolver = new dns.promises.Resolver({ timeout: 2000, tries: 2 });
    resolver.setServers([server]);
    await resolver.resolveSrv(`_mongodb._tcp.${host}`);
    return server;
  });
  try {
    dns.setServers([await Promise.any(asked)]);
  } catch {
    // None answered: the driver reports the failure.
  }
}

/** Puts the real database, mailer and photo storage behind the app. Tests pass their own mailer. */
function createServer(env, overrides = {}) {
  if (!env.MONGO_URI) throw new Error('MONGO_URI is not set');
  if (!env.JWT_SECRET || Buffer.byteLength(env.JWT_SECRET) < 32) {
    throw new Error('JWT_SECRET must be set, and at least 32 bytes long');
  }

  // Connected on demand, so the server boots even while the database is away.
  const client = new MongoClient(env.MONGO_URI);
  const db = client.db();
  // One attempt is shared by every request waiting on it, and kept once it succeeds. After a failure the
  // next request starts again: the driver would not, it keeps the closed connection until a restart.
  let connecting;
  const open = async () => {
    await useWorkingDns(env.MONGO_URI);
    await client.connect();
    // In the background, so no request waits on it.
    ensureIndexes(db);
  };
  const connect = () => {
    connecting ??= open().catch((error) => {
      connecting = undefined;
      throw error;
    });
    return connecting;
  };

  const app = createApp({
    connect,
    db,
    secret: env.JWT_SECRET,
    mailer: overrides.mailer ?? createMailer(env),
    photos: overrides.photos ?? createPhotoStorage(env),
    cache: createCache(
      // Off on Vercel: several copies run there, and a write through one would not clear another's cache.
      env.VERCEL ? 0 : Number(env.CASHFLOW_CACHE_TTL_SECONDS ?? 300),
      Number(env.CASHFLOW_CACHE_MAX_MEGABYTES ?? 24),
    ),
  });
  return { app, db, client, connect, ensureIndexes };
}

module.exports = { createServer };
