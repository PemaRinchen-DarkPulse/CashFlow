import { Ionicons } from '@expo/vector-icons';
import { ComponentProps, useMemo, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';

import { Colors } from '@/constants/theme';
import { formatNu } from '@/utils/format';

type IconName = ComponentProps<typeof Ionicons>['name'];

type Budget = {
  id: string;
  name: string;
  icon: IconName;
  color: string;
  limit: number;
  spent: number;
};

const ICON_OPTIONS: { icon: IconName; color: string }[] = [
  { icon: 'cart', color: Colors.purple },
  { icon: 'car', color: Colors.lightPurple },
  { icon: 'restaurant', color: Colors.pink },
  { icon: 'film', color: Colors.orange },
  { icon: 'flash', color: '#2F80ED' },
  { icon: 'medkit', color: Colors.green },
  { icon: 'school', color: '#8E5BD8' },
  { icon: 'gift', color: '#E0577A' },
  { icon: 'airplane', color: '#1BA3B8' },
  { icon: 'home', color: '#C2793B' },
];

const INITIAL: Budget[] = [
  { id: '1', name: 'Shopping', icon: 'cart', color: Colors.purple, limit: 8000, spent: 5200 },
  { id: '2', name: 'Transport', icon: 'car', color: Colors.lightPurple, limit: 5000, spent: 3150 },
  { id: '3', name: 'Food', icon: 'restaurant', color: Colors.pink, limit: 6000, spent: 4900 },
  { id: '4', name: 'Entertainment', icon: 'film', color: Colors.orange, limit: 3000, spent: 3400 },
  { id: '5', name: 'Bills', icon: 'flash', color: '#2F80ED', limit: 7000, spent: 4900 },
];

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
  const [budgets, setBudgets] = useState<Budget[]>(INITIAL);
  const [editing, setEditing] = useState<Budget | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);

  const now = new Date();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysLeft = daysInMonth - now.getDate() + 1;

  const { totalLimit, totalSpent } = useMemo(
    () => ({
      totalLimit: budgets.reduce((sum, b) => sum + b.limit, 0),
      totalSpent: budgets.reduce((sum, b) => sum + b.spent, 0),
    }),
    [budgets],
  );
  const left = totalLimit - totalSpent;
  const usedPct = totalLimit > 0 ? Math.round((totalSpent / totalLimit) * 100) : 0;
  const perDay = left > 0 ? left / daysLeft : 0;

  const openAdd = () => {
    setEditing(null);
    setFormKey((k) => k + 1);
    setFormOpen(true);
  };
  const openEdit = (b: Budget) => {
    setEditing(b);
    setFormKey((k) => k + 1);
    setFormOpen(true);
  };

  const save = (data: { name: string; limit: number; icon: IconName; color: string }) => {
    if (editing) {
      setBudgets((list) => list.map((b) => (b.id === editing.id ? { ...b, ...data } : b)));
    } else {
      setBudgets((list) => [...list, { id: String(Date.now()), spent: 0, ...data }]);
    }
    setFormOpen(false);
  };

  const remove = () => {
    if (!editing) return;
    const target = editing;
    Alert.alert('Delete budget', `Remove the ${target.name} budget?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          setBudgets((list) => list.filter((b) => b.id !== target.id));
          setFormOpen(false);
        },
      },
    ]);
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
          <Pressable style={styles.addBtn} onPress={openAdd} accessibilityRole="button" accessibilityLabel="Add budget">
            <Ionicons name="add" size={20} color="#fff" />
            <Text style={styles.addText}>Add</Text>
          </Pressable>
        </View>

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
                height: 6,
                borderRadius: 3,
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

        {budgets.length === 0 && (
          <View style={styles.empty}>
            <Ionicons name="pie-chart-outline" size={40} color={Colors.inactive} />
            <Text style={styles.emptyTitle}>No budgets yet</Text>
            <Text style={styles.emptySub}>Tap Add to set a spending limit for a category.</Text>
          </View>
        )}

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
  onSave: (data: { name: string; limit: number; icon: IconName; color: string }) => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(editing?.name ?? '');
  const [limit, setLimit] = useState(editing ? String(editing.limit) : '');
  const [iconIdx, setIconIdx] = useState(() => {
    const i = ICON_OPTIONS.findIndex((o) => o.icon === editing?.icon);
    return i >= 0 ? i : 0;
  });
  const [error, setError] = useState('');

  const submit = () => {
    const amount = Number(limit.replace(/,/g, ''));
    if (!name.trim()) return setError('Enter a category name.');
    if (!Number.isFinite(amount) || amount <= 0) return setError('Enter a limit greater than 0.');
    const opt = ICON_OPTIONS[iconIdx];
    onSave({ name: name.trim(), limit: amount, icon: opt.icon, color: opt.color });
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.modalWrap}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.sheetHandle} />
          <Text style={styles.sheetTitle}>{editing ? 'Edit budget' : 'New budget'}</Text>

          <Text style={styles.fieldLabel}>Category</Text>
          <TextInput
            style={styles.input}
            value={name}
            onChangeText={(t) => {
              setName(t);
              setError('');
            }}
            placeholder="e.g. Groceries"
            placeholderTextColor={Colors.inactive}
            maxLength={24}
          />

          <Text style={styles.fieldLabel}>Monthly limit (Nu.)</Text>
          <TextInput
            style={styles.input}
            value={limit}
            onChangeText={(t) => {
              setLimit(t.replace(/[^0-9.]/g, ''));
              setError('');
            }}
            placeholder="0"
            placeholderTextColor={Colors.inactive}
            keyboardType="numeric"
          />

          <Text style={styles.fieldLabel}>Icon</Text>
          <View style={styles.iconGrid}>
            {ICON_OPTIONS.map((o, i) => (
              <Pressable
                key={o.icon}
                onPress={() => setIconIdx(i)}
                style={[
                  styles.iconOption,
                  { backgroundColor: o.color + '22' },
                  i === iconIdx && { borderColor: o.color, borderWidth: 2 },
                ]}>
                <Ionicons name={o.icon} size={22} color={o.color} />
              </Pressable>
            ))}
          </View>

          {!!error && <Text style={styles.error}>{error}</Text>}

          <View style={styles.sheetActions}>
            {editing && (
              <Pressable style={styles.deleteBtn} onPress={onDelete} accessibilityLabel="Delete budget">
                <Ionicons name="trash-outline" size={22} color={Colors.red} />
              </Pressable>
            )}
            <Pressable style={styles.saveBtn} onPress={submit}>
              <Text style={styles.saveText}>{editing ? 'Save changes' : 'Add budget'}</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.bg },
  scroll: { paddingHorizontal: 20, paddingBottom: 32 },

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
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pctText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  pctSub: { color: 'rgba(255,255,255,0.8)', fontSize: 9, marginTop: 0 },
  summaryBar: {
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.25)',
    marginTop: 12,
    overflow: 'hidden',
  },
  summaryStats: { flexDirection: 'row', marginTop: 12, alignItems: 'center' },
  stat: { flex: 1, alignItems: 'center' },
  statLabel: { color: 'rgba(255,255,255,0.75)', fontSize: 10 },
  statValue: { color: '#fff', fontSize: 13, fontWeight: '600', marginTop: 0 },
  statDivider: { width: 1, height: 22, backgroundColor: 'rgba(255,255,255,0.25)' },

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
    borderRadius: 999,
    borderWidth: 1,
    borderColor: `${Colors.lightPurple}66`,
    backgroundColor: Colors.tint,
  },
  editText: { color: Colors.purple, fontWeight: '600', fontSize: 13 },
  track: { backgroundColor: Colors.track, overflow: 'hidden' },

  empty: { alignItems: 'center', paddingVertical: 36, gap: 4 },
  emptyTitle: { fontSize: 16, fontWeight: '600', color: Colors.text, marginTop: 4 },
  emptySub: { fontSize: 13, color: Colors.muted, textAlign: 'center' },

  modalWrap: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(20,20,43,0.45)' },
  sheet: {
    backgroundColor: Colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 32,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.track,
    marginBottom: 12,
  },
  sheetTitle: { fontSize: 18, fontWeight: '700', color: Colors.text, marginBottom: 4 },
  fieldLabel: { fontSize: 12, fontWeight: '600', color: Colors.muted, marginTop: 12, marginBottom: 4 },
  input: {
    backgroundColor: Colors.bg,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 15,
    color: Colors.text,
  },
  iconGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  iconOption: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  error: { color: Colors.red, fontSize: 13, marginTop: 12 },
  sheetActions: { flexDirection: 'row', gap: 12, marginTop: 20 },
  deleteBtn: {
    width: 50,
    height: 50,
    borderRadius: 12,
    backgroundColor: '#FDECEC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtn: {
    flex: 1,
    height: 50,
    borderRadius: 12,
    backgroundColor: Colors.purple,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveText: { color: '#fff', fontSize: 15, fontWeight: '600' },
});
