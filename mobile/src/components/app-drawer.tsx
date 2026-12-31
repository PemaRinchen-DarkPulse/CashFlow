import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Href, router } from 'expo-router';
import { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { SideDrawer } from '@/components/side-drawer';
import { Colors } from '@/constants/theme';
import { currentSession } from '@/utils/session';
import { confirmSignOut } from '@/utils/sign-out';

type IconName = ComponentProps<typeof Ionicons>['name'];
type Item = { href: Href; label: string; icon: IconName; color: string };

const ITEMS: Item[] = [
  { href: '/shopping-list', label: 'Shopping list', icon: 'cart', color: Colors.green },
  { href: '/emergency-fund', label: 'Emergency fund', icon: 'shield-checkmark', color: Colors.green },
  { href: '/personal-saving', label: 'Personal saving', icon: 'wallet', color: Colors.purple },
  { href: '/family-support', label: 'Family support', icon: 'people', color: Colors.pink },
];

/** The menu behind the hamburger: the shopping list and the funds, with Log out at the bottom. */
export function AppDrawer({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const go = (href: Href) => {
    onClose();
    router.navigate(href);
  };

  // The question waits for the menu to slide shut: iOS cannot open one pop-up while another is closing.
  const logOut = () => {
    onClose();
    setTimeout(confirmSignOut, 300);
  };

  const user = currentSession()?.user;

  return (
    <SideDrawer visible={visible} onClose={onClose}>
      <View style={styles.body}>
        {/* Whose menu this is; touching it opens the profile. */}
        <Pressable
          style={({ pressed }) => [styles.who, pressed && styles.pressed]}
          onPress={() => go('/profile')}
          accessibilityRole="button"
          accessibilityLabel="Open your profile">
          <View style={styles.avatar}>
            {user?.avatar ? (
              <Image source={{ uri: user.avatar }} style={styles.avatarImage} contentFit="cover" />
            ) : (
              <Ionicons name="person" size={24} color="#fff" />
            )}
          </View>
          <View style={styles.whoText}>
            <Text style={styles.name} numberOfLines={1}>
              {user?.name ?? 'Your profile'}
            </Text>
            {!!user?.email && (
              <Text style={styles.email} numberOfLines={1}>
                {user.email}
              </Text>
            )}
          </View>
        </Pressable>

        {ITEMS.map((item) => (
          <Pressable
            key={item.label}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            onPress={() => go(item.href)}
            accessibilityRole="button"
            accessibilityLabel={item.label}>
            <View style={[styles.tile, { backgroundColor: `${item.color}22` }]}>
              <Ionicons name={item.icon} size={20} color={item.color} />
            </View>
            <Text style={styles.rowText}>{item.label}</Text>
          </Pressable>
        ))}

        <View style={styles.foot}>
          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            onPress={logOut}
            accessibilityRole="button"
            accessibilityLabel="Log out">
            <View style={[styles.tile, { backgroundColor: `${Colors.red}22` }]}>
              <Ionicons name="log-out-outline" size={20} color={Colors.red} />
            </View>
            <Text style={[styles.rowText, { color: Colors.red }]}>Log out</Text>
          </Pressable>
        </View>
      </View>
    </SideDrawer>
  );
}

const styles = StyleSheet.create({
  body: { flexGrow: 1, paddingHorizontal: 16, gap: 8 },
  who: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 8,
    paddingBottom: 16,
    marginBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.lightPurple,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: { width: '100%', height: '100%' },
  whoText: { flex: 1 },
  name: { fontSize: 16, lineHeight: 20, fontWeight: '700', color: Colors.text },
  email: { fontSize: 12, lineHeight: 16, color: Colors.muted },
  // Takes up the spare height, which holds Log out at the bottom of the menu.
  foot: { marginTop: 'auto', paddingTop: 8, borderTopWidth: 1, borderTopColor: Colors.border },
  pressed: { opacity: 0.7 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 56, paddingHorizontal: 8 },
  tile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, fontSize: 16, fontWeight: '600', color: Colors.text },
});
