import { SHORT_MONTHS } from '@/utils/date';
import { Move, movedIn, movedOut } from '@/utils/moves';

/** The names that make a budget a fund, which keeps what is not spent from it each month. */
// Not just /personal/: "Personal spending" is an ordinary budget.
export const FUND_NAMES = { emergency: /emergency/i, personal: /personal\s*sav/i, family: /family/i };

export const isFundName = (name: string) => Object.values(FUND_NAMES).some((match) => match.test(name));

export const round2 = (amount: number) => Math.round(amount * 100) / 100;

export type FundBudget = { id: string; limit: number; createdAt: string };

/** The part of a saved transaction these figures need. */
export type Spending = { type: 'income' | 'expense'; amount: number; date: string; budgetId?: string | null };

/** `has` is the limit plus what was moved in; `out` is what was moved away. */
type Month = { label: string; has: number; in: number; out: number; spent: number; net: number; current: boolean };

const monthKey = (year: number, month: number) => `${year}-${String(month + 1).padStart(2, '0')}`;

/**
 * One row per month, newest first, from the month the budget was made (or its earliest expense, if
 * that is older) up to this one. A month's spent is the expenses filed under this budget that are dated
 * in it; the monthly limit is set aside every month, along with any leftover moved in from other budgets.
 */
export function monthsOf(budget: FundBudget, spending: Spending[], moves: Move[], now: Date): Month[] {
  const spentIn = new Map<string, number>();
  for (const t of spending) {
    if (t.type !== 'expense' || t.budgetId !== budget.id) continue;
    const key = t.date.slice(0, 7);
    spentIn.set(key, round2((spentIn.get(key) ?? 0) + t.amount));
  }

  const made = new Date(budget.createdAt);
  let first = made.getFullYear() * 12 + made.getMonth();
  const movedFrom = moves.filter((m) => m.fromBudgetId === budget.id).map((m) => m.fromMonth);
  for (const key of [...spentIn.keys(), ...movedFrom]) {
    first = Math.min(first, Number(key.slice(0, 4)) * 12 + Number(key.slice(5)) - 1);
  }
  const last = now.getFullYear() * 12 + now.getMonth();

  const rows: Month[] = [];
  for (let m = last; m >= Math.min(first, last); m--) {
    const year = Math.floor(m / 12);
    const month = m % 12;
    const spent = spentIn.get(monthKey(year, month)) ?? 0;
    const received = movedIn(moves, budget.id, monthKey(year, month));
    const out = movedOut(moves, budget.id, monthKey(year, month));
    const has = round2(budget.limit + received);
    rows.push({
      label: `${SHORT_MONTHS[month]} ${year}`,
      has,
      in: received,
      out,
      spent,
      net: round2(has - spent - out),
      current: m === last,
    });
  }
  return rows;
}
