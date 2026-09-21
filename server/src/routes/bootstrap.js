const express = require('express');

const Account = require('../models/Account');
const Budget = require('../models/Budget');
const Debt = require('../models/Debt');
const Expense = require('../models/Expense');
const Goal = require('../models/Goal');
const Income = require('../models/Income');
const filebase = require('../services/filebase');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const presentUser = require('../utils/presentUser');
const { getBootstrap, setBootstrap } = require('../services/cache');

const router = express.Router();

/**
 * Enough for a couple of years of daily logging. Matches the listing ceiling
 * on /api/expenses and /api/incomes so one launch read is the whole ledger.
 */
const LIST_LIMIT = 2000;

function readDate(value, field) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw ApiError.badRequest('invalid_date', `Enter a valid ${field}`);
  }
  return date;
}

async function presentGoal(goal) {
  const shape = goal.toPublic();
  if (!goal.image?.key) return shape;
  return { ...shape, image: (await filebase.signedUrl(goal.image.key)) || undefined };
}

/**
 * GET /api/bootstrap — everything the signed-in app needs for the first paint.
 *
 * Launch used to fire eight separate reads, each opening its own Vercel
 * isolate and Atlas handshake. One round trip pays that cost once and runs
 * the Mongo queries in parallel against the per-user indexes.
 */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const userId = req.user._id;
    const cached = await getBootstrap(userId.toString());
    if (cached) return res.json(cached);

    const month = {};
    if (req.query.from !== undefined || req.query.to !== undefined) {
      month.date = {};
      if (req.query.from !== undefined) month.date.$gte = readDate(req.query.from, 'from');
      if (req.query.to !== undefined) month.date.$lte = readDate(req.query.to, 'to');
    }

    const [
      accounts,
      goals,
      debts,
      budgets,
      expenses,
      incomes,
      monthTotals,
      user,
    ] = await Promise.all([
      Account.find({ userId }).sort({ createdAt: 1 }),
      Goal.find({ userId })
        .sort({ deadline: 1 })
        .then((docs) => Promise.all(docs.map(presentGoal))),
      Debt.find({ userId }).sort({ date: -1 }),
      Budget.find({ userId }).sort({ createdAt: 1 }),
      Expense.find({ userId }).sort({ date: -1 }).limit(LIST_LIMIT),
      Income.find({ userId }).sort({ date: -1 }).limit(LIST_LIMIT),
      month.date
        ? Income.aggregate([
            { $match: { userId, date: month.date } },
            { $group: { _id: null, total: { $sum: '$amount' } } },
          ])
        : Promise.resolve([]),
      presentUser(req.user),
    ]);

    const payload = {
      user,
      preferences: req.user.toPublicPreferences(),
      accounts: accounts.map((account) => account.toPublic()),
      goals,
      debts: debts.map((debt) => debt.toPublic()),
      budgets: budgets.map((budget) => budget.toPublic()),
      expenses: expenses.map((expense) => expense.toPublic()),
      incomes: incomes.map((income) => income.toPublic()),
      monthlyIncome: Math.round((monthTotals[0]?.total || 0) * 100) / 100,
    };
    await setBootstrap(userId.toString(), payload);
    res.json(payload);
  })
);

module.exports = router;
