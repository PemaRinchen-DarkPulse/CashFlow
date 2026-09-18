import { Image } from 'expo-image';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { sendFeedback } from '@/src/api/feedbackApi';
import { AppText } from '@/src/components/AppText';
import { Button } from '@/src/components/Button';
import { ScreenBackground } from '@/src/components/ScreenBackground';
import { ScreenHeader } from '@/src/components/ScreenHeader';
import { useToast } from '@/src/components/Toast';
import { useAuth } from '@/src/store/AuthContext';
import { colors, font, radius, spacing } from '@/src/theme';
import { deviceContext } from '@/src/utils/deviceContext';
import { pickScreenshot, type ImageUpload } from '@/src/utils/goalImage';
import { track } from '@/src/utils/telemetry';

const MAX_MESSAGE = 4000;

export default function SendFeedbackScreen() {
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const { token } = useAuth();
  const [message, setMessage] = useState('');
  const [image, setImage] = useState<ImageUpload | null>(null);
  const [busy, setBusy] = useState(false);

  const attach = async () => {
    const result = await pickScreenshot();
    if (result.ok) {
      setImage(result.image);
      return;
    }
    if (result.reason === 'denied') showToast('Allow photo access to attach a screenshot');
    else if (result.reason === 'failed') showToast('That picture could not be used. Try another one.');
  };

  const submit = async () => {
    const text = message.trim();
    if (!text) {
      showToast('Write a short message');
      return;
    }
    if (!token) {
      showToast('Sign in to send feedback');
      return;
    }
    if (busy) return;
    setBusy(true);
    const result = await sendFeedback(token, {
      message: text,
      context: deviceContext(),
      image,
    });
    setBusy(false);
    if (!result.ok) {
      showToast(result.message);
      return;
    }
    track('feedback_sent');
    showToast('Got it, thanks', 'success');
    setMessage('');
    setImage(null);
  };

  return (
    <ScreenBackground>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ paddingTop: insets.top + spacing.md }}>
          <ScreenHeader title="Send feedback" subtitle="A bug, a thought, or something off" />
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xxxl }]}>
          <AppText variant="caption" color={colors.textMuted}>
            App version, this phone’s OS, and the screen you were on are included
            automatically. You only need to be signed in.
          </AppText>

          <View style={styles.field}>
            <AppText variant="label" color={colors.textMuted}>
              Message
            </AppText>
            <TextInput
              value={message}
              onChangeText={setMessage}
              placeholder="What happened, or what you wish it did"
              placeholderTextColor={colors.textMuted}
              selectionColor={colors.primary}
              multiline
              textAlignVertical="top"
              maxLength={MAX_MESSAGE}
              style={styles.input}
            />
          </View>

          {image ? (
            <View style={styles.previewWrap}>
              <Image source={{ uri: image.uri }} style={styles.preview} contentFit="cover" />
              <Pressable
                accessibilityRole="button"
                onPress={() => setImage(null)}
                style={({ pressed }) => [styles.removeShot, pressed && { opacity: 0.7 }]}>
                <AppText variant="label" color={colors.expense}>
                  Remove screenshot
                </AppText>
              </Pressable>
            </View>
          ) : (
            <Button
              label="Attach a screenshot"
              icon="image-outline"
              variant="secondary"
              onPress={attach}
            />
          )}

          <Button label="Send" icon="send" onPress={submit} loading={busy} />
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
  field: {
    gap: spacing.sm,
  },
  input: {
    minHeight: 140,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    color: colors.text,
    fontFamily: font.medium,
    fontSize: 15,
    lineHeight: 22,
  },
  previewWrap: {
    gap: spacing.sm,
  },
  preview: {
    width: '100%',
    height: 180,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  removeShot: {
    alignSelf: 'flex-start',
  },
});
