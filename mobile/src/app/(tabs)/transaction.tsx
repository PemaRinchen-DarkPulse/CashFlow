import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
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

import { TransactionCard } from '@/components/transaction-card';
import { CATEGORIES, TxType, categoryOf } from '@/constants/categories';
import { Colors } from '@/constants/theme';
import { SHORT_MONTHS as MONTHS, addDays, startOfDay } from '@/utils/date';
import { formatNu } from '@/utils/format';

type Transaction = {
  id: string;
  title: string;
  amount: number;
  type: TxType;
  category: string;
  date: number; // local midnight, ms
};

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

function seed(): Transaction[] {
  const t = startOfDay(new Date());
  const rows: [string, number, TxType, string, number][] = [
    ['Amazon', 120, 'expense', 'Shopping', 0],
    ['Taxi fare', 85, 'expense', 'Transport', 0],
    ['Netflix', 15.99, 'expense', 'Entertainment', 1],
    ['Lunch at Zombala', 240, 'expense', 'Food', 1],
    ['Salary', 2650, 'income', 'Salary', 3],
    ['Electricity bill', 640, 'expense', 'Bills', 3],
    ['Pharmacy', 310.5, 'expense', 'Health', 5],
    ['Freelance design', 1200, 'income', 'Freelance', 6],
    ['Groceries', 980, 'expense', 'Food', 8],
    ['Birthday gift', 500, 'income', 'Gift', 10],
  ];
  return rows.map(([title, amount, type, category, ago], i) => ({
    id: String(i + 1),
    title,
    amount,
    type,
    category,
    date: addDays(t, -ago),
  }));
}

export default function TransactionScreen() {
  const [items, setItems] = useState<Transaction[]>(seed);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);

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
      .filter((t) => !q || t.title.toLowerCase().includes(q) || t.category.toLowerCase().includes(q))
      .sort((a, b) => b.date - a.date || Number(b.id) - Number(a.id));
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
  }, [items, filter, query, today]);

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

  const save = (data: Omit<Transaction, 'id'>) => {
    if (editing) {
      setItems((list) => list.map((t) => (t.id === editing.id ? { ...t, ...data } : t)));
    } else {
      setItems((list) => [{ id: String(Date.now()), ...data }, ...list]);
    }
    setFormOpen(false);
  };

  const remove = () => {
    if (!editing) return;
    const target = editing;
    Alert.alert('Delete transaction', `Remove "${target.title}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          setItems((list) => list.filter((t) => t.id !== target.id));
          setFormOpen(false);
        },
      },
    ]);
  };

  const header = (
    <View>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Transactions</Text>
          <Text style={styles.subtitle}>{items.length} records</Text>
        </View>
        <Pressable style={styles.addBtn} onPress={openAdd} accessibilityRole="button" accessibilityLabel="Add transaction">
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
                const cat = categoryOf(t.category);
                const isIncome = t.type === 'income';
                return {
                  key: t.id,
                  title: t.title,
                  sub: t.category,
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
          <View style={styles.empty}>
            <Ionicons name="receipt-outline" size={40} color={Colors.inactive} />
            <Text style={styles.emptyTitle}>No transactions found</Text>
            <Text style={styles.emptySub}>Try a different search or filter, or tap + to add one.</Text>
          </View>
        }
      />

      <TransactionForm
        key={formKey}
        visible={formOpen}
        editing={editing}
        today={today}
        onClose={() => setFormOpen(false)}
        onSave={save}
        onDelete={remove}
      />
    </SafeAreaView>
  );
}

function TransactionForm({
  visible,
  editing,
  today,
  onClose,
  onSave,
  onDelete,
}: {
  visible: boolean;
  editing: Transaction | null;
  today: number;
  onClose: () => void;
  onSave: (data: Omit<Transaction, 'id'>) => void;
  onDelete: () => void;
}) {
  const [type, setType] = useState<TxType>(editing?.type ?? 'expense');
  const [title, setTitle] = useState(editing?.title ?? '');
  const [amount, setAmount] = useState(editing ? String(editing.amount) : '');
  const [category, setCategory] = useState(editing?.category ?? CATEGORIES.find((c) => c.type === 'expense')!.name);
  const [date, setDate] = useState(editing?.date ?? today);
  const [error, setError] = useState('');

  const options = CATEGORIES.filter((c) => c.type === type);

  const switchType = (next: TxType) => {
    setType(next);
    if (categoryOf(category).type !== next) setCategory(CATEGORIES.find((c) => c.type === next)!.name);
  };

  const submit = () => {
    const value = Number(amount);
    if (!title.trim()) return setError('Enter a title.');
    if (!Number.isFinite(value) || value <= 0) return setError('Enter an amount greater than 0.');
    onSave({ title: title.trim(), amount: value, type, category, date });
  };

  const d = new Date(date);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.modalWrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.sheetHandle} />
          <Text style={styles.sheetTitle}>{editing ? 'Edit transaction' : 'New transaction'}</Text>

          <View style={styles.segment}>
            {(['expense', 'income'] as TxType[]).map((t) => (
              <Pressable key={t} onPress={() => switchType(t)} style={[styles.segItem, type === t && styles.segActive]}>
                <Text style={[styles.segText, type === t && styles.segTextActive]}>
                  {t === 'expense' ? 'Expense' : 'Income'}
                </Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.fieldLabel}>Title</Text>
          <TextInput
            style={styles.input}
            value={title}
            onChangeText={(v) => {
              setTitle(v);
              setError('');
            }}
            placeholder="e.g. Lunch"
            placeholderTextColor={Colors.inactive}
            maxLength={40}
          />

          <Text style={styles.fieldLabel}>Amount (Nu.)</Text>
          <TextInput
            style={styles.input}
            value={amount}
            onChangeText={(v) => {
              setAmount(v.replace(/[^0-9.]/g, ''));
              setError('');
            }}
            placeholder="0.00"
            placeholderTextColor={Colors.inactive}
            keyboardType="numeric"
          />

          <Text style={styles.fieldLabel}>Category</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {options.map((c) => {
              const active = c.name === category;
              return (
                <Pressable
                  key={c.name}
                  onPress={() => setCategory(c.name)}
                  style={[styles.catChip, active && { backgroundColor: c.color + '22', borderColor: c.color }]}>
                  <Ionicons name={c.icon} size={16} color={c.color} />
                  <Text style={[styles.catText, active && { color: c.color, fontWeight: '600' }]}>{c.name}</Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <Text style={styles.fieldLabel}>Date</Text>
          <View style={styles.dateRow}>
            <Pressable style={styles.dateBtn} onPress={() => setDate(addDays(date, -1))} hitSlop={8}>
              <Ionicons name="chevron-back" size={20} color={Colors.purple} />
            </Pressable>
            <Text style={styles.dateText}>
              {date === today ? 'Today · ' : ''}
              {d.getDate()} {MONTHS[d.getMonth()]} {d.getFullYear()}
            </Text>
            <Pressable
              style={[styles.dateBtn, date >= today && { opacity: 0.35 }]}
              disabled={date >= today}
              onPress={() => setDate(Math.min(addDays(date, 1), today))}
              hitSlop={8}>
              <Ionicons name="chevron-forward" size={20} color={Colors.purple} />
            </Pressable>
          </View>

          {!!error && <Text style={styles.error}>{error}</Text>}

          <View style={styles.sheetActions}>
            {editing && (
              <Pressable style={styles.deleteBtn} onPress={onDelete} accessibilityLabel="Delete transaction">
                <Ionicons name="trash-outline" size={22} color={Colors.red} />
              </Pressable>
            )}
            <Pressable style={styles.saveBtn} onPress={submit}>
              <Text style={styles.saveText}>{editing ? 'Save changes' : 'Add transaction'}</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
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

  modalWrap: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(20,20,43,0.45)' },
  sheet: {
    backgroundColor: Colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 32,
  },
  sheetHandle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: Colors.track, marginBottom: 12 },
  sheetTitle: { fontSize: 18, fontWeight: '700', color: Colors.text, marginBottom: 12 },
  segment: { flexDirection: 'row', backgroundColor: Colors.bg, borderRadius: 12, padding: 4 },
  segItem: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 8 },
  segActive: { backgroundColor: Colors.purple },
  segText: { fontSize: 14, color: Colors.muted, fontWeight: '500' },
  segTextActive: { color: '#fff', fontWeight: '600' },
  fieldLabel: { fontSize: 12, fontWeight: '600', color: Colors.muted, marginTop: 12, marginBottom: 4 },
  input: {
    backgroundColor: Colors.bg,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 15,
    color: Colors.text,
  },
  catChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: Colors.bg,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  catText: { fontSize: 13, color: Colors.muted },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.bg,
    borderRadius: 12,
    paddingHorizontal: 8,
    height: 46,
  },
  dateBtn: { padding: 4 },
  dateText: { fontSize: 14, fontWeight: '600', color: Colors.text },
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
  saveBtn: { flex: 1, height: 50, borderRadius: 12, backgroundColor: Colors.purple, alignItems: 'center', justifyContent: 'center' },
  saveText: { color: '#fff', fontSize: 15, fontWeight: '600' },
});
