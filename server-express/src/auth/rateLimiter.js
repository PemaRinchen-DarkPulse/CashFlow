const { ApiError } = require('../errors');

const WINDOW_MS = 15 * 60 * 1000;

/**
 * A number of attempts per action and caller each 15 minutes. Held in memory: resets on restart and is
 * not shared between instances. Behind a reverse proxy every caller is seen as the proxy.
 */
function createRateLimiter() {
  const attempts = new Map();
  return {
    check(action, caller, max) {
      const now = Date.now();
      for (const [key, held] of attempts) {
        if (held.resetsAt < now) attempts.delete(key);
      }
      const key = `${action} ${caller}`;
      const held = attempts.get(key) ?? { count: 0, resetsAt: now + WINDOW_MS };
      held.count += 1;
      attempts.set(key, held);
      if (held.count > max) throw new ApiError(429, 'rate_limited', 'Too many attempts — try again later');
    },
    /** Forgets the attempts so far, such as once the right credential was given. */
    clear(action, caller) {
      attempts.delete(`${action} ${caller}`);
    },
  };
}

module.exports = { createRateLimiter };
