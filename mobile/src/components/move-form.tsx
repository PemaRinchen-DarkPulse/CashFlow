import { useRef, useState } from 'react';
import { Text } from 'react-native';

import { AuthButton, AuthField, InputRef } from '@/components/auth-form';
import { FormSheet, formStyles } from '@/components/form-sheet';
import { BANK_COLOR, Choice, PickRow } from '@/components/pick-row';
import { call } from '@/utils/authed-api';
import { formatNu } from '@/utils/format';
import { Move } from '@/utils/moves';
import { useRequest } from '@/utils/use-request';

/** Whose leftover is being moved, and how much of it there is. */
export type MoveSource = { budgetId: string; name: string; month: string; left: number };

/** A budget or a goal it can go to. `room` is what a goal still needs. */
export type Destination = Choice & { room?: number };

const money = (amount: number) => formatNu(amount, Number.isInteger(amount) ? 0 : 2);

export function MoveForm({
  visible,
  source,
  destinations,
  accounts,
  moves,
  toMonth,
  onClose,
  onSaved,
}: {
  visible: boolean;
  source: MoveSource | null;
  /** Keyed "budget:<id>" or "goal:<id>". */
  destinations: Destination[];
  /** null while they could not be loaded. */
  accounts: { id: string; name: string }[] | null;
  moves: Move[];
  toMonth: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [amount, setAmount] = useState(source ? String(source.left) : '');
  const [destination, setDestination] = useState<string | undefined>();
  const [fromAccountId, setFromAccountId] = useState<string | undefined>();
  const [toAccountId, setToAccountId] = useState<string | undefined>();
  const [errors, setErrors] = useState<{ amount?: string; choice?: string }>({});
  const { busy: saving, error: saveError, run } = useRequest();
  const amountRef = useRef<InputRef>(null);

  const chips = accounts?.map((a) => ({ key: a.id, label: a.name, icon: 'business' as const, color: BANK_COLOR })) ?? null;

  // The accounts used the last time money went to this place are filled in again.
  const pick = (key: string) => {
    const [kind, id] = key.split(':');
    const last = [...moves]
      .reverse()
      .find((m) => (kind === 'goal' ? m.toGoalId : m.toBudgetId) === id && m.fromAccountId);
    const stillThere = (accountId?: string | null) => accounts?.find((a) => a.id === accountId)?.id;
    setDestination(key);
    setFromAccountId(stillThere(last?.fromAccountId));
    setToAccountId(stillThere(last?.toAccountId));
    setErrors((e) => ({ ...e, choice: undefined }));
  };

  const submit = () => {
    if (!source) return;
    const value = Math.round(Number(amount) * 100) / 100;
    const chosen = destinations.find((d) => d.key === destination);
    const next: typeof errors = {};
    if (!Number.isFinite(value) || value <= 0) next.amount = 'Enter an amount greater than 0.';
    else if (value > source.left) next.amount = `Only ${money(source.left)} is left.`;
    else if (chosen?.room !== undefined && value > chosen.room) next.amount = `The goal needs only ${money(chosen.room)}.`;
    if (!chosen) next.choice = 'Pick where to move it.';
    else if (!fromAccountId !== !toAccountId) next.choice = 'Pick both accounts, or neither.';
    else if (fromAccountId && fromAccountId === toAccountId) next.choice = 'Pick two different accounts, or neither.';

    setErrors(next);
    if (next.amount) return amountRef.current?.focus();
    if (next.choice || !chosen) return;
    const [kind, id] = chosen.key.split(':');
    run(async () => {
      const result = await call('/api/moves', {
        body: {
          fromBudgetId: source.budgetId,
          fromMonth: source.month,
          toMonth,
          ...(kind === 'goal' ? { toGoalId: id } : { toBudgetId: id }),
          amount: value,
          ...(fromAccountId ? { fromAccountId, toAccountId } : {}),
        },
      });
      if (!result.ok) return result.message;
      onSaved();
      return null;
    });
  };

  return (
    <FormSheet visible={visible} onClose={() => !saving && onClose()} title={source ? `Move from ${source.name}` : ''}>
      {(track) => (
        <>
          <AuthField
            ref={amountRef}
            label="Amount (Nu.)"
            placeholder="0.00"
            value={amount}
            onChangeText={(v) => {
              setAmount(v.replace(/[^0-9.]/g, ''));
              setErrors((e) => ({ ...e, amount: undefined }));
            }}
            error={errors.amount}
            keyboardType="numeric"
            maxLength={12}
            inputStyle={formStyles.curved}
            returnKeyType="done"
            onFocus={() => track(amountRef)}
          />
          <PickRow
            label="Move to"
            items={destinations}
            selected={destination}
            onSelect={(key) => key && pick(key)}
            empty="Add another budget or a goal first."
          />
          {/* Only needed when the money also changes banks; the transfer itself is made at the bank. */}
          <PickRow
            label="From account (optional)"
            items={chips}
            selected={fromAccountId}
            onSelect={(key) => {
              setFromAccountId(key ?? undefined);
              setErrors((e) => ({ ...e, choice: undefined }));
            }}
            optional
            empty="No bank accounts yet. Add one in Profile."
          />
          <PickRow
            label="To account (optional)"
            items={chips}
            selected={toAccountId}
            onSelect={(key) => {
              setToAccountId(key ?? undefined);
              setErrors((e) => ({ ...e, choice: undefined }));
            }}
            optional
            empty="No bank accounts yet. Add one in Profile."
          />
          {!!(errors.choice || saveError) && (
            <Text accessibilityRole="alert" style={formStyles.error}>
              {errors.choice ?? saveError}
            </Text>
          )}
          <AuthButton label="Move money" onPress={submit} busy={saving} style={formStyles.curved} />
        </>
      )}
    </FormSheet>
  );
}
