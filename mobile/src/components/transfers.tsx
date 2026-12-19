import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AuthButton, AuthField, InputRef } from '@/components/auth-form';
import { FormSheet, formStyles } from '@/components/form-sheet';
import { BANK_COLOR, PickRow } from '@/components/pick-row';
import { IconName } from '@/constants/categories';
import { Colors } from '@/constants/theme';
import { call, isSessionError } from '@/utils/authed-api';
import { confirm, notify } from '@/utils/confirm';
import { formatDate, toIsoDay } from '@/utils/date';
import { formatNu } from '@/utils/format';
import { isFundName, monthsOf, round2, Spending } from '@/utils/funds';
import { Move, movedIn, movedOut } from '@/utils/moves';
import { useRequest } from '@/utils/use-request';

type Transfer = {
  id: string;
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  budgetId?: string | null;
  createdAt: string;
};

type AccountChoice = { id: string; name: string };
type BudgetChoice = { id: string; name: string; icon: string; color: string; limit: number; createdAt: string };

/** What budgets still hold is worked out from these. */
type Records = { budgets: BudgetChoice[]; spending: Spending[]; moves: Move[] };

const thisMonth = () => toIsoDay(Date.now()).slice(0, 7);

/** A fund holds what was left over from every month; any other budget only this month's. */
function unspentOf(budget: BudgetChoice, { spending, moves }: Records) {
  if (isFundName(budget.name)) {
    return round2(monthsOf(budget, spending, moves, new Date()).reduce((sum, m) => sum + m.net, 0));
  }
  const month = thisMonth();
  const spent = spending
    .filter((t) => t.type === 'expense' && t.budgetId === budget.id && t.date.startsWith(month))
    .reduce((sum, t) => sum + t.amount, 0);
  return round2(budget.limit + movedIn(moves, budget.id, month) - movedOut(moves, budget.id, month) - spent);
}

/**
 * The most that can be sent from `from`: what of the budget's money earlier transfers put there, plus
 * whatever has not been transferred anywhere yet. So the same money cannot be sent out twice, though
 * it can be moved on from the account it went to.
 */
function availableFor(budget: BudgetChoice, from: string | undefined, records: Records, transfers: Transfer[]) {
  const month = thisMonth();
  const net = new Map<string, number>();
  for (const t of transfers) {
    if (t.budgetId !== budget.id) continue;
    if (!isFundName(budget.name) && !toIsoDay(Date.parse(t.createdAt)).startsWith(month)) continue;
    net.set(t.toAccountId, round2((net.get(t.toAccountId) ?? 0) + t.amount));
    net.set(t.fromAccountId, round2((net.get(t.fromAccountId) ?? 0) - t.amount));
  }
  const unspent = unspentOf(budget, records);
  const placed = [...net.values()].reduce((sum, n) => sum + Math.max(n, 0), 0);
  const there = Math.max((from && net.get(from)) || 0, 0);
  return Math.max(round2(Math.min(unspent, there + Math.max(unspent - placed, 0))), 0);
}

const SHOWN = 5;
const money = (amount: number) => formatNu(amount, Number.isInteger(amount) ? 0 : 2);

/**
 * The button that records money taken from one bank account to another, and the latest such
 * transfers, each with an Undo.
 */
export function Transfers({
  accounts,
  onChanged,
}: {
  accounts: AccountChoice[];
  /** Called when balances have changed. */
  onChanged?: () => void;
}) {
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  // What a transfer can be for. null until loaded, or if they could not be.
  const [records, setRecords] = useState<Records | null>(null);
  const budgets = records?.budgets ?? null;
  const [loadError, setLoadError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [open, setOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        const [result, budgetList, ledger, moved] = await Promise.all([
          call<{ transfers: Transfer[] }>('/api/transfers'),
          call<{ budgets: BudgetChoice[] }>('/api/budgets'),
          call<{ transactions: Spending[] }>('/api/transactions'),
          call<{ moves: Move[] }>('/api/moves'),
        ]);
        if (cancelled) return;
        setRecords(
          budgetList.ok && ledger.ok && moved.ok
            ? { budgets: budgetList.data.budgets, spending: ledger.data.transactions, moves: moved.data.moves }
            : null,
        );
        if (result.ok) {
          setTransfers(result.data.transfers);
          setLoadError(null);
        } else if (!isSessionError(result.code)) setLoadError(result.message);
      })();
      return () => {
        cancelled = true;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- version re-runs this after a change
    }, [version]),
  );

  const changed = () => {
    setVersion((n) => n + 1);
    onChanged?.();
  };

  // Newest first.
  const newestFirst = transfers.slice().reverse();
  const budgetName = (id?: string | null) => budgets?.find((b) => b.id === id)?.name;
  const nameOf = (id: string) => accounts.find((a) => a.id === id)?.name ?? 'a deleted account';
  const enough = accounts.length >= 2;

  const undo = (t: Transfer) =>
    confirm(
      'Undo transfer',
      `Put ${money(t.amount)} back in ${nameOf(t.fromAccountId)}?`,
      'Undo',
      async () => {
        const result = await call<null>(`/api/transfers/${t.id}`, { method: 'DELETE' });
        if (!result.ok && result.code !== 'transfer_not_found') return notify('Could not undo', result.message);
        changed();
      },
    );

  return (
    <View style={styles.wrap}>
      {enough ? (
        <Pressable
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
          onPress={() => {
            setFormKey((k) => k + 1);
            setOpen(true);
          }}
          accessibilityRole="button">
          <Ionicons name="swap-horizontal" size={16} color={Colors.purple} />
          <Text style={styles.action}>Transfer to another bank</Text>
        </Pressable>
      ) : (
        <Text style={styles.note}>Add a second bank account to transfer between them.</Text>
      )}
      {!!loadError && <Text style={styles.note}>{loadError}</Text>}
      {newestFirst.slice(0, SHOWN).map((t) => (
        <View key={t.id} style={styles.line}>
          <View style={styles.flex}>
            <Text style={styles.text}>
              {money(t.amount)} from {nameOf(t.fromAccountId)} to {nameOf(t.toAccountId)}
            </Text>
            <Text style={styles.note}>
              {formatDate(Date.parse(t.createdAt))}
              {budgetName(t.budgetId) ? ` · ${budgetName(t.budgetId)}` : ''}
            </Text>
          </View>
          <Pressable
            onPress={() => undo(t)}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={`Undo transfer of ${money(t.amount)}`}>
            <Text style={styles.action}>Undo</Text>
          </Pressable>
        </View>
      ))}
      <TransferForm
        key={formKey}
        visible={open}
        accounts={accounts}
        records={records}
        newestFirst={newestFirst}
        onClose={() => setOpen(false)}
        onSaved={() => {
          setOpen(false);
          changed();
        }}
      />
    </View>
  );
}

function TransferForm({
  visible,
  accounts,
  records,
  newestFirst,
  onClose,
  onSaved,
}: {
  visible: boolean;
  accounts: AccountChoice[];
  records: Records | null;
  /** Every past transfer: their accounts are filled in again, and they count against what is available. */
  newestFirst: Transfer[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const stillThere = (id?: string) => accounts.find((a) => a.id === id)?.id;
  const [from, setFrom] = useState(() => stillThere(newestFirst[0]?.fromAccountId));
  const [to, setTo] = useState(() => stillThere(newestFirst[0]?.toAccountId));
  const [forBudget, setForBudget] = useState<string | undefined>();
  const [amount, setAmount] = useState('');
  const [errors, setErrors] = useState<{ amount?: string; accounts?: string }>({});
  const { busy: saving, error: saveError, run } = useRequest();
  const amountRef = useRef<InputRef>(null);

  const chips = accounts.map((a) => ({ key: a.id, label: a.name, icon: 'business' as const, color: BANK_COLOR }));
  const choose = (set: (id: string) => void) => (id: string | null) => {
    if (id) set(id);
    setErrors((e) => ({ ...e, accounts: undefined }));
  };

  // Choosing a budget brings back the accounts used for it last time, if there was one.
  const chooseBudget = (id: string | null) => {
    setForBudget(id ?? undefined);
    setErrors((e) => ({ ...e, amount: undefined }));
    const last = newestFirst.find((t) => t.budgetId === id);
    if (!last) return;
    setFrom(stillThere(last.fromAccountId));
    setTo(stillThere(last.toAccountId));
  };

  const chosen = records?.budgets.find((b) => b.id === forBudget);
  // undefined when no budget is chosen, so there is nothing to stay within.
  const available = records && chosen ? availableFor(chosen, from, records, newestFirst) : undefined;

  const submit = () => {
    const value = round2(Number(amount));
    const next: typeof errors = {};
    if (!from || !to) next.accounts = 'Pick both accounts.';
    else if (from === to) next.accounts = 'Pick two different accounts.';
    if (!Number.isFinite(value) || value <= 0) next.amount = 'Enter an amount greater than 0.';
    else if (available !== undefined && value > available) next.amount = `Only ${money(available)} is available.`;
    else if (forBudget && !records) next.amount = 'Could not check what the budget holds. Try again.';

    setErrors(next);
    if (next.amount) return amountRef.current?.focus();
    if (next.accounts) return;
    run(async () => {
      const result = await call('/api/transfers', {
        body: { fromAccountId: from, toAccountId: to, amount: value, ...(forBudget ? { budgetId: forBudget } : {}) },
      });
      if (!result.ok) return result.message;
      onSaved();
      return null;
    });
  };

  return (
    <FormSheet visible={visible} onClose={() => !saving && onClose()} title="Transfer money">
      {(track) => (
        <>
          <PickRow
            label="Budget (optional)"
            items={
              records?.budgets.map((b) => ({ key: b.id, label: b.name, icon: b.icon as IconName, color: b.color })) ??
              null
            }
            selected={forBudget}
            onSelect={chooseBudget}
            optional
            empty="No budgets yet. Add one in Budget."
          />
          <PickRow
            label="From account"
            items={chips}
            selected={from}
            onSelect={(id) => {
              choose(setFrom)(id);
              // What can be sent depends on where it is sent from.
              setErrors((e) => ({ ...e, amount: undefined }));
            }}
          />
          <PickRow label="To account" items={chips} selected={to} onSelect={choose(setTo)} />
          <AuthField
            ref={amountRef}
            label="Amount (Nu.)"
            placeholder="0.00"
            value={amount}
            onChangeText={(v) => {
              setAmount(v.replace(/[^0-9.]/g, ''));
              setErrors((e) => ({ ...e, amount: undefined }));
            }}
            error={errors.amount}
            keyboardType="numeric"
            maxLength={12}
            inputStyle={formStyles.curved}
            returnKeyType="done"
            containerStyle={available !== undefined ? styles.amountField : undefined}
            onFocus={() => track(amountRef)}
          />
          {chosen && available !== undefined && (
            <Pressable
              style={styles.fill}
              onPress={() => {
                setAmount(String(available));
                setErrors((e) => ({ ...e, amount: undefined }));
              }}
              disabled={available <= 0}
              hitSlop={12}
              accessibilityRole="button">
              <Text style={available > 0 ? styles.action : styles.note}>
                {available > 0
                  ? `Use the full ${money(available)}`
                  : `Nothing for ${chosen.name} to transfer from this account`}
              </Text>
            </Pressable>
          )}
          {!!(errors.accounts || saveError) && (
            <Text accessibilityRole="alert" style={formStyles.error}>
              {errors.accounts ?? saveError}
            </Text>
          )}
          <AuthButton label="Transfer" onPress={submit} busy={saving} style={formStyles.curved} />
        </>
      )}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 12, gap: 12 },
  flex: { flex: 1 },
  pressed: { opacity: 0.7 },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    height: 40,
    borderRadius: 1000,
    borderWidth: 1,
    borderColor: `${Colors.lightPurple}66`,
    backgroundColor: Colors.tint,
  },
  action: { color: Colors.purple, fontWeight: '600', fontSize: 13 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  text: { fontSize: 13, color: Colors.text },
  note: { fontSize: 12, color: Colors.muted },
  amountField: { marginBottom: 12 },
  fill: { alignSelf: 'flex-start', marginBottom: 20 },
});
