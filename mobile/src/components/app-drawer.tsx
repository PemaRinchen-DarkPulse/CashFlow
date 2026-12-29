import { Ionicons } from '@expo/vector-icons';
import { Href, router } from 'expo-router';
import { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { SideDrawer } from '@/components/side-drawer';
import { Colors } from '@/constants/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];
type Item = { href: Href; label: string; icon: IconName; color: string };

const FUNDS: Item[] = [
  { href: '/emergency-fund', label: 'Emergency fund', icon: 'shield-checkmark', color: Colors.green },
  { href: '/personal-saving', label: 'Personal saving', icon: 'wallet', color: Colors.purple },
  { href: '/family-support', label: 'Family support', icon: 'people', color: Colors.pink },
];

const LISTS: Item[] = [{ href: '/shopping-list', label: 'Shopping list', icon: 'cart', color: Colors.green }];

const PAGES: Item[] = [
  { href: '/budget', label: 'Budget', icon: 'pie-chart', color: Colors.orange },
  { href: '/transaction', label: 'Transactions', icon: 'swap-horizontal', color: Colors.pink },
  { href: '/goals', label: 'Ledger', icon: 'wallet', color: Colors.lightPurple },
];

/** The menu behind the hamburger: the shopping list, the funds, and a way to the main pages. */
export function AppDrawer({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const go = (href: Href) => {
    onClose();
    router.navigate(href);
  };

  return (
    <SideDrawer visible={visible} onClose={onClose}>
      <View style={styles.body}>
        <Section title="Lists" items={LISTS} onPress={go} />
        <Section title="Funds" items={FUNDS} onPress={go} />
        <Section title="Go to" items={PAGES} onPress={go} />
      </View>
    </SideDrawer>
  );
}

function Section({ title, items, onPress }: { title: string; items: Item[]; onPress: (href: Href) => void }) {
  return (
    <View>
      <Text style={styles.sectionTitle} accessibilityRole="header">
        {title}
      </Text>
      <View style={styles.panel}>
        {items.map((item, i) => (
          <Pressable
            key={item.label}
            style={({ pressed }) => [styles.row, i > 0 && styles.divider, pressed && styles.pressed]}
            onPress={() => onPress(item.href)}
            accessibilityRole="button"
            accessibilityLabel={item.label}>
            <View style={[styles.tile, { backgroundColor: `${item.color}22` }]}>
              <Ionicons name={item.icon} size={20} color={item.color} />
            </View>
            <Text style={styles.rowText}>{item.label}</Text>
            <Ionicons name="chevron-forward" size={16} color={Colors.muted} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 16, gap: 24 },
  pressed: { opacity: 0.7 },

  sectionTitle: { fontSize: 15, fontWeight: '700', color: Colors.text, marginBottom: 12 },
  panel: {
    borderRadius: 12,
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 16,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  divider: { borderTopWidth: 1, borderTopColor: Colors.border },
  tile: { width: 40, height: 40, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, fontSize: 15, fontWeight: '600', color: Colors.text },
});
