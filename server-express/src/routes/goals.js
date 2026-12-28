const express = require('express');
const { ApiError, invalid } = require('../errors');
const { readBody, requiredText, totalMinor, fromMinor, changeAmounts, exceeded, isDay } = require('../validate');
const { col, owned, long, insert, requireUser, listMine, checkLimit, exists } = require('../db');
const { decodeJpeg } = require('../storage');

const MAX_GOALS = 50;
const MAX_NAME = 40;
const SHAPE = { name: 'string', total: 'number', paid: 'number', due: 'string' };

const checkedName = (name) =>
  requiredText(name, MAX_NAME, 'invalid_name', `Enter a goal name of up to ${MAX_NAME} characters`);

/** A real calendar day, or null when none was given. Kept as text, so no time zone can move it. */
function checkedDue(due) {
  if (!due) return null;
  if (!isDay(due)) throw invalid('invalid_due', 'Pick a valid date');
  return due;
}

const notFound = () => new ApiError(404, 'goal_not_found', 'That goal no longer exists');

/** The signed-in user's savings goals. */
module.exports = ({ db, photos }) => {
  const router = express.Router({ caseSensitive: true, strict: true });
  const goals = col(db, 'goals');

  const present = async (goal) => ({
    id: goal._id.toString(),
    name: goal.name,
    total: fromMinor(goal.totalMinor),
    paid: fromMinor(goal.paidMinor),
    due: goal.due ?? null,
    photo: await photos.signedUrl(goal.photo),
    createdAt: goal.createdAt,
  });

  /** The whole list: the app totals it, so a page of it would show a wrong figure. */
  router.get('/api/goals', async (req, res) => {
    const mine = await listMine(db, 'goals', req.userId);
    res.json({ goals: await Promise.all(mine.map(present)) });
  });

  router.post('/api/goals', async (req, res) => {
    const body = readBody(req, SHAPE);
    const name = checkedName(body.name);
    const total = totalMinor(body.total);
    const due = checkedDue(body.due);

    await requireUser(db, req.userId);
    await checkLimit(db, 'goals', req.userId, MAX_GOALS, 'too_many_goals', `You can keep up to ${MAX_GOALS} goals`);
    const saved = await insert(db, 'goals', {
      userId: req.userId, name, totalMinor: long(total), paidMinor: long(0), due, createdAt: new Date(),
    });
    res.status(201).json({ goal: await present({ ...saved, totalMinor: total, paidMinor: 0 }) });
  });

  /** A left out field stays as it was, an empty `due` clears the date, and `paid` is the new running total. */
  router.patch('/api/goals/:id', async (req, res) => {
    const body = readBody(req, SHAPE);
    const { id } = req.params;
    const set = {};
    const update = {};
    if (body.name !== null) set.name = checkedName(body.name);
    if (body.due !== null) {
      const due = checkedDue(body.due);
      if (due === null) update.$unset = { due: 1 };
      else set.due = due;
    }
    const filter = owned(id, req.userId);
    changeAmounts(body.total, body.paid, set, filter, long);
    if (Object.keys(set).length) update.$set = set;
    if (!Object.keys(update).length) throw invalid('nothing_to_change', 'Send a name, total, paid or due to change');

    const updated = await goals.findOneAndUpdate(filter, update, { returnDocument: 'after' });
    if (!updated) {
      // Either there is no such goal, or the amounts would not have agreed.
      throw (await exists(db, 'goals', owned(id, req.userId))) ? exceeded() : notFound();
    }
    res.json({ goal: await present(updated) });
  });

  router.delete('/api/goals/:id', async (req, res) => {
    const removed = await goals.findOneAndDelete(owned(req.params.id, req.userId));
    if (!removed) throw notFound();
    await photos.delete(removed.photo);
    res.status(204).end();
  });

  router.post('/api/goals/:id/photo', async (req, res) => {
    const jpeg = decodeJpeg(readBody(req, { image: 'string' }).image);
    const mine = owned(req.params.id, req.userId);
    // Checked first, so nothing is uploaded for a goal that is not there.
    if (!(await exists(db, 'goals', mine))) throw notFound();

    const stored = await photos.upload(req.userId, 'goal', jpeg);
    let before;
    try {
      // Answers with the document as it was, which holds the picture being replaced.
      before = await goals.findOneAndUpdate(mine, { $set: { photo: stored } });
    } catch (error) {
      await photos.delete(stored);
      throw error;
    }
    if (!before) {
      await photos.delete(stored);
      throw notFound();
    }
    // Only now that the database no longer points at it.
    await photos.delete(before.photo);
    res.json({ goal: await present({ ...before, photo: stored }) });
  });

  router.delete('/api/goals/:id/photo', async (req, res) => {
    const before = await goals.findOneAndUpdate(owned(req.params.id, req.userId), { $unset: { photo: 1 } });
    if (!before) throw notFound();
    await photos.delete(before.photo);
    res.status(204).end();
  });

  return router;
};
