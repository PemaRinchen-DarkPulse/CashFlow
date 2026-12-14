import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ComponentProps, useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ProfileCover } from '@/components/profile-cover';
import { Colors } from '@/constants/theme';
import { api, User } from '@/utils/api';
import { SHORT_MONTHS } from '@/utils/date';
import { PhotoKind, pickPhoto } from '@/utils/photos';
import { currentSession, forgetToken, rememberedToken, setSession } from '@/utils/session';

type IconName = ComponentProps<typeof Ionicons>['name'];

function memberSince(createdAt: string) {
  const d = new Date(createdAt);
  return Number.isNaN(d.getTime()) || d.getTime() === 0 ? '—' : `${SHORT_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

async function signOut() {
  await forgetToken();
  router.replace('/');
}

function confirmSignOut() {
  const message = 'You will need your password to sign in again.';
  // Alert does nothing on web.
  if (Platform.OS === 'web') {
    if (window.confirm(`Log out?\n${message}`)) signOut();
  } else {
    Alert.alert('Log out?', message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Log out', style: 'destructive', onPress: signOut },
    ]);
  }
}

const SHORTCUTS: { label: string; href: '/budget' | '/goals' | '/transaction'; icon: IconName; color: string }[] = [
  { label: 'Budget', href: '/budget', icon: 'pie-chart', color: Colors.purple },
  { label: 'Ledger', href: '/goals', icon: 'wallet', color: Colors.pink },
  { label: 'Transaction', href: '/transaction', icon: 'swap-horizontal', color: Colors.orange },
];

function Row({
  icon,
  label,
  onPress,
  danger,
  first,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  danger?: boolean;
  first?: boolean;
}) {
  const color = danger ? Colors.red : Colors.purple;
  return (
    <Pressable
      style={({ pressed }) => [styles.row, !first && styles.divider, pressed && styles.pressed]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}>
      <View style={[styles.rowIcon, { backgroundColor: danger ? `${Colors.red}18` : Colors.tint }]}>
        <Ionicons name={icon} size={18} color={color} />
      </View>
      <Text style={[styles.rowText, danger && { color }]}>{label}</Text>
      <Ionicons name="chevron-forward" size={18} color={Colors.inactive} />
    </Pressable>
  );
}

export default function ProfileScreen() {
  // Shown at once from sign-in, then refreshed each time the tab is opened.
  const [user, setUser] = useState<User | null>(() => currentSession()?.user ?? null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [uploading, setUploading] = useState<PhotoKind | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const { top } = useSafeAreaInsets();

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        const token = currentSession()?.token ?? (await rememberedToken());
        if (cancelled) return;
        if (!token) return router.replace('/');

        const result = await api<{ user: User }>('/api/auth/me', { token });
        if (cancelled) return;
        if (result.ok) {
          setSession(token, result.data.user);
          setUser(result.data.user);
          setError(null);
        } else if (result.code === 'invalid_session' || result.code === 'no_session') {
          await signOut();
        } else setError(result.message);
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

  const changePhoto = async (kind: PhotoKind) => {
    if (uploading) return;
    setPhotoError(null);
    setUploading(kind);
    try {
      const image = await pickPhoto(kind);
      const token = currentSession()?.token;
      if (!image || !token) return;
      const result = await api<{ user: User }>(`/api/me/photos/${kind}`, { body: { image }, token });
      // Logged out while it was uploading.
      if (currentSession()?.token !== token) return;
      if (result.ok) {
        setSession(token, result.data.user);
        setUser(result.data.user);
      } else if (result.code === 'invalid_session' || result.code === 'no_session') await signOut();
      else setPhotoError(result.message);
    } catch {
      setPhotoError('Could not use that photo. Try another.');
    } finally {
      setUploading(null);
    }
  };

  const changePassword = () => {
    if (user) router.push({ pathname: '/forgot-password', params: { name: user.name, email: user.email } });
  };

  return (
    <View style={styles.safe}>
      {/* The cover reaches behind the status bar, so its icons turn light while this tab is open. */}
      {focused && user && <StatusBar style="light" />}
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {user ? (
          <>
            <ProfileCover user={user} topInset={top} uploading={uploading} onPickPhoto={changePhoto} />
            <View style={[styles.identity, styles.inset]}>
              <Text style={styles.name} numberOfLines={2}>
                {user.name}
              </Text>
              <Text style={styles.email} numberOfLines={1} selectable>
                {user.email}
              </Text>
              <View style={styles.pill}>
                <Ionicons name="calendar-outline" size={13} color={Colors.purple} />
                <Text style={styles.pillText}>Member since {memberSince(user.createdAt)}</Text>
              </View>
            </View>
          </>
        ) : (
          <Text style={[styles.title, styles.inset, { paddingTop: top }]} accessibilityRole="header">
            Profile
          </Text>
        )}

        <View style={styles.inset}>
          {error && (
            <View style={styles.error} accessibilityRole="alert">
              <Ionicons name="cloud-offline-outline" size={20} color={Colors.red} />
              <Text style={styles.errorText}>{error}</Text>
              <Pressable onPress={retry} hitSlop={12} accessibilityRole="button">
                <Text style={styles.retry}>Try again</Text>
              </Pressable>
            </View>
          )}

          {photoError && (
            <View style={styles.error} accessibilityRole="alert">
              <Ionicons name="image-outline" size={20} color={Colors.red} />
              <Text style={styles.errorText}>{photoError}</Text>
              <Pressable onPress={() => setPhotoError(null)} hitSlop={12} accessibilityRole="button">
                <Text style={styles.retry}>Dismiss</Text>
              </Pressable>
            </View>
          )}

          {user ? (
            <View style={styles.shortcuts}>
              {SHORTCUTS.map((item) => (
                <Pressable
                  key={item.href}
                  style={({ pressed }) => [styles.shortcut, pressed && styles.pressed]}
                  onPress={() => router.navigate(item.href)}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${item.label}`}>
                  <View style={[styles.shortcutIcon, { backgroundColor: `${item.color}1F` }]}>
                    <Ionicons name={item.icon} size={22} color={item.color} />
                  </View>
                  <Text style={styles.shortcutText} numberOfLines={1}>
                    {item.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : (
            !error && <ActivityIndicator style={styles.loading} size="large" color={Colors.purple} />
          )}

          <Text style={styles.sectionTitle}>Account</Text>
          <View style={styles.panel}>
            {user && <Row icon="lock-closed-outline" label="Change password" onPress={changePassword} first />}
            <Row icon="log-out-outline" label="Log out" onPress={confirmSignOut} danger first={!user} />
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.bg },
  scroll: { paddingBottom: 24 },
  inset: { paddingHorizontal: 20 },
  title: { marginTop: 8, fontSize: 24, fontWeight: '700', color: Colors.text },
  loading: { marginVertical: 48 },
  error: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 16,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: `${Colors.red}55`,
    backgroundColor: Colors.card,
  },
  errorText: { flex: 1, fontSize: 13, color: Colors.text },
  retry: { fontSize: 13, fontWeight: '700', color: Colors.purple },
  sectionTitle: { marginTop: 24, marginBottom: 12, fontSize: 15, fontWeight: '700', color: Colors.text },
  panel: {
    paddingHorizontal: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.card,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 12 },
  divider: { borderTopWidth: 1, borderTopColor: Colors.track },
  pressed: { opacity: 0.7 },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.tint,
  },
  rowText: { flex: 1, fontSize: 14, fontWeight: '600', color: Colors.text },
  identity: { alignItems: 'center', marginTop: 10 },
  name: { fontSize: 22, fontWeight: '700', textAlign: 'center', color: Colors.text },
  email: { marginTop: 2, fontSize: 13, color: Colors.muted },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: Colors.tint,
  },
  pillText: { fontSize: 12, fontWeight: '600', color: Colors.purple },
  shortcuts: { flexDirection: 'row', gap: 12, marginTop: 20 },
  shortcut: {
    flex: 1,
    alignItems: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.card,
  },
  shortcutIcon: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  shortcutText: { fontSize: 12, fontWeight: '600', color: Colors.text },
});
