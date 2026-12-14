import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { IconName } from '@/constants/categories';
import { Colors } from '@/constants/theme';

export type TransactionRow = {
  key: string;
  title: string;
  sub: string;
  icon: IconName;
  color: string;
  bg: string;
  amount: string;
  amountColor: string;
  date?: string;
  onPress?: () => void;
};

// One rounded card with a divider between rows, shared by Home and Transactions.
export function TransactionCard({ rows }: { rows: TransactionRow[] }) {
  return (
    <View style={styles.card}>
      {rows.map((row, i) => (
        <Pressable key={row.key} style={styles.row} onPress={row.onPress} accessible={!!row.onPress}>
          <View style={[styles.icon, { backgroundColor: row.bg, borderColor: `${row.color}33` }]}>
            <Ionicons name={row.icon} size={22} color={row.color} />
          </View>
          <View style={[styles.body, i < rows.length - 1 && styles.divider]}>
            <View style={styles.info}>
              <Text style={styles.title} numberOfLines={1}>
                {row.title}
              </Text>
              <Text style={styles.sub}>{row.sub}</Text>
            </View>
            <View style={styles.right}>
              <Text style={[styles.amount, { color: row.amountColor }]}>{row.amount}</Text>
              {!!row.date && <Text style={styles.sub}>{row.date}</Text>}
            </View>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 4,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  icon: { width: 48, height: 48, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 14 },
  divider: { borderBottomWidth: 1, borderBottomColor: Colors.border },
  info: { flex: 1 },
  right: { alignItems: 'flex-end' },
  title: { fontSize: 15, fontWeight: '600', color: Colors.text },
  sub: { fontSize: 12, color: Colors.muted },
  amount: { fontSize: 14, fontWeight: '700' },
});
