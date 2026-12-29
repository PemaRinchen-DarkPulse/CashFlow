const express = require('express');
const { ApiError, invalid } = require('../errors');
const { readBody, requiredText, blankToNull, totalMinor, fromMinor, isDay } = require('../validate');
const { col, owned, long, insert, requireUser, listMine, removeMine, exists } = require('../db');

const MAX_ITEMS = 200;
const MAX_NAME = 60;
const MAX_QUANTITY = 20;
const PAYMENT = { price: 'number', accountId: 'string', budgetId: 'string', date: 'string' };
/** A transaction's title is shorter than an item's name. */
const MAX_TITLE = 40;

const checkedName = (name) =>
  requiredText(name, MAX_NAME, 'invalid_name', `Enter an item of up to ${MAX_NAME} characters`);

const present = (item) => ({
  id: item._id.toString(),
  name: item.name,
  quantity: item.quantity ?? null,
  done: item.done,
  price: item.priceMinor == null ? null : fromMinor(item.priceMinor),
  boughtAt: item.boughtAt ?? null,
  // Taken off the list, and kept only so what was spent still adds up.
  cleared: item.cleared === true,
  createdAt: item.createdAt,
});

const notFound = () => new ApiError(404, 'item_not_found', 'That item is no longer on the list');

/** The signed-in user's shopping list: things to remember to buy. No money is involved. */
module.exports = ({ db }) => {
  const router = express.Router({ caseSensitive: true, strict: true });

  /** Oldest first, so a new item lands at the bottom. */
  router.get('/api/shopping', async (req, res) => {
    res.json({ items: (await listMine(db, 'shopping', req.userId)).map(present) });
  });

  router.post('/api/shopping', async (req, res) => {
    // How much to buy is free text, such as "2" or "1 kg", and may be left out.
    const body = readBody(req, { name: 'string', quantity: 'string' });
    const name = checkedName(body.name);
    const quantity = blankToNull(body.quantity);
    if (quantity !== null && quantity.length > MAX_QUANTITY) {
      throw invalid('invalid_quantity', `Keep the quantity to ${MAX_QUANTITY} characters`);
    }

    await requireUser(db, req.userId);
    // Cleared items are history, so they do not count against the list.
    if ((await col(db, 'shopping').countDocuments({ userId: req.userId, cleared: { $ne: true } })) >= MAX_ITEMS) {
      throw new ApiError(409, 'too_many_items', `You can keep up to ${MAX_ITEMS} items`);
    }
    const saved = await insert(db, 'shopping', { userId: req.userId, name, quantity, done: false, createdAt: new Date() });
    res.status(201).json({ item: present(saved) });
  });

  /**
   * The only way an item becomes bought: it needs what was paid, the bank it came from and the budget,
   * and it is recorded as an expense, so the balance and the budget move with it.
   */
  router.post('/api/shopping/:id/payment', async (req, res) => {
    const body = readBody(req, PAYMENT);
    const { userId } = req;
    const price = totalMinor(body.price);
    const accountId = blankToNull(body.accountId);
    const budgetId = blankToNull(body.budgetId);
    if (accountId === null) throw invalid('account_required', 'Pick the bank you paid from');
    if (budgetId === null) throw invalid('budget_required', 'Pick the budget you paid from');
    if (body.date === null || !isDay(body.date)) throw invalid('invalid_date', 'Pick a valid date');
    if (!(await exists(db, 'accounts', owned(accountId, userId)))) {
      throw invalid('account_not_found', 'That account no longer exists');
    }
    if (!(await exists(db, 'budgets', owned(budgetId, userId)))) {
      throw invalid('budget_not_found', 'That budget no longer exists');
    }

    // Marked first, and only if not bought yet, so two taps cannot record the payment twice.
    const item = await col(db, 'shopping').findOneAndUpdate(
      { ...owned(req.params.id, userId), done: false },
      { $set: { done: true, boughtAt: new Date(), priceMinor: long(price) } },
      { returnDocument: 'after' },
    );
    if (!item) throw notFound();
    let expense;
    try {
      expense = await insert(db, 'transactions', {
        userId, type: 'expense', title: item.name.slice(0, MAX_TITLE).trim(), amountMinor: long(price),
        category: null, date: body.date, budgetId, accountId, createdAt: new Date(), counted: true,
      });
    } catch (error) {
      await col(db, 'shopping').updateOne(
        { _id: item._id }, { $set: { done: false }, $unset: { boughtAt: 1, priceMinor: 1 } },
      );
      throw error;
    }
    const transactionId = expense._id.toString();
    await col(db, 'shopping').updateOne({ _id: item._id }, { $set: { transactionId } });
    res.status(201).json({ item: present(item) });
  });

  /** Undoes a payment: the expense goes, and the item is to be bought again. */
  router.delete('/api/shopping/:id/payment', async (req, res) => {
    const before = await col(db, 'shopping').findOneAndUpdate(
      { ...owned(req.params.id, req.userId), done: true },
      { $set: { done: false }, $unset: { boughtAt: 1, priceMinor: 1, transactionId: 1 } },
    );
    if (!before) throw notFound();
    if (before.transactionId) {
      await col(db, 'transactions').deleteOne(owned(before.transactionId, req.userId));
    }
    res.status(204).end();
  });

  /** Takes everything already bought off the list, keeping it for the spending totals. Listed before the next route, so "done" is not read as an id. */
  router.delete('/api/shopping/done', async (req, res) => {
    await col(db, 'shopping').updateMany({ userId: req.userId, done: true }, { $set: { cleared: true } });
    res.status(204).end();
  });

  router.delete('/api/shopping/:id', async (req, res) => {
    await removeMine(db, 'shopping', req.params.id, req.userId, 'item_not_found', 'That item is no longer on the list');
    res.status(204).end();
  });

  return router;
};
