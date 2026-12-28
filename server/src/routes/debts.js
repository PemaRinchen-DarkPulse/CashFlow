const express = require('express');
const { ApiError, invalid } = require('../errors');
const { readBody, requiredText, totalMinor, fromMinor, toMinor, changeAmounts, exceeded } = require('../validate');
const { col, owned, long, insert, requireUser, listMine, checkLimit, exists } = require('../db');

const MAX_DEBTS = 200;
const MAX_NAME = 40;
const MAX_NOTE = 120;
const SHAPE = {
  direction: 'string', name: 'string', total: 'number', paid: 'number', note: 'string', accountId: 'string',
};

/** "owe" when the user has to pay it back, "owed" when it is owed to them. */
function checkedDirection(direction) {
  if (direction !== 'owe' && direction !== 'owed') throw invalid('invalid_direction', 'Say who owes whom');
  return direction;
}

const checkedName = (name) =>
  requiredText(name, MAX_NAME, 'invalid_name', `Enter a name of up to ${MAX_NAME} characters`);

/** Null when there is no message. */
function checkedNote(note) {
  const text = (note ?? '').trim();
  if (text.length > MAX_NOTE) throw invalid('invalid_note', `Keep the message to ${MAX_NOTE} characters`);
  return text || null;
}

const present = (debt) => ({
  id: debt._id.toString(),
  direction: debt.direction,
  name: debt.name,
  total: fromMinor(debt.totalMinor),
  paid: fromMinor(debt.paidMinor),
  note: debt.note ?? null,
  createdAt: debt.createdAt,
});

const notFound = () => new ApiError(404, 'debt_not_found', 'That record no longer exists');

/** The signed-in user's debts, both ways. */
module.exports = ({ db }) => {
  const router = express.Router({ caseSensitive: true, strict: true });
  const debts = col(db, 'debts');

  /** The whole list: the app totals it, so a page of it would show a wrong figure. */
  router.get('/api/debts', async (req, res) => {
    res.json({ debts: (await listMine(db, 'debts', req.userId)).map(present) });
  });

  router.post('/api/debts', async (req, res) => {
    const body = readBody(req, SHAPE);
    const direction = checkedDirection(body.direction);
    const name = checkedName(body.name);
    const total = totalMinor(body.total);
    const note = checkedNote(body.note);

    await requireUser(db, req.userId);
    await checkLimit(db, 'debts', req.userId, MAX_DEBTS, 'too_many_debts', `You can keep up to ${MAX_DEBTS} debts`);
    const saved = await insert(db, 'debts', {
      userId: req.userId, direction, name, totalMinor: long(total), paidMinor: long(0), note, createdAt: new Date(),
    });
    res.status(201).json({ debt: present({ ...saved, totalMinor: total, paidMinor: 0 }) });
  });

  /**
   * A left out field stays as it was, and an empty `note` clears it. `paid` is the new running total
   * rather than an amount to add, so a request that arrives twice counts once. `accountId` names the
   * bank account a repayment came out of or went into.
   */
  router.patch('/api/debts/:id', async (req, res) => {
    const body = readBody(req, SHAPE);
    const { id } = req.params;
    const set = {};
    const update = {};
    if (body.direction !== null) set.direction = checkedDirection(body.direction);
    if (body.name !== null) set.name = checkedName(body.name);
    if (body.note !== null) {
      const note = checkedNote(body.note);
      if (note === null) update.$unset = { note: 1 };
      else set.note = note;
    }
    const filter = owned(id, req.userId);
    changeAmounts(body.total, body.paid, set, filter, long);
    if (Object.keys(set).length) update.$set = set;
    if (!Object.keys(update).length) {
      throw invalid('nothing_to_change', 'Send a direction, name, total, paid or note to change');
    }

    const accountId = (body.accountId ?? '').trim();
    let before = null;
    let paid = 0;
    if (body.paid !== null && accountId) {
      if (!(await exists(db, 'accounts', owned(accountId, req.userId)))) {
        throw invalid('account_not_found', 'That account no longer exists');
      }
      before = await debts.findOne(owned(id, req.userId));
      if (!before) throw notFound();
      // changeAmounts has already refused anything that is not a whole number of minor units.
      paid = toMinor(body.paid);
      const repaid = paid - before.paidMinor;
      const direction = body.direction ?? before.direction;
      update.$inc = { [`accountMoves.${accountId}`]: long(direction === 'owe' ? -repaid : repaid) };
      // Only if nobody else has recorded a payment since it was read, so none is counted twice.
      filter.paidMinor = before.paidMinor;
    }

    const updated = await debts.findOneAndUpdate(filter, update, { returnDocument: 'after' });
    if (!updated) {
      const there = await exists(db, 'debts', owned(id, req.userId));
      if (before && paid <= before.totalMinor && there) {
        throw new ApiError(409, 'debt_changed', 'That record just changed. Try again');
      }
      // Either there is no such record, or the amounts would not have agreed.
      throw there ? exceeded() : notFound();
    }
    res.json({ debt: present(updated) });
  });

  router.delete('/api/debts/:id', async (req, res) => {
    const removed = await debts.findOneAndDelete(owned(req.params.id, req.userId));
    if (!removed) throw notFound();
    // The money still moved, so it goes into each account's own balance before it is forgotten.
    for (const [accountId, moved] of Object.entries(removed.accountMoves ?? {})) {
      await col(db, 'accounts').updateOne(owned(accountId, req.userId), { $inc: { balanceMinor: long(moved) } });
    }
    res.status(204).end();
  });

  return router;
};
