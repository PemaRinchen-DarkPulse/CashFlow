const express = require('express');
const { ApiError, invalid } = require('../errors');
const { readBody, requiredText, toMinor, fromMinor, MAX_AMOUNT } = require('../validate');
const { col, owned, long, insert, requireUser, listMine, checkLimit, removeMine } = require('../db');

const MAX_BUDGETS = 20;
const MAX_NAME = 24;
const SHAPE = { name: 'string', limit: 'number', icon: 'string', color: 'string' };

const checkedName = (name) =>
  requiredText(name, MAX_NAME, 'invalid_name', `Enter a category name of up to ${MAX_NAME} characters`);

/** Above zero, at most two decimals, and within what the app can show. */
function checkedLimit(limit) {
  if (limit === null || !(limit > 0 && limit <= MAX_AMOUNT)) {
    throw invalid('invalid_limit', 'Enter a limit above 0 and up to 999,999,999.99');
  }
  const minor = toMinor(limit);
  if (minor === null) throw invalid('invalid_limit', 'Use at most two decimal places');
  return minor;
}

/** An icon name from the app's icon set, such as "cart" or "arrow-up-circle". */
function checkedIcon(icon) {
  if (icon === null || !/^[a-z0-9-]{1,32}$/.test(icon)) throw invalid('invalid_icon', 'Pick an icon');
  return icon;
}

function checkedColor(color) {
  if (color === null || !/^#[0-9A-Fa-f]{6}$/.test(color)) throw invalid('invalid_color', 'Pick a color');
  return color;
}

const present = (budget) => ({
  id: budget._id.toString(),
  name: budget.name,
  // The flag is no longer offered; budgets saved with it show the trophy instead.
  icon: budget.icon === 'flag' ? 'trophy' : budget.icon,
  color: budget.color,
  limit: fromMinor(budget.limitMinor),
  createdAt: budget.createdAt,
});

const notFound = () => new ApiError(404, 'budget_not_found', 'That budget no longer exists');

/**
 * Monthly spending limits. What was spent is not stored: it comes from the ledger, and a second copy
 * here could only disagree with it.
 */
module.exports = ({ db }) => {
  const router = express.Router({ caseSensitive: true, strict: true });

  /** The whole list, oldest first: a page of it could hide one already over. */
  router.get('/api/budgets', async (req, res) => {
    res.json({ budgets: (await listMine(db, 'budgets', req.userId)).map(present) });
  });

  router.post('/api/budgets', async (req, res) => {
    const body = readBody(req, SHAPE);
    const name = checkedName(body.name);
    const limit = checkedLimit(body.limit);
    const icon = checkedIcon(body.icon);
    const color = checkedColor(body.color);

    await requireUser(db, req.userId);
    await checkLimit(db, 'budgets', req.userId, MAX_BUDGETS, 'too_many_budgets',
      `You can keep up to ${MAX_BUDGETS} budgets`);
    const saved = await insert(db, 'budgets', {
      userId: req.userId, name, icon, color, limitMinor: long(limit), createdAt: new Date(),
    });
    res.status(201).json({ budget: present({ ...saved, limitMinor: limit }) });
  });

  /** A left out field stays as it was. */
  router.patch('/api/budgets/:id', async (req, res) => {
    const body = readBody(req, SHAPE);
    const set = {};
    if (body.name !== null) set.name = checkedName(body.name);
    if (body.limit !== null) set.limitMinor = long(checkedLimit(body.limit));
    if (body.icon !== null) set.icon = checkedIcon(body.icon);
    if (body.color !== null) set.color = checkedColor(body.color);
    if (!Object.keys(set).length) throw invalid('nothing_to_change', 'Send a name, limit, icon or color to change');

    const updated = await col(db, 'budgets').findOneAndUpdate(
      owned(req.params.id, req.userId), { $set: set }, { returnDocument: 'after' },
    );
    if (!updated) throw notFound();
    res.json({ budget: present(updated) });
  });

  router.delete('/api/budgets/:id', async (req, res) => {
    await removeMine(db, 'budgets', req.params.id, req.userId, 'budget_not_found', 'That budget no longer exists');
    res.status(204).end();
  });

  return router;
};
