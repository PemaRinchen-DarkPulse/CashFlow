const { MongoNetworkError, MongoServerSelectionError, MongoTopologyClosedError } = require('mongodb');

/** An error the client is meant to see: answered as `{"error": code, "message": text}`. */
class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const invalid = (code, message) => new ApiError(400, code, message);
const noSession = () => new ApiError(401, 'no_session', 'Sign in to continue');

/** Network errors, subclasses included, and the DNS lookups behind a mongodb+srv address. */
const isDatabaseDown = (error) => error instanceof MongoNetworkError
  || error instanceof MongoServerSelectionError
  || error instanceof MongoTopologyClosedError
  || Boolean(error.syscall?.startsWith('query') || error.syscall === 'getaddrinfo');

function handleErrors(error, req, res, next) {
  if (res.headersSent) return next(error);
  const send = (status, code, message) => res.status(status).json({ error: code, message });

  if (error instanceof ApiError) return send(error.status, error.code, error.message);
  // Only the photo routes send anything near the body limit.
  if (error.type === 'entity.too.large') return send(400, 'image_too_large', 'Pick a smaller photo');
  if (error.type && error.status >= 400 && error.status < 500) {
    return send(400, 'invalid_body', 'Send a JSON body');
  }
  if (isDatabaseDown(error)) {
    console.error('Database unreachable:', error.message);
    return send(503, 'db_unavailable', 'Cannot reach the database, try again later');
  }
  console.error(error);
  return send(500, 'server_error', 'Something went wrong. Try again.');
}

module.exports = { ApiError, invalid, noSession, handleErrors };
