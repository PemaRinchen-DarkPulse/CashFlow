require('dotenv').config();

/**
 * Every setting the server reads, resolved and checked once at boot. A missing
 * secret should stop the process here rather than surface as a confusing 500
 * on the first request that happens to need it.
 */
/**
 * Mongo can be given either as one connection string or as the four Atlas
 * parts, because .env and .env-example each grew a different style. A whole
 * MONGO_URI wins when both are present.
 */
function resolveMongoUri() {
  if (process.env.MONGO_URI) return process.env.MONGO_URI;

  const { MONGO_USER, MONGO_PASSWORD, MONGO_CLUSTER } = process.env;
  const db = process.env.MONGO_DB_NAME || 'cashflow';
  if (MONGO_USER && MONGO_PASSWORD && MONGO_CLUSTER) {
    const user = encodeURIComponent(MONGO_USER);
    const password = encodeURIComponent(MONGO_PASSWORD);
    return `mongodb+srv://${user}:${password}@${MONGO_CLUSTER}/${db}?retryWrites=true&w=majority`;
  }
  return null;
}

const mongoUri = resolveMongoUri();

/**
 * Vercel loads this file on every cold start. `process.exit` there kills the
 * serverless function and the visitor only sees FUNCTION_INVOCATION_FAILED —
 * so a missing secret must not take the process down. Local `npm start` still
 * exits: that is a developer sitting at a terminal, and they can read why.
 */
const serverless = Boolean(process.env.VERCEL);

function trimEnv(value) {
  return String(value || '')
    .trim()
    .replace(/^['"]|['"]$/g, '');
}

const brevoKey = trimEnv(process.env.BREVO_API_KEY);
const emailFrom = trimEnv(process.env.EMAIL_FROM);
const missing = ['JWT_SECRET'].filter((key) => !trimEnv(process.env[key]));
if (!brevoKey) missing.push('BREVO_API_KEY');
if (!emailFrom) missing.push('EMAIL_FROM');
if (!mongoUri) missing.push('MONGO_URI (or MONGO_USER/MONGO_PASSWORD/MONGO_CLUSTER)');

const brevoKeyWrong = brevoKey.length > 0 && !brevoKey.startsWith('xkeysib-');

if (missing.length > 0) {
  console.error(`Missing required environment variables: ${missing.join(', ')}`);
  console.error(
    serverless
      ? 'Set them under Vercel → Project → Settings → Environment Variables.'
      : 'Copy .env.example to .env and fill it in.'
  );
  if (!serverless) process.exit(1);
}

/**
 * Brevo issues two kinds of credential and only one works here. An SMTP key
 * ("xsmtpsib-") is a password for the smtp-relay host; the mailer speaks to the
 * REST API instead, which does not know that key exists and answers 401 "Key
 * not found". Left to itself that surfaces as a failed signup much later, with
 * an error naming nothing that would lead you back to the key.
 */
if (brevoKeyWrong) {
  console.error('BREVO_API_KEY is not a Brevo v3 API key: it must start with "xkeysib-".');
  console.error('Take it from Brevo > SMTP & API > the "API keys" tab. The "SMTP" tab');
  console.error('on that same page issues SMTP keys ("xsmtpsib-"), which this API rejects.');
  if (!serverless) process.exit(1);
}

const ready = missing.length === 0 && !brevoKeyWrong;

const ONE_DAY_SECONDS = 24 * 60 * 60;

/**
 * Filebase — S3-compatible object storage.
 *
 * Deliberately not in the required list above. The server is useful without it
 * and every existing route works untouched, so a blank key here stops only the
 * uploads that actually need one rather than refusing to boot for everyone.
 * `configured` is what those routes check, so the failure is a clear message at
 * the point of use instead of a malformed request to Filebase.
 */
const filebase = {
  accessKeyId: process.env.FILEBASE_ACCESS_KEY || '',
  secretAccessKey: process.env.FILEBASE_SECRET_KEY || '',
  bucket: process.env.FILEBASE_BUCKET || '',
  // Filebase's S3 gateway. It speaks the S3 API, so any S3 client works
  // against it as long as `forcePathStyle` is on — it addresses buckets as
  // s3.filebase.com/bucket, not bucket.s3.filebase.com.
  endpoint: process.env.FILEBASE_ENDPOINT || 'https://s3.filebase.com',
  region: process.env.FILEBASE_REGION || 'us-east-1',
};

filebase.configured = Boolean(
  filebase.accessKeyId && filebase.secretAccessKey && filebase.bucket
);

if (!filebase.configured) {
  // A note, not an error: this is the expected state until the keys are filled
  // in, and saying so once at boot beats discovering it on a failed upload.
  console.warn('Filebase is not configured — file uploads are disabled.');
  console.warn('Set FILEBASE_ACCESS_KEY, FILEBASE_SECRET_KEY and FILEBASE_BUCKET in .env.');
} else {
  /**
   * S3 bucket names are lowercase only, 3–63 characters, and may hold digits,
   * hyphens and dots. A capital letter is the easy mistake — the name looks
   * right, and the failure arrives much later as an upload that "does not
   * work", naming nothing that leads back to here.
   */
  const BUCKET_NAME = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
  if (!BUCKET_NAME.test(filebase.bucket)) {
    console.warn(`FILEBASE_BUCKET "${filebase.bucket}" is not a valid bucket name.`);
    if (filebase.bucket !== filebase.bucket.toLowerCase()) {
      console.warn(`Bucket names cannot contain capitals — did you mean "${filebase.bucket.toLowerCase()}"?`);
    } else {
      console.warn('Use 3–63 characters: lowercase letters, digits, dots and hyphens.');
    }
    console.warn('Uploads will fail until this is corrected.');
  }
}

module.exports = {
  /** False when a required secret is missing — requests should 503, not crash. */
  ready,
  serverless,
  port: Number(process.env.PORT) || 5000,
  mongoUri,

  jwt: {
    secret: process.env.JWT_SECRET,
    /** Sessions last a day, as does the cookie-free bearer token that carries them. */
    sessionTtlSeconds: ONE_DAY_SECONDS,
    /** The pass issued between "code verified" and "password set". */
    otpTokenTtlSeconds: 15 * 60,
    issuer: 'cashflow-api',
  },

  otp: {
    length: 6,
    ttlSeconds: 10 * 60,
    /** Wrong guesses allowed before the code is burned. */
    maxAttempts: 5,
    resendCooldownSeconds: 30,
  },

  brevo: {
    apiKey: brevoKey,
    fromEmail: emailFrom,
    fromName: trimEnv(process.env.EMAIL_FROM_NAME) || 'CashFlow',
    /** Override when the account lives on api.us.brevo.com. */
    endpoint: trimEnv(process.env.BREVO_API_URL) || 'https://api.brevo.com/v3/smtp/email',
  },

  filebase,
  operatorEmail: trimEnv(process.env.OPERATOR_EMAIL) || emailFrom,
  recoveryAdminSecret: process.env.RECOVERY_ADMIN_SECRET || '',
  /**
   * Optional. Launch bootstrap is cached when this is set; writes drop the
   * entry. Blank means every read hits Mongo, which is how Vercel runs today.
   */
  redisUrl: process.env.REDIS_URL || '',
};
