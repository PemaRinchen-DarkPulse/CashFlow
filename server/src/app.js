const express = require('express');
const cors = require('cors');
const compression = require('compression');

const { handleErrors, ApiError } = require('./errors');
const { authenticate } = require('./auth/middleware');
const { createTokens } = require('./auth/tokens');
const { cacheReads } = require('./cache');

function createApp({ connect, db, secret, mailer, photos, cache }) {
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  // Paths are matched exactly, so the public list and the cache see the same paths the router does.
  app.enable('case sensitive routing');
  app.enable('strict routing');

  const deps = { db, mailer, photos, tokens: createTokens(secret) };

  // For the web build, which runs on another origin. Open to any: no cookies are involved.
  app.use(cors({
    origin: '*',
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    allowedHeaders: ['Authorization', 'Content-Type'],
  }));
  app.use(compression({ threshold: 1024 }));
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-cache, no-store, max-age=0, must-revalidate');
    res.set('X-Content-Type-Options', 'nosniff');
    next();
  });

  // Order matters: who is asking, then their cached answer, and only then is a body read.
  app.use(authenticate(deps.tokens));
  app.use(cacheReads(cache));
  // Room for a 2 MB photo as base64.
  app.use(express.json({ limit: '3mb' }));

  app.get('/', (req, res) => res.json({ message: 'Welcome to the CashFlow API' }));

  // Everything below needs the database. The health probe above must answer without it.
  app.use(async (req, res, next) => {
    await connect();
    next();
  });

  // Asked for while the sign-in screen is open, so the server is started, connected to the database and
  // has its photo library loaded before the person presses Log in.
  app.get('/warm', async (req, res) => {
    photos.warm?.();
    await db.command({ ping: 1 });
    res.json({ ok: true });
  });

  app.use(require('./auth/routes')(deps));
  app.use(require('./auth/photos')(deps));
  for (const name of ['accounts', 'budgets', 'debts', 'goals', 'moves', 'shopping', 'transactions', 'transfers']) {
    app.use(require(`./routes/${name}`)(deps));
  }

  app.use(() => {
    throw new ApiError(404, 'not_found', 'There is nothing here');
  });
  app.use(handleErrors);
  return app;
}

module.exports = { createApp };
