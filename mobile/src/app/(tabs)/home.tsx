import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { ComponentProps, useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { Account } from '@/components/accounts-section';
import { AppDrawer } from '@/components/app-drawer';
import { EmptyState } from '@/components/empty-state';
import { Skeleton, SkeletonGroup } from '@/components/skeleton';
import { TransactionCard } from '@/components/transaction-card';
import { SUMMARY_HEIGHT, SummaryCard } from '@/components/summary-card';
import { Colors } from '@/constants/theme';
import { call, isSessionError } from '@/utils/authed-api';
import { formatDate, fromIsoDay } from '@/utils/date';
import { formatNu } from '@/utils/format';
import { currentSession, rememberedToken } from '@/utils/session';

type IconName = ComponentProps<typeof Ionicons>['name'];

const PURPLE = '#4C3BB5';
const LIGHT_PURPLE = '#7C5CE0';
const TEXT = '#14142B';
const MUTED = '#7A7A90';
const BG = '#F7F4FC';

type Budget = { id: string; name: string; icon: string; color: string };
type Saved = {
  id: string;
  type: 'income' | 'expense';
  title: string;
  amount: number;
  category: string;
  date: string; // "yyyy-MM-dd"
  budgetId?: string | null;
  accountId?: string | null;
};

/** Up to this many spending slices are named; the rest are gathered under "Other". */
const MAX_SLICES = 4;
const SLICE_COLORS = [Colors.purple, Colors.pink, Colors.orange, Colors.green];

const money = (amount: number, decimals = 2) => formatNu(amount, decimals);
const round2 = (amount: number) => Math.round(amount * 100) / 100;

function greetingFor(hour: number) {
  if (hour < 12) return 'Good Morning';
  if (hour < 17) return 'Good Afternoon';
  return 'Good Evening';
}

type Slice = { name: string; amount: number; color: string };

function Donut({ slices, total }: { slices: Slice[]; total: number }) {
  const size = 128;
  const stroke = 16;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} style={{ transform: [{ rotate: '-90deg' }] }}>
        {slices.map((slice, i) => {
          const len = (slice.amount / total) * c;
          const start = (slices.slice(0, i).reduce((sum, x) => sum + x.amount, 0) / total) * c;
          return (
            <Circle
              key={slice.color}
              cx={size / 2}
              cy={size / 2}
              r={r}
              stroke={slice.color}
              strokeWidth={stroke}
              fill="none"
              // A small gap between slices, unless there is only one.
              strokeDasharray={`${Math.max(len - (slices.length > 1 ? 3 : 0), 0)} ${c}`}
              strokeDashoffset={-start}
            />
          );
        })}
      </Svg>
      <View style={styles.donutCenter}>
        <Text style={styles.donutAmount} numberOfLines={1} adjustsFontSizeToFit>
          {money(total, Number.isInteger(total) ? 0 : 2)}
        </Text>
        <Text style={styles.donutSub}>This Month</Text>
      </View>
    </View>
  );
}

export default function Index() {
  const [visible, setVisible] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  // null until the first fetch finishes.
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [budgets, setBudgets] = useState<Budget[] | null>(null);
  const [saved, setSaved] = useState<Saved[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const mask = 'Nu. ••••••';

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        const token = currentSession()?.token ?? (await rememberedToken());
        if (cancelled) return;
        if (!token) return router.replace('/');
        // All three are needed for the figures to agree with each other.
        const [a, b, t] = await Promise.all([
          call<{ accounts: Account[] }>('/api/accounts'),
          call<{ budgets: Budget[] }>('/api/budgets'),
          call<{ transactions: Saved[] }>('/api/transactions'),
        ]);
        if (cancelled) return;
        if (a.ok && b.ok && t.ok) {
          setAccounts(a.data.accounts);
          setBudgets(b.data.budgets);
          setSaved(t.data.transactions);
          setLoadError(null);
        } else {
          const failed = !a.ok ? a : !b.ok ? b : !t.ok ? t : null;
          // An ended session is already on its way to sign-in, so there is nothing to show here.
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

  const user = currentSession()?.user;
  const firstName = user?.name?.trim().split(/\s+/)[0];
  const now = new Date();
  const loaded = accounts !== null && budgets !== null && saved !== null;

  const figures = useMemo(() => {
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const list = saved ?? [];
    const balance = round2((accounts ?? []).reduce((sum, a) => sum + a.balance, 0));

    let income = 0;
    // By title, so the same thing bought twice is one slice, however it was typed.
    const spentBy = new Map<string, { name: string; amount: number }>();
    for (const t of list) {
      if (!t.date.startsWith(month)) continue;
      if (t.type === 'income') income += t.amount;
      else {
        const name = t.title.trim();
        const key = name.toLowerCase();
        const entry = spentBy.get(key);
        // The list is newest first, so the latest spelling is the one shown.
        spentBy.set(key, { name: entry?.name ?? name, amount: round2((entry?.amount ?? 0) + t.amount) });
      }
    }
    const spent = round2([...spentBy.values()].reduce((sum, v) => sum + v.amount, 0));

    // Each title's share of this month's spending, biggest first.
    const named = [...spentBy.values()].sort((a, b) => b.amount - a.amount);
    const slices: Slice[] = named.slice(0, MAX_SLICES).map((slice, i) => ({ ...slice, color: SLICE_COLORS[i] }));
    const rest = round2(named.slice(MAX_SLICES).reduce((sum, s) => sum + s.amount, 0));
    if (rest > 0) slices.push({ name: 'Other', amount: rest, color: Colors.border });

    return { balance, income: round2(income), spent, net: round2(income - spent), slices, recent: list.slice(0, 3) };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `now` only matters when the data changes
  }, [accounts, saved]);

  // Of this month's income; with none, any spending is all of it.
  const spentPct =
    figures.income > 0 ? Math.round((figures.spent / figures.income) * 100) : figures.spent > 0 ? 100 : 0;

  const actions: { label: string; icon: IconName; bg: string; color: string; onPress: () => void }[] = [
    { label: 'Transactions', icon: 'swap-horizontal', bg: '#FCE4EF', color: Colors.pink, onPress: () => router.navigate('/transaction') },
    { label: 'Budget', icon: 'pie-chart', bg: '#FDE8D6', color: '#F2793A', onPress: () => router.navigate('/budget') },
    { label: 'Ledger', icon: 'wallet', bg: '#E9E4FA', color: PURPLE, onPress: () => router.navigate('/goals') },
    { label: 'More', icon: 'ellipsis-horizontal', bg: '#E9E4FA', color: PURPLE, onPress: () => setMenuOpen(true) },
  ];

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Pressable
            onPress={() => setMenuOpen(true)}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Open menu"
            accessibilityState={{ expanded: menuOpen }}>
            <Ionicons name="menu" size={26} color={TEXT} />
          </Pressable>
          <Pressable
            style={styles.avatar}
            onPress={() => router.navigate('/profile')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Open your profile">
            {user?.avatar ? (
              <Image source={{ uri: user.avatar }} style={styles.avatarImage} contentFit="cover" />
            ) : (
              <Ionicons name="person" size={20} color="#fff" />
            )}
          </Pressable>
        </View>

        {user?.pinIsDefault && (
          <Pressable
            style={({ pressed }) => [styles.notice, pressed && styles.pressed]}
            onPress={() => router.push('/change-pin')}
            accessibilityRole="button"
            accessibilityLabel="Set your own PIN">
            <Ionicons name="lock-open-outline" size={20} color={Colors.orange} />
            <View style={styles.noticeBody}>
              <Text style={styles.noticeTitle}>Your PIN is still 000000</Text>
              <Text style={styles.noticeText}>Anyone who knows your email can sign in. Set your own PIN.</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={MUTED} />
          </Pressable>
        )}

        {!loaded && !loadError && (
          <SkeletonGroup label="Loading your overview">
            <Skeleton height={SUMMARY_HEIGHT} radius={12} style={styles.skeletonCard} />
            <Skeleton height={88} radius={16} style={styles.skeletonCard} />
            <Skeleton height={160} radius={20} style={styles.skeletonCard} />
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

        {loaded && (
          <>
            {/* Balance card */}
            <SummaryCard
              label={`${greetingFor(now.getHours())}${firstName ? `, ${firstName}` : ''}`}
              amount={visible ? money(figures.balance) : mask}
              sub={visible ? `${figures.net < 0 ? '-' : '+'} ${money(Math.abs(figures.net))} this month` : mask}
              progress={visible ? spentPct : 0}
              over={visible && figures.spent > figures.income}
              stats={[
                { label: 'Income', value: visible ? money(figures.income) : mask },
                { label: 'Spent', value: visible ? money(figures.spent) : mask },
                { label: 'Accounts', value: String(accounts.length) },
              ]}
              action={
                <Pressable
                  style={styles.eye}
                  onPress={() => setVisible((v) => !v)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={visible ? 'Hide balance' : 'Show balance'}>
                  <Ionicons name={visible ? 'eye-outline' : 'eye-off-outline'} size={24} color="#fff" />
                </Pressable>
              }
            />

            {/* Quick actions */}
            <View style={styles.actions}>
              {actions.map((a) => (
                <Pressable
                  key={a.label}
                  style={({ pressed }) => [styles.actionItem, pressed && styles.pressed]}
                  onPress={a.onPress}
                  accessibilityRole="button"
                  accessibilityLabel={a.label}>
                  <View style={[styles.actionBtn, { backgroundColor: a.bg }]}>
                    <Ionicons name={a.icon} size={22} color={a.color} />
                  </View>
                  <Text style={styles.actionLabel}>{a.label}</Text>
                </Pressable>
              ))}
            </View>

            {/* Spending overview */}
            <View style={styles.sectionHead}>
              <Text style={styles.sectionTitle}>Spending Overview</Text>
              <Text style={styles.sectionSub}>Where your money went this month</Text>
            </View>
            <View style={styles.panel}>
              {figures.slices.length ? (
                <>
                  <Donut slices={figures.slices} total={figures.spent} />
                  <View style={styles.legend}>
                    {figures.slices.map((slice) => (
                      <View key={slice.color} style={styles.legendRow}>
                        <View style={[styles.dot, { backgroundColor: slice.color }]} />
                        <Text style={styles.legendName} numberOfLines={1}>
                          {slice.name}
                        </Text>
                        <Text style={styles.legendPct}>{Math.round((slice.amount / figures.spent) * 100)}%</Text>
                      </View>
                    ))}
                  </View>
                </>
              ) : (
                <Text style={styles.panelEmpty}>No spending this month yet.</Text>
              )}
            </View>

            {/* Recent transactions */}
            <View style={styles.sectionRow}>
              <View style={styles.sectionHead}>
                <Text style={styles.sectionTitle}>Recent Transactions</Text>
                <Text style={styles.sectionSub}>The last three you added</Text>
              </View>
              <Pressable
                style={styles.seeAll}
                onPress={() => router.push('/transaction')}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="See all transactions">
                <Ionicons name="chevron-forward" size={14} color={PURPLE} />
                <Text style={styles.seeAllText}>See All</Text>
              </Pressable>
            </View>
            {figures.recent.length ? (
              <TransactionCard
                rows={figures.recent.map((t) => {
                  const isIncome = t.type === 'income';
                  const budget = budgets?.find((b) => b.id === t.budgetId);
                  return {
                    key: t.id,
                    title: t.title,
                    sub: [t.category, budget?.name].filter(Boolean).join(' · ') || (isIncome ? 'Income' : 'Expense'),
                    amount: `${isIncome ? '+' : '-'} ${money(t.amount)}`,
                    amountColor: isIncome ? Colors.green : Colors.red,
                    date: formatDate(fromIsoDay(t.date)),
                  };
                })}
              />
            ) : (
              <EmptyState
                icon="receipt-outline"
                title="No transactions yet"
                text="Log what you earn and spend, and it shows up here."
                action="Add a transaction"
                onPress={() => router.navigate('/transaction')}
              />
            )}
          </>
        )}
      </ScrollView>

      <AppDrawer visible={menuOpen} onClose={() => setMenuOpen(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: BG },
  scroll: { paddingHorizontal: 20, paddingBottom: 24 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: LIGHT_PURPLE,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: { width: '100%', height: '100%' },
  eye: { width: 32, height: 48, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 20, paddingHorizontal: 4 },
  actionItem: { alignItems: 'center', gap: 8 },
  actionBtn: { width: 56, height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  actionLabel: { fontSize: 12, color: TEXT },
  sectionHead: { flexShrink: 1, marginTop: 24, marginBottom: 12 },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: TEXT },
  sectionSub: { fontSize: 12, lineHeight: 16, color: MUTED, marginTop: 4 },
  sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  seeAll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 24,
    marginBottom: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: `${Colors.lightPurple}66`,
    backgroundColor: Colors.tint,
  },
  seeAllText: { color: PURPLE, fontWeight: '600', fontSize: 13 },
  panel: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#E6E0F3',
    borderRadius: 16,
    padding: 16,
    gap: 16,
  },
  donutCenter: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  donutAmount: { fontSize: 15, fontWeight: '700', color: TEXT },
  donutSub: { fontSize: 11, color: MUTED, marginTop: 0 },
  panelEmpty: { flex: 1, fontSize: 13, color: MUTED, textAlign: 'center', paddingVertical: 16 },
  pressed: { opacity: 0.7 },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 16,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: `${Colors.orange}66`,
    backgroundColor: Colors.card,
  },
  noticeBody: { flex: 1 },
  noticeTitle: { fontSize: 14, fontWeight: '600', color: TEXT },
  noticeText: { fontSize: 12, color: MUTED },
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
  errorText: { flex: 1, fontSize: 13, color: TEXT },
  retry: { fontSize: 13, fontWeight: '700', color: PURPLE },
  legend: { flex: 1, gap: 12 },
  legendRow: { flexDirection: 'row', alignItems: 'center' },
  dot: { width: 9, height: 9, borderRadius: 5, marginRight: 8 },
  legendName: { flex: 1, fontSize: 13, color: TEXT },
  legendPct: { fontSize: 13, color: TEXT },
});
