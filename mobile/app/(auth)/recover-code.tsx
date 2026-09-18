import { useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { OTP_LENGTH, redeemRecoveryCode } from '@/src/api/authApi';
import { Button } from '@/src/components/Button';
import { OtpInput } from '@/src/components/OtpInput';
import { ScreenBackground } from '@/src/components/ScreenBackground';
import { ScreenHeader } from '@/src/components/ScreenHeader';
import { TextField } from '@/src/components/TextField';
import { useToast } from '@/src/components/Toast';
import { MIN_PASSWORD_LENGTH, isValidEmail } from '@/src/store/AuthContext';
import { spacing } from '@/src/theme';

export default function RecoverCodeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();

  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (busy) return;
    if (!isValidEmail(email)) {
      showToast('Enter the email on the account');
      return;
    }
    if (code.length !== OTP_LENGTH) {
      showToast(`Enter the ${OTP_LENGTH}-digit code`);
      return;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      showToast(`Use at least ${MIN_PASSWORD_LENGTH} characters`);
      return;
    }
    if (password !== confirm) {
      showToast('Those passwords do not match');
      return;
    }
    setBusy(true);
    const result = await redeemRecoveryCode(email, code, password);
    setBusy(false);
    if (!result.ok) {
      showToast(result.message);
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
            title="Recovery code"
            subtitle="The one-time code Pema gave you"
          />
        </View>

        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xxxl }]}>
          <TextField
            label="Account email"
            icon="mail-outline"
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            textContentType="emailAddress"
          />
          <OtpInput value={code} onChangeText={setCode} length={OTP_LENGTH} />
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
          <Button label="Save password" icon="checkmark" onPress={save} loading={busy} />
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
});
