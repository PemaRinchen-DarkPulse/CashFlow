import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Account } from '@/components/accounts-section';
import { AuthButton, AuthField, InputRef } from '@/components/auth-form';
import { DatePicker } from '@/components/date-picker';
import { EmptyState } from '@/components/empty-state';
import { FormSheet, formStyles } from '@/components/form-sheet';
import { BANK_COLOR, PickRow } from '@/components/pick-row';
import { Skeleton, SkeletonGroup } from '@/components/skeleton';
import { IconName } from '@/constants/categories';
import { SUMMARY_HEIGHT, SummaryCard } from '@/components/summary-card';
import { Colors } from '@/constants/theme';
import { call, isSessionError } from '@/utils/authed-api';
import { confirm } from '@/utils/confirm';
import { addMonths, daysBetween, formatDate, fromIsoDay, startOfDay, toIsoDay } from '@/utils/date';
import { formatNu } from '@/utils/format';
import { FundBudget, isFundName, monthsOf, Spending } from '@/utils/funds';
import { Move } from '@/utils/moves';
import { currentSession, rememberedToken } from '@/utils/session';
import { useRequest } from '@/utils/use-request';

// 'owe' is money I have to pay back, 'owed' is money someone has to pay me.
type Kind = 'goal' | 'owe' | 'owed';

type Entry = {
  id: string;
  kind: Kind;
  name: string; // goal title, or the other person's name
  total: number;
  paid: number; // saved so far, or repaid so far
  due: number | null; // goals only: the target date
  note?: string; // debts only: the message
};

/** What the entry form hands back. What has been paid is changed from the card, not here. */
type EntryInput = Omit<Entry, 'id' | 'paid'>;

type ServerGoal = { id: string; name: string; total: number; paid: number; due: string | null };
type ServerDebt = {
  id: string;
  direction: 'owe' | 'owed';
  name: string;
  total: number;
  paid: number;
  note: string | null;
};
type Saved = { goal: ServerGoal } | { debt: ServerDebt };

type Tab = 'goals' | 'debts';

// The part of a budget the payment form needs. `left` is missing if it could not be worked out.
type BudgetChoice = { id: string; name: string; icon: IconName; color: string; left?: number };
type ServerBudget = FundBudget & { name: string; icon: string; color: string };

/** What can be paid from a budget now. A fund also has what it kept from earlier months. */
function leftIn(budget: ServerBudget, spending: Spending[], moves: Move[]) {
  const months = monthsOf(budget, spending, moves, new Date());
  const counted = isFundName(budget.name) ? months : months.slice(0, 1);
  return Math.max(round2(counted.reduce((sum, m) => sum + m.net, 0)), 0);
}

const fromGoal = ({ due, ...goal }: ServerGoal): Entry => ({
  ...goal,
  kind: 'goal',
  due: due ? fromIsoDay(due) : null,
});

const fromDebt = ({ direction, note, ...debt }: ServerDebt): Entry => ({
  ...debt,
  kind: direction,
  due: null,
  note: note ?? undefined,
});

const fromSaved = (data: Saved) => ('goal' in data ? fromGoal(data.goal) : fromDebt(data.debt));

const pathOf = (kind: Kind) => (kind === 'goal' ? '/api/goals' : '/api/debts');

function money(amount: number) {
  return formatNu(amount, Number.isInteger(amount) ? 0 : 2);
}

function round2(amount: number) {
  return Math.round(amount * 100) / 100;
}

function remainingOf(e: Entry) {
  return round2(e.total - e.paid);
}

// Open entries first, nearest due date on top; finished ones sink to the bottom.
function byUrgency(a: Entry, b: Entry) {
  const done = Number(remainingOf(a) <= 0) - Number(remainingOf(b) <= 0);
  return done || (a.due ?? Number.MAX_SAFE_INTEGER) - (b.due ?? Number.MAX_SAFE_INTEGER);
}

function dueLabel(due: number | null, today: number) {
  if (due === null) return { text: 'No due date', overdue: false };
  const days = daysBetween(today, due);
  const plural = Math.abs(days) === 1 ? 'day' : 'days';
  if (days < 0)
    return {
      text: `${formatDate(due)} · ${-days} ${plural} overdue`,
      overdue: true,
    };
  if (days === 0) return { text: `${formatDate(due)} · due today`, overdue: false };
  return {
    text: `${formatDate(due)} · ${days} ${plural} left`,
    overdue: false,
  };
}

export default function GoalsScreen() {
  // null until the first fetch of both lists finishes: the totals need them together.
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // null until loaded, or if they could not be: paying still works, just without the choices.
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [budgets, setBudgets] = useState<BudgetChoice[] | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [tab, setTab] = useState<Tab>('goals');
  const [editing, setEditing] = useState<Entry | null>(null);
  const [paying, setPaying] = useState<Entry | null>(null);
  // Separate from `paying` so the sheet keeps its text while it slides closed.
  const [payOpen, setPayOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        const token = currentSession()?.token ?? (await rememberedToken());
        if (cancelled) return;
        if (!token) return router.replace('/');

        const [goalsResult, debtsResult, accountsResult, budgetsResult, ledger, moved] = await Promise.all([
          call<{ goals: ServerGoal[] }>('/api/goals'),
          call<{ debts: ServerDebt[] }>('/api/debts'),
          call<{ accounts: Account[] }>('/api/accounts'),
          call<{ budgets: ServerBudget[] }>('/api/budgets'),
          call<{ transactions: Spending[] }>('/api/transactions'),
          call<{ moves: Move[] }>('/api/moves'),
        ]);
        if (cancelled) return;
        // Fetched each time the tab is opened, so an account just added is on offer.
        if (accountsResult.ok) setAccounts(accountsResult.data.accounts);
        if (budgetsResult.ok) {
          setBudgets(
            budgetsResult.data.budgets.map((x) => ({
              ...x,
              icon: x.icon as IconName,
              left: ledger.ok && moved.ok ? leftIn(x, ledger.data.transactions, moved.data.moves) : undefined,
            })),
          );
        }
        if (goalsResult.ok && debtsResult.ok) {
          setEntries([...goalsResult.data.goals.map(fromGoal), ...debtsResult.data.debts.map(fromDebt)]);
          setLoadError(null);
          return;
        }
        const failed = !goalsResult.ok ? goalsResult : !debtsResult.ok ? debtsResult : null;
        // An ended session is already on its way to sign-in, so there is nothing to show here.
        if (failed && !isSessionError(failed.code)) setLoadError(failed.message);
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

  const ofKind = (kind: Kind) => (entries ?? []).filter((e) => e.kind === kind).sort(byUrgency);
  const goals = ofKind('goal');
  const iOwe = ofKind('owe');
  const owedToMe = ofKind('owed');
  // One list for both directions; each card's colour says which way the money goes.
  const debts = [...iOwe, ...owedToMe].sort(byUrgency);

  const outstanding = (list: Entry[]) => round2(list.reduce((sum, e) => sum + remainingOf(e), 0));
  const saved = round2(goals.reduce((sum, e) => sum + e.paid, 0));
  const target = round2(goals.reduce((sum, e) => sum + e.total, 0));
  const savedPct = target > 0 ? Math.round((saved / target) * 100) : 0;

  const openForm = (entry: Entry | null) => {
    setEditing(entry);
    setFormKey((k) => k + 1);
    setFormOpen(true);
  };
  const openPay = (entry: Entry) => {
    setFormKey((k) => k + 1);
    setPaying(entry);
    setPayOpen(true);
  };

  // Replaces the entry with this id, or adds it at the end.
  const put = (entry: Entry) =>
    setEntries((list) =>
      list?.some((e) => e.id === entry.id)
        ? list.map((e) => (e.id === entry.id ? entry : e))
        : [...(list ?? []), entry],
    );

  // Each of these resolves to an error message, or null once the server has the change.
  const save = async ({ kind, name, total, due, note }: EntryInput): Promise<string | null> => {
    const body =
      kind === 'goal'
        ? { name, total, due: due === null ? '' : toIsoDay(due) }
        : { direction: kind, name, total, note: note ?? '' };
    const result = editing
      ? await call<Saved>(`${pathOf(kind)}/${editing.id}`, { method: 'PATCH', body })
      : await call<Saved>(pathOf(kind), { body });
    if (!result.ok) return result.message;
    const entry = fromSaved(result.data);
    put(entry);
    setFormOpen(false);
    return null;
  };

  const pay = async (amount: number, accountId?: string, budgetId?: string): Promise<string | null> => {
    if (!paying) return null;
    // Sends the new total rather than the amount, so trying again cannot count it twice.
    // Goals have no account or budget, so only a debt carries them. The day is this device's.
    const result = await call<Saved>(`${pathOf(paying.kind)}/${paying.id}`, {
      method: 'PATCH',
      body: {
        paid: round2(paying.paid + amount),
        ...(paying.kind !== 'goal' && accountId ? { accountId } : {}),
        ...(budgetId ? { budgetId, date: toIsoDay(Date.now()) } : {}),
      },
    });
    if (!result.ok) return result.message;
    put(fromSaved(result.data));
    setPayOpen(false);
    // The budget has less in it now.
    if (budgetId) setAttempt((n) => n + 1);
    return null;
  };

  // The form asks before calling this.
  const remove = async (): Promise<string | null> => {
    if (!editing) return null;
    const target = editing;
    const result = await call<null>(`${pathOf(target.kind)}/${target.id}`, { method: 'DELETE' });
    // Already gone on the server is as good as deleted.
    if (!result.ok && result.code !== 'goal_not_found' && result.code !== 'debt_not_found') return result.message;
    setEntries((list) => (list ?? []).filter((e) => e.id !== target.id));
    setFormOpen(false);
    return null;
  };

  const cards = (list: Entry[]) =>
    list.map((e) => (
      <LedgerCard key={e.id} entry={e} today={today} onEdit={() => openForm(e)} onPay={() => openPay(e)} />
    ));

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>Goals & Debts</Text>
            <Text style={styles.subtitle}>{entries ? `${entries.length} records` : ' '}</Text>
          </View>
          <Pressable
            style={[styles.addBtn, !entries && styles.disabled]}
            // Adding to a list that has not loaded would hide what is already there.
            onPress={() => openForm(null)}
            disabled={!entries}
            accessibilityRole="button"
            accessibilityLabel={tab === 'goals' ? 'Add goal' : 'Add debt'}
            accessibilityState={{ disabled: !entries }}>
            <Ionicons name="add" size={20} color="#fff" />
            <Text style={styles.addText}>Add</Text>
          </Pressable>
        </View>

        {entries === null && !loadError && (
          <SkeletonGroup label="Loading goals and debts">
            <Skeleton height={SUMMARY_HEIGHT} radius={12} style={styles.skeletonSummary} />
            {[0, 1].map((i) => (
              <Skeleton key={i} height={156} radius={20} style={styles.skeletonCard} />
            ))}
          </SkeletonGroup>
        )}

        {loadError && (
          <View style={styles.error} accessibilityRole="alert">
            <Ionicons name="cloud-offline-outline" size={20} color={Colors.red} />
            <Text style={styles.errorText}>{loadError}</Text>
            <Pressable onPress={retry} hitSlop={12} accessibilityRole="button">
              <Text style={styles.link}>Try again</Text>
            </Pressable>
          </View>
        )}

        {entries && (
          <>
            <SummaryCard
              label="Saved towards goals"
              amount={money(saved)}
              sub={`of ${money(target)} targeted`}
              badge={{ value: `${savedPct}%`, word: 'saved' }}
              progress={savedPct}
              stats={[
                { label: 'You owe', value: money(outstanding(iOwe)) },
                { label: 'Owed to you', value: money(outstanding(owedToMe)) },
                { label: 'Goals', value: String(goals.length) },
              ]}
            />

            <View style={[styles.segment, styles.tabs]}>
              {(['goals', 'debts'] as Tab[]).map((t) => (
                <Pressable
                  key={t}
                  onPress={() => setTab(t)}
                  style={[styles.segItem, styles.tabItem, tab === t && styles.segActive]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: tab === t }}>
                  <Text style={[styles.segText, tab === t && styles.segTextActive]}>
                    {t === 'goals' ? 'Goals' : 'Debts'}
                  </Text>
                </Pressable>
              ))}
            </View>

            <View style={styles.list}>
              {tab === 'goals' ? (
                goals.length ? (
                  cards(goals)
                ) : (
                  <EmptyState
                    icon="trophy"
                    title="No goals yet"
                    text="Set a target for something like a new phone or a trip, and see how close you are."
                    action="Create your first goal"
                    onPress={() => openForm(null)}
                  />
                )
              ) : debts.length ? (
                cards(debts)
              ) : (
                <EmptyState
                  icon="people"
                  title="No debts yet"
                  text="Note what you owe or what someone owes you, and keep track of what has been paid back."
                  action="Record your first debt"
                  onPress={() => openForm(null)}
                />
              )}
            </View>
          </>
        )}
      </ScrollView>

      <EntryForm
        key={`entry-${formKey}`}
        visible={formOpen}
        editing={editing}
        initialKind={tab === 'goals' ? 'goal' : 'owe'}
        today={today}
        onClose={() => setFormOpen(false)}
        onSave={save}
        onDelete={remove}
      />
      <PayForm
        key={`pay-${formKey}`}
        visible={payOpen}
        entry={paying}
        accounts={accounts}
        budgets={budgets}
        onClose={() => setPayOpen(false)}
        onSave={pay}
      />
    </SafeAreaView>
  );
}

function LedgerCard({
  entry,
  today,
  onEdit,
  onPay,
}: {
  entry: Entry;
  today: number;
  onEdit: () => void;
  onPay: () => void;
}) {
  const isGoal = entry.kind === 'goal';
  const left = remainingOf(entry);
  const done = left <= 0;
  const pct = entry.total > 0 ? Math.floor((entry.paid / entry.total) * 100) : 0;
  const color = isGoal ? Colors.purple : entry.kind === 'owe' ? Colors.red : Colors.green;
  const due = dueLabel(entry.due, today);
  const action = isGoal ? 'Add' : entry.kind === 'owe' ? 'Pay' : 'Received';

  return (
    // Touching anywhere edits; screen readers use the title row so the action button stays reachable.
    <Pressable style={[styles.card, done && styles.cardDone]} onPress={onEdit} accessible={false}>
      <Pressable
        style={styles.cardTop}
        onPress={onEdit}
        accessibilityRole="button"
        accessibilityLabel={`Edit ${entry.name}${isGoal ? '' : entry.kind === 'owe' ? ', you owe' : ', owes you'}`}>
        {/* Debts show the person's initial; goals have no picture. */}
        {!isGoal && (
          <View style={[styles.tile, { backgroundColor: `${color}22`, borderColor: `${color}33` }]}>
            <Text style={[styles.initial, { color }]}>{entry.name.charAt(0).toUpperCase()}</Text>
          </View>
        )}
        <View style={styles.flex}>
          <Text style={styles.cardName} numberOfLines={1}>
            {entry.name}
          </Text>
          {!!entry.note && (
            <Text style={styles.cardSub} numberOfLines={2}>
              {entry.note}
            </Text>
          )}
          {isGoal && <Text style={[styles.cardSub, due.overdue && !done && styles.overdue]}>{due.text}</Text>}
        </View>
        <Text style={styles.pct}>{pct}%</Text>
      </Pressable>

      <View style={styles.track}>
        <View style={[styles.fill, { width: `${Math.min(pct, 100)}%`, backgroundColor: color }]} />
      </View>

      <View style={styles.cardBottom}>
        <View style={styles.flex}>
          <Text style={[styles.amount, !isGoal && { color }]}>{money(isGoal ? entry.paid : Math.max(left, 0))}</Text>
          <Text style={styles.cardSub}>
            {isGoal
              ? `of ${money(entry.total)} · ${money(Math.max(left, 0))} to go`
              : `left of ${money(entry.total)} · ${money(entry.paid)} paid`}
          </Text>
        </View>
        {done ? (
          <View style={styles.pill}>
            {!isGoal && <Ionicons name="checkmark" size={16} color={Colors.green} />}
            <Text style={[styles.pillText, { color: Colors.green }]}>{isGoal ? 'Reached' : 'Settled'}</Text>
          </View>
        ) : (
          <Pressable
            style={styles.pill}
            onPress={onPay}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={isGoal ? `Add money to ${entry.name}` : `Record payment for ${entry.name}`}>
            {!isGoal && <Ionicons name="add" size={16} color={Colors.purple} />}
            <Text style={styles.pillText}>{action}</Text>
          </Pressable>
        )}
      </View>
    </Pressable>
  );
}

// Per-field messages, like the budget and account forms.
type EntryErrors = { name?: string; total?: string };

function EntryForm({
  visible,
  editing,
  initialKind,
  today,
  onClose,
  onSave,
  onDelete,
}: {
  visible: boolean;
  editing: Entry | null;
  initialKind: Kind;
  today: number;
  onClose: () => void;
  /** Resolves to an error message, or null once the server has it. */
  onSave: (data: EntryInput) => Promise<string | null>;
  onDelete: () => Promise<string | null>;
}) {
  const [kind, setKind] = useState<Kind>(editing?.kind ?? initialKind);
  const [name, setName] = useState(editing?.name ?? '');
  const [total, setTotal] = useState(editing ? String(editing.total) : '');
  const [note, setNote] = useState(editing?.note ?? '');
  // New goals start three months out; debts have no date.
  const [due, setDue] = useState<number | null>(
    editing ? editing.due : initialKind === 'goal' ? addMonths(today, 3) : null,
  );
  const [errors, setErrors] = useState<EntryErrors>({});
  const [calendarOpen, setCalendarOpen] = useState(false);
  const { busy: saving, error: saveError, run } = useRequest();
  const nameRef = useRef<InputRef>(null);
  const totalRef = useRef<InputRef>(null);
  const noteRef = useRef<InputRef>(null);

  const isGoal = kind === 'goal';
  const title = `${editing ? 'Edit' : 'New'} ${isGoal ? 'goal' : 'debt'}`;

  const change =
    (set: (value: string) => void, field: keyof EntryErrors, numeric = false) =>
    (value: string) => {
      set(numeric ? value.replace(/[^0-9.]/g, '') : value);
      setErrors((e) => ({ ...e, [field]: undefined }));
    };

  // Money already put in is changed from the card, not here.
  const paid = editing?.paid ?? 0;

  const submit = () => {
    const totalValue = round2(Number(total));
    const next: EntryErrors = {};
    if (!name.trim()) next.name = isGoal ? 'Enter a goal name.' : 'Enter the person’s name.';
    if (!Number.isFinite(totalValue) || totalValue <= 0) next.total = 'Enter an amount greater than 0.';
    else if (totalValue < paid) {
      next.total = `${isGoal ? 'Target' : 'Amount'} cannot be less than the ${money(paid)} ${isGoal ? 'saved' : 'paid'}.`;
    }

    setErrors(next);
    if (next.name) nameRef.current?.focus();
    else if (next.total) totalRef.current?.focus();
    else {
      run(() =>
        onSave({
          kind,
          name: name.trim(),
          total: totalValue,
          due: isGoal ? due : null,
          note: isGoal ? undefined : note.trim() || undefined,
        }),
      );
    }
  };

  const askDelete = () => confirm('Delete record', `Remove "${editing?.name}"?`, 'Delete', () => run(onDelete));

  return (
    <FormSheet
      visible={visible}
      // Back closes the calendar first, and only then the form. A save in flight keeps the form open.
      onClose={() => {
        if (calendarOpen) setCalendarOpen(false);
        else if (!saving) onClose();
      }}
      title={calendarOpen ? 'Target date' : title}>
      {(track) =>
        calendarOpen ? (
          // The calendar takes the place of the fields, so the sheet is never covered by a third layer.
          <>
            <DatePicker
              value={due}
              onSelect={(day) => {
                setDue(day);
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
            {!isGoal && (
              <View style={[styles.segment, styles.kindSwitch]}>
                {(['owe', 'owed'] as Kind[]).map((k) => (
                  <Pressable
                    key={k}
                    onPress={() => setKind(k)}
                    style={[styles.segItem, kind === k && styles.segActive]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: kind === k }}>
                    <Text style={[styles.segText, kind === k && styles.segTextActive]}>
                      {k === 'owe' ? 'I owe' : 'Owes me'}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}

            <AuthField
              ref={nameRef}
              label={isGoal ? 'Goal' : 'Person'}
              placeholder={isGoal ? 'e.g. New phone' : 'e.g. Sonam'}
              value={name}
              onChangeText={change(setName, 'name')}
              error={errors.name}
              maxLength={40}
              inputStyle={formStyles.curved}
              returnKeyType="next"
              onSubmitEditing={() => totalRef.current?.focus()}
              onFocus={() => track(nameRef)}
            />

            {/* On a goal the target and its date share a row, half each. */}
            <View style={isGoal ? styles.pair : undefined}>
              <AuthField
                ref={totalRef}
                label={isGoal ? 'Target (Nu.)' : 'Amount (Nu.)'}
                placeholder="0.00"
                value={total}
                onChangeText={change(setTotal, 'total', true)}
                error={errors.total}
                keyboardType="numeric"
                maxLength={12}
                containerStyle={isGoal ? styles.half : undefined}
                inputStyle={formStyles.curved}
                // Done only closes the keyboard; saving happens from the button alone.
                returnKeyType={isGoal ? 'done' : 'next'}
                onSubmitEditing={isGoal ? undefined : () => noteRef.current?.focus()}
                onFocus={() => track(totalRef)}
              />

              {isGoal && (
                <View style={[styles.field, styles.half]}>
                  <View style={styles.dueHead}>
                    <Text style={styles.fieldLabel}>Target date</Text>
                    {due !== null && (
                      <Pressable onPress={() => setDue(null)} hitSlop={12} accessibilityRole="button">
                        <Text style={styles.link}>Clear</Text>
                      </Pressable>
                    )}
                  </View>
                  <Pressable
                    style={[styles.dateBox, styles.dateHalf]}
                    onPress={() => setCalendarOpen(true)}
                    accessibilityRole="button"
                    accessibilityLabel={due === null ? 'Choose a date' : `Date ${formatDate(due)}, change`}>
                    <Text style={[styles.dateText, due === null && styles.datePlaceholder]} numberOfLines={1}>
                      {due === null ? 'Select a date' : formatDate(due)}
                    </Text>
                    <Ionicons name="calendar-outline" size={20} color={Colors.purple} />
                  </Pressable>
                </View>
              )}
            </View>

            {!isGoal && (
              <AuthField
                ref={noteRef}
                label="Message (optional)"
                placeholder="What was it for?"
                value={note}
                onChangeText={setNote}
                maxLength={120}
                multiline
                // Enter starts a new line here, so the keyboard is closed by tapping outside the box.
                inputStyle={[formStyles.curved, styles.messageBox]}
                onFocus={() => track(noteRef)}
              />
            )}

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
                  accessibilityLabel="Delete record">
                  <Ionicons name="trash-outline" size={20} color={Colors.red} />
                </Pressable>
              )}
              <AuthButton
                label={editing ? 'Save changes' : isGoal ? 'Add goal' : 'Add debt'}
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

function PayForm({
  visible,
  entry,
  accounts,
  budgets,
  onClose,
  onSave,
}: {
  visible: boolean;
  entry: Entry | null;
  accounts: Account[] | null;
  budgets: BudgetChoice[] | null;
  onClose: () => void;
  onSave: (amount: number, accountId?: string, budgetId?: string) => Promise<string | null>;
}) {
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState<string | undefined>();
  const [budgetId, setBudgetId] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [budgetError, setBudgetError] = useState<string | undefined>();
  const { busy: saving, error: saveError, run } = useRequest();
  const amountRef = useRef<InputRef>(null);

  const left = entry ? remainingOf(entry) : 0;
  const isGoal = entry?.kind === 'goal';
  const title = !entry
    ? ''
    : isGoal
      ? `Add to ${entry.name}`
      : entry.kind === 'owe'
        ? `Pay ${entry.name}`
        : `Received from ${entry.name}`;

  // Paying a debt is spending, so it comes out of a budget. With none to pick, it can still be paid.
  const usesBudget = entry?.kind === 'owe';

  const budget = usesBudget ? budgets?.find((x) => x.id === budgetId) : undefined;
  const most = Math.min(left, budget?.left ?? left);
  // One that is used up has nothing to pay with, so it is not offered.
  const payable = budgets?.filter((x) => x.left === undefined || x.left > 0) ?? null;

  const submit = () => {
    const value = Number(amount);
    if (usesBudget && budgets?.length && !budgetId) setBudgetError(
        payable?.length ? 'Pick the budget you are paying from.' : 'Move money into a budget or raise its limit first.',
      );
    else if (!Number.isFinite(value) || value <= 0) setError('Enter an amount greater than 0.');
    else if (value > left) setError(`Only ${money(left)} is left.`);
    else if (value > most) setError(`${budget?.name} has only ${money(most)} left.`);
    else return run(() => onSave(value, accountId, usesBudget ? budgetId : undefined));
    if (!usesBudget || !budgets?.length || budgetId) amountRef.current?.focus();
  };

  return (
    <FormSheet visible={visible} onClose={() => !saving && onClose()} title={title}>
      {(track) => (
        <>
          {usesBudget && (
            <PickRow
              label="Budget"
              items={payable?.map((x) => ({ key: x.id, label: x.name, icon: x.icon, color: x.color })) ?? null}
              selected={budgetId}
              onSelect={(key) => {
                setBudgetId(key ?? undefined);
                setBudgetError(undefined);
                setError(undefined);
              }}
              empty={budgets?.length ? 'Every budget is used up.' : 'No budgets yet. Add one in Budget.'}
            />
          )}
          {!!budgetError && (
            <Text accessibilityRole="alert" style={formStyles.error}>
              {budgetError}
            </Text>
          )}
          <View>
            <AuthField
              ref={amountRef}
              label="Amount (Nu.)"
              placeholder="0.00"
              value={amount}
              onChangeText={(v) => {
                setAmount(v.replace(/[^0-9.]/g, ''));
                setError(undefined);
              }}
              error={error}
              keyboardType="numeric"
              maxLength={12}
              inputStyle={formStyles.curved}
              returnKeyType="done"
              onFocus={() => track(amountRef)}
            />
            {/* Fills in the most that can be paid, level with the box's label. */}
            {most > 0 && (
              <Pressable
                style={styles.fillBtn}
                onPress={() => {
                  setAmount(String(most));
                  setError(undefined);
                }}
                hitSlop={8}
                accessibilityRole="button">
                <Text style={styles.link}>Use {money(most)}</Text>
              </Pressable>
            )}
          </View>
          {/* Paying a debt moves money out of an account, and being repaid moves it into one. */}
          {!isGoal && (
            <PickRow
              label={entry?.kind === 'owe' ? 'Paid from (optional)' : 'Received in (optional)'}
              items={accounts?.map((x) => ({ key: x.id, label: x.name, icon: 'business', color: BANK_COLOR })) ?? null}
              selected={accountId}
              onSelect={(key) => setAccountId(key ?? undefined)}
              optional
              empty="No bank accounts yet. Add one in Profile."
            />
          )}
          {!!saveError && (
            <Text accessibilityRole="alert" style={formStyles.error}>
              {saveError}
            </Text>
          )}
          <AuthButton
            label={isGoal ? 'Add money' : 'Record payment'}
            onPress={submit}
            busy={saving}
            style={formStyles.curved}
          />
        </>
      )}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.bg },
  // The last card's 12 margin adds to this, giving the 24 above the dock that Home has.
  scroll: { paddingHorizontal: 20, paddingBottom: 12 },
  flex: { flex: 1 },

  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
  },
  title: { fontSize: 26, fontWeight: '700', color: Colors.text },
  subtitle: { fontSize: 13, color: Colors.muted },
  addBtn: {
    height: 40,
    paddingLeft: 12,
    paddingRight: 16,
    borderRadius: 20,
    backgroundColor: Colors.purple,
    flexDirection: 'row',
    gap: 4,
    alignItems: 'center',
  },
  addText: { color: '#fff', fontSize: 14, fontWeight: '600' },


  segment: {
    flexDirection: 'row',
    backgroundColor: Colors.bg,
    borderRadius: 12,
    padding: 4,
  },
  tabs: { backgroundColor: Colors.card, marginTop: 16, padding: 0 },
  tabItem: { paddingVertical: 12, borderRadius: 12 },
  segItem: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 8,
  },
  segActive: { backgroundColor: Colors.purple },
  segText: { fontSize: 14, color: Colors.muted, fontWeight: '500' },
  segTextActive: { color: '#fff', fontWeight: '600' },

  list: { marginTop: 16 },

  card: {
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    gap: 16,
  },
  cardDone: { opacity: 0.65 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tile: {
    width: 48,
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  initial: { fontSize: 18, fontWeight: '700' },
  cardName: { fontSize: 16, fontWeight: '600', color: Colors.text },
  cardSub: { fontSize: 12, color: Colors.muted },
  overdue: { color: Colors.red, fontWeight: '600' },
  pct: { fontSize: 18, fontWeight: '700', color: Colors.text },
  track: {
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.track,
    overflow: 'hidden',
  },
  fill: { height: 8, borderRadius: 4 },
  cardBottom: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  amount: { fontSize: 20, fontWeight: '700', color: Colors.text },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: `${Colors.lightPurple}66`,
    backgroundColor: Colors.tint,
  },
  pillText: { color: Colors.purple, fontWeight: '600', fontSize: 13 },

  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.4 },

  skeletonSummary: { marginTop: 12 },
  skeletonCard: { marginTop: 16 },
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

  // Forms match the ones in Budget and Accounts: same label, spacing and icon grid.
  field: { marginBottom: 20 },
  kindSwitch: { marginBottom: 20 },
  fieldLabel: {
    fontSize: 14,
    lineHeight: 16,
    fontWeight: '500',
    color: Colors.text,
  },
  dueHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  link: {
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '700',
    color: Colors.purple,
  },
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
  datePlaceholder: { color: Colors.muted },
  messageBox: { height: 96, paddingVertical: 12, textAlignVertical: 'top' },
  calendarBack: { alignSelf: 'center', paddingVertical: 12 },
  fillBtn: { position: 'absolute', top: 0, right: 0 },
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
