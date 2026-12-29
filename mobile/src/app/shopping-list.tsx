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

  const back = () => (router.canGoBack() ? router.back() : router.replace('/home'));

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

  const rows = (list: Item[]) => (
    <View style={styles.panel}>
      {list.map((item, i) => (
        <View key={item.id} style={[styles.row, i > 0 && styles.divider]}>
          <Pressable
            style={({ pressed }) => [styles.tick, pressed && styles.pressed]}
            onPress={() => (item.done ? undoPayment(item) : openPayment(item))}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: item.done }}
            accessibilityLabel={item.quantity ? `${item.name}, ${item.quantity}` : item.name}>
            <Ionicons
              name={item.done ? 'checkmark-circle' : 'ellipse-outline'}
              size={24}
              color={item.done ? Colors.green : Colors.inactive}
            />
            <View style={styles.label}>
              <Text style={[styles.name, item.done && styles.nameDone]}>{item.name}</Text>
              {!!item.quantity && <Text style={styles.quantity}>Qty: {item.quantity}</Text>}
            </View>
          </Pressable>
          {item.price !== null && <Text style={styles.price}>{money(item.price)}</Text>}
          <Pressable
            style={({ pressed }) => pressed && styles.pressed}
            onPress={() => remove(item.id)}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${item.name}`}>
            <Ionicons name="trash-outline" size={20} color={Colors.muted} />
          </Pressable>
        </View>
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
            style={({ pressed }) => [styles.back, pressed && styles.pressed]}
            onPress={back}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Go back">
            <Ionicons name="arrow-back" size={24} color={Colors.text} />
          </Pressable>
        </View>

        {items !== null && (
          <View style={styles.summary}>
            <View style={styles.summaryTop}>
              <View style={styles.figure}>
                <Text style={styles.summaryLabel}>Spent this month</Text>
                <Text style={styles.summaryAmount} numberOfLines={1} adjustsFontSizeToFit>
                  {money(total(thisMonth))}
                </Text>
                <Text style={styles.summaryOf}>of {money(total(items))} spent in total</Text>
              </View>
              <View style={styles.pctBadge}>
                <Text style={styles.pctText}>{boughtPct}%</Text>
                <Text style={styles.pctSub}>bought</Text>
              </View>
            </View>

            <View style={styles.summaryBar}>
              <View style={[styles.summaryFill, { width: `${boughtPct}%` }]} />
            </View>

            <View style={styles.summaryStats}>
              <View style={styles.stat}>
                <Text style={styles.statLabel}>To buy</Text>
                <Text style={styles.statValue}>{toBuy.length}</Text>
              </View>
              <View style={styles.statDivider} />
              <View style={styles.stat}>
                <Text style={styles.statLabel}>Bought</Text>
                <Text style={styles.statValue}>{bought.length}</Text>
              </View>
              <View style={styles.statDivider} />
              <View style={styles.stat}>
                <Text style={styles.statLabel}>On this list</Text>
                <Text style={styles.statValue}>{money(total(bought))}</Text>
              </View>
            </View>
          </View>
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
            <Skeleton height={168} radius={16} style={styles.block} />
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

        {listed.length > 0 && (
          <View style={styles.sectionRow}>
            <Text style={styles.sectionTitle} accessibilityRole="header">
              Items
            </Text>
            <Pressable style={styles.addBtn} onPress={openAdd} accessibilityRole="button" accessibilityLabel="Add item">
              <Ionicons name="add" size={20} color="#fff" />
              <Text style={styles.addText}>Add</Text>
            </Pressable>
          </View>
        )}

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

  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 },
  heading: { flex: 1 },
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
  summaryTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 },
  figure: { flex: 1 },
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
  summaryFill: { height: 8, borderRadius: 4, backgroundColor: '#fff' },
  summaryStats: { flexDirection: 'row', marginTop: 12, alignItems: 'center' },
  stat: { flex: 1, alignItems: 'center' },
  statLabel: { color: 'rgba(255,255,255,0.75)', fontSize: 10 },
  statValue: { color: '#fff', fontSize: 13, fontWeight: '600' },
  statDivider: { width: 1, height: 24, backgroundColor: 'rgba(255,255,255,0.25)' },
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
  sectionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 24,
    marginBottom: 12,
  },
  boughtHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 24,
    marginBottom: 12,
  },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: Colors.text },
  panel: {
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.card,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  divider: { borderTopWidth: 1, borderTopColor: Colors.border },
  tick: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 16 },
  label: { flex: 1 },
  name: { fontSize: 15, color: Colors.text },
  quantity: { fontSize: 12, color: Colors.muted },
  nameDone: { color: Colors.muted, textDecorationLine: 'line-through' },
});
