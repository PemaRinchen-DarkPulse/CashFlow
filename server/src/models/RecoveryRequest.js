const mongoose = require('mongoose');

/**
 * A friend who cannot reach the email on their account. At this scale the
 * reset is minted by hand after out-of-band verification — this row is the
 * audit trail of that process, not a self-serve flow.
 */
const recoveryRequestSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    howToReach: { type: String, required: true, trim: true, maxlength: 400 },
    status: {
      type: String,
      required: true,
      enum: ['open', 'verified', 'completed', 'rejected'],
      default: 'open',
    },
    /** How the operator confirmed identity (call, WhatsApp, in person, …). */
    howVerified: { type: String, trim: true, maxlength: 400, default: '' },
    verifiedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    /** bcrypt of the one-time code issued after verification. */
    codeHash: { type: String, default: '' },
    codeExpiresAt: { type: Date, default: null },
    codeAttempts: { type: Number, default: 0 },
  },
  { timestamps: true }
);

recoveryRequestSchema.index({ email: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('RecoveryRequest', recoveryRequestSchema);
