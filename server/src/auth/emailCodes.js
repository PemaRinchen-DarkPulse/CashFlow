const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { ApiError, invalid } = require('../errors');
const { col } = require('../db');

/** The emailed codes, one live per address and purpose, in the "otps" collection. */
const LIFETIME_SECONDS = 600;
const RESEND_COOLDOWN_MS = 30_000;
const MAX_ATTEMPTS = 5;

function createEmailCodes(db, mailer) {
  const otps = col(db, 'otps');
  const expired = () => invalid('code_expired', 'Code expired. Send a new one.');

  return {
    /** Emails a new code. Stored only once sent, so a failed send leaves the old one usable. */
    async send(purpose, email, name) {
      const now = new Date();
      const previous = await otps.findOne({ email, purpose });
      if (previous) {
        const wait = Math.trunc((previous.lastSentAt.getTime() + RESEND_COOLDOWN_MS - now.getTime()) / 1000);
        if (wait > 0) throw new ApiError(429, 'resend_too_soon', `Wait ${wait}s before asking again`);
      }

      const code = String(crypto.randomInt(1_000_000)).padStart(6, '0');
      await mailer.sendCode(purpose, email, name, code, LIFETIME_SECONDS / 60);
      await otps.updateOne(
        { email, purpose },
        {
          $set: {
            name,
            codeHash: await bcrypt.hash(code, 10),
            attempts: 0,
            lastSentAt: now,
            expiresAt: new Date(now.getTime() + LIFETIME_SECONDS * 1000),
          },
        },
        { upsert: true },
      );
    },

    /** Spends the code and returns the name given with it. */
    async redeem(purpose, email, code) {
      // Count the attempt before comparing, so parallel guesses cannot share one.
      const otp = await otps.findOneAndUpdate(
        { email, purpose, expiresAt: { $gt: new Date() }, attempts: { $lt: MAX_ATTEMPTS } },
        { $inc: { attempts: 1 } },
      );
      if (!otp) {
        const spent = await otps.findOne({ email, purpose });
        if (spent && spent.attempts >= MAX_ATTEMPTS) {
          throw invalid('too_many_attempts', 'Too many tries. Send a new code.');
        }
        throw expired();
      }
      if (!(await bcrypt.compare(code, otp.codeHash))) throw invalid('bad_code', 'That code is not right.');
      // Removed by someone else in the meantime means it was already used.
      if (!(await otps.findOneAndDelete({ email, purpose }))) throw expired();
      return otp.name;
    },
  };
}

module.exports = { createEmailCodes, LIFETIME_SECONDS };
