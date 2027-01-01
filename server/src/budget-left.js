const { col } = require('./db');

// The budgets that keep what is not spent from them; the same names as in the app's utils/funds.ts.
const FUND_NAMES = /emergency|personal\s*sav|family/i;

const monthNumber = (month) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;

/**
 * What a budget has left to pay from in `month` ("YYYY-MM"), in minor units: its limit, plus what was
 * moved in, less what was moved out or spent. A fund counts every month since it was made, the others
 * only this one.
 */
async function budgetLeftMinor(db, budget, month, userId) {
  const budgetId = budget._id.toString();
  const [movedIn, movedOut, spent] = await Promise.all([
    col(db, 'moves').find({ userId, toBudgetId: budgetId }).toArray(),
    col(db, 'moves').find({ userId, fromBudgetId: budgetId }).toArray(),
    col(db, 'transactions').find({ userId, budgetId, type: 'expense' }).toArray(),
  ]);

  const fund = FUND_NAMES.test(budget.name);
  const last = monthNumber(month);
  const made = budget.createdAt.getFullYear() * 12 + budget.createdAt.getMonth();
  const first = fund
    ? Math.min(last, made, ...spent.map((t) => monthNumber(t.date)), ...movedOut.map((m) => monthNumber(m.fromMonth)))
    : last;
  const total = (records, monthOf) => records
    .filter((r) => monthNumber(monthOf(r)) >= first && monthNumber(monthOf(r)) <= last)
    .reduce((sum, r) => sum + Number(r.amountMinor), 0);

  return Number(budget.limitMinor) * (last - first + 1)
    + total(movedIn, (m) => m.toMonth)
    - total(movedOut, (m) => m.fromMonth)
    - total(spent, (t) => t.date);
}

module.exports = { budgetLeftMinor };
