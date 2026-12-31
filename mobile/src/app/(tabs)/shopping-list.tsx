import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthButton, AuthField, InputRef } from '@/components/auth-form';
import { EmptyState } from '@/components/empty-state';
import { FormSheet, formStyles } from '@/components/form-sheet';
import { BANK_COLOR, Choice, PickRow } from '@/components/pick-row';
import { Skeleton, SkeletonGroup } from '@/components/skeleton';
import { SUMMARY_HEIGHT, SummaryCard } from '@/components/summary-card';
import { Colors } from '@/constants/theme';
import { call, isSessionError } from '@/utils/authed-api';
import { confirm } from '@/utils/confirm';
import { toIsoDay } from '@/utils/date';
import { formatNu } from '@/utils/format';
import { currentSession, rememberedToken } from '@/utils/session';

type Item = {
  id: string;
  name: string;
  quantity: string | null;
  done: boolean;
  price: number | null;
  boughtAt: string | null;
  cleared: boolean;
};

const money = (amount: number) => formatNu(amount, Number.isInteger(amount) ? 0 : 2);

// Added in whole minor units, so decimals do not drift.
const total = (list: Item[]) => list.reduce((sum, i) => sum + Math.round((i.price ?? 0) * 100), 0) / 100;

export default function ShoppingListScreen() {
  // null until the list has loaded.
  const [items, setItems] = useState<Item[] | null>(null);
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('');
  const [adding, setAdding] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const input = useRef<InputRef>(null);
  const quantityInput = useRef<InputRef>(null);
  // The item being paid for.
  const [paying, setPaying] = useState<Item | null>(null);
  const [price, setPrice] = useState('');
  const [accountId, setAccountId] = useState<string>();
  const [budgetId, setBudgetId] = useState<string>();
  // null while not loaded.
  const [accounts, setAccounts] = useState<Choice[] | null>(null);
  const [budgets, setBudgets] = useState<Choice[] | null>(null);
  const [payError, setPayError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const priceInput = useRef<InputRef>(null);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        const token = currentSession()?.token ?? (await rememberedToken());
        if (cancelled) return;
        if (!token) return router.replace('/');
        const result = await call<{ items: Item[] }>('/api/shopping');
        if (cancelled) return;
        if (result.ok) {
          setItems(result.data.items);
          setError(null);
        } else if (!isSessionError(result.code)) setError(result.message);
      })();
      return () => {
        cancelled = true;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- attempt re-runs this for "Try again"
    }, [attempt]),
  );

  const retry = () => {
    setError(null);
    setAttempt((n) => n + 1);
  };

  const openAdd = () => {
    setName('');
    setQuantity('');
    setNameError(null);
    setFormOpen(true);
  };

  const add = async () => {
    if (adding) return;
    if (!name.trim()) return setNameError('Enter what you need to buy.');
    setAdding(true);
    setNameError(null);
    const result = await call<{ item: Item }>('/api/shopping', { body: { name: name.trim(), quantity: quantity.trim() } });
    setAdding(false);
    if (!result.ok) return setNameError(result.message);
    setItems((list) => [...(list ?? []), result.data.item]);
    setFormOpen(false);
  };

  const change = (id: string, fields: Partial<Item>) =>
    setItems((list) => list?.map((i) => (i.id === id ? { ...i, ...fields } : i)) ?? null);

  // Nothing is marked yet: that happens once the amount, bank and budget are given.
  const openPayment = async (item: Item) => {
    setError(null);
    setPrice('');
    setAccountId(undefined);
    setBudgetId(undefined);
    setPayError(null);
    setPaying(item);
    const [a, b] = await Promise.all([
      call<{ accounts: { id: string; name: string }[] }>('/api/accounts'),
      call<{ budgets: { id: string; name: string; icon: string; color: string }[] }>('/api/budgets'),
    ]);
    setAccounts(
      a.ok ? a.data.accounts.map((x) => ({ key: x.id, label: x.name, icon: 'business', color: BANK_COLOR })) : null,
    );
    setBudgets(
      b.ok
        ? b.data.budgets.map((x) => ({ key: x.id, label: x.name, icon: x.icon as Choice['icon'], color: x.color }))
        : null,
    );
  };

  const pay = async () => {
    if (!paying || saving) return;
    const typed = price.trim().replace(',', '.');
    if (!/^\d+(\.\d{1,2})?$/.test(typed) || Number(typed) <= 0) return setPayError('Enter what you paid, such as 45.50.');
    if (!accountId) return setPayError('Pick the bank you paid from.');
    if (!budgetId) return setPayError('Pick the budget you paid from.');
    setSaving(true);
    setPayError(null);
    const result = await call<{ item: Item }>(`/api/shopping/${paying.id}/payment`, {
      body: { price: Number(typed), accountId, budgetId, date: toIsoDay(Date.now()) },
    });
    setSaving(false);
    if (!result.ok) return setPayError(result.message);
    change(paying.id, result.data.item);
    setPaying(null);
  };

  const undoPayment = (item: Item) =>
    confirm('Undo this payment?', 'The expense is removed and the money goes back to your balance.', 'Undo', async () => {
      setError(null);
      const result = await call(`/api/shopping/${item.id}/payment`, { method: 'DELETE' });
      if (!result.ok) return setError(result.message);
      change(item.id, { done: false, price: null, boughtAt: null });
    });

  const remove = async (id: string) => {
    setError(null);
    const result = await call(`/api/shopping/${id}`, { method: 'DELETE' });
    if (!result.ok && result.code !== 'item_not_found') return setError(result.message);
    setItems((list) => list?.filter((i) => i.id !== id) ?? null);
  };

  const clearBought = () =>
    confirm('Clear bought items?', 'They leave the list. Their expenses and your totals stay.', 'Clear', async () => {
      setError(null);
      const result = await call('/api/shopping/done', { method: 'DELETE' });
      if (!result.ok) return setError(result.message);
      setItems((list) => list?.map((i) => (i.done ? { ...i, cleared: true } : i)) ?? null);
    });

  const listed = items?.filter((i) => !i.cleared) ?? [];
  const toBuy = listed.filter((i) => !i.done);
  const bought = listed.filter((i) => i.done);
  const boughtPct = listed.length ? Math.round((bought.length / listed.length) * 100) : 0;
  const now = new Date();
  const thisMonth = (items ?? []).filter((i) => {
    if (!i.boughtAt) return false;
    const at = new Date(i.boughtAt);
    return at.getFullYear() === now.getFullYear() && at.getMonth() === now.getMonth();
  });

  // There is no bin on the rows, so deleting asks first: a long press is easy to make by accident.
  const askRemove = (item: Item) =>
    confirm('Delete item?', `${item.name} leaves your list.`, 'Delete', () => remove(item.id));

  // One white sheet, a line for each item.
  const rows = (list: Item[]) => (
    <View style={styles.sheet}>
      {list.map((item, i) => (
        <Pressable
          key={item.id}
          style={({ pressed }) => [styles.row, i > 0 && styles.divider, pressed && styles.pressed]}
          onPress={() => (item.done ? undoPayment(item) : openPayment(item))}
          onLongPress={() => askRemove(item)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: item.done }}
          accessibilityLabel={[item.name, item.quantity, item.price !== null && money(item.price)]
            .filter(Boolean)
            .join(', ')}
          accessibilityActions={[{ name: 'delete', label: 'Delete' }]}
          onAccessibilityAction={(e) => e.nativeEvent.actionName === 'delete' && askRemove(item)}>
          <Ionicons
            name={item.done ? 'checkmark-circle' : 'ellipse-outline'}
            size={24}
            color={item.done ? Colors.green : Colors.inactive}
          />
          <Text style={[styles.name, item.done && styles.nameDone]} numberOfLines={2}>
            {item.name}
          </Text>
          <View style={styles.end}>
            {item.price !== null && <Text style={styles.price}>{money(item.price)}</Text>}
            {!!item.quantity && <Text style={styles.quantity}>{item.quantity}</Text>}
          </View>
        </Pressable>
      ))}
    </View>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View style={styles.heading}>
            <Text style={styles.title} accessibilityRole="header">
              Shopping list
            </Text>
            <Text style={styles.subtitle}>Things you want to buy</Text>
          </View>
          <Pressable
            style={[styles.addBtn, items === null && styles.disabled]}
            onPress={openAdd}
            // Adding to a list that has not loaded would hide what is already there.
            disabled={items === null}
            accessibilityRole="button"
            accessibilityLabel="Add item"
            accessibilityState={{ disabled: items === null }}>
            <Ionicons name="add" size={20} color="#fff" />
            <Text style={styles.addText}>Add</Text>
          </Pressable>
        </View>

        {items !== null && (
          <SummaryCard
            label="Spent this month"
            amount={money(total(thisMonth))}
            sub={`of ${money(total(items))} spent in total`}
            badge={{ value: `${boughtPct}%`, word: 'bought' }}
            progress={boughtPct}
            stats={[
              { label: 'To buy', value: String(toBuy.length) },
              { label: 'Bought', value: String(bought.length) },
              { label: 'On this list', value: money(total(bought)) },
            ]}
          />
        )}

        {error && (
          <View style={styles.error} accessibilityRole="alert">
            <Ionicons name="alert-circle-outline" size={20} color={Colors.red} />
            <Text style={styles.errorText}>{error}</Text>
            {items === null && (
              <Pressable onPress={retry} hitSlop={12} accessibilityRole="button">
                <Text style={styles.link}>Try again</Text>
              </Pressable>
            )}
          </View>
        )}

        {items === null && !error && (
          <SkeletonGroup label="Loading your shopping list">
            <Skeleton height={SUMMARY_HEIGHT} radius={12} style={styles.block} />
          </SkeletonGroup>
        )}

        {items !== null && listed.length === 0 && (
          <View style={styles.block}>
            <EmptyState
              icon="cart-outline"
              title="Nothing on your list"
              text="Write down what you want to buy, so you do not forget it."
              action="Add an item"
              onPress={openAdd}
            />
          </View>
        )}

        {listed.length > 0 && <Text style={styles.hint}>Tap to mark as bought. Press and hold to delete.</Text>}

        {toBuy.length > 0 && rows(toBuy)}

        {bought.length > 0 && (
          <>
            <View style={styles.boughtHeader}>
              <Text style={styles.sectionTitle} accessibilityRole="header">
                Bought
              </Text>
              <Pressable onPress={clearBought} hitSlop={12} accessibilityRole="button">
                <Text style={styles.link}>Clear bought</Text>
              </Pressable>
            </View>
            {rows(bought)}
          </>
        )}
      </ScrollView>

      <FormSheet visible={formOpen} onClose={() => !adding && setFormOpen(false)} title="New item">
        {(track) => (
          <>
            <AuthField
              ref={input}
              label="Item"
              placeholder="e.g. Rice"
              value={name}
              onChangeText={(v) => {
                setName(v);
                setNameError(null);
              }}
              maxLength={60}
              error={nameError ?? undefined}
              inputStyle={formStyles.curved}
              returnKeyType="done"
              onFocus={() => track(input)}
            />
            <AuthField
              ref={quantityInput}
              label="Quantity (optional)"
              placeholder="e.g. 2 or 1 kg"
              value={quantity}
              onChangeText={setQuantity}
              maxLength={20}
              inputStyle={formStyles.curved}
              returnKeyType="done"
              onFocus={() => track(quantityInput)}
            />
            <AuthButton label="Add item" onPress={add} busy={adding} style={formStyles.curved} />
          </>
        )}
      </FormSheet>

      <FormSheet
        visible={paying !== null}
        onClose={() => !saving && setPaying(null)}
        title={paying ? `Pay for ${paying.name}` : ''}>
        {(track) => (
          <>
            <AuthField
              ref={priceInput}
              label="Total paid (Nu.)"
              placeholder="0.00"
              value={price}
              onChangeText={(v) => {
                setPrice(v);
                setPayError(null);
              }}
              keyboardType="decimal-pad"
              maxLength={12}
              inputStyle={formStyles.curved}
              returnKeyType="done"
              onFocus={() => track(priceInput)}
            />
            <PickRow
              label="Paid from"
              items={accounts}
              selected={accountId}
              onSelect={(key) => setAccountId(key ?? undefined)}
              empty="Add a bank account first, on your Profile."
            />
            <PickRow
              label="Budget"
              items={budgets}
              selected={budgetId}
              onSelect={(key) => setBudgetId(key ?? undefined)}
              empty="Add a budget first, on the Budget page."
            />
            {payError && (
              <Text accessibilityRole="alert" style={formStyles.error}>
                {payError}
              </Text>
            )}
            <AuthButton label="Mark as paid" onPress={pay} busy={saving} style={formStyles.curved} />
          </>
        )}
      </FormSheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.bg },
  scroll: { paddingHorizontal: 20, paddingBottom: 24 },
  pressed: { opacity: 0.6 },
  disabled: { opacity: 0.4 },

  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 },
  heading: { flex: 1 },
  title: { fontSize: 26, fontWeight: '700', color: Colors.text },
  subtitle: { fontSize: 13, color: Colors.muted },

  price: { fontSize: 13, fontWeight: '700', color: Colors.text },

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

  error: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  errorText: { flex: 1, fontSize: 13, color: Colors.red },
  link: { fontSize: 13, fontWeight: '700', color: Colors.purple },

  block: { marginTop: 16 },
  boughtHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 24,
    marginBottom: 12,
  },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: Colors.text },
  hint: { marginTop: 16, marginBottom: 8, fontSize: 12, lineHeight: 16, color: Colors.muted },
  sheet: {
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.card,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8 },
  divider: { borderTopWidth: 1, borderTopColor: Colors.border },
  name: { flex: 1, fontSize: 16, lineHeight: 20, color: Colors.text },
  nameDone: { color: Colors.muted, textDecorationLine: 'line-through' },
  end: { alignItems: 'flex-end', maxWidth: 120 },
  quantity: { fontSize: 12, lineHeight: 16, color: Colors.muted, textAlign: 'right' },
});
