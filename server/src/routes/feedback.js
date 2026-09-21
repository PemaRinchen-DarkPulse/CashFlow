const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');

const Feedback = require('../models/Feedback');
const filebase = require('../services/filebase');
const { sendFeedbackNotice } = require('../services/mailer');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { requireString } = require('../utils/validate');

const router = express.Router();

const MAX_MESSAGE = 4000;
const MAX_CONTEXT = 80;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: filebase.MAX_BYTES, files: 1 },
});

const sendLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (req, res) =>
    res.status(429).json({ error: 'rate_limited', message: 'Too many reports — try again later' }),
});

function clip(value, max) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

/**
 * POST /api/feedback — a short note from a signed-in user, optional screenshot.
 *
 * The row is the source of truth. Emailing the operator is best-effort: a
 * mailbox outage must not tell them the report vanished.
 */
router.post(
  '/',
  sendLimiter,
  upload.single('image'),
  asyncHandler(async (req, res) => {
    const message = requireString(req.body?.message, 'message', 'Write a short message');
    if (message.length > MAX_MESSAGE) {
      throw ApiError.badRequest('invalid_message', 'That message is too long');
    }

    const context = {
      appVersion: clip(req.body?.appVersion, MAX_CONTEXT),
      os: clip(req.body?.os, MAX_CONTEXT),
      screen: clip(req.body?.screen, MAX_CONTEXT),
    };

    const doc = await Feedback.create({
      userId: req.user._id,
      message,
      context,
    });

    if (req.file && filebase.isConfigured()) {
      try {
        const image = await filebase.uploadFeedbackImage({
          userId: req.user._id.toString(),
          feedbackId: doc._id.toString(),
          file: req.file,
        });
        doc.image = image;
        await doc.save();
      } catch (error) {
        console.error('Feedback screenshot failed:', error.message || error);
      }
    }

    let screenshotUrl = null;
    if (doc.image?.key) {
      screenshotUrl = await filebase.signedUrl(doc.image.key);
    }

    sendFeedbackNotice({
      fromName: req.user.name,
      fromEmail: req.user.email,
      message,
      context,
      screenshotUrl,
    }).catch((error) => {
      console.error('Feedback email failed:', error.message || error);
    });

    res.status(201).json({ feedback: doc.toPublic() });
  })
);

/**
 * PATCH /api/feedback/:id/image — attach a screenshot after the text has landed.
 *
 * The built APK cannot send a photo in the same request as the message, so the
 * client posts JSON first (which also fires the operator email) then this.
 */
router.patch(
  '/:id/image',
  upload.single('image'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw ApiError.badRequest('invalid_image', 'Attach a screenshot');
    if (!filebase.isConfigured()) {
      throw ApiError.badRequest('storage_unconfigured', 'File storage is not set up on the server yet');
    }

    const doc = await Feedback.findOne({ _id: req.params.id, userId: req.user._id });
    if (!doc) throw ApiError.notFound('feedback_not_found', 'That report no longer exists');

    const image = await filebase.uploadFeedbackImage({
      userId: req.user._id.toString(),
      feedbackId: doc._id.toString(),
      file: req.file,
    });
    const superseded = doc.image?.key || null;
    doc.set('image', image);
    doc.markModified('image');
    await doc.save();
    if (superseded) await filebase.deleteObject(superseded);

    res.json({ feedback: doc.toPublic() });
  })
);

module.exports = router;
