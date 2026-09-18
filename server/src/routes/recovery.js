const bcrypt = require('bcryptjs');
const crypto = require('node:crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');

const config = require('../config/env');
const RecoveryRequest = require('../models/RecoveryRequest');
const User = require('../models/User');
const { sendRecoveryCodeNotice, sendRecoveryRequestNotice } = require('../services/mailer');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { requireEmail, requireName, requirePassword, requireString } = require('../utils/validate');

const router = express.Router();

const PASSWORD_ROUNDS = 12;
const CODE_TTL_MS = 30 * 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;

function limiter(windowMinutes, max, message) {
  return rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res) => res.status(429).json({ error: 'rate_limited', message }),
  });
}

const sendLimiter = limiter(15, 5, 'Too many requests — try again later');
const guessLimiter = limiter(15, 10, 'Too many attempts — try again later');

function secretsMatch(got, expected) {
  if (!got || !expected) return false;
  const a = Buffer.from(String(got));
  const b = Buffer.from(String(expected));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function generateRecoveryCode() {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

/**
 * POST /api/auth/recovery/request — someone cannot reach the email on the
 * account. Always 201: whether that address has a user is not the client's
 * business, and this is not an email oracle.
 */
router.post(
  '/recovery/request',
  sendLimiter,
  asyncHandler(async (req, res) => {
    const name = requireName(req.body?.name);
    const email = requireEmail(req.body?.email);
    const howToReach = requireString(
      req.body?.howToReach,
      'howToReach',
      'Say how we can reach you'
    );
    if (howToReach.length > 400) {
      throw ApiError.badRequest('invalid_howToReach', 'That is too long');
    }

    await RecoveryRequest.create({ name, email, howToReach, status: 'open' });

    sendRecoveryRequestNotice({ name, email, howToReach }).catch((error) => {
      console.error('Recovery request email failed:', error.message || error);
    });

    res.status(201).json({ ok: true });
  })
);

/**
 * POST /api/auth/recovery/complete — operator-only. Header X-Recovery-Secret
 * must match RECOVERY_ADMIN_SECRET. Returns the one-time code once; tell the
 * friend out of band, never by emailing their old inbox.
 */
router.post(
  '/recovery/complete',
  guessLimiter,
  asyncHandler(async (req, res) => {
    if (!config.recoveryAdminSecret) {
      throw ApiError.badGateway(
        'recovery_unconfigured',
        'Account recovery is not set up on the server yet'
      );
    }
    if (!secretsMatch(req.get('X-Recovery-Secret'), config.recoveryAdminSecret)) {
      throw ApiError.unauthorized('unauthorized', 'Not allowed');
    }

    const email = requireEmail(req.body?.email);
    const howVerified = requireString(
      req.body?.howVerified,
      'howVerified',
      'Say how you verified them'
    );

    const user = await User.findOne({ email });
    if (!user) {
      throw ApiError.notFound('not_found', 'No account for that email');
    }

    let request = await RecoveryRequest.findOne({ email, status: { $in: ['open', 'verified'] } }).sort(
      { createdAt: -1 }
    );
    if (!request) {
      request = await RecoveryRequest.create({
        email,
        name: user.name,
        howToReach: 'operator-initiated',
        status: 'open',
      });
    }

    const code = generateRecoveryCode();
    request.status = 'verified';
    request.howVerified = howVerified.trim().slice(0, 400);
    request.verifiedAt = new Date();
    request.codeHash = await bcrypt.hash(code, 10);
    request.codeExpiresAt = new Date(Date.now() + CODE_TTL_MS);
    request.codeAttempts = 0;
    await request.save();

    sendRecoveryCodeNotice({ email, howVerified: request.howVerified, code }).catch((error) => {
      console.error('Recovery code email failed:', error.message || error);
    });

    res.json({
      email,
      code,
      expiresInSec: Math.round(CODE_TTL_MS / 1000),
    });
  })
);

/**
 * POST /api/auth/recovery/redeem — email + operator-issued code + new password.
 * Misses answer the same way as a wrong login so this is not an email oracle.
 */
router.post(
  '/recovery/redeem',
  guessLimiter,
  asyncHandler(async (req, res) => {
    const email = requireEmail(req.body?.email);
    const code = requireString(req.body?.code, 'code', 'Enter the code');
    const password = requirePassword(req.body?.newPassword);
    const wrong = ApiError.unauthorized('bad_credentials', 'That code is not right');

    const user = await User.findOne({ email });
    const request = await RecoveryRequest.findOne({ email, status: 'verified' }).sort({
      createdAt: -1,
    });

    if (!user || !request || !request.codeHash) {
      await bcrypt.compare(code, `$2a$${PASSWORD_ROUNDS}$${'.'.repeat(53)}`);
      throw wrong;
    }

    if (!request.codeExpiresAt || request.codeExpiresAt.getTime() < Date.now()) {
      request.status = 'open';
      request.codeHash = '';
      await request.save();
      throw ApiError.badRequest('code_expired', 'Code expired — ask for a new one');
    }

    if (request.codeAttempts >= MAX_CODE_ATTEMPTS) {
      request.status = 'open';
      request.codeHash = '';
      await request.save();
      throw ApiError.badRequest('too_many_attempts', 'Too many tries — ask for a new code');
    }

    if (!(await bcrypt.compare(code, request.codeHash))) {
      request.codeAttempts += 1;
      await request.save();
      throw wrong;
    }

    user.passwordHash = await bcrypt.hash(password, PASSWORD_ROUNDS);
    await user.save();

    request.status = 'completed';
    request.completedAt = new Date();
    request.codeHash = '';
    await request.save();

    res.status(204).end();
  })
);

module.exports = router;
