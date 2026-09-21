const { createClient } = require('redis');

const config = require('../config/env');

/** Launch payload is cheap to rebuild; this only covers a burst of opens. */
const BOOTSTRAP_TTL_SECONDS = 30;

let client = null;
let connecting = null;

function bootKey(userId) {
  return `cf:boot:${userId}`;
}

async function redis() {
  if (!config.redisUrl) return null;
  if (client?.isOpen) return client;
  if (connecting) return connecting;

  connecting = (async () => {
    const next = createClient({
      url: config.redisUrl,
      socket: { connectTimeout: 1500 },
    });
    next.on('error', (error) => console.error('Redis:', error.message));
    await next.connect();
    client = next;
    return next;
  })()
    .catch((error) => {
      console.error('Redis connect failed:', error.message);
      return null;
    })
    .finally(() => {
      connecting = null;
    });

  return connecting;
}

async function getBootstrap(userId) {
  const r = await redis();
  if (!r) return null;
  try {
    const raw = await r.get(bootKey(userId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function setBootstrap(userId, payload) {
  const r = await redis();
  if (!r) return;
  try {
    await r.set(bootKey(userId), JSON.stringify(payload), { EX: BOOTSTRAP_TTL_SECONDS });
  } catch {
    // Cache is optional — a miss just hits Mongo.
  }
}

async function invalidateUser(userId) {
  const r = await redis();
  if (!r) return;
  try {
    await r.del(bootKey(userId));
  } catch {
    // Same as a miss.
  }
}

module.exports = { getBootstrap, setBootstrap, invalidateUser };
