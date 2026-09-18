const bcrypt = require('bcryptjs');
const express = require('express');
const rateLimit = require('express-rate-limit');

const config = require('../config/env');
const requireAuth = require('../middleware/requireAuth');
const User = require('../models/User');
const { deleteUserAccount } = require('../services/deleteUser');
const otpService = require('../services/otpService');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { signOtpToken, signSession, verifyOtpToken } = require('../utils/tokens');
const { requireCode, requireEmail, requireName, requirePassword } = require('../utils/validate');
const presentUser = require('../utils/presentUser');

const PASSWORD_ROUNDS = 12;

const router = express.Router();

function limiter(windowMinutes, max, message) {
  return rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res) => res.status(429).json({ error: 'rate_limited', message }),
  });
}

// Anything that sends an email or checks a secret is metered separately from
// ordinary reads, since those are the endpoints worth hammering.
const sendLimiter = limiter(15, 5, 'Too many requests — try again later');
const guessLimiter = limiter(15, 10, 'Too many attempts — try again later');

/**
 * Step 1 — take the name and email, email a code.
 *
 * Responds the same way whether or not the address is already registered would
 * be the stricter choice; this returns 409 instead, because the app needs to
 * send the user to sign-in rather than leave them waiting for a code that will
 * never come.
 */
router.post(
  '/register/start',
  sendLimiter,
  asyncHandler(async (req, res) => {
    const name = requireName(req.body?.name);
    const email = requireEmail(req.body?.email);

    if (await User.exists({ email })) {
      throw ApiError.conflict('email_taken', 'That email already has an account');
    }

    const { expiresInSec } = await otpService.issue({ email, name });
    res.status(201).json({ expiresInSec });
  })
);

/** Step 2 — check the code, hand back a short-lived pass. */
router.post(
  '/register/verify',
  guessLimiter,
  asyncHandler(async (req, res) => {
    const email = requireEmail(req.body?.email);
    const code = requireCode(req.body?.code, config.otp.length);

    const { name } = await otpService.verify({ email, code });
    res.json({ otpToken: signOtpToken(email, name) });
  })
);

/** Step 3 — set the password, create the account, open a session. */
router.post(
  '/register/complete',
  guessLimiter,
  asyncHandler(async (req, res) => {
    const { otpToken } = req.body ?? {};
    if (typeof otpToken !== 'string') {
      throw ApiError.badRequest('invalid_otp_token', 'Verify your email again');
    }
    const password = requirePassword(req.body?.password);
    const payload = verifyOtpToken(otpToken);

    if (await User.exists({ email: payload.email })) {
      throw ApiError.conflict('email_taken', 'That email already has an account');
    }

    const user = await User.create({
      name: payload.name,
      email: payload.email,
      passwordHash: await bcrypt.hash(password, PASSWORD_ROUNDS),
      emailVerifiedAt: new Date(),
    });

    const { token, expiresAt } = signSession(user);
    // Photos are signed on the launch bootstrap, not here — signing them would
    // hold the session back for a round trip the next screen does anyway.
    res.status(201).json({ user: user.toPublic(), token, expiresAt });
  })
);

/**
 * A wrong email and a wrong password give the same answer, so the response
 * cannot be used to find out which addresses have accounts.
 */
router.post(
  '/login',
  guessLimiter,
  asyncHandler(async (req, res) => {
    const email = requireEmail(req.body?.email);
    const password = requirePassword(req.body?.password);
    const wrong = ApiError.unauthorized('bad_credentials', 'Wrong email or password');

    const user = await User.findOne({ email });
    if (!user) {
      // Burn comparable time on a miss so the reply does not reveal, by how
      // quickly it arrives, whether the address exists.
      await bcrypt.compare(password, `$2a$${PASSWORD_ROUNDS}$${'.'.repeat(53)}`);
      throw wrong;
    }
    if (!(await bcrypt.compare(password, user.passwordHash))) throw wrong;

    const { token, expiresAt } = signSession(user);
    res.json({ user: user.toPublic(), token, expiresAt });
  })
);

/**
 * Who the bearer token belongs to. The app calls this on launch: a 200 means
 * the day-long session is still good and it can go straight to the dashboard,
 * a 401 means show the sign-in screen.
 */
router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({ user: await presentUser(req.user) });
  })
);

/**
 * PATCH /api/auth/me — rename the account.
 *
 * The name only, deliberately. The email is the identity a code was sent to and
 * the one used to sign in, so changing it is a verification flow of its own
 * rather than an edit; the password has its own path for the same reason.
 *
 * This is what makes the name on the profile card belong to the account instead
 * of to one phone: it is read back from here on every launch, so a name typed
 * on one device is the name the next device shows.
 */
router.patch(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    req.user.name = requireName(req.body?.name);
    await req.user.save();
    res.json({ user: await presentUser(req.user) });
  })
);

/**
 * PATCH /api/auth/password — replace the password.
 *
 * Needs the current one so a stolen session cannot silently take the account.
 * A miss answers the same way as a wrong login, and is metered the same way,
 * so this is not a cheaper guess than the sign-in screen.
 */
router.patch(
  '/password',
  requireAuth,
  guessLimiter,
  asyncHandler(async (req, res) => {
    const currentPassword = requirePassword(req.body?.currentPassword);
    const nextPassword = requirePassword(req.body?.newPassword);
    if (currentPassword === nextPassword) {
      throw ApiError.badRequest('same_password', 'Pick a different password');
    }
    if (!(await bcrypt.compare(currentPassword, req.user.passwordHash))) {
      throw ApiError.unauthorized('bad_credentials', 'Wrong password');
    }

    req.user.passwordHash = await bcrypt.hash(nextPassword, PASSWORD_ROUNDS);
    await req.user.save();
    res.status(204).end();
  })
);

/**
 * POST /api/auth/password/forgot — send a reset code if the address has an
 * account. Always 200 with the same shape, so the reply cannot be used to
 * discover which emails are registered. A live cooldown still 429s: that is
 * the person who just asked, not an oracle.
 */
router.post(
  '/password/forgot',
  sendLimiter,
  asyncHandler(async (req, res) => {
    const email = requireEmail(req.body?.email);
    const user = await User.findOne({ email });
    if (!user) {
      res.json({ expiresInSec: config.otp.ttlSeconds });
      return;
    }

    const { expiresInSec } = await otpService.issue({
      email,
      name: user.name,
      purpose: 'password_reset',
    });
    res.json({ expiresInSec });
  })
);

/**
 * POST /api/auth/password/reset — trade the emailed code for a new password.
 * A sign-up code cannot be spent here: the OTP row is keyed by purpose.
 */
router.post(
  '/password/reset',
  guessLimiter,
  asyncHandler(async (req, res) => {
    const email = requireEmail(req.body?.email);
    const code = requireCode(req.body?.code, config.otp.length);
    const password = requirePassword(req.body?.newPassword);

    await otpService.verify({ email, code, purpose: 'password_reset' });

    const user = await User.findOne({ email });
    if (!user) {
      throw ApiError.badRequest('bad_code', 'That code is not right');
    }

    user.passwordHash = await bcrypt.hash(password, PASSWORD_ROUNDS);
    await user.save();
    res.status(204).end();
  })
);

/**
 * DELETE /api/auth/me — close the account.
 *
 * The password is asked for again so a borrowed unlocked phone cannot wipe
 * someone else's ledger. Everything the user owns goes with them: accounts,
 * ledger, budgets, goals, debts, photos, and any leftover sign-up code.
 */
router.delete(
  '/me',
  requireAuth,
  guessLimiter,
  asyncHandler(async (req, res) => {
    const password = requirePassword(req.body?.password);
    if (!(await bcrypt.compare(password, req.user.passwordHash))) {
      throw ApiError.unauthorized('bad_credentials', 'Wrong password');
    }

    await deleteUserAccount(req.user);
    res.status(204).end();
  })
);

/**
 * Sessions are stateless, so this only confirms the token was valid. Ending the
 * session is the client discarding it — a revocation list is the change to make
 * if that ever needs to be enforced server-side.
 */
router.post('/logout', requireAuth, (req, res) => res.status(204).end());

module.exports = router;
