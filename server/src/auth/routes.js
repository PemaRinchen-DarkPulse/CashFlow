const express = require('express');
const bcrypt = require('bcryptjs');
const { ApiError, invalid, noSession } = require('../errors');
const { readBody } = require('../validate');
const { col, insert, findUser, requireUser } = require('../db');
const { createRateLimiter } = require('./rateLimiter');
const { createEmailCodes, LIFETIME_SECONDS } = require('./emailCodes');
const { publicUser } = require('./present');

/** Wrong tries one account takes in a window before it refuses more, whoever sends them. */
const MAX_PIN_TRIES = 5;
/** Cost 10 keeps a login fast on a small host. Hashes stored at a higher cost still verify. */
const COST = 10;
// Both written out at that cost, so a cold server does not spend time hashing before its first answer.
/** Checked when no account matches, so a miss takes as long as a wrong PIN. */
const MISS_HASH = '$2b$10$/l8FPZqRmJzt1tNFD6Td6uffwyrITFcgdmeziPZvlg7nWTXYKcxpi';
/** Stands in for the stored hash of an account that has not set a PIN yet: that of "000000". */
const DEFAULT_PIN_HASH = '$2b$10$1KdaZr1lLYJk3fVfI.9tgO41/uA/yqpPLoruqmcZ9kS88T0hK6x6y';

function requireName(value) {
  const name = (value ?? '').trim();
  if (!name || name.length > 80) throw invalid('invalid_name', 'Enter a name of up to 80 characters');
  return name;
}

function requireEmail(value) {
  const email = (value ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw invalid('invalid_email', 'Enter a valid email');
  return email;
}

function requireCode(code) {
  if (code === null || !/^\d{6}$/.test(code)) throw invalid('invalid_code', 'Enter all 6 digits.');
  return code;
}

function requirePin(pin) {
  if (pin === null || !/^\d{6}$/.test(pin)) throw invalid('invalid_pin', 'Enter 6 digits');
  return pin;
}

const normalized = (name) => name.trim().replace(/\s+/g, ' ').toLowerCase();

const emailTaken = () => new ApiError(409, 'email_taken', 'That email already has an account');
const noAccount = () => new ApiError(404, 'no_account', 'No account matches that name and email');

/**
 * Sign-up and PIN reset are three calls each, so nothing changes in "users" until the address is
 * proven. Login is limited per address and also per account. Only the named fields of "users" are ever
 * written: the documents hold more than this server reads.
 */
module.exports = ({ db, mailer, photos, tokens }) => {
  const router = express.Router({ caseSensitive: true, strict: true });
  const users = col(db, 'users');
  const limiter = createRateLimiter();
  const codes = createEmailCodes(db, mailer);
  const storedHash = (user) => user.pinHash ?? DEFAULT_PIN_HASH;
  const caller = (req) => req.socket.remoteAddress;

  const byEmail = (email) => users.findOne({ email });
  const requireAccount = async (email) => {
    const user = await byEmail(email);
    if (!user) throw noAccount();
    return user;
  };
  const requireUnused = async (email) => {
    if (await byEmail(email)) throw emailTaken();
  };
  const session = async (user) => {
    const issued = tokens.session(user._id.toString());
    return { user: await publicUser(user, photos), ...issued };
  };

  router.post('/api/auth/register/start', async (req, res) => {
    const body = readBody(req, { name: 'string', email: 'string' });
    limiter.check('send', caller(req), 5);
    const name = requireName(body.name);
    const email = requireEmail(body.email);
    await requireUnused(email);

    await codes.send('register', email, name);
    res.status(201).json({ expiresInSec: LIFETIME_SECONDS });
  });

  router.post('/api/auth/register/verify', async (req, res) => {
    const body = readBody(req, { email: 'string', code: 'string' });
    limiter.check('verify', caller(req), 10);
    const email = requireEmail(body.email);
    const code = requireCode(body.code);
    res.json({ otpToken: tokens.signUpPass(email, await codes.redeem('register', email, code)) });
  });

  router.post('/api/auth/register/complete', async (req, res) => {
    const body = readBody(req, { otpToken: 'string', pin: 'string' });
    limiter.check('complete', caller(req), 10);
    if (body.otpToken === null) throw invalid('invalid_otp_token', 'Verify your email again');
    const pin = requirePin(body.pin);
    const signUp = tokens.readSignUpPass(body.otpToken);
    await requireUnused(signUp.email);

    const now = new Date();
    let user;
    try {
      user = await insert(db, 'users', {
        name: signUp.name,
        email: signUp.email,
        pinHash: await bcrypt.hash(pin, COST),
        emailVerifiedAt: now,
        createdAt: now,
        updatedAt: now,
      });
    } catch (error) {
      if (error.code === 11000) throw emailTaken();
      throw error;
    }
    res.status(201).json(await session(user));
  });

  router.post('/api/auth/password/start', async (req, res) => {
    const body = readBody(req, { name: 'string', email: 'string' });
    limiter.check('reset-send', caller(req), 5);
    const name = requireName(body.name);
    const email = requireEmail(body.email);
    const user = await requireAccount(email);
    // Answered like an unknown address, so it does not say which of the two was wrong.
    if (!user.name || normalized(user.name) !== normalized(name)) throw noAccount();

    await codes.send('reset', email, user.name);
    res.status(201).json({ expiresInSec: LIFETIME_SECONDS });
  });

  router.post('/api/auth/password/verify', async (req, res) => {
    const body = readBody(req, { email: 'string', code: 'string' });
    limiter.check('reset-verify', caller(req), 10);
    const email = requireEmail(body.email);
    await codes.redeem('reset', email, requireCode(body.code));
    res.json({ resetToken: tokens.resetPass((await requireAccount(email))._id.toString()) });
  });

  /** Updates only the PIN fields, and only once per pass. */
  router.post('/api/auth/password/complete', async (req, res) => {
    const body = readBody(req, { resetToken: 'string', pin: 'string' });
    limiter.check('reset-complete', caller(req), 10);
    if (body.resetToken === null) throw tokens.invalidReset();
    const pin = requirePin(body.pin);
    const reset = tokens.readResetPass(body.resetToken);

    const user = await findUser(db, reset.userId);
    if (!user) throw tokens.invalidReset();
    const now = new Date();
    // A PIN changed since the pass was issued means the pass has been used.
    const { matchedCount } = await users.updateOne(
      { _id: user._id, $or: [{ passwordChangedAt: null }, { passwordChangedAt: { $lt: reset.issuedAt } }] },
      { $set: { pinHash: await bcrypt.hash(pin, COST), passwordChangedAt: now, updatedAt: now } },
    );
    if (matchedCount === 0) throw tokens.invalidReset();
    res.json({ ok: true });
  });

  /**
   * For someone who is signed in and knows their PIN: no email code, but the current PIN must match.
   * Tries are counted per account, like login, since a stolen session could otherwise guess.
   */
  router.post('/api/auth/pin/change', async (req, res) => {
    const body = readBody(req, { currentPin: 'string', newPin: 'string' });
    const user = await requireUser(db, req.userId);
    const current = requirePin(body.currentPin);
    const next = requirePin(body.newPin);
    limiter.check('change-pin', req.userId, MAX_PIN_TRIES);

    if (!(await bcrypt.compare(current, storedHash(user)))) {
      throw new ApiError(403, 'wrong_pin', 'That is not your current PIN');
    }
    if (current === next) throw invalid('same_pin', 'Choose a PIN different from your current one');
    limiter.clear('change-pin', req.userId);

    const now = new Date();
    await users.updateOne(
      { _id: user._id },
      { $set: { pinHash: await bcrypt.hash(next, COST), passwordChangedAt: now, updatedAt: now } },
    );
    res.json({ ok: true });
  });

  router.post('/api/auth/login', async (req, res) => {
    const body = readBody(req, { email: 'string', pin: 'string' });
    limiter.check('login', caller(req), 10);
    const email = requireEmail(body.email);
    const pin = requirePin(body.pin);
    // Only a million PINs exist, so guessing is also stopped per account, however many addresses it comes from.
    limiter.check('login-account', email, MAX_PIN_TRIES);

    const user = await byEmail(email);
    const stored = user ? storedHash(user) : MISS_HASH;
    const matches = await bcrypt.compare(pin, stored);
    if (!user || !matches) throw new ApiError(401, 'bad_credentials', 'Wrong email or PIN');
    limiter.clear('login-account', email);
    // Moves a PIN hashed at the old, slower cost to the current one. Only pinHash is written.
    if (user.pinHash && /^\$2[aby]\$(1[1-9]|[23]\d)\$/.test(stored)) {
      await users.updateOne({ _id: user._id }, { $set: { pinHash: await bcrypt.hash(pin, COST) } });
    }
    res.json(await session(user));
  });

  /** Reloads the account, so a deleted user's token stops working at once. */
  router.get('/api/auth/me', async (req, res) => {
    const user = await findUser(db, req.userId);
    if (!user) throw noSession();
    res.json({ user: await publicUser(user, photos) });
  });

  return router;
};
