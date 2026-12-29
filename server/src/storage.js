const crypto = require('crypto');
const { ApiError, invalid } = require('./errors');
const { long } = require('./db');

/** The app shrinks photos well below this before sending. */
const MAX_BYTES = 2 * 1024 * 1024;
/** The longest a SigV4 signed link may live. */
const LINK_SECONDS = 7 * 24 * 60 * 60;

/** Reads an uploaded photo: a JPEG as base64. */
function decodeJpeg(image) {
  const unreadable = () => invalid('invalid_image', 'That file is not a readable photo');
  const tooLarge = () => invalid('image_too_large', 'Pick a smaller photo');
  if (!image) throw unreadable();
  // Base64 is four characters for three bytes: refuse the oversized before decoding it.
  if (image.length > Math.floor(MAX_BYTES / 3) * 4 + 4) throw tooLarge();
  const bytes = Buffer.from(image, 'base64');
  if (bytes.length > MAX_BYTES) throw tooLarge();
  // The first bytes of every JPEG: what the file is, not what it claims to be.
  if (bytes.length < 3 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw unreadable();
  return bytes;
}

/**
 * Profile and goal pictures in a private Filebase bucket. Without the FILEBASE_* settings the server
 * still runs: uploads are refused and no picture links are given out.
 */
function createPhotoStorage(env) {
  const accessKeyId = (env.FILEBASE_ACCESS_KEY ?? '').trim();
  const secretAccessKey = (env.FILEBASE_SECRET_KEY ?? '').trim();
  const bucket = (env.FILEBASE_BUCKET ?? '').trim();
  const endpoint = (env.FILEBASE_ENDPOINT ?? '').trim().replace(/\/+$/, '') || 'https://s3.filebase.com';
  const configured = Boolean(accessKeyId && secretAccessKey && bucket);
  // The AWS library is slow to load, so a cold server only loads it once a picture is involved.
  let loaded;
  function load() {
    if (loaded) return loaded;
    const sdk = require('@aws-sdk/client-s3');
    const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
    const s3 = new sdk.S3Client({
      endpoint,
      region: (env.FILEBASE_REGION ?? '').trim() || 'us-east-1',
      credentials: { accessKeyId, secretAccessKey },
      // Filebase addresses buckets as a path, not as a subdomain.
      forcePathStyle: true,
      // The SDK's extra checksums are an AWS feature that other S3 services may reject.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
    loaded = { ...sdk, getSignedUrl, s3 };
    return loaded;
  }

  return {
    /** Loads the library ahead of the first picture. */
    warm() {
      if (configured) load();
    },

    /** `kind` is "avatar", "cover" or "goal". Each upload gets a new key, so phones never show a stale copy. */
    async upload(userId, kind, jpeg) {
      if (!configured) throw new ApiError(503, 'storage_unconfigured', 'Photo storage is not set up on the server');
      const { s3, PutObjectCommand } = load();
      const key = `profile/${userId}/${kind}/${crypto.randomUUID()}.jpg`;
      try {
        await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: jpeg, ContentType: 'image/jpeg' }));
      } catch (error) {
        console.error('Filebase upload failed:', error.message);
        throw new ApiError(502, 'storage_unavailable', 'Could not store the photo');
      }
      return {
        key,
        url: `${endpoint}/${bucket}/${key}`,
        cid: '',
        size: long(jpeg.length),
        contentType: 'image/jpeg',
        uploadedAt: new Date(),
      };
    },

    /** A link the app can load, or null when there is no picture. Signing needs no network call. */
    async signedUrl(image) {
      if (!configured || !image?.key) return null;
      const { s3, GetObjectCommand, getSignedUrl } = load();
      return getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: image.key }), { expiresIn: LINK_SECONDS });
    },

    /** Never throws: a picture left behind must not fail the request that replaced it. */
    async delete(image) {
      if (!configured || !image?.key) return;
      try {
        const { s3, DeleteObjectCommand } = load();
        await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: image.key }));
      } catch (error) {
        console.warn(`Filebase delete failed for ${image.key}: ${error.message}`);
      }
    },
  };
}

module.exports = { createPhotoStorage, decodeJpeg };
