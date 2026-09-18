import { ALL_CATEGORIES } from '@/src/data/categories';
import type { FinanceState } from '@/src/types';

/**
 * Empty starting state. Nothing here is a sample ledger — accounts, money,
 * goals, debts and budgets come from the server after sign-in.
 */
export function createSeedState(): FinanceState {
  return {
    profile: {
      name: '',
      email: '',
      memberSince: new Date().toISOString(),
      currency: 'Nu.',
    },
    accounts: [],
    categories: ALL_CATEGORIES,
    transactions: [],
    budgets: [],
    goals: [],
    debts: [],
    notifications: [],
    settings: {
      hideBalance: true,
      budgetAlerts: true,
      goalReminders: true,
      weeklyDigest: true,
      analyticsOptIn: false,
    },
  };
}
