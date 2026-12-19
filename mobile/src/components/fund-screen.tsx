import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { ComponentProps, useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/empty-state';
import { Skeleton, SkeletonGroup } from '@/components/skeleton';
import { Colors } from '@/constants/theme';
import { call, isSessionError } from '@/utils/authed-api';
import { SHORT_MONTHS } from '@/utils/date';
import { formatNu } from '@/utils/format';
import { currentSession, rememberedToken } from '@/utils/session';

type IconName = ComponentProps<typeof Ionicons>['name'];

type Budget = { id: string; name: string; icon: string; color: string; limit: number; createdAt: string };

/** The part of a saved transaction this page needs. */
type Spending = { type: 'income' | 'expense'; amount: number; date: string; budgetId?: string | null };

export type FundKey = 'emergency' | 'personal' | 'family';

// Each fund is the budget with this name; whatever is not spent from it each month stays in it.
const FUNDS: Record<FundKey, { title: string; budgetName: string; match: RegExp; icon: IconName; color: string }> = {
  emergency: { title: 'Emergency fund', budgetName: 'Emergency fund', match: /emergency/i, icon: 'shield-checkmark', color: Colors.green },
  personal: { title: 'Personal saving', budgetName: 'Personal saving', match: /personal/i, icon: 'wallet', color: Colors.purple },
  family: { title: 'Family support', budgetName: 'Family support', match: /family/i, icon: 'people', color: Colors.pink },
};

const money = (amount: number) => formatNu(amount, Number.isInteger(amount) ? 0 : 2);
const round2 = (amount: number) => Math.round(amount * 100) / 100;

type Month = { label: string; limit: number; spent: number; net: number; current: boolean };

const monthKey = (year: number, month: number) => `${year}-${String(month + 1).padStart(2, '0')}`;

/**
 * One row per month, newest first, from the month the budget was made (or its earliest expense, if
 * that is older) up to this one. A month's spent is the expenses filed under this budget that are dated
 * in it; the monthly limit is set aside every month.
 */
function monthsOf(budget: Budget, spending: Spending[], now: Date): Month[] {
  const spentIn = new Map<string, number>();
  for (const t of spending) {
    if (t.type !== 'expense' || t.budgetId !== budget.id) continue;
    const key = t.date.slice(0, 7);
    spentIn.set(key, round2((spentIn.get(key) ?? 0) + t.amount));
  }

  const made = new Date(budget.createdAt);
  let first = made.getFullYear() * 12 + made.getMonth();
  for (const key of spentIn.keys()) {
    first = Math.min(first, Number(key.slice(0, 4)) * 12 + Number(key.slice(5)) - 1);
  }
  const last = now.getFullYear() * 12 + now.getMonth();

  const rows: Month[] = [];
  for (let m = last; m >= Math.min(first, last); m--) {
    const year = Math.floor(m / 12);
    const month = m % 12;
    const spent = spentIn.get(monthKey(year, month)) ?? 0;
    rows.push({
      label: `${SHORT_MONTHS[month]} ${year}`,
      limit: budget.limit,
      spent,
      net: round2(budget.limit - spent),
      current: m === last,
    });
  }
  return rows;
}

/** One fund's page: what is left unspent in the budget that carries its name. */
export function FundScreen({ fund: key }: { fund: FundKey }) {
  // null until the budgets have loaded.
  const [budgets, setBudgets] = useState<Budget[] | null>(null);
  const [spending, setSpending] = useState<Spending[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        const token = currentSession()?.token ?? (await rememberedToken());
        if (cancelled) return;
        if (!token) return router.replace('/');
        // Both are needed for a true figure, so neither is shown without the other.
        const [result, saved] = await Promise.all([
          call<{ budgets: Budget[] }>('/api/budgets'),
          call<{ transactions: Spending[] }>('/api/transactions'),
        ]);
        if (cancelled) return;
        if (result.ok && saved.ok) {
          setBudgets(result.data.budgets);
          setSpending(saved.data.transactions);
          setLoadError(null);
        } else {
          const failed = !result.ok ? result : !saved.ok ? saved : null;
          if (failed && !isSessionError(failed.code)) setLoadError(failed.message);
        }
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

  const back = () => (router.canGoBack() ? router.back() : router.replace('/home'));

  const fund = FUNDS[key];
  const budget = budgets?.find((b) => fund.match.test(b.name));
  const now = new Date();
  const months = budget ? monthsOf(budget, spending, now) : [];
  const setAside = round2(months.reduce((sum, m) => sum + m.limit, 0));
  const takenOut = round2(months.reduce((sum, m) => sum + m.spent, 0));
  const net = round2(setAside - takenOut);
  const usedPct = setAside > 0 ? Math.round((takenOut / setAside) * 100) : 0;
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysLeft = daysInMonth - now.getDate() + 1;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Pressable
            style={({ pressed }) => [styles.back, pressed && styles.pressed]}
            onPress={back}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Go back">
            <Ionicons name="chevron-back" size={24} color={Colors.text} />
          </Pressable>
          <View>
            <Text style={styles.title} accessibilityRole="header">
              {fund.title}
            </Text>
            <Text style={styles.subtitle}>
              {FULL_MONTHS[now.getMonth()]} {now.getFullYear()}
            </Text>
          </View>
        </View>

        {budgets === null && !loadError && (
          <SkeletonGroup label={`Loading ${fund.title.toLowerCase()}`}>
            <Skeleton height={152} radius={16} style={styles.skeletonSummary} />
            {[0, 1].map((i) => (
              <Skeleton key={i} height={156} radius={20} style={styles.skeletonItem} />
            ))}
          </SkeletonGroup>
        )}

        {loadError && (
          <View style={styles.error} accessibilityRole="alert">
            <Ionicons name="cloud-offline-outline" size={20} color={Colors.red} />
            <Text style={styles.errorText}>{loadError}</Text>
            <Pressable onPress={retry} hitSlop={12} accessibilityRole="button">
              <Text style={styles.retry}>Try again</Text>
            </Pressable>
          </View>
        )}

        {budgets && !budget && (
          <View style={styles.emptyWrap}>
            <EmptyState
              icon={fund.icon}
              title={`No ${fund.title.toLowerCase()} budget yet`}
              text={`Add a budget called “${fund.budgetName}” and whatever you do not spend from it each month is kept here.`}
              action="Create the budget"
              onPress={() => router.navigate('/budget')}
            />
          </View>
        )}

        {budget && (
          <>
            {/* Summary */}
            <View style={styles.summary}>
              <View style={styles.summaryTop}>
                <View>
                  <Text style={styles.summaryLabel}>Total Unspent</Text>
                  <Text style={styles.summaryAmount}>{money(net)}</Text>
                  <Text style={styles.summaryOf}>of {money(setAside)} set aside</Text>
                </View>
                <View style={styles.pctBadge}>
                  <Text style={styles.pctText}>{usedPct}%</Text>
                  <Text style={styles.pctSub}>used</Text>
                </View>
              </View>

              <View style={styles.summaryBar}>
                <View
                  style={[
                    styles.summaryFill,
                    { width: `${Math.min(usedPct, 100)}%`, backgroundColor: usedPct >= 100 ? '#FF8A8F' : '#fff' },
                  ]}
                />
              </View>

              <View style={styles.summaryStats}>
                <View style={styles.stat}>
                  <Text style={styles.statLabel}>Taken out</Text>
                  <Text style={styles.statValue}>{money(takenOut)}</Text>
                </View>
                <View style={styles.statDivider} />
                <View style={styles.stat}>
                  <Text style={styles.statLabel}>Each month</Text>
                  <Text style={styles.statValue}>{money(budget.limit)}</Text>
                </View>
                <View style={styles.statDivider} />
                <View style={styles.stat}>
                  <Text style={styles.statLabel}>Months</Text>
                  <Text style={styles.statValue}>{months.length}</Text>
                </View>
              </View>
            </View>

            <View style={styles.sectionRow}>
              <Text style={styles.sectionTitle}>Months</Text>
            </View>

            {months.map((m) => {
              const pct = m.limit > 0 ? Math.round((m.spent / m.limit) * 100) : 0;
              const color = statusColor(pct, budget.color);
              return (
                <View key={m.label} style={styles.item}>
                  <View style={styles.itemTop}>
                    <View
                      style={[styles.itemIcon, { backgroundColor: `${budget.color}22`, borderColor: `${budget.color}33` }]}>
                      <Ionicons name={budget.icon as IconName} size={22} color={budget.color} />
                    </View>
                    <View style={styles.flex}>
                      <Text style={styles.itemName} numberOfLines={1}>
                        {m.label}
                      </Text>
                      <Text style={styles.itemSub}>
                        {m.current ? `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left` : 'Month ended'}
                      </Text>
                    </View>
                    <Text style={[styles.itemPct, { color }]}>{pct}%</Text>
                  </View>
                  <View style={styles.track}>
                    <View style={[styles.fill, { width: `${Math.min(Math.max(pct, 0), 100)}%`, backgroundColor: color }]} />
                  </View>
                  <View style={styles.itemBottom}>
                    <View style={styles.flex}>
                      <Text style={styles.itemSpent}>{money(m.spent)}</Text>
                      <Text style={[styles.itemSub, m.net < 0 && { color: Colors.red }]}>
                        of {money(m.limit)} · {m.net >= 0 ? `${money(m.net)} kept` : `over by ${money(-m.net)}`}
                      </Text>
                    </View>
                  </View>
                </View>
              );
            })}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const FULL_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function statusColor(pct: number, base: string) {
  if (pct >= 100) return Colors.red;
  if (pct >= 80) return Colors.orange;
  return base;
}

// The same look as the Budget tab: its summary card and its item cards.
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.bg },
  scroll: { paddingHorizontal: 20, paddingBottom: 24 },
  flex: { flex: 1 },
  pressed: { opacity: 0.7 },

  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 },
  back: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  title: { fontSize: 26, fontWeight: '700', color: Colors.text },
  subtitle: { fontSize: 13, color: Colors.muted },

  skeletonSummary: { marginTop: 12 },
  skeletonItem: { marginTop: 12 },
  emptyWrap: { marginTop: 16 },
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
  summaryAmount: { color: '#fff', fontSize: 22, fontWeight: '700' },
  summaryOf: { color: 'rgba(255,255,255,0.75)', fontSize: 11 },
  pctBadge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pctText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  pctSub: { color: 'rgba(255,255,255,0.8)', fontSize: 9 },
  summaryBar: {
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.25)',
    marginTop: 12,
    overflow: 'hidden',
  },
  summaryFill: { height: 8, borderRadius: 4 },
  summaryStats: { flexDirection: 'row', marginTop: 12, alignItems: 'center' },
  stat: { flex: 1, alignItems: 'center' },
  statLabel: { color: 'rgba(255,255,255,0.75)', fontSize: 10 },
  statValue: { color: '#fff', fontSize: 13, fontWeight: '600' },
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
  itemSub: { fontSize: 12, color: Colors.muted },
  itemPct: { fontSize: 18, fontWeight: '700' },
  track: { height: 8, borderRadius: 4, backgroundColor: Colors.track, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  itemBottom: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  itemSpent: { fontSize: 20, fontWeight: '700', color: Colors.text },
});
