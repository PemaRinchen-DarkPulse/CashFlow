import { Ionicons } from '@expo/vector-icons';
import { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthButton, AuthField, InputRef } from '@/components/auth-form';
import { DatePicker } from '@/components/date-picker';
import { FormSheet, formStyles } from '@/components/form-sheet';
import { IconName } from '@/constants/categories';
import { Colors } from '@/constants/theme';
import { confirm } from '@/utils/confirm';
import { addDays, addMonths, daysBetween, formatDate, startOfDay } from '@/utils/date';
import { formatNu } from '@/utils/format';

// 'owe' is money I have to pay back, 'owed' is money someone has to pay me.
type Kind = 'goal' | 'owe' | 'owed';

type Entry = {
  id: string;
  kind: Kind;
  name: string; // goal title, or the other person's name
  total: number;
  paid: number; // saved so far, or repaid so far
  due: number | null;
  icon?: IconName; // goals only
  note?: string; // debts only
};

type Tab = 'goals' | 'dues';

const GOAL_ICONS: { icon: IconName; color: string }[] = [
  { icon: 'flag', color: Colors.purple },
  { icon: 'phone-portrait', color: Colors.lightPurple },
  { icon: 'laptop', color: '#2F80ED' },
  { icon: 'airplane', color: '#1BA3B8' },
  { icon: 'car', color: Colors.orange },
  { icon: 'home', color: '#C2793B' },
  { icon: 'school', color: '#8E5BD8' },
  { icon: 'gift', color: Colors.pink },
];

function goalIcon(icon?: IconName) {
  return GOAL_ICONS.find((o) => o.icon === icon) ?? GOAL_ICONS[0];
}

function money(amount: number) {
  return formatNu(amount, Number.isInteger(amount) ? 0 : 2);
}

function round2(amount: number) {
  return Math.round(amount * 100) / 100;
}

function remainingOf(e: Entry) {
  return round2(e.total - e.paid);
}

// Open entries first, nearest due date on top; finished ones sink to the bottom.
function byUrgency(a: Entry, b: Entry) {
  const done = Number(remainingOf(a) <= 0) - Number(remainingOf(b) <= 0);
  return done || (a.due ?? Number.MAX_SAFE_INTEGER) - (b.due ?? Number.MAX_SAFE_INTEGER);
}

function dueLabel(due: number | null, today: number) {
  if (due === null) return { text: 'No due date', overdue: false };
  const days = daysBetween(today, due);
  const plural = Math.abs(days) === 1 ? 'day' : 'days';
  if (days < 0)
    return {
      text: `${formatDate(due)} · ${-days} ${plural} overdue`,
      overdue: true,
    };
  if (days === 0) return { text: `${formatDate(due)} · due today`, overdue: false };
  return {
    text: `${formatDate(due)} · ${days} ${plural} left`,
    overdue: false,
  };
}

function seed(): Entry[] {
  const t = startOfDay(new Date());
  return [
    {
      id: '1',
      kind: 'goal',
      name: 'New phone',
      icon: 'phone-portrait',
      total: 35000,
      paid: 12000,
      due: addMonths(t, 4),
    },
    {
      id: '2',
      kind: 'goal',
      name: 'Bangkok trip',
      icon: 'airplane',
      total: 100000,
      paid: 15000,
      due: addMonths(t, 9),
    },
    {
      id: '3',
      kind: 'owe',
      name: 'Dorji',
      note: 'Lunch and taxi',
      total: 1500,
      paid: 500,
      due: addDays(t, 6),
    },
    {
      id: '4',
      kind: 'owed',
      name: 'Karma',
      note: 'Football fees',
      total: 1000,
      paid: 0,
      due: addDays(t, -3),
    },
    { id: '5', kind: 'owed', name: 'Sonam', total: 600, paid: 200, due: null },
  ];
}

export default function GoalsScreen() {
  const [entries, setEntries] = useState<Entry[]>(seed);
  const [tab, setTab] = useState<Tab>('goals');
  const [editing, setEditing] = useState<Entry | null>(null);
  const [paying, setPaying] = useState<Entry | null>(null);
  // Separate from `paying` so the sheet keeps its text while it slides closed.
  const [payOpen, setPayOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);

  const today = startOfDay(new Date());

  const ofKind = (kind: Kind) => entries.filter((e) => e.kind === kind).sort(byUrgency);
  const goals = ofKind('goal');
  const iOwe = ofKind('owe');
  const owedToMe = ofKind('owed');
  // One list for both directions; each card's colour says which way the money goes.
  const dues = [...iOwe, ...owedToMe].sort(byUrgency);

  const outstanding = (list: Entry[]) => round2(list.reduce((sum, e) => sum + remainingOf(e), 0));
  const saved = round2(goals.reduce((sum, e) => sum + e.paid, 0));

  const openForm = (entry: Entry | null) => {
    setEditing(entry);
    setFormKey((k) => k + 1);
    setFormOpen(true);
  };
  const openPay = (entry: Entry) => {
    setFormKey((k) => k + 1);
    setPaying(entry);
    setPayOpen(true);
  };

  const save = (data: Omit<Entry, 'id'>) => {
    if (editing) {
      setEntries((list) => list.map((e) => (e.id === editing.id ? { ...data, id: e.id } : e)));
    } else {
      setEntries((list) => [...list, { ...data, id: String(Date.now()) }]);
    }
    setFormOpen(false);
  };

  const pay = (amount: number) => {
    if (!paying) return;
    const id = paying.id;
    setEntries((list) => list.map((e) => (e.id === id ? { ...e, paid: round2(e.paid + amount) } : e)));
    setPayOpen(false);
  };

  // The form asks before calling this.
  const remove = () => {
    if (!editing) return;
    const target = editing;
    setEntries((list) => list.filter((e) => e.id !== target.id));
    setFormOpen(false);
  };

  const cards = (list: Entry[]) =>
    list.map((e) => (
      <LedgerCard key={e.id} entry={e} today={today} onEdit={() => openForm(e)} onPay={() => openPay(e)} />
    ));

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>Goals & Dues</Text>
            <Text style={styles.subtitle}>{entries.length} records</Text>
          </View>
          <Pressable
            style={styles.addBtn}
            onPress={() => openForm(null)}
            accessibilityRole="button"
            accessibilityLabel={tab === 'goals' ? 'Add goal' : 'Add due'}>
            <Ionicons name="add" size={20} color="#fff" />
            <Text style={styles.addText}>Add</Text>
          </Pressable>
        </View>

        <View style={styles.summary}>
          <Stat icon="arrow-up-circle" tint="#FFB3B6" label="You owe" value={money(outstanding(iOwe))} />
          <View style={styles.statDivider} />
          <Stat icon="arrow-down-circle" tint="#8FF0C4" label="Owed to you" value={money(outstanding(owedToMe))} />
          <View style={styles.statDivider} />
          <Stat icon="flag" tint="#fff" label="Saved" value={money(saved)} />
        </View>

        <View style={[styles.segment, styles.tabs]}>
          {(['goals', 'dues'] as Tab[]).map((t) => (
            <Pressable
              key={t}
              onPress={() => setTab(t)}
              style={[styles.segItem, styles.tabItem, tab === t && styles.segActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: tab === t }}>
              <Text style={[styles.segText, tab === t && styles.segTextActive]}>
                {t === 'goals' ? 'Goals' : 'Dues'}
              </Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.list}>
          {tab === 'goals' ? (
            goals.length ? (
              cards(goals)
            ) : (
              <Text style={styles.empty}>No goals yet. Tap Add to start saving.</Text>
            )
          ) : dues.length ? (
            cards(dues)
          ) : (
            <Text style={styles.empty}>No dues yet. Tap Add to record one.</Text>
          )}
        </View>
      </ScrollView>

      <EntryForm
        key={`entry-${formKey}`}
        visible={formOpen}
        editing={editing}
        initialKind={tab === 'goals' ? 'goal' : 'owe'}
        today={today}
        onClose={() => setFormOpen(false)}
        onSave={save}
        onDelete={remove}
      />
      <PayForm key={`pay-${formKey}`} visible={payOpen} entry={paying} onClose={() => setPayOpen(false)} onSave={pay} />
    </SafeAreaView>
  );
}

function Stat({ icon, tint, label, value }: { icon: IconName; tint: string; label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <View style={styles.statHead}>
        <Ionicons name={icon} size={16} color={tint} />
        <Text style={styles.statLabel}>{label}</Text>
      </View>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

function LedgerCard({
  entry,
  today,
  onEdit,
  onPay,
}: {
  entry: Entry;
  today: number;
  onEdit: () => void;
  onPay: () => void;
}) {
  const isGoal = entry.kind === 'goal';
  const left = remainingOf(entry);
  const done = left <= 0;
  const pct = entry.total > 0 ? Math.floor((entry.paid / entry.total) * 100) : 0;
  const { icon, color: goalColor } = goalIcon(entry.icon);
  const color = isGoal ? goalColor : entry.kind === 'owe' ? Colors.red : Colors.green;
  const due = dueLabel(entry.due, today);
  const action = isGoal ? 'Add' : entry.kind === 'owe' ? 'Pay' : 'Received';

  return (
    // Touching anywhere edits; screen readers use the title row so the action button stays reachable.
    <Pressable style={[styles.card, done && styles.cardDone]} onPress={onEdit} accessible={false}>
      <Pressable
        style={styles.cardTop}
        onPress={onEdit}
        accessibilityRole="button"
        accessibilityLabel={`Edit ${entry.name}${isGoal ? '' : entry.kind === 'owe' ? ', you owe' : ', owes you'}`}>
        <View style={[styles.tile, { backgroundColor: `${color}22`, borderColor: `${color}33` }]}>
          {isGoal ? (
            <Ionicons name={icon} size={22} color={color} />
          ) : (
            <Text style={[styles.initial, { color }]}>{entry.name.charAt(0).toUpperCase()}</Text>
          )}
        </View>
        <View style={styles.flex}>
          <Text style={styles.cardName} numberOfLines={1}>
            {entry.name}
          </Text>
          {!!entry.note && (
            <Text style={styles.cardSub} numberOfLines={1}>
              {entry.note}
            </Text>
          )}
          <Text style={[styles.cardSub, due.overdue && !done && styles.overdue]}>{due.text}</Text>
        </View>
        <Text style={styles.pct}>{pct}%</Text>
      </Pressable>

      <View style={styles.track}>
        <View style={[styles.fill, { width: `${Math.min(pct, 100)}%`, backgroundColor: color }]} />
      </View>

      <View style={styles.cardBottom}>
        <View style={styles.flex}>
          <Text style={[styles.amount, !isGoal && { color }]}>{money(isGoal ? entry.paid : Math.max(left, 0))}</Text>
          <Text style={styles.cardSub}>
            {isGoal
              ? `of ${money(entry.total)} · ${money(Math.max(left, 0))} to go`
              : `left of ${money(entry.total)} · ${money(entry.paid)} paid`}
          </Text>
        </View>
        {done ? (
          <View style={styles.pill}>
            <Ionicons name="checkmark" size={16} color={Colors.green} />
            <Text style={[styles.pillText, { color: Colors.green }]}>{isGoal ? 'Reached' : 'Settled'}</Text>
          </View>
        ) : (
          <Pressable
            style={styles.pill}
            onPress={onPay}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={isGoal ? `Add money to ${entry.name}` : `Record payment for ${entry.name}`}>
            <Ionicons name="add" size={16} color={Colors.purple} />
            <Text style={styles.pillText}>{action}</Text>
          </Pressable>
        )}
      </View>
    </Pressable>
  );
}

// Per-field messages, like the budget and account forms.
type EntryErrors = { name?: string; total?: string };

const ICON_PER_ROW = 4;

function EntryForm({
  visible,
  editing,
  initialKind,
  today,
  onClose,
  onSave,
  onDelete,
}: {
  visible: boolean;
  editing: Entry | null;
  initialKind: Kind;
  today: number;
  onClose: () => void;
  onSave: (data: Omit<Entry, 'id'>) => void;
  onDelete: () => void;
}) {
  const [kind, setKind] = useState<Kind>(editing?.kind ?? initialKind);
  const [name, setName] = useState(editing?.name ?? '');
  const [total, setTotal] = useState(editing ? String(editing.total) : '');
  const [note, setNote] = useState(editing?.note ?? '');
  const [icon, setIcon] = useState<IconName>(editing?.icon ?? GOAL_ICONS[0].icon);
  // New goals start three months out; new dues have no date until one is chosen.
  const [due, setDue] = useState<number | null>(
    editing ? editing.due : initialKind === 'goal' ? addMonths(today, 3) : null,
  );
  const [errors, setErrors] = useState<EntryErrors>({});
  const [calendarOpen, setCalendarOpen] = useState(false);
  const nameRef = useRef<InputRef>(null);
  const totalRef = useRef<InputRef>(null);
  const noteRef = useRef<InputRef>(null);

  const isGoal = kind === 'goal';
  const title = `${editing ? 'Edit' : 'New'} ${isGoal ? 'goal' : 'due'}`;

  const change =
    (set: (value: string) => void, field: keyof EntryErrors, numeric = false) =>
    (value: string) => {
      set(numeric ? value.replace(/[^0-9.]/g, '') : value);
      setErrors((e) => ({ ...e, [field]: undefined }));
    };

  // Money already put in is changed from the card, not here.
  const paid = editing?.paid ?? 0;

  const submit = () => {
    const totalValue = round2(Number(total));
    const next: EntryErrors = {};
    if (!name.trim()) next.name = isGoal ? 'Enter a goal name.' : 'Enter the person’s name.';
    if (!Number.isFinite(totalValue) || totalValue <= 0) next.total = 'Enter an amount greater than 0.';
    else if (totalValue < paid) {
      next.total = `${isGoal ? 'Target' : 'Amount'} cannot be less than the ${money(paid)} ${isGoal ? 'saved' : 'paid'}.`;
    }

    setErrors(next);
    if (next.name) nameRef.current?.focus();
    else if (next.total) totalRef.current?.focus();
    else {
      onSave({
        kind,
        name: name.trim(),
        total: totalValue,
        paid,
        due,
        icon: isGoal ? icon : undefined,
        note: isGoal ? undefined : note.trim() || undefined,
      });
    }
  };

  const askDelete = () => confirm('Delete record', `Remove "${editing?.name}"?`, 'Delete', onDelete);

  return (
    <FormSheet
      visible={visible}
      // Back closes the calendar first, and only then the form.
      onClose={() => (calendarOpen ? setCalendarOpen(false) : onClose())}
      title={calendarOpen ? (isGoal ? 'Target date' : 'Due date') : title}>
      {(track) =>
        calendarOpen ? (
          // The calendar takes the place of the fields, so the sheet is never covered by a third layer.
          <>
            <DatePicker
              value={due}
              onSelect={(day) => {
                setDue(day);
                setCalendarOpen(false);
              }}
            />
            <Pressable
              style={styles.calendarBack}
              onPress={() => setCalendarOpen(false)}
              hitSlop={8}
              accessibilityRole="button">
              <Text style={styles.link}>Cancel</Text>
            </Pressable>
          </>
        ) : (
          <>
            {!isGoal && (
              <View style={[styles.segment, styles.kindSwitch]}>
                {(['owe', 'owed'] as Kind[]).map((k) => (
                  <Pressable
                    key={k}
                    onPress={() => setKind(k)}
                    style={[styles.segItem, kind === k && styles.segActive]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: kind === k }}>
                    <Text style={[styles.segText, kind === k && styles.segTextActive]}>
                      {k === 'owe' ? 'I owe' : 'Owes me'}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}

            <AuthField
              ref={nameRef}
              label={isGoal ? 'Goal' : 'Person'}
              placeholder={isGoal ? 'e.g. New phone' : 'e.g. Sonam'}
              value={name}
              onChangeText={change(setName, 'name')}
              error={errors.name}
              maxLength={40}
              inputStyle={formStyles.curved}
              returnKeyType="next"
              onSubmitEditing={() => totalRef.current?.focus()}
              onFocus={() => track(nameRef)}
            />

            <AuthField
              ref={totalRef}
              label={isGoal ? 'Target (Nu.)' : 'Amount (Nu.)'}
              placeholder="0.00"
              value={total}
              onChangeText={change(setTotal, 'total', true)}
              error={errors.total}
              keyboardType="numeric"
              maxLength={12}
              inputStyle={formStyles.curved}
              // Done only closes the keyboard; saving happens from the button alone.
              returnKeyType={isGoal ? 'done' : 'next'}
              onSubmitEditing={isGoal ? undefined : () => noteRef.current?.focus()}
              onFocus={() => track(totalRef)}
            />

            {!isGoal && (
              <AuthField
                ref={noteRef}
                label="Note (optional)"
                placeholder="What was it for?"
                value={note}
                onChangeText={setNote}
                maxLength={40}
                inputStyle={formStyles.curved}
                returnKeyType="done"
                onFocus={() => track(noteRef)}
              />
            )}

            <View style={styles.field}>
              <View style={styles.dueHead}>
                <Text style={styles.fieldLabel}>{isGoal ? 'Target date' : 'Due date'}</Text>
                {due !== null && (
                  <Pressable onPress={() => setDue(null)} hitSlop={12} accessibilityRole="button">
                    <Text style={styles.link}>Clear</Text>
                  </Pressable>
                )}
              </View>
              <Pressable
                style={styles.dateBox}
                onPress={() => setCalendarOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={due === null ? 'Choose a date' : `Date ${formatDate(due)}, change`}>
                <Text style={[styles.dateText, due === null && styles.datePlaceholder]}>
                  {due === null ? 'Select a date' : formatDate(due)}
                </Text>
                <Ionicons name="calendar-outline" size={20} color={Colors.purple} />
              </Pressable>
            </View>

            {isGoal && (
              <View style={styles.field}>
                <Text style={styles.fieldLabel}>Icon</Text>
                <View style={styles.iconGrid}>
                  {/* Rows spread edge to edge, like the budget form. */}
                  {[0, ICON_PER_ROW].map((start) => (
                    <View key={start} style={styles.iconRow}>
                      {GOAL_ICONS.slice(start, start + ICON_PER_ROW).map((o) => (
                        <Pressable
                          key={o.icon}
                          onPress={() => setIcon(o.icon)}
                          accessibilityRole="button"
                          accessibilityLabel={`${o.icon} icon`}
                          accessibilityState={{ selected: icon === o.icon }}
                          style={[
                            styles.iconOption,
                            { backgroundColor: `${o.color}22` },
                            icon === o.icon && { borderColor: o.color },
                          ]}>
                          <Ionicons name={o.icon} size={24} color={o.color} />
                        </Pressable>
                      ))}
                    </View>
                  ))}
                </View>
              </View>
            )}

            <View style={styles.sheetActions}>
              {editing && (
                <Pressable
                  style={({ pressed }) => [styles.deleteBtn, pressed && styles.pressed]}
                  onPress={askDelete}
                  accessibilityRole="button"
                  accessibilityLabel="Delete record">
                  <Ionicons name="trash-outline" size={20} color={Colors.red} />
                </Pressable>
              )}
              <AuthButton
                label={editing ? 'Save changes' : isGoal ? 'Add goal' : 'Add due'}
                onPress={submit}
                style={[formStyles.curved, styles.saveBtn]}
              />
            </View>
          </>
        )
      }
    </FormSheet>
  );
}

function PayForm({
  visible,
  entry,
  onClose,
  onSave,
}: {
  visible: boolean;
  entry: Entry | null;
  onClose: () => void;
  onSave: (amount: number) => void;
}) {
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | undefined>();
  const amountRef = useRef<InputRef>(null);

  const left = entry ? remainingOf(entry) : 0;
  const isGoal = entry?.kind === 'goal';
  const title = !entry
    ? ''
    : isGoal
      ? `Add to ${entry.name}`
      : entry.kind === 'owe'
        ? `Pay ${entry.name}`
        : `Received from ${entry.name}`;

  const submit = () => {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) setError('Enter an amount greater than 0.');
    else if (value > left) setError(`Only ${money(left)} is left.`);
    else return onSave(value);
    amountRef.current?.focus();
  };

  return (
    <FormSheet visible={visible} onClose={onClose} title={title}>
      {(track) => (
        <>
          <AuthField
            ref={amountRef}
            label="Amount (Nu.)"
            placeholder="0.00"
            value={amount}
            onChangeText={(v) => {
              setAmount(v.replace(/[^0-9.]/g, ''));
              setError(undefined);
            }}
            error={error}
            keyboardType="numeric"
            maxLength={12}
            containerStyle={styles.payField}
            inputStyle={formStyles.curved}
            returnKeyType="done"
            onFocus={() => track(amountRef)}
          />
          <Pressable
            style={styles.fillBtn}
            onPress={() => {
              setAmount(String(left));
              setError(undefined);
            }}
            hitSlop={12}
            accessibilityRole="button">
            <Text style={styles.link}>Use the full {money(left)}</Text>
          </Pressable>
          <AuthButton label={isGoal ? 'Add money' : 'Record payment'} onPress={submit} style={formStyles.curved} />
        </>
      )}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.bg },
  scroll: { paddingHorizontal: 20, paddingBottom: 32 },
  flex: { flex: 1 },

  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
  },
  title: { fontSize: 26, fontWeight: '700', color: Colors.text },
  subtitle: { fontSize: 13, color: Colors.muted },
  addBtn: {
    height: 40,
    paddingLeft: 12,
    paddingRight: 16,
    borderRadius: 20,
    backgroundColor: Colors.purple,
    flexDirection: 'row',
    gap: 4,
    alignItems: 'center',
  },
  addText: { color: '#fff', fontSize: 14, fontWeight: '600' },

  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    borderRadius: 20,
    paddingVertical: 16,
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
  statDivider: {
    width: 1,
    height: 28,
    backgroundColor: 'rgba(255,255,255,0.25)',
  },

  segment: {
    flexDirection: 'row',
    backgroundColor: Colors.bg,
    borderRadius: 12,
    padding: 4,
  },
  tabs: { backgroundColor: Colors.card, marginTop: 16, padding: 0 },
  tabItem: { paddingVertical: 12, borderRadius: 12 },
  segItem: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 8,
  },
  segActive: { backgroundColor: Colors.purple },
  segText: { fontSize: 14, color: Colors.muted, fontWeight: '500' },
  segTextActive: { color: '#fff', fontWeight: '600' },

  list: { marginTop: 16 },
  empty: {
    fontSize: 13,
    color: Colors.muted,
    textAlign: 'center',
    paddingVertical: 24,
  },

  card: {
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 20,
    padding: 16,
    marginBottom: 12,
    gap: 16,
  },
  cardDone: { opacity: 0.65 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tile: {
    width: 48,
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initial: { fontSize: 18, fontWeight: '700' },
  cardName: { fontSize: 16, fontWeight: '600', color: Colors.text },
  cardSub: { fontSize: 12, color: Colors.muted },
  overdue: { color: Colors.red, fontWeight: '600' },
  pct: { fontSize: 18, fontWeight: '700', color: Colors.text },
  track: {
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.track,
    overflow: 'hidden',
  },
  fill: { height: 8, borderRadius: 4 },
  cardBottom: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  amount: { fontSize: 20, fontWeight: '700', color: Colors.text },
  pill: {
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
  pillText: { color: Colors.purple, fontWeight: '600', fontSize: 13 },

  pressed: { opacity: 0.7 },

  // Forms match the ones in Budget and Accounts: same label, spacing and icon grid.
  field: { marginBottom: 20 },
  kindSwitch: { marginBottom: 20 },
  payField: { marginBottom: 12 },
  fieldLabel: {
    fontSize: 14,
    lineHeight: 16,
    fontWeight: '500',
    color: Colors.text,
  },
  dueHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  link: {
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '700',
    color: Colors.purple,
  },
  dateBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 44,
    marginTop: 8,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: Colors.inactive,
    borderRadius: 12,
    backgroundColor: '#fff',
    overflow: 'hidden',
  },
  dateText: { fontSize: 15, color: Colors.text },
  datePlaceholder: { color: Colors.muted },
  iconGrid: { gap: 8, marginTop: 8 },
  iconRow: { flexDirection: 'row', justifyContent: 'space-between' },
  iconOption: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  calendarBack: { alignSelf: 'center', paddingVertical: 12 },
  fillBtn: { alignSelf: 'flex-start', marginBottom: 20 },
  sheetActions: { flexDirection: 'row', gap: 12 },
  deleteBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: `${Colors.red}55`,
    backgroundColor: `${Colors.red}1F`,
  },
  saveBtn: { flex: 1 },
});
