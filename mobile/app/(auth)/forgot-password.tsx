import { type Href, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  OTP_LENGTH,
  RESEND_COOLDOWN_SECONDS,
  confirmPasswordReset,
  requestPasswordReset,
} from '@/src/api/authApi';
import { AppText } from '@/src/components/AppText';
import { Button } from '@/src/components/Button';
import { OtpInput } from '@/src/components/OtpInput';
import { ScreenBackground } from '@/src/components/ScreenBackground';
import { ScreenHeader } from '@/src/components/ScreenHeader';
import { TextField } from '@/src/components/TextField';
import { useToast } from '@/src/components/Toast';
import { MIN_PASSWORD_LENGTH, isValidEmail } from '@/src/store/AuthContext';
import { colors, font, spacing } from '@/src/theme';

type Step = 'email' | 'code' | 'password';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();

  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const sendCode = async () => {
    if (busy) return;
    if (!isValidEmail(email)) {
      showToast('Enter the email on your account');
      return;
    }
    setBusy(true);
    const result = await requestPasswordReset(email);
    setBusy(false);
    if (!result.ok) {
      showToast(result.message);
      return;
    }
    setCooldown(RESEND_COOLDOWN_SECONDS);
    setStep('code');
  };

  const checkCode = () => {
    if (code.length !== OTP_LENGTH) {
      showToast(`Enter the ${OTP_LENGTH}-digit code`);
      return;
    }
    setStep('password');
  };

  const savePassword = async () => {
    if (busy) return;
    if (password.length < MIN_PASSWORD_LENGTH) {
      showToast(`Use at least ${MIN_PASSWORD_LENGTH} characters`);
      return;
    }
    if (password !== confirm) {
      showToast('Those passwords do not match');
      return;
    }
    setBusy(true);
    const result = await confirmPasswordReset(email, code, password);
    setBusy(false);
    if (!result.ok) {
      showToast(result.message);
      if (result.code === 'bad_code' || result.code === 'code_expired') setStep('code');
      return;
    }
    showToast('Password updated. Sign in with it.', 'success');
    router.replace('/login');
  };

  return (
    <ScreenBackground>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ paddingTop: insets.top + spacing.md }}>
          <ScreenHeader
            title={step === 'email' ? 'Forgot password' : step === 'code' ? 'Check your email' : 'New password'}
            subtitle={
              step === 'email'
                ? 'We will send a code if this address has an account'
                : step === 'code'
                  ? `Enter the ${OTP_LENGTH}-digit code`
                  : `At least ${MIN_PASSWORD_LENGTH} characters`
            }
          />
        </View>

        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xxxl }]}>
          {step === 'email' ? (
            <>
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
              />
              <Button label="Send code" icon="paper-plane-outline" onPress={sendCode} loading={busy} />
            </>
          ) : null}

          {step === 'code' ? (
            <>
              <OtpInput value={code} onChangeText={setCode} length={OTP_LENGTH} />
              <Button label="Continue" onPress={checkCode} />
              <Button
                label={cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
                variant="ghost"
                onPress={sendCode}
                disabled={cooldown > 0}
                loading={busy}
              />
            </>
          ) : null}

          {step === 'password' ? (
            <>
              <TextField
                label="New password"
                icon="lock-closed-outline"
                password
                value={password}
                onChangeText={setPassword}
                placeholder="A new password"
                textContentType="newPassword"
              />
              <TextField
                label="Confirm"
                icon="lock-closed-outline"
                password
                value={confirm}
                onChangeText={setConfirm}
                placeholder="Type it again"
                textContentType="newPassword"
              />
              <Button label="Save password" icon="checkmark" onPress={savePassword} loading={busy} />
            </>
          ) : null}

          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/recovery' as Href)}
            hitSlop={8}
            style={({ pressed }) => pressed && { opacity: 0.6 }}>
            <AppText style={styles.link} center>
              Can’t access this email?
            </AppText>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: {
    paddingHorizontal: spacing.xl,
    gap: spacing.lg,
  },
  link: {
    fontFamily: font.semibold,
    fontSize: 12.5,
    color: colors.primary,
  },
});
