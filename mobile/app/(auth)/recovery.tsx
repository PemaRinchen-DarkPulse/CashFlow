import { type Href, useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { requestAccountRecovery } from '@/src/api/authApi';
import { AppText } from '@/src/components/AppText';
import { Button } from '@/src/components/Button';
import { Card } from '@/src/components/Card';
import { ScreenBackground } from '@/src/components/ScreenBackground';
import { ScreenHeader } from '@/src/components/ScreenHeader';
import { TextField } from '@/src/components/TextField';
import { useToast } from '@/src/components/Toast';
import { isValidEmail } from '@/src/store/AuthContext';
import { colors, font, spacing } from '@/src/theme';

export default function RecoveryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [howToReach, setHowToReach] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const submit = async () => {
    if (busy) return;
    if (!name.trim()) {
      showToast('Enter your name');
      return;
    }
    if (!isValidEmail(email)) {
      showToast('Enter the email on the account');
      return;
    }
    if (!howToReach.trim()) {
      showToast('Say how Pema can reach you');
      return;
    }
    setBusy(true);
    const result = await requestAccountRecovery(name, email, howToReach);
    setBusy(false);
    if (!result.ok) {
      showToast(result.message);
      return;
    }
    setSent(true);
  };

  return (
    <ScreenBackground>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ paddingTop: insets.top + spacing.md }}>
          <ScreenHeader title="Can’t access your email?" subtitle="A person will let you back in" />
        </View>

        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xxxl }]}>
          <Card style={styles.card}>
            <AppText variant="body" color={colors.textSecondary}>
              Email OTP cannot help if that inbox is gone. Message Pema the way
              you already talk — WhatsApp, a call, or in person — and mention
              the email on this form. After he confirms it is you, you will get
              a one-time code to set a new password.
            </AppText>
          </Card>

          {sent ? (
            <>
              <AppText variant="h3">Request sent</AppText>
              <AppText variant="body" color={colors.textSecondary}>
                Reach out now so this can be verified. When you have a recovery
                code, enter it here.
              </AppText>
              <Button
                label="I have a recovery code"
                icon="key-outline"
                onPress={() => router.push('/recover-code' as Href)}
              />
            </>
          ) : (
            <>
              <TextField
                label="Your name"
                icon="person-outline"
                value={name}
                onChangeText={setName}
                placeholder="How Pema knows you"
                autoComplete="name"
                textContentType="name"
              />
              <TextField
                label="Account email"
                icon="mail-outline"
                value={email}
                onChangeText={setEmail}
                placeholder="the address you signed up with"
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                textContentType="emailAddress"
              />
              <TextField
                label="How to reach you"
                icon="chatbubble-outline"
                value={howToReach}
                onChangeText={setHowToReach}
                placeholder="WhatsApp number, or “I’ll call you”"
              />
              <Button label="Send request" icon="paper-plane-outline" onPress={submit} loading={busy} />
            </>
          )}

          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/recover-code' as Href)}
            hitSlop={8}
            style={({ pressed }) => pressed && { opacity: 0.6 }}>
            <AppText style={styles.link} center>
              I already have a recovery code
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
  card: {
    gap: spacing.sm,
  },
  link: {
    fontFamily: font.semibold,
    fontSize: 12.5,
    color: colors.primary,
  },
});
