const express = require('express');
const { ApiError, invalid } = require('../errors');
const { readBody, requiredText, totalMinor, fromMinor, blankToNull, isDay } = require('../validate');
const { col, owned, long, insert, requireUser, listMine, checkLimit, exists } = require('../db');

/** Far above what a person logs in years, and low enough that the whole list still fits one answer. */
const MAX_TRANSACTIONS = 20_000;
const MAX_TITLE = 40;
const MAX_CATEGORY = 40;
const SHAPE = {
  type: 'string', title: 'string', amount: 'number', category: 'string', date: 'string', budgetId: 'string',
  accountId: 'string',
};

function checkedType(type) {
  if (type !== 'income' && type !== 'expense') throw invalid('invalid_type', 'Say whether it is income or an expense');
  return type;
}

const checkedTitle = (title) =>
  requiredText(title, MAX_TITLE, 'invalid_title', `Enter a title of up to ${MAX_TITLE} characters`);

/** Null when there is none. */
function checkedCategory(category) {
  const text = (category ?? '').trim();
  if (text.length > MAX_CATEGORY) {
    throw invalid('invalid_category', `Keep the category to ${MAX_CATEGORY} characters`);
  }
  return text || null;
}

function checkedDate(date) {
  if (date === null || !isDay(date)) throw invalid('invalid_date', 'Pick a valid date');
  return date;
}

const present = (t) => ({
  id: t._id.toString(),
  type: t.type,
  title: t.title,
  amount: fromMinor(t.amountMinor),
  category: t.category ?? '',
  date: t.date,
  budgetId: t.budgetId ?? null,
  accountId: t.accountId ?? null,
  createdAt: t.createdAt,
});

const noIncomeCategory = () => invalid('invalid_category', 'Pick a category for the income');
const notFound = () => new ApiError(404, 'transaction_not_found', 'That transaction no longer exists');

/** The signed-in user's income and expenses. */
module.exports = ({ db }) => {
  const router = express.Router({ caseSensitive: true, strict: true });

  /** Someone else's budget or account is refused as if it did not exist. */
  async function checkOwns(name, id, userId, code, message) {
    if (id !== null && !(await exists(db, name, owned(id, userId)))) throw invalid(code, message);
  }
  const checkOwnsBudget = (id, userId) =>
    checkOwns('budgets', id, userId, 'budget_not_found', 'That budget no longer exists');
  const checkOwnsAccount = (id, userId) =>
    checkOwns('accounts', id, userId, 'account_not_found', 'That account no longer exists');

  /** The whole list, newest day first: the app totals and filters it, so a page of it would show wrong figures. */
  router.get('/api/transactions', async (req, res) => {
    const mine = await listMine(db, 'transactions', req.userId, { date: -1, createdAt: -1, _id: -1 });
    res.json({ transactions: mine.map(present) });
  });

  router.post('/api/transactions', async (req, res) => {
    const body = readBody(req, SHAPE);
    const { userId } = req;
    const type = checkedType(body.type);
    const title = checkedTitle(body.title);
    const amount = totalMinor(body.amount);
    const category = checkedCategory(body.category);
    if (type === 'income' && category === null) throw noIncomeCategory();
    const date = checkedDate(body.date);
    const budgetId = blankToNull(body.budgetId);
    const accountId = blankToNull(body.accountId);

    await requireUser(db, userId);
    await checkOwnsBudget(budgetId, userId);
    await checkOwnsAccount(accountId, userId);
    await checkLimit(db, 'transactions', userId, MAX_TRANSACTIONS, 'too_many_transactions',
      `You can keep up to ${MAX_TRANSACTIONS} transactions`);
    const saved = await insert(db, 'transactions', {
      userId, type, title, amountMinor: long(amount), category, date, budgetId, accountId,
      createdAt: new Date(), counted: true,
    });
    res.status(201).json({ transaction: present({ ...saved, amountMinor: amount }) });
  });

  /** A left out field stays as it was, and an empty budgetId, accountId or (on an expense) category clears it. */
  router.patch('/api/transactions/:id', async (req, res) => {
    const body = readBody(req, SHAPE);
    const { userId } = req;
    const filter = owned(req.params.id, userId);
    const set = {};
    const unset = {};

    const type = body.type === null ? null : checkedType(body.type);
    if (type !== null) set.type = type;
    if (body.title !== null) set.title = checkedTitle(body.title);
    if (body.amount !== null) set.amountMinor = long(totalMinor(body.amount));
    if (body.date !== null) set.date = checkedDate(body.date);
    if (body.category !== null) {
      const category = checkedCategory(body.category);
      if (category === null) {
        // Only an expense may go without one. An income that is not changing type must keep its own.
        if (type === 'income') throw noIncomeCategory();
        if (type === null) filter.type = 'expense';
        unset.category = 1;
      } else {
        set.category = category;
      }
    } else if (type === 'income') {
      // Becoming an income needs a category: one sent now, or one already stored.
      filter.category = { $exists: true, $ne: null };
    }
    for (const [field, check] of [['budgetId', checkOwnsBudget], ['accountId', checkOwnsAccount]]) {
      if (body[field] === null) continue;
      const id = blankToNull(body[field]);
      await check(id, userId);
      if (id === null) unset[field] = 1;
      else set[field] = id;
    }

    // A debt's repayment keeps the amount the debt counted. It can be deleted and recorded again.
    if (body.amount !== null || type === 'income') {
      const current = await col(db, 'transactions').findOne(filter);
      const changes = current?.debtId
        && (type === 'income' || set.amountMinor.toString() !== current.amountMinor.toString());
      if (changes && (await exists(db, 'debts', owned(current.debtId, userId)))) {
        throw invalid('debt_payment', 'This is a debt payment. Delete it and record the payment again');
      }
    }

    const update = {};
    if (Object.keys(set).length) update.$set = set;
    if (Object.keys(unset).length) update.$unset = unset;
    if (!Object.keys(update).length) {
      throw invalid('nothing_to_change', 'Send a type, title, amount, category, date, budgetId or accountId to change');
    }

    const updated = await col(db, 'transactions').findOneAndUpdate(filter, update, { returnDocument: 'after' });
    if (!updated) {
      // Either there is no such record, or an income would have been left without a category.
      throw (await exists(db, 'transactions', owned(req.params.id, userId))) ? noIncomeCategory() : notFound();
    }
    // A shopping item paid with this shows the same amount.
    if (body.amount !== null) {
      await col(db, 'shopping').updateMany(
        { userId, transactionId: req.params.id }, { $set: { priceMinor: updated.amountMinor } },
      );
    }
    res.json({ transaction: present(updated) });
  });

  router.delete('/api/transactions/:id', async (req, res) => {
    const removed = await col(db, 'transactions').findOneAndDelete(owned(req.params.id, req.userId));
    if (!removed) throw notFound();
    // A debt repayment that is deleted is owed again. The debt may be gone, which is fine.
    if (removed.debtId) {
      await col(db, 'debts').updateOne(
        { ...owned(removed.debtId, req.userId), paidMinor: { $gte: removed.amountMinor } },
        { $inc: { paidMinor: long(-removed.amountMinor) } },
      );
    }
    // A shopping item paid with this is to be bought again.
    await col(db, 'shopping').updateMany(
      { userId: req.userId, transactionId: req.params.id },
      { $set: { done: false, cleared: false }, $unset: { boughtAt: 1, priceMinor: 1, transactionId: 1 } },
    );
    res.status(204).end();
  });

  return router;
};

Object.assign(module.exports, { MAX_TRANSACTIONS, MAX_TITLE });
