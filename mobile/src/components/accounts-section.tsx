import { Ionicons } from '@expo/vector-icons';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AuthButton, AuthField, InputRef } from '@/components/auth-form';
import { FormSheet, formStyles } from '@/components/form-sheet';
import { Skeleton } from '@/components/skeleton';
import { Transfers } from '@/components/transfers';
import { Colors } from '@/constants/theme';
import { confirm } from '@/utils/confirm';
import { formatNu } from '@/utils/format';

export type Account = {
  id: string;
  name: string;
  /** What the money is for, in the user's own words. */
  purpose: string;
  balance: number;
};

export type NewAccount = Omit<Account, 'id'>;

// Every account is a bank account.
const BANK_COLOR = '#2F80ED';

export function AccountsSection({
  accounts,
  onAdd,
  onRemove,
  onChanged,
}: {
  accounts: Account[];
  /** Resolves to an error message, or null once the account is saved. */
  onAdd: (account: NewAccount) => Promise<string | null>;
  onRemove: (account: Account) => void;
  /** Called after a transfer, when balances need loading again. */
  onChanged: () => void;
}) {
  const [adding, setAdding] = useState(false);
  // A new key gives each opening an empty form.
  const [formKey, setFormKey] = useState(0);

  const openForm = () => {
    setFormKey((k) => k + 1);
    setAdding(true);
  };

  const remove = (account: Account) =>
    confirm('Delete account', `Remove "${account.name}"?`, 'Delete', () => onRemove(account));

  return (
    <View>
      <View style={styles.head}>
        <View style={styles.flex}>
          <Text style={styles.title} accessibilityRole="header">
            Accounts
          </Text>
          <Text style={styles.subtitle}>Where your money sits</Text>
        </View>
        <Pressable
          style={({ pressed }) => [styles.add, pressed && styles.pressed]}
          onPress={openForm}
          accessibilityRole="button"
          accessibilityLabel="Add account">
          <Ionicons name="add" size={18} color={Colors.purple} />
          <Text style={styles.addText}>Add account</Text>
        </Pressable>
      </View>

      <View style={styles.panel}>
        {accounts.length === 0 && <EmptyAccounts onAdd={openForm} />}
        {accounts.map((account, i) => {
          return (
            <View key={account.id} style={[styles.row, i > 0 && styles.divider]}>
              <View style={styles.flex}>
                <Text style={styles.name} numberOfLines={1}>
                  {account.name}
                  <Text style={styles.purpose}> ({account.purpose})</Text>
                </Text>
                <Text style={styles.balance}>{formatNu(account.balance, 2)}</Text>
              </View>
              <Pressable
                style={({ pressed }) => [styles.trash, pressed && styles.pressed]}
                onPress={() => remove(account)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`Delete ${account.name}`}>
                <Ionicons name="trash-outline" size={18} color={Colors.red} />
              </Pressable>
            </View>
          );
        })}
      </View>

      {accounts.length > 0 && <Transfers accounts={accounts} onChanged={onChanged} />}

      <AccountForm
        key={formKey}
        visible={adding}
        onClose={() => setAdding(false)}
        onSave={async (account) => {
          const problem = await onAdd(account);
          if (!problem) setAdding(false);
          return problem;
        }}
      />
    </View>
  );
}

function EmptyAccounts({ onAdd }: { onAdd: () => void }) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Ionicons name="business" size={28} color={BANK_COLOR} />
      </View>
      <Text style={styles.emptyTitle}>No accounts yet</Text>
      <Pressable
        style={({ pressed }) => [styles.emptyButton, pressed && styles.pressed]}
        onPress={onAdd}
        accessibilityRole="button"
        accessibilityLabel="Add your first account">
        <Ionicons name="add" size={18} color="#fff" />
        <Text style={styles.emptyButtonText}>Add your first account</Text>
      </Pressable>
    </View>
  );
}

export function AccountsSkeleton() {
  return (
    <View>
      <View style={styles.head}>
        <View style={styles.flex}>
          <Skeleton width={100} height={20} />
          <Skeleton width={152} height={12} style={styles.skeletonLine} />
        </View>
        <Skeleton width={124} height={40} radius={1000} />
      </View>

      <View style={styles.panel}>
        <View style={styles.row}>
          <View style={styles.flex}>
            <Skeleton width="55%" height={16} />
            <Skeleton width="40%" height={12} style={styles.skeletonLine} />
            <Skeleton width="35%" height={12} style={styles.skeletonLine} />
          </View>
          <Skeleton width={40} height={40} radius={12} />
        </View>
      </View>
    </View>
  );
}

function AccountForm({
  visible,
  onClose,
  onSave,
}: {
  visible: boolean;
  onClose: () => void;
  onSave: (account: NewAccount) => Promise<string | null>;
}) {
  const [name, setName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [balance, setBalance] = useState('');
  const [errors, setErrors] = useState<{ name?: string; purpose?: string; balance?: string }>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const nameRef = useRef<InputRef>(null);
  const purposeRef = useRef<InputRef>(null);
  const balanceRef = useRef<InputRef>(null);

  const submit = async () => {
    if (saving) return;
    const value = Number(balance || 0);
    const next: typeof errors = {};
    if (!name.trim()) next.name = 'Enter an account name.';
    if (!purpose.trim()) next.purpose = 'Say what this account is for.';
    if (!Number.isFinite(value)) next.balance = 'Enter a valid balance.';

    setErrors(next);
    if (next.name) nameRef.current?.focus();
    else if (next.purpose) purposeRef.current?.focus();
    else if (next.balance) balanceRef.current?.focus();
    else {
      setSaveError(null);
      setSaving(true);
      const problem = await onSave({
        name: name.trim(),
        purpose: purpose.trim(),
        balance: Math.round(value * 100) / 100,
      });
      setSaving(false);
      setSaveError(problem);
    }
  };

  return (
    <FormSheet visible={visible} onClose={onClose} title="New account">
      {(track) => (
        <>
          <AuthField
            ref={nameRef}
            label="Name"
            placeholder="e.g. Druk PNB"
            value={name}
            onChangeText={(v) => {
              setName(v);
              setErrors((e) => ({ ...e, name: undefined }));
            }}
            error={errors.name}
            maxLength={40}
            inputStyle={formStyles.curved}
            returnKeyType="next"
            onSubmitEditing={() => purposeRef.current?.focus()}
            onFocus={() => track(nameRef)}
          />

          <AuthField
            ref={purposeRef}
            label="Purpose"
            placeholder="e.g. Emergency fund"
            value={purpose}
            onChangeText={(v) => {
              setPurpose(v);
              setErrors((e) => ({ ...e, purpose: undefined }));
            }}
            error={errors.purpose}
            maxLength={30}
            inputStyle={formStyles.curved}
            returnKeyType="next"
            onSubmitEditing={() => balanceRef.current?.focus()}
            onFocus={() => track(purposeRef)}
          />

          <AuthField
            ref={balanceRef}
            label="Balance (Nu.)"
            placeholder="0.00"
            value={balance}
            onChangeText={(v) => {
              setBalance(v.replace(/[^0-9.]/g, ''));
              setErrors((e) => ({ ...e, balance: undefined }));
            }}
            error={errors.balance}
            keyboardType="numeric"
            maxLength={12}
            inputStyle={formStyles.curved}
            returnKeyType="done"
            onSubmitEditing={submit}
            onFocus={() => track(balanceRef)}
          />

          {!!saveError && (
            <Text accessibilityRole="alert" style={formStyles.error}>
              {saveError}
            </Text>
          )}

          <AuthButton label="Add account" onPress={submit} busy={saving} style={formStyles.curved} />
        </>
      )}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  skeletonLine: { marginTop: 8 },
  pressed: { opacity: 0.7 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 28, marginBottom: 12 },
  title: { fontSize: 20, fontWeight: '700', color: Colors.text },
  subtitle: { fontSize: 13, color: Colors.muted },
  add: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 1000,
    borderWidth: 1,
    borderColor: `${Colors.lightPurple}66`,
    backgroundColor: Colors.tint,
  },
  addText: { fontSize: 13, fontWeight: '600', color: Colors.purple },
  panel: {
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.card,
  },
  empty: { alignItems: 'center', paddingVertical: 32 },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderColor: `${BANK_COLOR}33`,
    backgroundColor: `${BANK_COLOR}22`,
  },
  emptyTitle: { marginTop: 16, fontSize: 16, fontWeight: '700', color: Colors.text },
  emptyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 40,
    marginTop: 20,
    paddingHorizontal: 20,
    borderRadius: 1000,
    backgroundColor: Colors.purple,
  },
  emptyButtonText: { fontSize: 13, fontWeight: '600', color: '#fff' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 16 },
  divider: { borderTopWidth: 1, borderTopColor: Colors.track },
  name: { fontSize: 15, fontWeight: '600', color: Colors.text },
  purpose: { fontSize: 12, fontWeight: '400', color: Colors.muted },
  balance: { marginTop: 4, fontSize: 14, fontWeight: '600', color: Colors.text },
  trash: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.bg,
  },
});
