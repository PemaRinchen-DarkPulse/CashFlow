import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { ComponentProps, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { TransactionCard } from '@/components/transaction-card';
import { Colors } from '@/constants/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

const PURPLE = '#4C3BB5';
const LIGHT_PURPLE = '#7C5CE0';
const PINK = '#E8589A';
const ORANGE = '#F59A2C';
const TEXT = '#14142B';
const MUTED = '#7A7A90';
const BG = '#F7F4FC';

const actions: { label: string; icon: IconName; bg: string; color: string }[] = [
  { label: 'Send', icon: 'arrow-up', bg: '#E9E4FA', color: PURPLE },
  { label: 'Receive', icon: 'arrow-down', bg: '#E9E4FA', color: PURPLE },
  { label: 'Top Up', icon: 'arrow-up-outline', bg: '#FDE8D6', color: '#F2793A' },
  { label: 'More', icon: 'ellipsis-horizontal', bg: '#E9E4FA', color: PURPLE },
];

const categories = [
  { name: 'Shopping', pct: 40, color: PURPLE },
  { name: 'Transport', pct: 25, color: LIGHT_PURPLE },
  { name: 'Food', pct: 20, color: PINK },
  { name: 'Entertainment', pct: 15, color: ORANGE },
];

const transactions: {
  title: string;
  sub: string;
  amount: string;
  date: string;
  icon: IconName;
  color: string;
  bg: string;
  income?: boolean;
}[] = [
  { title: 'Amazon', sub: 'Shopping', amount: '- Nu. 120.00', date: 'Today', icon: 'logo-amazon', color: '#232F3E', bg: '#FDEBD3' },
  { title: 'Netflix', sub: 'Entertainment', amount: '- Nu. 15.99', date: 'May 15', icon: 'film', color: '#E50914', bg: '#FDE3E5' },
  { title: 'Salary', sub: 'Income', amount: '+ Nu. 2,650.00', date: 'May 01', icon: 'briefcase', color: '#1E9E6A', bg: '#DDF4EA', income: true },
];

function Donut() {
  const size = 130;
  const stroke = 18;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} style={{ transform: [{ rotate: '-90deg' }] }}>
        {categories.map((cat, i) => {
          const len = (cat.pct / 100) * c;
          const start = (categories.slice(0, i).reduce((sum, x) => sum + x.pct, 0) / 100) * c;
          return (
            <Circle
              key={cat.name}
              cx={size / 2}
              cy={size / 2}
              r={r}
              stroke={cat.color}
              strokeWidth={stroke}
              fill="none"
              strokeDasharray={`${len - 3} ${c - len + 3}`}
              strokeDashoffset={-start}
            />
          );
        })}
      </Svg>
      <View style={styles.donutCenter}>
        <Text style={styles.donutAmount}>Nu. 3,240.00</Text>
        <Text style={styles.donutSub}>This Month</Text>
      </View>
    </View>
  );
}

export default function Index() {
  const [visible, setVisible] = useState(true);
  const mask = 'Nu. ••••••';
  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Ionicons name="menu" size={26} color={TEXT} />
          <View style={styles.headerRight}>
            <View>
              <Ionicons name="notifications-outline" size={24} color={TEXT} />
              <View style={styles.badge} />
            </View>
            <View style={styles.avatar}>
              <Ionicons name="person" size={20} color="#fff" />
            </View>
          </View>
        </View>

        <Text style={styles.greeting}>Good Morning,{'\n'}Isha 👋</Text>

        {/* Balance card */}
        <View style={styles.card}>
          <View style={styles.cardTop}>
            <View>
              <Text style={styles.cardLabel}>Total Balance</Text>
              <Text style={styles.cardTotal}>{visible ? 'Nu. 8,520.50' : mask}</Text>
            </View>
            <Pressable
              onPress={() => setVisible((v) => !v)}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel={visible ? 'Hide balance' : 'Show balance'}>
              <Ionicons name={visible ? 'eye-outline' : 'eye-off-outline'} size={26} color="rgba(255,255,255,0.85)" />
            </Pressable>
          </View>
          <View style={styles.cardBottom}>
            <View>
              <Text style={styles.cardLabelSmall}>Available Balance</Text>
              <Text style={styles.cardAvail}>{visible ? 'Nu. 6,220.40' : mask}</Text>
            </View>
            <View style={styles.mc}>
              <View style={[styles.mcCircle, { backgroundColor: '#EB001B' }]} />
              <View style={[styles.mcCircle, { backgroundColor: '#F79E1B', marginLeft: -8, opacity: 0.95 }]} />
            </View>
          </View>
        </View>

        {/* Quick actions */}
        <View style={styles.actions}>
          {actions.map((a) => (
            <View key={a.label} style={styles.actionItem}>
              <View style={[styles.actionBtn, { backgroundColor: a.bg }]}>
                <Ionicons name={a.icon} size={22} color={a.color} style={a.label === 'Top Up' ? { transform: [{ rotate: '45deg' }] } : undefined} />
              </View>
              <Text style={styles.actionLabel}>{a.label}</Text>
            </View>
          ))}
        </View>

        {/* Spending overview */}
        <Text style={styles.sectionTitle}>Spending Overview</Text>
        <View style={styles.panel}>
          <Donut />
          <View style={styles.legend}>
            {categories.map((cat) => (
              <View key={cat.name} style={styles.legendRow}>
                <View style={[styles.dot, { backgroundColor: cat.color }]} />
                <Text style={styles.legendName}>{cat.name}</Text>
                <Text style={styles.legendPct}>{cat.pct}%</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Recent transactions */}
        <View style={styles.sectionRow}>
          <Text style={styles.sectionTitle}>Recent Transactions</Text>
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
        <TransactionCard
          rows={transactions.map((t) => ({
            ...t,
            key: t.title,
            amountColor: t.income ? Colors.green : Colors.red,
          }))}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: BG },
  scroll: { paddingHorizontal: 20, paddingBottom: 24 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  badge: { position: 'absolute', top: 0, right: 1, width: 9, height: 9, borderRadius: 5, backgroundColor: '#F0434F' },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: LIGHT_PURPLE, alignItems: 'center', justifyContent: 'center' },
  greeting: { fontSize: 24, fontWeight: '700', color: TEXT, marginTop: 16, lineHeight: 31 },
  card: {
    marginTop: 16,
    borderRadius: 20,
    padding: 20,
    backgroundColor: PURPLE,
    shadowColor: PURPLE,
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between' },
  cardLabel: { color: 'rgba(255,255,255,0.8)', fontSize: 13 },
  cardTotal: { color: '#fff', fontSize: 30, fontWeight: '700', marginTop: 4 },
  cardBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 20 },
  cardLabelSmall: { color: 'rgba(255,255,255,0.75)', fontSize: 12 },
  cardAvail: { color: '#fff', fontSize: 16, fontWeight: '600', marginTop: 0 },
  mc: { flexDirection: 'row' },
  mcCircle: { width: 26, height: 26, borderRadius: 13 },
  actions: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 20, paddingHorizontal: 4 },
  actionItem: { alignItems: 'center', gap: 8 },
  actionBtn: { width: 56, height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  actionLabel: { fontSize: 12, color: TEXT },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: TEXT, marginTop: 24, marginBottom: 12 },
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
    borderRadius: 20,
    padding: 16,
    gap: 16,
  },
  donutCenter: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  donutAmount: { fontSize: 15, fontWeight: '700', color: TEXT },
  donutSub: { fontSize: 11, color: MUTED, marginTop: 0 },
  legend: { flex: 1, gap: 12 },
  legendRow: { flexDirection: 'row', alignItems: 'center' },
  dot: { width: 9, height: 9, borderRadius: 5, marginRight: 8 },
  legendName: { flex: 1, fontSize: 13, color: TEXT },
  legendPct: { fontSize: 13, color: TEXT },
});
