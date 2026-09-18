import { type Href, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type TextInput } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/src/components/AppText';
import { Button } from '@/src/components/Button';
import { ConfirmDialog } from '@/src/components/ConfirmDialog';
import { ScreenBackground } from '@/src/components/ScreenBackground';
import { TextField } from '@/src/components/TextField';
import { useToast } from '@/src/components/Toast';
import { useAuth } from '@/src/store/AuthContext';
import { colors, font, spacing } from '@/src/theme';

export default function LoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const { savedEmail, signIn, forgetDevice } = useAuth();
  // Somebody has signed in on this device before, so the copy can greet them
  // back rather than pitch the app.
  const hasAccount = !!savedEmail;

  const passwordRef = useRef<TextInput>(null);
  const [email, setEmail] = useState(savedEmail ?? '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [forgetting, setForgetting] = useState(false);

  // The stored email only lands once auth finishes reading the keychain, so it
  // arrives after the first render rather than as an initial value.
  useEffect(() => {
    if (savedEmail) setEmail((current) => current || savedEmail);
  }, [savedEmail]);

  const handlePasswordSignIn = async () => {
    if (busy) return;
    if (!email.trim() || !password) {
      showToast('Enter your email and password');
      return;
    }
    setBusy(true);
    const result = await signIn(email, password);
    setBusy(false);
    if (!result.ok) {
      showToast(result.message);
      setPassword('');
    }
    // A success unmounts this screen: the root layout swaps in the tabs.
  };

  const handleForget = async () => {
    setForgetting(false);
    await forgetDevice();
    setEmail('');
    setPassword('');
  };

  return (
    <ScreenBackground>
      {/*
        No KeyboardAvoidingView on purpose. It works by shrinking the box it
        wraps, and a centred column re-centres the moment that box changes
        height — which is exactly the fields jumping up as the keyboard opens.
        With the layout left at full height the keyboard simply covers the
        bottom of the screen, and nothing on it moves. Android is held to the
        same behaviour by `softwareKeyboardLayoutMode: "pan"` in app.json,
        without which the OS resizes the window itself.
      */}
      <View
        style={[
          styles.content,
          {
            paddingTop: insets.top + spacing.xl,
            paddingBottom: insets.bottom + spacing.xl,
          },
        ]}>
        <View style={styles.hero}>
          <AppText variant="display" center>
            Welcome back
          </AppText>
          <AppText variant="body" color={colors.textSecondary} center>
            {hasAccount
              ? 'Sign in to pick up where your money left off.'
              : 'Create an account to start tracking every ngultrum.'}
          </AppText>
        </View>

        <View style={styles.form}>
          <TextField
            label="Email"
            icon="mail-outline"
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            textContentType="emailAddress"
            returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()}
            editable={!busy}
          />

          <TextField
            ref={passwordRef}
            label="Password"
            icon="lock-closed-outline"
            password
            accessory={
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/forgot-password' as Href)}
                hitSlop={8}
                style={({ pressed }) => pressed && { opacity: 0.6 }}>
                <AppText variant="label" color={colors.primary}>
                  Forgot password?
                </AppText>
              </Pressable>
            }
            value={password}
            onChangeText={setPassword}
            placeholder="Your password"
            autoCapitalize="none"
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={handlePasswordSignIn}
            editable={!busy}
          />

          <Button
            label="Sign in"
            icon="log-in-outline"
            onPress={handlePasswordSignIn}
            loading={busy}
          />
        </View>

        <View style={styles.footerCol}>
          {hasAccount ? (
            <View style={styles.footer}>
              <AppText variant="caption" color={colors.textMuted}>
                Not your account?
              </AppText>
              <Pressable
                accessibilityRole="button"
                onPress={() => setForgetting(true)}
                hitSlop={8}
                style={({ pressed }) => pressed && { opacity: 0.6 }}>
                <AppText style={styles.footerLink}>Clear this phone</AppText>
              </Pressable>
            </View>
          ) : (
            <View style={styles.footer}>
              <AppText variant="caption" color={colors.textMuted}>
                New to CashFlow?
              </AppText>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/register')}
                hitSlop={8}
                style={({ pressed }) => pressed && { opacity: 0.6 }}>
                <AppText style={styles.footerLink}>Create an account</AppText>
              </Pressable>
            </View>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/recovery' as Href)}
            hitSlop={8}
            style={({ pressed }) => pressed && { opacity: 0.6 }}>
            <AppText variant="caption" color={colors.textMuted} center>
              Can’t access your email?
            </AppText>
          </Pressable>
        </View>
      </View>

      <ConfirmDialog
        visible={forgetting}
        icon="phone-portrait-outline"
        title="Use a different account?"
        message="This clears the saved sign-in on this phone so you can sign in as someone else."
        detail="Your account and its data are untouched on the server."
        confirmLabel="Clear saved sign-in"
        cancelLabel="Cancel"
        onConfirm={handleForget}
        onCancel={() => setForgetting(false)}
      />
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  /**
   * One centred column, no scroll container. Everything is a sibling here on
   * purpose: with the footer in its own pinned block, a squeeze from the
   * keyboard pushed the form over it, because React Native leaves flexShrink
   * at 0 and a too-tall child overflows rather than compressing. As a single
   * flow the column just runs off the top and bottom edges instead.
   */
  content: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    gap: spacing.xl,
  },
  hero: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  form: {
    gap: spacing.lg,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  footerCol: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  footerLink: {
    fontFamily: font.semibold,
    fontSize: 12.5,
    color: colors.primary,
  },
});
