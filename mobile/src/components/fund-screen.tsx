import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { ComponentProps, useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppIcon } from '@/components/app-icon';
import { EmptyState } from '@/components/empty-state';
import { Skeleton, SkeletonGroup } from '@/components/skeleton';
import { SUMMARY_HEIGHT, SummaryCard } from '@/components/summary-card';
import { Colors } from '@/constants/theme';
import { call, isSessionError } from '@/utils/authed-api';
import { formatNu } from '@/utils/format';
import { FUND_NAMES, FundBudget, monthsOf, round2, Spending } from '@/utils/funds';
import { Move } from '@/utils/moves';
import { currentSession, rememberedToken } from '@/utils/session';

type IconName = ComponentProps<typeof Ionicons>['name'];

type Budget = FundBudget & { name: string; icon: string; color: string };

export type FundKey = 'emergency' | 'personal' | 'family';

// Each fund is the budget with this name; whatever is not spent from it each month stays in it.
const FUNDS: Record<FundKey, { title: string; budgetName: string; match: RegExp; icon: IconName; color: string }> = {
  emergency: { title: 'Emergency fund', budgetName: 'Emergency fund', match: FUND_NAMES.emergency, icon: 'shield-checkmark', color: Colors.green },
  personal: { title: 'Personal saving', budgetName: 'Personal saving', match: FUND_NAMES.personal, icon: 'wallet', color: Colors.purple },
  family: { title: 'Family support', budgetName: 'Family support', match: FUND_NAMES.family, icon: 'people', color: Colors.pink },
};

const money = (amount: number) => formatNu(amount, Number.isInteger(amount) ? 0 : 2);

/** One fund's page: what is left unspent in the budget that carries its name. */
export function FundScreen({ fund: key }: { fund: FundKey }) {
  // null until the budgets have loaded.
  const [budgets, setBudgets] = useState<Budget[] | null>(null);
  const [spending, setSpending] = useState<Spending[]>([]);
  const [moves, setMoves] = useState<Move[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        const token = currentSession()?.token ?? (await rememberedToken());
        if (cancelled) return;
        if (!token) return router.replace('/');
        // All are needed for a true figure, so none is shown without the others.
        const [result, saved, moved] = await Promise.all([
          call<{ budgets: Budget[] }>('/api/budgets'),
          call<{ transactions: Spending[] }>('/api/transactions'),
          call<{ moves: Move[] }>('/api/moves'),
        ]);
        if (cancelled) return;
        if (result.ok && saved.ok && moved.ok) {
          setMoves(moved.data.moves);
          setBudgets(result.data.budgets);
          setSpending(saved.data.transactions);
          setLoadError(null);
        } else {
          const failed = !result.ok ? result : !saved.ok ? saved : !moved.ok ? moved : null;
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

  const fund = FUNDS[key];
  const budget = budgets?.find((b) => fund.match.test(b.name));
  const now = new Date();
  const months = budget ? monthsOf(budget, spending, moves, now) : [];
  const setAside = round2(months.reduce((sum, m) => sum + m.has, 0));
  const takenOut = round2(months.reduce((sum, m) => sum + m.spent + m.out, 0));
  const net = round2(setAside - takenOut);
  const usedPct = setAside > 0 ? Math.round((takenOut / setAside) * 100) : 0;
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysLeft = daysInMonth - now.getDate() + 1;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View style={styles.heading}>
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
            <Skeleton height={SUMMARY_HEIGHT} radius={12} style={styles.skeletonSummary} />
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
            <SummaryCard
              label="Total Unspent"
              amount={money(net)}
              sub={`of ${money(setAside)} set aside`}
              badge={{ value: `${usedPct}%`, word: 'used' }}
              progress={usedPct}
              over={usedPct >= 100}
              stats={[
                { label: 'Taken out', value: money(takenOut) },
                { label: 'Each month', value: money(budget.limit) },
                { label: 'Months', value: String(months.length) },
              ]}
            />

            <View style={styles.sectionRow}>
              <Text style={styles.sectionTitle}>Months</Text>
              <Text style={styles.sectionSub}>What you set aside, spent and kept each month</Text>
            </View>

            {months.map((m) => {
              const pct = m.has > 0 ? Math.round(((m.spent + m.out) / m.has) * 100) : 0;
              const color = statusColor(pct, budget.color);
              return (
                <View key={m.label} style={styles.item}>
                  <View style={styles.itemTop}>
                    <View
                      style={[styles.itemIcon, { backgroundColor: `${budget.color}22`, borderColor: `${budget.color}33` }]}>
                      <AppIcon name={budget.icon as IconName} size={22} color={budget.color} />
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
                        of {money(m.has)} · {m.net >= 0 ? `${money(m.net)} kept` : `over by ${money(-m.net)}`}
                      </Text>
                      {m.in > 0 && <Text style={styles.itemSub}>{money(m.in)} moved in</Text>}
                      {m.out > 0 && <Text style={styles.itemSub}>{money(m.out)} moved out</Text>}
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

// The same look as the Budget tab's item cards.
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.bg },
  scroll: { paddingHorizontal: 20, paddingBottom: 24 },
  flex: { flex: 1 },
  pressed: { opacity: 0.7 },

  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 },
  heading: { flex: 1 },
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


  sectionRow: { marginTop: 24, marginBottom: 12 },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: Colors.text },
  sectionSub: { fontSize: 12, lineHeight: 16, color: Colors.muted, marginTop: 4 },

  item: {
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 16,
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
