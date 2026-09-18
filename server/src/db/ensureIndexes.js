/**
 * Create the compound indexes the launch queries need.
 *
 * Mongoose skips autoIndex in production, so a Vercel deploy would otherwise
 * never build `{ userId, date }` and friends. The first isolate to connect
 * after a ship pays this once; later requests reuse the same Atlas indexes.
 */

const Account = require('../models/Account');
const Budget = require('../models/Budget');
const Debt = require('../models/Debt');
const Expense = require('../models/Expense');
const Feedback = require('../models/Feedback');
const Goal = require('../models/Goal');
const Income = require('../models/Income');
const Otp = require('../models/Otp');
const RecoveryRequest = require('../models/RecoveryRequest');
const User = require('../models/User');

const MODELS = [
  User,
  Account,
  Budget,
  Debt,
  Expense,
  Feedback,
  Goal,
  Income,
  Otp,
  RecoveryRequest,
];

let ensuring = null;

function ensureIndexes() {
  if (ensuring) return ensuring;

  ensuring = Promise.all(MODELS.map((model) => model.createIndexes())).catch((error) => {
    ensuring = null;
    console.error('Mongo indexes:', error.message);
  });

  return ensuring;
}

module.exports = { ensureIndexes };
