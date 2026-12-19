/** Leftover budget money set aside for another budget or a goal. Months are "YYYY-MM". */
export type Move = {
  id: string;
  fromBudgetId: string;
  /** The month whose leftover it was. */
  fromMonth: string;
  toBudgetId?: string | null;
  toGoalId?: string | null;
  /** The month it was moved in, which is when another budget gets it. */
  toMonth: string;
  amount: number;
  fromAccountId?: string | null;
  toAccountId?: string | null;
};

const total = (moves: Move[]) => Math.round(moves.reduce((sum, m) => sum + m.amount, 0) * 100) / 100;

export const movedIn = (moves: Move[], budgetId: string, month: string) =>
  total(moves.filter((m) => m.toBudgetId === budgetId && m.toMonth === month));

export const movedOut = (moves: Move[], budgetId: string, month: string) =>
  total(moves.filter((m) => m.fromBudgetId === budgetId && m.fromMonth === month));
