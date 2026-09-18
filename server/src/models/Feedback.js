const mongoose = require('mongoose');

/**
 * What the database remembers about a picture that lives in Filebase.
 * Same record a goal carries: enough to show, replace and delete the object.
 */
const imageSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    url: { type: String, required: true },
    cid: { type: String, default: '' },
    size: { type: Number, default: 0 },
    contentType: { type: String, default: '' },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const contextSchema = new mongoose.Schema(
  {
    appVersion: { type: String, default: '' },
    os: { type: String, default: '' },
    screen: { type: String, default: '' },
  },
  { _id: false }
);

/**
 * A bug report or opinion sent from inside the app. Owned by the signed-in
 * user; the operator reads these from the collection (and from the email the
 * mailer fires) rather than through an admin UI.
 */
const feedbackSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    message: { type: String, required: true, trim: true, maxlength: 4000 },
    context: { type: contextSchema, default: () => ({}) },
    image: { type: imageSchema, default: null },
  },
  { timestamps: true }
);

feedbackSchema.index({ userId: 1, createdAt: -1 });

feedbackSchema.methods.toPublic = function toPublic() {
  return {
    id: this._id.toString(),
    message: this.message,
    context: this.context || {},
    createdAt: this.createdAt,
  };
};

module.exports = mongoose.model('Feedback', feedbackSchema);
