import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ComponentProps, useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Account, AccountsSection, AccountsSkeleton, NewAccount } from '@/components/accounts-section';
import { AppIcon } from '@/components/app-icon';
import { ProfileCover, ProfileCoverSkeleton } from '@/components/profile-cover';
import { Skeleton, SkeletonGroup } from '@/components/skeleton';
import { Colors } from '@/constants/theme';
import { api, User } from '@/utils/api';
import { notify } from '@/utils/confirm';
import { daysBetween, startOfDay } from '@/utils/date';
import { formatNu } from '@/utils/format';
import { PhotoKind, pickPhoto } from '@/utils/photos';
import { confirmSignOut, signOut } from '@/utils/sign-out';
import { currentSession, rememberedToken, setSession } from '@/utils/session';

type IconName = ComponentProps<typeof Ionicons>['name'];

// Calendar days since the account was made, counting the first one.
function daysJoined(createdAt: string) {
  const joined = Date.parse(createdAt);
  return joined > 0 ? String(daysBetween(startOfDay(new Date(joined)), startOfDay(new Date())) + 1) : '—';
}

function showAbout() {
  const title = 'Cash Flow';
  const message = `Version ${Constants.expoConfig?.version ?? '—'}\nMade by Pema Rinchen`;
  notify(title, message);
}

function Stat({ value, label, first }: { value: string; label: string; first?: boolean }) {
  return (
    <View style={[styles.stat, first ? styles.statWide : styles.statDivider]}>
      <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

// Stands in for the screen's top half while the account is being fetched.
function ProfileSkeleton({ topInset }: { topInset: number }) {
  return (
    <SkeletonGroup label="Loading profile">
      <ProfileCoverSkeleton topInset={topInset} />
      <View style={styles.inset}>
        <View style={styles.identity}>
          <Skeleton width={180} height={28} />
          <Skeleton width={220} height={16} style={styles.skeletonLine} />
        </View>
        <View style={styles.stats}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={[styles.stat, i === 0 ? styles.statWide : styles.statDivider]}>
              <Skeleton width="70%" height={16} />
              <Skeleton width="50%" height={12} style={styles.skeletonLine} />
            </View>
          ))}
        </View>
        <AccountsSkeleton />
      </View>
    </SkeletonGroup>
  );
}

// One line of the settings list: a plain icon, the label, an optional value, and a chevron.
function Row({
  icon,
  label,
  value,
  onPress,
  danger,
  first,
}: {
  icon: IconName;
  label: string;
  value?: string;
  onPress: () => void;
  danger?: boolean;
  first?: boolean;
}) {
  const tone = danger ? Colors.red : Colors.text;
  return (
    <>
      {/* Starts under the label, not the icon. */}
      {!first && <View style={styles.divider} />}
      <Pressable
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}>
        <AppIcon name={icon} size={24} color={tone} />
        <Text style={[styles.rowText, danger && { color: tone }]} numberOfLines={1}>
          {label}
        </Text>
        {!!value && <Text style={styles.rowValue}>{value}</Text>}
        {!danger && <Ionicons name="chevron-forward" size={16} color={Colors.inactive} />}
      </Pressable>
    </>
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
  const [scrolled, setScrolled] = useState(false);
  // null until the first fetch finishes.
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);
  const { top } = useSafeAreaInsets();
  const balance = (accounts ?? []).reduce((sum, a) => sum + a.balance, 0);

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

        const [result, saved] = await Promise.all([
          api<{ user: User }>('/api/auth/me', { token }),
          api<{ accounts: Account[] }>('/api/accounts', { token }),
        ]);
        if (cancelled) return;
        if (result.ok) {
          setSession(token, result.data.user);
          setUser(result.data.user);
          setError(null);
        } else if (result.code === 'invalid_session' || result.code === 'no_session') {
          await signOut();
          return;
        } else setError(result.message);

        if (saved.ok) {
          setAccounts(saved.data.accounts);
          setAccountError(null);
        } else if (result.ok) setAccountError(saved.message);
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

  const addAccount = async (account: NewAccount) => {
    const token = currentSession()?.token;
    if (!token) return 'Sign in again to add an account.';
    const result = await api<{ account: Account }>('/api/accounts', { body: account, token });
    if (result.ok) {
      setAccounts((list) => [...(list ?? []), result.data.account]);
      return null;
    }
    if (result.code === 'invalid_session' || result.code === 'no_session') await signOut();
    return result.message;
  };

  const removeAccount = async (account: Account) => {
    const token = currentSession()?.token;
    if (!token) return;
    setAccountError(null);
    const result = await api<null>(`/api/accounts/${account.id}`, { method: 'DELETE', token });
    // Already gone on the server is as good as deleted.
    if (result.ok || result.code === 'account_not_found') {
      setAccounts((list) => (list ?? []).filter((a) => a.id !== account.id));
    } else if (result.code === 'invalid_session' || result.code === 'no_session') await signOut();
    else setAccountError(result.message);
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

  const changePin = () => {
    router.push('/change-pin');
  };

  return (
    <View style={styles.safe}>
      {/* A cover photo reaches behind the status bar, so its icons turn light over it. */}
      {focused && !scrolled && user?.cover && <StatusBar style="light" />}
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={(e) => setScrolled(e.nativeEvent.contentOffset.y > 8)}>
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
            </View>
          </>
        ) : error ? (
          <Text style={[styles.title, styles.inset, { paddingTop: top }]} accessibilityRole="header">
            Profile
          </Text>
        ) : (
          <ProfileSkeleton topInset={top} />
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

          {accountError && (
            <View style={styles.error} accessibilityRole="alert">
              <Ionicons name="cloud-offline-outline" size={20} color={Colors.red} />
              <Text style={styles.errorText}>{accountError}</Text>
              <Pressable onPress={retry} hitSlop={12} accessibilityRole="button">
                <Text style={styles.retry}>Try again</Text>
              </Pressable>
            </View>
          )}

          {user && (
            <>
              <View style={styles.stats}>
                <Stat value={formatNu(balance, 2)} label="Net balance" first />
                <Stat value={accounts ? String(accounts.length) : '—'} label="Accounts" />
                <Stat value={daysJoined(user.createdAt)} label="Days joined" />
              </View>
              {accounts ? (
                <AccountsSection
                  accounts={accounts}
                  onAdd={addAccount}
                  onRemove={removeAccount}
                  onChanged={() => setAttempt((n) => n + 1)}
                />
              ) : (
                !accountError && <AccountsSkeleton />
              )}
            </>
          )}

          <Text style={styles.sectionTitle} accessibilityRole="header">
            Settings
          </Text>
          <Text style={styles.sectionSub}>Shortcuts, your PIN and app details</Text>
          <View style={styles.panel}>
            <Row icon="pie-chart-outline" label="Manage budgets" onPress={() => router.navigate('/budget')} first />
            <Row icon="trophy-outline" label="Goals & debts" onPress={() => router.navigate('/goals')} />
          </View>
          <View style={[styles.panel, styles.group]}>
            {user && <Row icon="lock-closed-outline" label="Change PIN" onPress={changePin} first />}
            <Row
              icon="information-circle-outline"
              label="About Cash Flow"
              value={`v${Constants.expoConfig?.version ?? '—'}`}
              onPress={showAbout}
              first={!user}
            />
          </View>
          <View style={[styles.panel, styles.group]}>
            <Row icon="log-out-outline" label="Log out" onPress={confirmSignOut} danger first />
          </View>
        </View>
      </ScrollView>
      {/* Keeps scrolled content from running into the clock and battery. */}
      {scrolled && <View style={[styles.statusFill, { height: top }]} />}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.bg },
  scroll: { paddingBottom: 24 },
  statusFill: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: Colors.bg },
  inset: { paddingHorizontal: 20 },
  title: { marginTop: 8, fontSize: 24, fontWeight: '700', color: Colors.text },
  skeletonLine: { marginTop: 8 },
  error: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 16,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: `${Colors.red}55`,
    backgroundColor: Colors.card,
  },
  errorText: { flex: 1, fontSize: 13, color: Colors.text },
  retry: { fontSize: 13, fontWeight: '700', color: Colors.purple },
  sectionTitle: { marginTop: 28, fontSize: 20, fontWeight: '700', color: Colors.text },
  sectionSub: { marginTop: 4, marginBottom: 12, fontSize: 12, lineHeight: 16, color: Colors.muted },
  panel: {
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.card,
  },
  group: { marginTop: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 16 },
  divider: { marginLeft: 36, borderTopWidth: 1, borderTopColor: Colors.track },
  pressed: { opacity: 0.7 },
  rowText: { flex: 1, fontSize: 15, color: Colors.text },
  rowValue: { fontSize: 13, color: Colors.muted },
  identity: { alignItems: 'center', marginTop: 12 },
  name: { fontSize: 28, fontWeight: '700', textAlign: 'center', color: Colors.text },
  email: { marginTop: 4, fontSize: 15, color: Colors.muted },
  stats: {
    flexDirection: 'row',
    marginTop: 20,
    paddingVertical: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.card,
  },
  stat: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  // The balance is the longest of the three.
  statWide: { flex: 1.4 },
  statDivider: { borderLeftWidth: 1, borderLeftColor: Colors.track },
  statValue: { fontSize: 16, fontWeight: '700', color: Colors.text },
  statLabel: { marginTop: 4, fontSize: 12, color: Colors.muted },
});
