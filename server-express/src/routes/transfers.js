const express = require('express');
const { invalid } = require('../errors');
const { readBody, totalMinor, fromMinor, blankToNull } = require('../validate');
const { owned, long, insert, requireUser, listMine, checkLimit, removeMine, exists } = require('../db');

const MAX_TRANSFERS = 5000;

const present = (t) => ({
  id: t._id.toString(),
  fromAccountId: t.fromAccountId,
  toAccountId: t.toAccountId,
  amount: fromMinor(t.amountMinor),
  budgetId: t.budgetId ?? null,
  createdAt: t.createdAt,
});

/** Money taken from one of the user's bank accounts to another. It is neither income nor spending. */
module.exports = ({ db }) => {
  const router = express.Router({ caseSensitive: true, strict: true });

  /** Oldest first. */
  router.get('/api/transfers', async (req, res) => {
    res.json({ transfers: (await listMine(db, 'transfers', req.userId)).map(present) });
  });

  router.post('/api/transfers', async (req, res) => {
    const body = readBody(req, { fromAccountId: 'string', toAccountId: 'string', amount: 'number', budgetId: 'string' });
    const { userId } = req;
    const amount = totalMinor(body.amount);
    const from = blankToNull(body.fromAccountId);
    const to = blankToNull(body.toAccountId);
    if (from === null || to === null || from === to) throw invalid('invalid_accounts', 'Pick two different accounts');
    const budgetId = blankToNull(body.budgetId);

    await requireUser(db, userId);
    for (const accountId of [from, to]) {
      if (!(await exists(db, 'accounts', owned(accountId, userId)))) {
        throw invalid('account_not_found', 'That account no longer exists');
      }
    }
    if (budgetId !== null && !(await exists(db, 'budgets', owned(budgetId, userId)))) {
      throw invalid('budget_not_found', 'That budget no longer exists');
    }
    await checkLimit(db, 'transfers', userId, MAX_TRANSFERS, 'too_many_transfers',
      `You can keep up to ${MAX_TRANSFERS} transfers`);

    const saved = await insert(db, 'transfers', {
      userId, fromAccountId: from, toAccountId: to, amountMinor: long(amount), budgetId, createdAt: new Date(),
    });
    res.status(201).json({ transfer: present({ ...saved, amountMinor: amount }) });
  });

  /** Undoes a transfer: balances are worked out from the records, so removing it is enough. */
  router.delete('/api/transfers/:id', async (req, res) => {
    await removeMine(db, 'transfers', req.params.id, req.userId, 'transfer_not_found',
      'That transfer no longer exists');
    res.status(204).end();
  });

  return router;
};
