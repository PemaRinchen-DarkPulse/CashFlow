const { ApiError, noSession } = require('../errors');

const PUBLIC_POSTS = new Set(
  ['login', 'register/start', 'register/verify', 'register/complete', 'password/start', 'password/verify',
    'password/complete'].map((path) => `/api/auth/${path}`),
);

/** Everything is private unless listed here. Sets `req.userId` from a good session token. */
function authenticate(tokens) {
  return (req, res, next) => {
    const header = req.get('Authorization');
    const bearer = /^Bearer\s+(.*)$/i.exec(header ?? '');
    const expired = () => new ApiError(401, 'invalid_session', 'Session expired');

    if (bearer) {
      req.userId = tokens.readSession(bearer[1].trim());
      if (!req.userId) throw expired();
      return next();
    }
    const open = ((req.path === '/' || req.path === '/warm') && (req.method === 'GET' || req.method === 'HEAD'))
      || (req.method === 'POST' && PUBLIC_POSTS.has(req.path));
    if (open) return next();
    throw header === undefined ? noSession() : expired();
  };
}

module.exports = { authenticate };
