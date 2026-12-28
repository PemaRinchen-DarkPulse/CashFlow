const express = require('express');
const { invalid } = require('../errors');
const { readBody, requiredText, toMinor, fromMinor, MAX_AMOUNT } = require('../validate');
const { col, long, insert, requireUser, listMine, checkLimit, removeMine } = require('../db');

const MAX_ACCOUNTS = 20;
const MAX_NAME = 40;
const MAX_PURPOSE = 30;

/** Non-negative, at most two decimals, and within what the app can show. Left out counts as 0. */
function balanceMinor(balance) {
  if (balance === null) return 0;
  if (!(balance >= 0 && balance <= MAX_AMOUNT)) {
    throw invalid('invalid_balance', 'Enter a balance between 0 and 999,999,999.99');
  }
  const minor = toMinor(balance);
  if (minor === null) throw invalid('invalid_balance', 'Use at most two decimal places');
  return minor;
}

const present = (account, movedMinor) => ({
  id: account._id.toString(),
  name: account.name,
  purpose: account.purpose,
  balance: fromMinor(account.balanceMinor + movedMinor),
  createdAt: account.createdAt,
});

/**
 * What has gone into (or, below zero, out of) each account, by account id. Worked out from the records
 * on every read rather than stored, so editing or deleting one needs no correction and the balance
 * cannot drift from them.
 */
async function movedMinor(db, userId) {
  const [transactions, debts, moves, transfers] = await Promise.all([
    col(db, 'transactions').find({ userId, counted: true, accountId: { $ne: null } }).toArray(),
    col(db, 'debts').find({ userId, accountMoves: { $ne: null } }).toArray(),
    // Leftover budget money that was also taken to another bank.
    col(db, 'moves').find({ userId, fromAccountId: { $ne: null } }).toArray(),
    col(db, 'transfers').find({ userId }).toArray(),
  ]);

  const moved = new Map();
  const add = (accountId, amount) => moved.set(accountId, (moved.get(accountId) ?? 0) + amount);
  for (const t of transactions) add(t.accountId, t.type === 'income' ? t.amountMinor : -t.amountMinor);
  for (const debt of debts) {
    for (const [accountId, amount] of Object.entries(debt.accountMoves)) add(accountId, amount);
  }
  for (const move of [...moves, ...transfers]) {
    add(move.fromAccountId, -move.amountMinor);
    add(move.toAccountId, move.amountMinor);
  }
  return moved;
}

/** The signed-in user's bank accounts. Every query is scoped to the token's user. */
module.exports = ({ db }) => {
  const router = express.Router({ caseSensitive: true, strict: true });

  /** Oldest first, so a new account lands at the bottom. */
  router.get('/api/accounts', async (req, res) => {
    const [accounts, moved] = await Promise.all([listMine(db, 'accounts', req.userId), movedMinor(db, req.userId)]);
    res.json({ accounts: accounts.map((a) => present(a, moved.get(a._id.toString()) ?? 0)) });
  });

  router.post('/api/accounts', async (req, res) => {
    const body = readBody(req, { name: 'string', purpose: 'string', balance: 'number' });
    const name = requiredText(body.name, MAX_NAME, 'invalid_name',
      `Enter an account name of up to ${MAX_NAME} characters`);
    const purpose = requiredText(body.purpose, MAX_PURPOSE, 'invalid_purpose',
      `Say what this account is for, in up to ${MAX_PURPOSE} characters`);
    const opening = balanceMinor(body.balance);

    await requireUser(db, req.userId);
    await checkLimit(db, 'accounts', req.userId, MAX_ACCOUNTS, 'too_many_accounts',
      `You can keep up to ${MAX_ACCOUNTS} accounts`);
    const saved = await insert(db, 'accounts', {
      userId: req.userId, name, purpose, balanceMinor: long(opening), createdAt: new Date(),
    });
    res.status(201).json({ account: present({ ...saved, balanceMinor: opening }, 0) });
  });

  router.delete('/api/accounts/:id', async (req, res) => {
    await removeMine(db, 'accounts', req.params.id, req.userId, 'account_not_found', 'That account no longer exists');
    res.status(204).end();
  });

  return router;
};
