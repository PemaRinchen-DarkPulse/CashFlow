import type { Account, Budget, Debt, FinanceState, Goal, Transaction } from '@/src/types';

export type ExportFormat = 'json' | 'csv';

export type ExportRange = {
  from: Date | null;
  to: Date | null;
};

export type CashFlowExport = {
  exportedAt: string;
  appVersion: string;
  warning: string;
  dateRange: { from: string | null; to: string | null };
  accounts: Account[];
  transactions: Transaction[];
  budgets: Budget[];
  goals: Omit<Goal, 'image'>[];
  debts: Debt[];
};

const WARNING =
  'This file is not encrypted. Treat it like a bank statement and store it somewhere only you can read.';

function inRange(iso: string, range: ExportRange): boolean {
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return false;
  if (range.from && time < range.from.getTime()) return false;
  if (range.to && time > range.to.getTime()) return false;
  return true;
}

function stripGoal(goal: Goal): Omit<Goal, 'image'> {
  const { image: _image, ...rest } = goal;
  return rest;
}

export function buildExport(
  state: FinanceState,
  range: ExportRange,
  appVersion: string
): CashFlowExport {
  const from = range.from ? new Date(range.from) : null;
  if (from) from.setHours(0, 0, 0, 0);
  const to = range.to ? new Date(range.to) : null;
  if (to) to.setHours(23, 59, 59, 999);

  const bounded: ExportRange = { from, to };
  const transactions = state.transactions.filter((item) => inRange(item.date, bounded));

  return {
    exportedAt: new Date().toISOString(),
    appVersion,
    warning: WARNING,
    dateRange: {
      from: from ? from.toISOString() : null,
      to: to ? to.toISOString() : null,
    },
    accounts: state.accounts,
    transactions,
    budgets: state.budgets,
    goals: state.goals.map(stripGoal),
    debts: state.debts,
  };
}

function csvCell(value: unknown): string {
  const raw = value == null ? '' : String(value);
  if (/[",\n\r]/.test(raw)) return `"${raw.replace(/"/g, '""')}"`;
  return raw;
}

function csvTable(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) lines.push(row.map(csvCell).join(','));
  return lines.join('\n');
}

export function exportToJson(payload: CashFlowExport): string {
  return JSON.stringify(payload, null, 2);
}

export function exportCsvFiles(payload: CashFlowExport): Record<string, string> {
  return {
    'accounts.csv': csvTable(
      ['id', 'name', 'balance', 'color', 'icon'],
      payload.accounts.map((item) => [item.id, item.name, item.balance, item.color, item.icon])
    ),
    'transactions.csv': csvTable(
      ['id', 'date', 'kind', 'title', 'amount', 'categoryId', 'accountId', 'note'],
      payload.transactions.map((item) => [
        item.id,
        item.date,
        item.kind,
        item.title,
        item.amount,
        item.categoryId,
        item.accountId,
        item.note ?? '',
      ])
    ),
    'budgets.csv': csvTable(
      ['id', 'categoryId', 'limit'],
      payload.budgets.map((item) => [item.id, item.categoryId, item.limit])
    ),
    'goals.csv': csvTable(
      ['id', 'name', 'target', 'saved', 'deadline', 'icon', 'color'],
      payload.goals.map((item) => [
        item.id,
        item.name,
        item.target,
        item.saved,
        item.deadline,
        item.icon,
        item.color,
      ])
    ),
    'debts.csv': csvTable(
      ['id', 'person', 'direction', 'principal', 'repaid', 'date', 'accountId', 'note'],
      payload.debts.map((item) => [
        item.id,
        item.person,
        item.direction,
        item.principal,
        item.repaid,
        item.date,
        item.accountId,
        item.note ?? '',
      ])
    ),
    'README.txt':
      `${WARNING}\n\nExported ${payload.exportedAt} from CashFlow ${payload.appVersion}.\n` +
      'transactions.csv is filtered to the date range you picked. Other files are the full lists.\n',
  };
}
