import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { ComponentProps, useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthButton, AuthField, InputRef } from '@/components/auth-form';
import { FormSheet, formStyles } from '@/components/form-sheet';
import { Skeleton, SkeletonGroup } from '@/components/skeleton';
import { Colors } from '@/constants/theme';
import { api } from '@/utils/api';
import { confirm } from '@/utils/confirm';
import { formatNu } from '@/utils/format';
import { currentSession, forgetToken, rememberedToken } from '@/utils/session';

type IconName = ComponentProps<typeof Ionicons>['name'];

type Budget = {
  id: string;
  name: string;
  icon: IconName;
  color: string;
  limit: number;
  /** Nothing records spending yet, so every budget reads as untouched. */
  spent: number;
};

/** A budget as the server stores it: the limit and how it looks, with nothing spent. */
type ServerBudget = Omit<Budget, 'icon' | 'spent'> & { icon: string };

type BudgetInput = { name: string; limit: number; icon: IconName; color: string };

const fromServer = (b: ServerBudget): Budget => ({ ...b, icon: b.icon as IconName, spent: 0 });

const isSessionError = (code: string) => code === 'invalid_session' || code === 'no_session';

async function signOut() {
  await forgetToken();
  router.replace('/');
}

const ICON_OPTIONS: { icon: IconName; color: string }[] = [
  // Personal spending.
  { icon: 'person', color: Colors.purple },
  { icon: 'car', color: Colors.lightPurple },
  { icon: 'restaurant', color: Colors.pink },
  // Personal spending.
  { icon: 'wallet', color: Colors.orange },
  // Utility bills, then subscriptions.
  { icon: 'bulb', color: Colors.green },
  { icon: 'card', color: '#2F80ED' },
  // Emergency fund.
  { icon: 'shield-checkmark', color: Colors.red },
  { icon: 'flag', color: '#E0577A' },
  // Phone and internet.
  { icon: 'wifi', color: '#1BA3B8' },
  { icon: 'home', color: '#C2793B' },
];

const ICON_PER_ROW = 5;

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function statusColor(pct: number, base: string) {
  if (pct >= 100) return Colors.red;
  if (pct >= 80) return Colors.orange;
  return base;
}

function ProgressBar({ pct, color, height = 8 }: { pct: number; color: string; height?: number }) {
  return (
    <View style={[styles.track, { height, borderRadius: height / 2 }]}>
      <View
        style={{
          width: `${Math.min(Math.max(pct, 0), 100)}%`,
          height,
          borderRadius: height / 2,
          backgroundColor: color,
        }}
      />
    </View>
  );
}

export default function BudgetScreen() {
  // null until the first fetch finishes.
  const [budgets, setBudgets] = useState<Budget[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState<Budget | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        const token = currentSession()?.token ?? (await rememberedToken());
        if (cancelled) return;
        if (!token) return router.replace('/');

        const result = await api<{ budgets: ServerBudget[] }>('/api/budgets', { token });
        if (cancelled) return;
        if (result.ok) {
          setBudgets(result.data.budgets.map(fromServer));
          setLoadError(null);
        } else if (isSessionError(result.code)) await signOut();
        else setLoadError(result.message);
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

  const now = new Date();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysLeft = daysInMonth - now.getDate() + 1;

  const { totalLimit, totalSpent } = useMemo(
    () => ({
      totalLimit: (budgets ?? []).reduce((sum, b) => sum + b.limit, 0),
      totalSpent: (budgets ?? []).reduce((sum, b) => sum + b.spent, 0),
    }),
    [budgets],
  );
  const left = totalLimit - totalSpent;
  const usedPct = totalLimit > 0 ? Math.round((totalSpent / totalLimit) * 100) : 0;
  const perDay = left > 0 ? left / daysLeft : 0;

  const openAdd = () => {
    // Adding to a list that has not loaded would hide what is already there.
    if (!budgets) return;
    setEditing(null);
    setFormKey((k) => k + 1);
    setFormOpen(true);
  };
  const openEdit = (b: Budget) => {
    setEditing(b);
    setFormKey((k) => k + 1);
    setFormOpen(true);
  };

  // Each of these resolves to an error message, or null once the server has the change.
  const save = async (data: BudgetInput): Promise<string | null> => {
    const token = currentSession()?.token;
    if (!token) return 'Sign in again to save.';
    const result = editing
      ? await api<{ budget: ServerBudget }>(`/api/budgets/${editing.id}`, { method: 'PATCH', body: data, token })
      : await api<{ budget: ServerBudget }>('/api/budgets', { body: data, token });
    if (!result.ok) {
      if (isSessionError(result.code)) await signOut();
      return result.message;
    }
    const saved = fromServer(result.data.budget);
    setBudgets((list) =>
      editing ? (list ?? []).map((b) => (b.id === saved.id ? saved : b)) : [...(list ?? []), saved],
    );
    setFormOpen(false);
    return null;
  };

  const remove = async (): Promise<string | null> => {
    const token = currentSession()?.token;
    if (!editing || !token) return 'Sign in again to delete.';
    const target = editing;
    const result = await api<null>(`/api/budgets/${target.id}`, { method: 'DELETE', token });
    // Already gone on the server is as good as deleted.
    if (!result.ok && result.code !== 'budget_not_found') {
      if (isSessionError(result.code)) await signOut();
      return result.message;
    }
    setBudgets((list) => (list ?? []).filter((b) => b.id !== target.id));
    setFormOpen(false);
    return null;
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>Budget</Text>
            <Text style={styles.subtitle}>
              {MONTHS[now.getMonth()]} {now.getFullYear()}
            </Text>
          </View>
          <Pressable
            style={[styles.addBtn, !budgets && styles.disabled]}
            onPress={openAdd}
            disabled={!budgets}
            accessibilityRole="button"
            accessibilityLabel="Add budget"
            accessibilityState={{ disabled: !budgets }}>
            <Ionicons name="add" size={20} color="#fff" />
            <Text style={styles.addText}>Add</Text>
          </Pressable>
        </View>

        {budgets === null && !loadError && <BudgetsSkeleton />}

        {loadError && (
          <View style={styles.error} accessibilityRole="alert">
            <Ionicons name="cloud-offline-outline" size={20} color={Colors.red} />
            <Text style={styles.errorText}>{loadError}</Text>
            <Pressable onPress={retry} hitSlop={12} accessibilityRole="button">
              <Text style={styles.retry}>Try again</Text>
            </Pressable>
          </View>
        )}

        {budgets && (
          <>
            {/* Summary */}
            <View style={styles.summary}>
              <View style={styles.summaryTop}>
                <View>
                  <Text style={styles.summaryLabel}>Total Spent</Text>
                  <Text style={styles.summaryAmount}>{formatNu(totalSpent)}</Text>
                  <Text style={styles.summaryOf}>of {formatNu(totalLimit)} budget</Text>
                </View>
                <View style={styles.pctBadge}>
                  <Text style={styles.pctText}>{usedPct}%</Text>
                  <Text style={styles.pctSub}>used</Text>
                </View>
              </View>

              <View style={styles.summaryBar}>
                <View
                  style={{
                    width: `${Math.min(usedPct, 100)}%`,
                    height: 8,
                    borderRadius: 4,
                    backgroundColor: usedPct >= 100 ? '#FF8A8F' : '#fff',
                  }}
                />
              </View>

              <View style={styles.summaryStats}>
                <View style={styles.stat}>
                  <Text style={styles.statLabel}>{left >= 0 ? 'Left to spend' : 'Over budget'}</Text>
                  <Text style={styles.statValue}>{formatNu(Math.abs(left))}</Text>
                </View>
                <View style={styles.statDivider} />
                <View style={styles.stat}>
                  <Text style={styles.statLabel}>Daily allowance</Text>
                  <Text style={styles.statValue}>{formatNu(perDay)}</Text>
                </View>
                <View style={styles.statDivider} />
                <View style={styles.stat}>
                  <Text style={styles.statLabel}>Days left</Text>
                  <Text style={styles.statValue}>{daysLeft}</Text>
                </View>
              </View>
            </View>

            {/* Categories */}
            <View style={styles.sectionRow}>
              <Text style={styles.sectionTitle}>Categories</Text>
            </View>

            {budgets.length === 0 && <EmptyBudgets onAdd={openAdd} />}

            {budgets.map((b) => {
              const pct = b.limit > 0 ? Math.round((b.spent / b.limit) * 100) : 0;
              const color = statusColor(pct, b.color);
              const remaining = b.limit - b.spent;
              return (
                <View key={b.id} style={styles.item}>
                  <View style={styles.itemTop}>
                    <View style={[styles.itemIcon, { backgroundColor: `${b.color}22`, borderColor: `${b.color}33` }]}>
                      <Ionicons name={b.icon} size={22} color={b.color} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.itemName} numberOfLines={1}>
                        {b.name}
                      </Text>
                      <Text style={styles.itemSub}>
                        {MONTHS[now.getMonth()]} · {daysLeft} {daysLeft === 1 ? 'day' : 'days'} left
                      </Text>
                    </View>
                    <Text style={[styles.itemPct, { color }]}>{pct}%</Text>
                  </View>
                  <ProgressBar pct={pct} color={color} />
                  <View style={styles.itemBottom}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.itemSpent}>{formatNu(b.spent)}</Text>
                      <Text style={[styles.itemSub, remaining < 0 && { color: Colors.red }]}>
                        of {formatNu(b.limit)} ·{' '}
                        {remaining >= 0 ? `${formatNu(remaining)} left` : `over by ${formatNu(-remaining)}`}
                      </Text>
                    </View>
                    <Pressable
                      style={styles.editBtn}
                      onPress={() => openEdit(b)}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={`Edit ${b.name} budget`}>
                      <Ionicons name="create-outline" size={16} color={Colors.purple} />
                      <Text style={styles.editText}>Edit</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </>
        )}
      </ScrollView>

      <BudgetForm
        key={formKey}
        visible={formOpen}
        editing={editing}
        onClose={() => setFormOpen(false)}
        onSave={save}
        onDelete={remove}
      />
    </SafeAreaView>
  );
}

function EmptyBudgets({ onAdd }: { onAdd: () => void }) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Ionicons name="pie-chart" size={32} color={Colors.purple} />
      </View>
      <Text style={styles.emptyTitle}>No budgets yet</Text>
      <Text style={styles.emptySub}>
        Set a monthly limit for a category like Food or Transport, and see how much is left.
      </Text>
      <Pressable
        style={({ pressed }) => [styles.emptyButton, pressed && styles.pressed]}
        onPress={onAdd}
        accessibilityRole="button"
        accessibilityLabel="Create your first budget">
        <Ionicons name="add" size={18} color="#fff" />
        <Text style={styles.emptyButtonText}>Create your first budget</Text>
      </Pressable>
    </View>
  );
}

// Stands in for the summary and the list while they are fetched.
function BudgetsSkeleton() {
  return (
    <SkeletonGroup label="Loading budgets">
      <Skeleton height={140} radius={16} style={styles.skeletonSummary} />
      {[0, 1].map((i) => (
        <Skeleton key={i} height={136} radius={20} style={styles.skeletonItem} />
      ))}
    </SkeletonGroup>
  );
}

function BudgetForm({
  visible,
  editing,
  onClose,
  onSave,
  onDelete,
}: {
  visible: boolean;
  editing: Budget | null;
  onClose: () => void;
  /** Resolves to an error message, or null once the server has it. */
  onSave: (data: BudgetInput) => Promise<string | null>;
  onDelete: () => Promise<string | null>;
}) {
  const [name, setName] = useState(editing?.name ?? '');
  const [limit, setLimit] = useState(editing ? String(editing.limit) : '');
  const [iconIdx, setIconIdx] = useState(() => {
    const i = ICON_OPTIONS.findIndex((o) => o.icon === editing?.icon);
    return i >= 0 ? i : 0;
  });
  const [errors, setErrors] = useState<{ name?: string; limit?: string }>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const nameRef = useRef<InputRef>(null);
  const limitRef = useRef<InputRef>(null);

  // One request at a time, and the form stays open with the reason if the server refuses.
  const send = async (request: () => Promise<string | null>) => {
    if (saving) return;
    setSaveError(null);
    setSaving(true);
    const problem = await request();
    setSaving(false);
    setSaveError(problem);
  };

  const submit = () => {
    const amount = Math.round(Number(limit) * 100) / 100;
    const next: typeof errors = {};
    if (!name.trim()) next.name = 'Enter a category name.';
    if (!Number.isFinite(amount) || amount <= 0) next.limit = 'Enter a limit greater than 0.';

    setErrors(next);
    if (next.name) nameRef.current?.focus();
    else if (next.limit) limitRef.current?.focus();
    else {
      const opt = ICON_OPTIONS[iconIdx];
      send(() => onSave({ name: name.trim(), limit: amount, icon: opt.icon, color: opt.color }));
    }
  };

  const askDelete = () =>
    confirm('Delete budget', `Remove the ${editing?.name} budget?`, 'Delete', () => send(onDelete));

  return (
    <FormSheet visible={visible} onClose={onClose} title={editing ? 'Edit budget' : 'New budget'}>
      {(track) => (
        <>
          <AuthField
            ref={nameRef}
            label="Category"
            placeholder="e.g. Groceries"
            value={name}
            onChangeText={(v) => {
              setName(v);
              setErrors((e) => ({ ...e, name: undefined }));
            }}
            error={errors.name}
            maxLength={24}
            inputStyle={formStyles.curved}
            returnKeyType="next"
            onSubmitEditing={() => limitRef.current?.focus()}
            onFocus={() => track(nameRef)}
          />

          <AuthField
            ref={limitRef}
            label="Monthly limit (Nu.)"
            placeholder="0.00"
            value={limit}
            onChangeText={(v) => {
              setLimit(v.replace(/[^0-9.]/g, ''));
              setErrors((e) => ({ ...e, limit: undefined }));
            }}
            error={errors.limit}
            keyboardType="numeric"
            maxLength={12}
            inputStyle={formStyles.curved}
            // Done only closes the keyboard; saving happens from the button alone.
            returnKeyType="done"
            onFocus={() => track(limitRef)}
          />

          <View style={styles.iconField}>
            <Text style={styles.iconLabel}>Icon</Text>
            <View style={styles.iconGrid}>
              {/* Rows of five, each spread edge to edge, so the columns line up with the boxes above. */}
              {[0, ICON_PER_ROW].map((start) => (
                <View key={start} style={styles.iconRow}>
                  {ICON_OPTIONS.slice(start, start + ICON_PER_ROW).map((o, j) => {
                    const i = start + j;
                    return (
                      <Pressable
                        key={o.icon}
                        onPress={() => setIconIdx(i)}
                        style={[
                          styles.iconOption,
                          { backgroundColor: `${o.color}22` },
                          i === iconIdx && { borderColor: o.color },
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel={`${o.icon} icon`}
                        accessibilityState={{ selected: i === iconIdx }}>
                        <Ionicons name={o.icon} size={24} color={o.color} />
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </View>
          </View>

          {!!saveError && (
            <Text accessibilityRole="alert" style={formStyles.error}>
              {saveError}
            </Text>
          )}

          <View style={styles.actions}>
            {editing && (
              <Pressable
                style={({ pressed }) => [styles.deleteBtn, (pressed || saving) && styles.pressed]}
                onPress={askDelete}
                disabled={saving}
                accessibilityRole="button"
                accessibilityLabel="Delete budget">
                <Ionicons name="trash-outline" size={20} color={Colors.red} />
              </Pressable>
            )}
            <AuthButton
              label={editing ? 'Save changes' : 'Add budget'}
              onPress={submit}
              busy={saving}
              style={[formStyles.curved, styles.saveBtn]}
            />
          </View>
        </>
      )}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.bg },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.4 },
  // The last card adds its own 12 below, so this totals the 24 that Home leaves above the dock.
  scroll: { paddingHorizontal: 20, paddingBottom: 12 },

  skeletonSummary: { marginTop: 12 },
  skeletonItem: { marginTop: 12 },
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
  retry: { fontSize: 13, fontWeight: '700', color: Colors.purple },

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
    marginTop: 12,
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 16,
    backgroundColor: Colors.purple,
    shadowColor: Colors.purple,
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  summaryTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  summaryLabel: { color: 'rgba(255,255,255,0.8)', fontSize: 12 },
  summaryAmount: { color: '#fff', fontSize: 22, fontWeight: '700', marginTop: 0 },
  summaryOf: { color: 'rgba(255,255,255,0.75)', fontSize: 11, marginTop: 0 },
  pctBadge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pctText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  pctSub: { color: 'rgba(255,255,255,0.8)', fontSize: 9, marginTop: 0 },
  summaryBar: {
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.25)',
    marginTop: 12,
    overflow: 'hidden',
  },
  summaryStats: { flexDirection: 'row', marginTop: 12, alignItems: 'center' },
  stat: { flex: 1, alignItems: 'center' },
  statLabel: { color: 'rgba(255,255,255,0.75)', fontSize: 10 },
  statValue: { color: '#fff', fontSize: 13, fontWeight: '600', marginTop: 0 },
  statDivider: { width: 1, height: 24, backgroundColor: 'rgba(255,255,255,0.25)' },

  sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 24, marginBottom: 12 },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: Colors.text },

  item: {
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 20,
    padding: 16,
    marginBottom: 12,
    gap: 16,
  },
  itemTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  itemIcon: { width: 48, height: 48, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  itemName: { fontSize: 16, fontWeight: '600', color: Colors.text },
  itemSub: { fontSize: 12, color: Colors.muted, marginTop: 0 },
  itemPct: { fontSize: 18, fontWeight: '700' },
  itemBottom: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  itemSpent: { fontSize: 20, fontWeight: '700', color: Colors.text },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 1000,
    borderWidth: 1,
    borderColor: `${Colors.lightPurple}66`,
    backgroundColor: Colors.tint,
  },
  editText: { color: Colors.purple, fontWeight: '600', fontSize: 13 },
  track: { backgroundColor: Colors.track, overflow: 'hidden' },

  empty: {
    alignItems: 'center',
    paddingVertical: 32,
    paddingHorizontal: 24,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.card,
  },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderColor: `${Colors.purple}33`,
    backgroundColor: `${Colors.purple}1F`,
  },
  emptyTitle: { marginTop: 16, fontSize: 16, fontWeight: '700', color: Colors.text },
  emptySub: { marginTop: 8, fontSize: 13, lineHeight: 20, textAlign: 'center', color: Colors.muted },
  emptyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 40,
    marginTop: 24,
    paddingHorizontal: 20,
    borderRadius: 1000,
    backgroundColor: Colors.purple,
  },
  emptyButtonText: { fontSize: 13, fontWeight: '600', color: '#fff' },

  // Matches the label and spacing of AuthField, which the other boxes in the form use.
  iconField: { marginBottom: 20 },
  iconLabel: { fontSize: 14, lineHeight: 16, fontWeight: '500', color: Colors.text },
  iconGrid: { gap: 8, marginTop: 8 },
  iconRow: { flexDirection: 'row', justifyContent: 'space-between' },
  iconOption: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  actions: { flexDirection: 'row', gap: 12 },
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
