import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { AppIcon } from '@/components/app-icon';
import { IconName } from '@/constants/categories';
import { Colors } from '@/constants/theme';

export type Choice = { key: string; label: string; icon: IconName; color: string };

// Every account is a bank account.
export const BANK_COLOR = '#2F80ED';

/** A labelled row of chips to pick one from, as in the transaction and payment forms. */
export function PickRow({
  label,
  items,
  selected,
  onSelect,
  optional,
  empty,
}: {
  label: string;
  /** null while the list could not be loaded. */
  items: Choice[] | null;
  selected: string | undefined;
  onSelect: (key: string | null) => void;
  /** Tapping the chosen chip again clears it. */
  optional?: boolean;
  empty?: string;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {!items || items.length === 0 ? (
        <Text style={styles.empty}>{items ? empty : 'Could not load. Check your connection.'}</Text>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={styles.scroll}
          contentContainerStyle={styles.row}>
          {items.map((c) => {
            const active = c.key === selected;
            return (
              <Pressable
                key={c.key}
                onPress={() => onSelect(active && optional ? null : c.key)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[styles.chip, active && { backgroundColor: `${c.color}22`, borderColor: c.color }]}>
                <AppIcon name={c.icon} size={16} color={c.color} />
                <Text style={[styles.chipText, active && { color: c.color, fontWeight: '600' }]}>{c.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { marginBottom: 20 },
  label: { fontSize: 14, lineHeight: 16, fontWeight: '500', color: Colors.text },
  // Reaches the sheet's edge, so the chips slide out under the padding instead of stopping short.
  scroll: { marginTop: 8, marginHorizontal: -20 },
  row: { gap: 8, paddingHorizontal: 20 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: Colors.inactive,
  },
  chipText: { fontSize: 14, color: Colors.muted },
  empty: { marginTop: 8, fontSize: 13, lineHeight: 16, color: Colors.muted },
});
