const express = require('express');
const { ApiError, invalid } = require('../errors');
const { readBody, totalMinor, fromMinor, exceeded, blankToNull } = require('../validate');
const { col, owned, long, insert, requireUser, listMine, checkLimit, exists } = require('../db');

const MAX_MOVES = 5000;
const SHAPE = {
  fromBudgetId: 'string', fromMonth: 'string', toBudgetId: 'string', toGoalId: 'string', toMonth: 'string',
  amount: 'number', fromAccountId: 'string', toAccountId: 'string',
};

/** Months since year 0, so two "YYYY-MM" values can be compared and subtracted. */
function monthNumber(month) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month ?? '');
  if (!match) throw invalid('invalid_month', 'Pick a month');
  return Number(match[1]) * 12 + Number(match[2]) - 1;
}

/** The month `days` away from today, on this server's clock. */
function monthAround(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.getFullYear() * 12 + date.getMonth();
}

/** Moved in the current month, out of that month or the one before. A day either side allows for time zones. */
function checkRecent(from, to) {
  const current = to >= monthAround(-1) && to <= monthAround(1);
  if (!current || (from !== to && from !== to - 1)) {
    throw invalid('invalid_month', "Only this month's or last month's leftover can be moved");
  }
}

const present = (move) => ({
  id: move._id.toString(),
  fromBudgetId: move.fromBudgetId,
  fromMonth: move.fromMonth,
  toBudgetId: move.toBudgetId ?? null,
  toGoalId: move.toGoalId ?? null,
  toMonth: move.toMonth,
  amount: fromMinor(move.amountMinor),
  fromAccountId: move.fromAccountId ?? null,
  toAccountId: move.toAccountId ?? null,
  createdAt: move.createdAt,
});

/** Money left over in one budget, set aside for another budget or a goal. It is neither income nor spending. */
module.exports = ({ db }) => {
  const router = express.Router({ caseSensitive: true, strict: true });
  const moves = col(db, 'moves');

  async function requireBudget(id, userId) {
    const budget = id === null ? null : await col(db, 'budgets').findOne(owned(id, userId));
    if (!budget) throw invalid('budget_not_found', 'That budget no longer exists');
    return budget;
  }

  /** The limit, plus what was moved in that month, less what was moved out of it or spent. */
  async function leftMinor(budget, month, userId) {
    const budgetId = budget._id.toString();
    const [movedIn, movedOut, spent] = await Promise.all([
      moves.find({ userId, toBudgetId: budgetId, toMonth: month }).toArray(),
      moves.find({ userId, fromBudgetId: budgetId, fromMonth: month }).toArray(),
      col(db, 'transactions')
        .find({ userId, budgetId, type: 'expense', date: { $gte: `${month}-01`, $lte: `${month}-31` } })
        .toArray(),
    ]);
    const sum = (records) => records.reduce((total, r) => total + r.amountMinor, 0);
    return budget.limitMinor + sum(movedIn) - sum(movedOut) - sum(spent);
  }

  async function addToGoal(goalId, amount, userId) {
    const goals = col(db, 'goals');
    const goal = await goals.findOne(owned(goalId, userId));
    if (!goal) throw invalid('goal_not_found', 'That goal no longer exists');
    if (goal.paidMinor + amount > goal.totalMinor) throw exceeded();
    // Only if the total saved is still what was just read, so the goal cannot be overfilled.
    const unchanged = await goals.findOneAndUpdate(
      { ...owned(goalId, userId), paidMinor: goal.paidMinor }, { $inc: { paidMinor: long(amount) } },
    );
    if (!unchanged) throw new ApiError(409, 'goal_changed', 'That goal just changed. Try again');
  }

  /** Oldest first. The whole list: the app totals it, so a page of it would show a wrong figure. */
  router.get('/api/moves', async (req, res) => {
    res.json({ moves: (await listMine(db, 'moves', req.userId)).map(present) });
  });

  /** Send `toBudgetId` or `toGoalId`, and both accounts or neither. The months are the app's own. */
  router.post('/api/moves', async (req, res) => {
    const body = readBody(req, SHAPE);
    const { userId } = req;
    const amount = totalMinor(body.amount);
    const to = monthNumber(body.toMonth);
    const from = monthNumber(body.fromMonth);
    checkRecent(from, to);
    const toBudgetId = blankToNull(body.toBudgetId);
    const toGoalId = blankToNull(body.toGoalId);
    if ((toBudgetId === null) === (toGoalId === null)) {
      throw invalid('invalid_destination', 'Pick a budget or a goal to move it to');
    }
    const fromAccountId = blankToNull(body.fromAccountId);
    const toAccountId = blankToNull(body.toAccountId);
    // With only one of them, money would appear in or vanish from an account.
    if ((fromAccountId === null) !== (toAccountId === null)
      || (fromAccountId !== null && fromAccountId === toAccountId)) {
      throw invalid('invalid_accounts', 'Pick two different accounts, or neither');
    }

    await requireUser(db, userId);
    const source = await requireBudget(body.fromBudgetId, userId);
    const fromBudgetId = source._id.toString();
    if (toBudgetId !== null) {
      if (toBudgetId === fromBudgetId) throw invalid('invalid_destination', 'Pick a different budget');
      await requireBudget(toBudgetId, userId);
    }
    for (const accountId of [fromAccountId, toAccountId]) {
      if (accountId !== null && !(await exists(db, 'accounts', owned(accountId, userId)))) {
        throw invalid('account_not_found', 'That account no longer exists');
      }
    }
    await checkLimit(db, 'moves', userId, MAX_MOVES, 'too_many_moves', `You can keep up to ${MAX_MOVES} moves`);
    if (amount > (await leftMinor(source, body.fromMonth, userId))) {
      throw new ApiError(409, 'not_enough_left', 'That is more than the budget has left');
    }
    // The goal keeps its own running total, which its payments send back whole, so it is changed here.
    if (toGoalId !== null) await addToGoal(toGoalId, amount, userId);

    const saved = await insert(db, 'moves', {
      userId, fromBudgetId, fromMonth: body.fromMonth, toBudgetId, toGoalId, toMonth: body.toMonth,
      amountMinor: long(amount), fromAccountId, toAccountId, createdAt: new Date(),
    });
    res.status(201).json({ move: present({ ...saved, amountMinor: amount }) });
  });

  /** Undoes a move: the budgets and accounts are worked out from the records, and a goal is taken back down. */
  router.delete('/api/moves/:id', async (req, res) => {
    const removed = await moves.findOneAndDelete(owned(req.params.id, req.userId));
    if (!removed) throw new ApiError(404, 'move_not_found', 'That move no longer exists');
    if (removed.toGoalId) {
      // The goal may be gone, which is fine. Never taken below zero.
      await col(db, 'goals').updateOne(
        { ...owned(removed.toGoalId, req.userId), paidMinor: { $gte: removed.amountMinor } },
        { $inc: { paidMinor: long(-removed.amountMinor) } },
      );
    }
    res.status(204).end();
  });

  return router;
};
