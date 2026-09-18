import { request, type ApiResult } from '@/src/api/client';
import type { Account, Budget, Debt, Goal } from '@/src/types';
import type { ApiUser } from '@/src/api/authApi';
import type { ServerExpense } from '@/src/api/expensesApi';
import type { ServerIncome } from '@/src/api/incomesApi';
import type { ServerPreferences } from '@/src/api/preferencesApi';

export type BootstrapPayload = {
  user: ApiUser;
  preferences: ServerPreferences;
  accounts: Account[];
  goals: Goal[];
  debts: Debt[];
  budgets: Budget[];
  expenses: ServerExpense[];
  incomes: ServerIncome[];
  monthlyIncome: number;
};

/**
 * One round trip for launch. The separate list endpoints still exist for
 * retries after a write; this is only the first paint.
 */
export function fetchBootstrap(
  token: string,
  range: { from: string; to: string }
): Promise<ApiResult<BootstrapPayload>> {
  const query = new URLSearchParams();
  query.set('from', range.from);
  query.set('to', range.to);
  return request(`/api/bootstrap?${query.toString()}`, { token });
}
