import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';

import { Account } from '@/components/accounts-section';
import { AuthButton, AuthField, InputRef } from '@/components/auth-form';
import { DatePicker } from '@/components/date-picker';
import { FormSheet, formStyles } from '@/components/form-sheet';
import { BANK_COLOR, PickRow } from '@/components/pick-row';
import { Skeleton, SkeletonGroup } from '@/components/skeleton';
import { TransactionCard } from '@/components/transaction-card';
import { CATEGORIES, IconName, TxType, categoryOf } from '@/constants/categories';
import { Colors } from '@/constants/theme';
import { api } from '@/utils/api';
import { call, isSessionError } from '@/utils/authed-api';
import { confirm } from '@/utils/confirm';
import { SHORT_MONTHS as MONTHS, addDays, formatDate, fromIsoDay, startOfDay, toIsoDay } from '@/utils/date';
import { formatNu } from '@/utils/format';
import { currentSession, rememberedToken } from '@/utils/session';
import { useRequest } from '@/utils/use-request';

type Transaction = {
  id: string;
  title: string;
  amount: number;
  type: TxType;
  category: string;
  date: number; // local midnight, ms
  budgetId?: string; // expenses: the budget it was taken from
  accountId?: string; // the bank account it was paid from, or paid into
};

/** A transaction as the server sends it: the day is "yyyy-MM-dd", and a missing budget or account is left out. */
type ServerTransaction = Omit<Transaction, 'date' | 'budgetId' | 'accountId'> & {
  date: string;
  budgetId?: string | null;
  accountId?: string | null;
};

const fromServer = ({ date, budgetId, accountId, ...t }: ServerTransaction): Transaction => ({
  ...t,
  date: fromIsoDay(date),
  budgetId: budgetId ?? undefined,
  accountId: accountId ?? undefined,
});

// The part of a budget this screen needs.
type BudgetChoice = { id: string; name: string; icon: IconName; color: string };

// How an expense looks when it has neither a category nor a budget.
const FALLBACK_LOOK: { icon: IconName; color: string } = { icon: 'receipt', color: Colors.purple };

type Filter = 'all' | TxType;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function dayLabel(ms: number, today: number) {
  if (ms === today) return 'Today';
  if (ms === addDays(today, -1)) return 'Yesterday';
  const d = new Date(ms);
  return `${WEEKDAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}${
    d.getFullYear() !== new Date(today).getFullYear() ? ` ${d.getFullYear()}` : ''
  }`;
}

export default function TransactionScreen() {
  // null until the first fetch finishes.
  const [loaded, setLoaded] = useState<Transaction[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const items = useMemo(() => loaded ?? [], [loaded]);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  // null until loaded, or if they could not be.
  const [budgets, setBudgets] = useState<BudgetChoice[] | null>(null);
  const [accounts, setAccounts] = useState<Account[] | null>(null);

  // Fetched each time the tab is opened, so a budget or account just added is on offer.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        const token = currentSession()?.token ?? (await rememberedToken());
        if (cancelled) return;
        if (!token) return router.replace('/');
        const [t, b, a] = await Promise.all([
          call<{ transactions: ServerTransaction[] }>('/api/transactions'),
          api<{ budgets: (Omit<BudgetChoice, 'icon'> & { icon: string })[] }>('/api/budgets', { token }),
          api<{ accounts: Account[] }>('/api/accounts', { token }),
        ]);
        if (cancelled) return;
        if (t.ok) {
          setLoaded(t.data.transactions.map(fromServer));
          setLoadError(null);
        } else if (!isSessionError(t.code)) setLoadError(t.message);
        if (b.ok) setBudgets(b.data.budgets.map((x) => ({ ...x, icon: x.icon as IconName })));
        if (a.ok) setAccounts(a.data.accounts);
      })();
      return () => {
        cancelled = true;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- attempt re-runs this for "Try again"
    }, [attempt]),
  );

  const retry = () => {
    setLoadError(null);
    setAttempt((n) => n + 1);
  };

  const today = startOfDay(new Date());

  const { income, expense } = useMemo(() => {
    let inc = 0;
    let exp = 0;
    for (const t of items) {
      if (t.type === 'income') inc += t.amount;
      else exp += t.amount;
    }
    return { income: inc, expense: exp };
  }, [items]);

  const sections = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = items
      .filter((t) => filter === 'all' || t.type === filter)
      .filter((t) => !q || t.title.toLowerCase().includes(q) || t.category.toLowerCase().includes(q) || (budgets?.find((b) => b.id === t.budgetId)?.name ?? '').toLowerCase().includes(q))
      // Newest day first; the server already puts the latest entered first within a day, and a sort keeps that.
      .sort((a, b) => b.date - a.date);
    const map = new Map<number, Transaction[]>();
    for (const t of filtered) {
      const list = map.get(t.date);
      if (list) list.push(t);
      else map.set(t.date, [t]);
    }
    return [...map.entries()].map(([date, data]) => ({
      date,
      title: dayLabel(date, today),
      total: data.reduce((s, t) => s + (t.type === 'income' ? t.amount : -t.amount), 0),
      data,
    }));
  }, [items, filter, query, today, budgets]);

  const openAdd = () => {
    setEditing(null);
    setFormKey((k) => k + 1);
    setFormOpen(true);
  };
  const openEdit = (t: Transaction) => {
    setEditing(t);
    setFormKey((k) => k + 1);
    setFormOpen(true);
  };

  // Replaces the transaction with this id, or adds it on top.
  const put = (t: Transaction) =>
    setLoaded((list) =>
      list?.some((x) => x.id === t.id) ? list.map((x) => (x.id === t.id ? t : x)) : [t, ...(list ?? [])],
    );

  // Each of these resolves to an error message, or null once the server has the change.
  const save = async (data: Omit<Transaction, 'id'>): Promise<string | null> => {
    // An empty budget or account clears it on the server.
    const body = { ...data, date: toIsoDay(data.date), budgetId: data.budgetId ?? '', accountId: data.accountId ?? '' };
    const result = editing
      ? await call<{ transaction: ServerTransaction }>(`/api/transactions/${editing.id}`, { method: 'PATCH', body })
      : await call<{ transaction: ServerTransaction }>('/api/transactions', { body });
    if (!result.ok) return result.message;
    put(fromServer(result.data.transaction));
    setFormOpen(false);
    return null;
  };

  // The form asks before calling this.
  const remove = async (): Promise<string | null> => {
    if (!editing) return null;
    const target = editing;
    const result = await call<null>(`/api/transactions/${target.id}`, { method: 'DELETE' });
    // Already gone on the server is as good as deleted.
    if (!result.ok && result.code !== 'transaction_not_found') return result.message;
    setLoaded((list) => (list ?? []).filter((t) => t.id !== target.id));
    setFormOpen(false);
    return null;
  };

  const header = (
    <View>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Transactions</Text>
          <Text style={styles.subtitle}>{loaded ? `${loaded.length} records` : ' '}</Text>
        </View>
        <Pressable
          style={[styles.addBtn, !loaded && styles.disabled]}
          // Adding to a list that has not loaded would hide what is already there.
          onPress={openAdd}
          disabled={!loaded}
          accessibilityRole="button"
          accessibilityLabel="Add transaction"
          accessibilityState={{ disabled: !loaded }}>
          <Ionicons name="add" size={20} color="#fff" />
          <Text style={styles.addText}>Add</Text>
        </Pressable>
      </View>

      <View style={styles.summary}>
        <View style={styles.stat}>
          <View style={styles.statHead}>
            <Ionicons name="arrow-down-circle" size={16} color="#8FF0C4" />
            <Text style={styles.statLabel}>Income</Text>
          </View>
          <Text style={styles.statValue}>{formatNu(income)}</Text>
        </View>
        <View style={styles.statDivider} />
        <View style={styles.stat}>
          <View style={styles.statHead}>
            <Ionicons name="arrow-up-circle" size={16} color="#FFB3B6" />
            <Text style={styles.statLabel}>Expense</Text>
          </View>
          <Text style={styles.statValue}>{formatNu(expense)}</Text>
        </View>
        <View style={styles.statDivider} />
        <View style={styles.stat}>
          <View style={styles.statHead}>
            <Ionicons name="wallet" size={16} color="#fff" />
            <Text style={styles.statLabel}>Net</Text>
          </View>
          <Text style={styles.statValue}>{formatNu(income - expense)}</Text>
        </View>
      </View>

      <View style={styles.search}>
        <Ionicons name="search" size={18} color={Colors.inactive} />
        <TextInput
          style={styles.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder="Search transactions"
          placeholderTextColor={Colors.inactive}
          returnKeyType="search"
        />
        {!!query && (
          <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityLabel="Clear search">
            <Ionicons name="close-circle" size={18} color={Colors.inactive} />
          </Pressable>
        )}
      </View>

      <View style={styles.chips}>
        {(['all', 'income', 'expense'] as Filter[]).map((f) => (
          <Pressable key={f} onPress={() => setFilter(f)} style={[styles.chip, filter === f && styles.chipActive]}>
            <Text style={[styles.chipText, filter === f && styles.chipTextActive]}>
              {f === 'all' ? 'All' : f === 'income' ? 'Income' : 'Expense'}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <FlatList
        data={sections}
        keyExtractor={(day) => String(day.date)}
        ListHeaderComponent={header}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        renderItem={({ item: day }) => (
          <View>
            <View style={styles.sectionHead}>
              <Text style={styles.sectionTitle}>{day.title}</Text>
              <Text style={styles.sectionTotal}>
                {day.total >= 0 ? '+' : '-'} {formatNu(Math.abs(day.total), 2)}
              </Text>
            </View>
            <TransactionCard
              rows={day.data.map((t) => {
                const isIncome = t.type === 'income';
                const budget = budgets?.find((b) => b.id === t.budgetId);
                // A category when it has one; otherwise it looks like its budget.
                const cat = CATEGORIES.find((c) => c.name === t.category) ?? budget ?? FALLBACK_LOOK;
                return {
                  key: t.id,
                  title: t.title,
                  sub:
                    [t.category, budget?.name, accounts?.find((a) => a.id === t.accountId)?.name]
                      .filter(Boolean)
                      .join(' · ') || (isIncome ? 'Income' : 'Expense'),
                  icon: cat.icon,
                  color: cat.color,
                  bg: `${cat.color}22`,
                  amount: `${isIncome ? '+' : '-'} ${formatNu(t.amount, 2)}`,
                  amountColor: isIncome ? Colors.green : Colors.red,
                  onPress: () => openEdit(t),
                };
              })}
            />
          </View>
        )}
        ListEmptyComponent={
          loadError ? (
            <View style={styles.error} accessibilityRole="alert">
              <Ionicons name="cloud-offline-outline" size={20} color={Colors.red} />
              <Text style={styles.errorText}>{loadError}</Text>
              <Pressable onPress={retry} hitSlop={12} accessibilityRole="button">
                <Text style={styles.link}>Try again</Text>
              </Pressable>
            </View>
          ) : !loaded ? (
            <SkeletonGroup label="Loading transactions">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} height={72} radius={20} style={styles.skeletonRow} />
              ))}
            </SkeletonGroup>
          ) : (
          <View style={styles.empty}>
            <Ionicons name="receipt-outline" size={40} color={Colors.inactive} />
            <Text style={styles.emptyTitle}>No transactions found</Text>
            <Text style={styles.emptySub}>Try a different search or filter, or tap + to add one.</Text>
          </View>
          )
        }
      />

      <TransactionForm
        key={formKey}
        visible={formOpen}
        editing={editing}
        today={today}
        budgets={budgets}
        accounts={accounts}
        onClose={() => setFormOpen(false)}
        onSave={save}
        onDelete={remove}
      />
    </SafeAreaView>
  );
}

// Per-field messages, like the budget, account and goal forms.
type FormErrors = { title?: string; amount?: string };

function TransactionForm({
  visible,
  editing,
  today,
  budgets,
  accounts,
  onClose,
  onSave,
  onDelete,
}: {
  visible: boolean;
  editing: Transaction | null;
  today: number;
  budgets: BudgetChoice[] | null;
  accounts: Account[] | null;
  onClose: () => void;
  /** Resolves to an error message, or null once the server has it. */
  onSave: (data: Omit<Transaction, 'id'>) => Promise<string | null>;
  onDelete: () => Promise<string | null>;
}) {
  const [type, setType] = useState<TxType>(editing?.type ?? 'expense');
  const [title, setTitle] = useState(editing?.title ?? '');
  const [amount, setAmount] = useState(editing ? String(editing.amount) : '');
  const [category, setCategory] = useState(editing?.category ?? CATEGORIES.find((c) => c.type === 'expense')!.name);
  const [date, setDate] = useState(editing?.date ?? today);
  const [budgetId, setBudgetId] = useState<string | undefined>(editing?.budgetId);
  const [accountId, setAccountId] = useState<string | undefined>(editing?.accountId);
  const [errors, setErrors] = useState<FormErrors>({});
  const [calendarOpen, setCalendarOpen] = useState(false);
  const { busy: saving, error: saveError, run } = useRequest();
  const titleRef = useRef<InputRef>(null);
  const amountRef = useRef<InputRef>(null);

  const options = CATEGORIES.filter((c) => c.type === type);

  const switchType = (next: TxType) => {
    setType(next);
    if (categoryOf(category).type !== next) setCategory(CATEGORIES.find((c) => c.type === next)!.name);
    // Only expenses come out of a budget.
    if (next === 'income') setBudgetId(undefined);
  };

  const submit = () => {
    const value = Number(amount);
    const next: FormErrors = {};
    if (!title.trim()) next.title = 'Enter a title.';
    if (!Number.isFinite(value) || value <= 0) next.amount = 'Enter an amount greater than 0.';

    setErrors(next);
    if (next.title) titleRef.current?.focus();
    else if (next.amount) amountRef.current?.focus();
    else {
      // An expense is filed under its budget, so it has no category of its own; older ones keep theirs.
      const filed = type === 'income' ? category : editing?.type === 'expense' ? editing.category : '';
      run(() => onSave({ title: title.trim(), amount: value, type, category: filed, date, budgetId, accountId }));
    }
  };

  const askDelete = () => confirm('Delete transaction', `Remove "${editing?.title}"?`, 'Delete', () => run(onDelete));

  return (
    <FormSheet
      visible={visible}
      // Back closes the calendar first, and only then the form.
      onClose={() => (calendarOpen ? setCalendarOpen(false) : !saving && onClose())}
      title={calendarOpen ? 'Date' : editing ? 'Edit transaction' : 'New transaction'}>
      {(track) =>
        calendarOpen ? (
          // The calendar takes the place of the fields, so the sheet is never covered by a third layer.
          <>
            <DatePicker
              value={date}
              max={today}
              onSelect={(day) => {
                setDate(day);
                setCalendarOpen(false);
              }}
            />
            <Pressable
              style={styles.calendarBack}
              onPress={() => setCalendarOpen(false)}
              hitSlop={8}
              accessibilityRole="button">
              <Text style={styles.link}>Cancel</Text>
            </Pressable>
          </>
        ) : (
          <>
            <View style={[styles.segment, styles.kindSwitch]}>
              {(['expense', 'income'] as TxType[]).map((t) => (
                <Pressable
                  key={t}
                  onPress={() => switchType(t)}
                  style={[styles.segItem, type === t && styles.segActive]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: type === t }}>
                  <Text style={[styles.segText, type === t && styles.segTextActive]}>
                    {t === 'expense' ? 'Expense' : 'Income'}
                  </Text>
                </Pressable>
              ))}
            </View>

            {type === 'expense' && (
              <PickRow
                label="Budget (optional)"
                items={budgets?.map((x) => ({ key: x.id, label: x.name, icon: x.icon, color: x.color })) ?? null}
                selected={budgetId}
                onSelect={(key) => setBudgetId(key ?? undefined)}
                optional
                empty="No budgets yet. Add one in Budget."
              />
            )}

            <AuthField
              ref={titleRef}
              label="Title"
              placeholder={type === 'income' ? 'e.g. Salary' : 'e.g. Lunch'}
              value={title}
              onChangeText={(v) => {
                setTitle(v);
                setErrors((e) => ({ ...e, title: undefined }));
              }}
              error={errors.title}
              maxLength={40}
              inputStyle={formStyles.curved}
              returnKeyType="next"
              onSubmitEditing={() => amountRef.current?.focus()}
              onFocus={() => track(titleRef)}
            />

            {/* Half and half: the amount and the day it was on. */}
            <View style={styles.pair}>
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
                containerStyle={styles.half}
                inputStyle={formStyles.curved}
                // Done only closes the keyboard; saving happens from the button alone.
                returnKeyType="done"
                onFocus={() => track(amountRef)}
              />

              <View style={[styles.field, styles.half]}>
                <Text style={styles.fieldLabel}>Date</Text>
                <Pressable
                  style={[styles.dateBox, styles.dateHalf]}
                  onPress={() => setCalendarOpen(true)}
                  accessibilityRole="button"
                  accessibilityLabel={`Date ${formatDate(date)}, change`}>
                  <Text style={styles.dateText} numberOfLines={1}>
                    {date === today ? 'Today' : formatDate(date)}
                  </Text>
                  <Ionicons name="calendar-outline" size={20} color={Colors.purple} />
                </Pressable>
              </View>
            </View>

            {type === 'income' && (
              <PickRow
                label="Category"
                items={options.map((c) => ({ key: c.name, label: c.name, icon: c.icon, color: c.color }))}
                selected={category}
                onSelect={(key) => key && setCategory(key)}
              />
            )}

            <PickRow
              label={type === 'expense' ? 'Paid from (optional)' : 'Received in (optional)'}
              items={accounts?.map((x) => ({ key: x.id, label: x.name, icon: 'business', color: BANK_COLOR })) ?? null}
              selected={accountId}
              onSelect={(key) => setAccountId(key ?? undefined)}
              optional
              empty="No bank accounts yet. Add one in Profile."
            />

            {!!saveError && (
              <Text accessibilityRole="alert" style={formStyles.error}>
                {saveError}
              </Text>
            )}

            <View style={styles.sheetActions}>
              {editing && (
                <Pressable
                  style={({ pressed }) => [styles.deleteBtn, (pressed || saving) && styles.pressed]}
                  onPress={askDelete}
                  disabled={saving}
                  accessibilityRole="button"
                  accessibilityLabel="Delete transaction">
                  <Ionicons name="trash-outline" size={20} color={Colors.red} />
                </Pressable>
              )}
              <AuthButton
                label={editing ? 'Save changes' : 'Add transaction'}
                onPress={submit}
                busy={saving}
                style={[formStyles.curved, styles.saveBtn]}
              />
            </View>
          </>
        )
      }
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.bg },
  list: { paddingHorizontal: 20, paddingBottom: 32 },

  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 },
  title: { fontSize: 26, fontWeight: '700', color: Colors.text },
  subtitle: { fontSize: 13, color: Colors.muted, marginTop: 0 },
  addBtn: {
    height: 40,
    paddingLeft: 12,
    paddingRight: 16,
    borderRadius: 20,
    backgroundColor: Colors.purple,
    flexDirection: 'row',
    gap: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addText: { color: '#fff', fontSize: 14, fontWeight: '600' },

  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 8,
    backgroundColor: Colors.purple,
    shadowColor: Colors.purple,
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  stat: { flex: 1, alignItems: 'center' },
  statHead: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  statLabel: { color: 'rgba(255,255,255,0.8)', fontSize: 11 },
  statValue: { color: '#fff', fontSize: 14, fontWeight: '700', marginTop: 4 },
  statDivider: { width: 1, height: 28, backgroundColor: 'rgba(255,255,255,0.25)' },

  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 16,
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 46,
  },
  searchInput: { flex: 1, fontSize: 14, color: Colors.text, paddingVertical: 0 },

  chips: { flexDirection: 'row', gap: 8, marginTop: 12 },
  chip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  chipActive: { backgroundColor: Colors.purple, borderColor: Colors.purple },
  chipText: { fontSize: 13, color: Colors.muted, fontWeight: '500' },
  chipTextActive: { color: '#fff', fontWeight: '600' },

  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 20, marginBottom: 8 },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: Colors.text },
  sectionTotal: { fontSize: 12, color: Colors.muted },

  empty: { alignItems: 'center', paddingVertical: 48, gap: 4 },
  emptyTitle: { fontSize: 16, fontWeight: '600', color: Colors.text, marginTop: 4 },
  emptySub: { fontSize: 13, color: Colors.muted, textAlign: 'center' },

  // Form: same labels, spacing, delete button and date box as the goal, budget and account forms.
  field: { marginBottom: 20 },
  kindSwitch: { marginBottom: 20 },
  segment: { flexDirection: 'row', backgroundColor: Colors.bg, borderRadius: 12, padding: 4 },
  segItem: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 8 },
  segActive: { backgroundColor: Colors.purple },
  segText: { fontSize: 14, color: Colors.muted, fontWeight: '500' },
  segTextActive: { color: '#fff', fontWeight: '600' },
  fieldLabel: { fontSize: 14, lineHeight: 16, fontWeight: '500', color: Colors.text },
  dateBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 44,
    marginTop: 8,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: Colors.inactive,
    borderRadius: 12,
    backgroundColor: '#fff',
    overflow: 'hidden',
  },
  dateText: { flex: 1, fontSize: 15, color: Colors.text },
  // Half a row is narrow, so the box gives up some padding.
  dateHalf: { paddingHorizontal: 12, gap: 8 },
  pair: { flexDirection: 'row', gap: 12 },
  half: { flex: 1 },
  link: { fontSize: 13, lineHeight: 16, fontWeight: '700', color: Colors.purple },
  calendarBack: { alignSelf: 'center', paddingVertical: 12 },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.4 },
  skeletonRow: { marginTop: 12 },
  error: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 16,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: `${Colors.red}55`,
    backgroundColor: Colors.card,
  },
  errorText: { flex: 1, fontSize: 13, color: Colors.text },
  sheetActions: { flexDirection: 'row', gap: 12 },
  deleteBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: `${Colors.red}55`,
    backgroundColor: `${Colors.red}1F`,
  },
  saveBtn: { flex: 1 },
});
