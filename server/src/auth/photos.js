const express = require('express');
const { noSession } = require('../errors');
const { readBody } = require('../validate');
const { col, requireUser } = require('../db');
const { decodeJpeg } = require('../storage');
const { publicUser } = require('./present');

/** The signed-in user's own profile picture and cover. */
module.exports = ({ db, photos }) => {
  const router = express.Router({ caseSensitive: true, strict: true });

  for (const kind of ['avatar', 'cover']) {
    router.post(`/api/me/photos/${kind}`, async (req, res) => {
      const jpeg = decodeJpeg(readBody(req, { image: 'string' }).image);
      const user = await requireUser(db, req.userId);

      const stored = await photos.upload(req.userId, kind, jpeg);
      let before;
      try {
        // Sets this one field, and answers with the document as it was before.
        before = await col(db, 'users').findOneAndUpdate(
          { _id: user._id },
          { $set: { [kind]: stored, updatedAt: new Date() } },
        );
      } catch (error) {
        await photos.delete(stored);
        throw error;
      }
      if (!before) {
        await photos.delete(stored);
        throw noSession();
      }
      // Only now that the database no longer points at it.
      await photos.delete(before[kind]);
      res.json({ user: await publicUser({ ...before, [kind]: stored }, photos) });
    });
  }

  return router;
};
