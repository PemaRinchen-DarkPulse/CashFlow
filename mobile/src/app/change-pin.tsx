import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { InputRef, useBusy } from '@/components/auth-form';
import { PIN_LENGTH, PinField } from '@/components/code-input';
import { Colors } from '@/constants/theme';
import { call } from '@/utils/authed-api';
import { notify } from '@/utils/confirm';
import { currentSession } from '@/utils/session';

type Errors = { current?: string; next?: string; confirm?: string };

const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

const TIPS = [
  'Avoid sequences, repeated digits, or personal info (e.g. 123456, 000000, your birthday)',
  'Never share your PIN with anyone',
];

// For someone who is signed in and knows their PIN. Forgot PIN, which needs an emailed code, is a separate screen.
export default function ChangePinScreen() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [notice, setNotice] = useState<string | null>(null);
  const currentRef = useRef<InputRef>(null);
  const nextRef = useRef<InputRef>(null);
  const confirmRef = useRef<InputRef>(null);
  const [busy, run] = useBusy();

  // Tallest the screen has been. The page keeps that height while the keyboard is up, so nothing moves and the
  // keyboard simply covers the bottom, as on the login screen.
  const [areaH, setAreaH] = useState(0);
  const insets = useSafeAreaInsets();

  const ready = current.length === PIN_LENGTH && next.length === PIN_LENGTH && confirm.length === PIN_LENGTH;
  const clearError = (key: keyof Errors) => setErrors((e) => ({ ...e, [key]: undefined }));

  const save = () => {
    const found: Errors = {};
    if (!/^\d{6}$/.test(current)) found.current = 'Enter your current 6-digit PIN.';
    if (!/^\d{6}$/.test(next)) found.next = 'Enter a 6-digit PIN.';
    else if (next === current) found.next = 'Choose a PIN different from your current one.';
    if (!confirm) found.confirm = 'Enter your new PIN again.';
    else if (confirm !== next) found.confirm = 'PINs do not match.';

    setErrors(found);
    if (found.current) currentRef.current?.focus();
    else if (found.next) nextRef.current?.focus();
    else if (found.confirm) confirmRef.current?.focus();
    else {
      run(async () => {
        setNotice(null);
        const result = await call('/api/auth/pin/change', {
          body: { currentPin: current, newPin: next },
        });
        if (result.ok) {
          notify('PIN changed', 'Use your new PIN the next time you log in.');
          goBack();
        } else if (result.code === 'wrong_pin') {
          setErrors({ current: result.message });
          setCurrent('');
          currentRef.current?.focus();
        } else if (result.code === 'same_pin') setErrors({ next: result.message });
        else setNotice(result.message);
      });
    }
  };

  const forgot = () => {
    const user = currentSession()?.user;
    router.replace({
      pathname: '/forgot-password',
      params: { name: user?.name, email: user?.email },
    });
  };

  return (
    // Measured on a plain view, not inside SafeAreaView: before the insets arrive that view is briefly taller, and
    // keeping that larger height pushed the button off the bottom of the screen.
    <View style={styles.safe} onLayout={(e) => setAreaH((h) => Math.max(h, e.nativeEvent.layout.height))}>
      <StatusBar style="dark" />
      <View
        style={[
          styles.page,
          { paddingTop: insets.top, paddingBottom: 24 + insets.bottom },
          areaH > 0 && { flex: 0, height: areaH },
        ]}
      >
        <View style={styles.header}>
          <View style={styles.heading}>
            <Text style={styles.title} accessibilityRole="header">
              Change PIN
            </Text>
            <Text style={styles.subtitle}>You will stay signed in on this device</Text>
          </View>
          <Pressable
            style={({ pressed }) => [styles.back, pressed && styles.pressed]}
            onPress={goBack}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="arrow-back" size={24} color={Colors.text} />
          </Pressable>
        </View>

        {/* Whatever space is left between the header and the button is shared above and below. */}
        <View style={styles.middle}>
          <View style={styles.fields}>
            {notice && (
              <Text accessibilityRole="alert" style={styles.notice}>
                {notice}
              </Text>
            )}
            <PinField
              fill
              label="Enter your current PIN"
              inputRef={currentRef}
              value={current}
              error={errors.current}
              onChange={(value) => {
                setCurrent(value);
                clearError('current');
                if (value.length === PIN_LENGTH) nextRef.current?.focus();
              }}
            />
            <PinField
              fill
              label="Enter your new PIN"
              inputRef={nextRef}
              value={next}
              error={errors.next}
              onChange={(value) => {
                setNext(value);
                clearError('next');
                if (value.length === PIN_LENGTH) confirmRef.current?.focus();
              }}
            />
            <PinField
              fill
              label="Confirm PIN"
              inputRef={confirmRef}
              value={confirm}
              error={errors.confirm}
              onChange={(value) => {
                setConfirm(value);
                clearError('confirm');
              }}
            />
          </View>

          <View style={styles.tips}>
            <View style={styles.tipsHead}>
              <Ionicons name="bulb-outline" size={20} color={Colors.purple} />
              <Text style={styles.tipsTitle}>Tips for a highly secure PIN</Text>
            </View>
            {TIPS.map((tip) => (
              <View key={tip} style={styles.tip}>
                <Text style={styles.bullet}>•</Text>
                <Text style={styles.tipText}>{tip}</Text>
              </View>
            ))}
          </View>

          <Pressable style={styles.forgot} onPress={forgot} hitSlop={12} accessibilityRole="button">
            <Text style={styles.forgotText}>Don&apos;t remember it? </Text>
            <Text style={styles.forgotLink}>Forgot PIN</Text>
          </Pressable>
        </View>

        <Pressable
          style={({ pressed }) => [styles.button, !ready && styles.buttonOff, pressed && styles.pressed]}
          onPress={save}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel="Confirm"
          accessibilityState={{ busy, disabled: !ready }}
        >
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Confirm</Text>}
        </Pressable>
      </View>
    </View>
  );
}

// Same page frame, back button and cards as the other screens.
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.bg },
  flex: { flex: 1 },
  page: { flex: 1, paddingHorizontal: 20 },
  pressed: { opacity: 0.7 },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 12,
  },
  heading: { flex: 1 },
  back: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  title: { fontSize: 26, fontWeight: '700', color: Colors.text },
  subtitle: { fontSize: 13, color: Colors.muted },

  middle: { flex: 1, justifyContent: 'center', paddingVertical: 24 },
  fields: {},
  notice: { marginBottom: 16, fontSize: 13, lineHeight: 20, color: Colors.red },

  tips: {
    padding: 16,
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.card,
  },
  tipsHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tipsTitle: { fontSize: 14, fontWeight: '700', color: Colors.text },
  tip: { flexDirection: 'row', gap: 8, paddingLeft: 28 },
  bullet: { fontSize: 13, lineHeight: 20, color: Colors.text },
  tipText: { flex: 1, fontSize: 13, lineHeight: 20, color: Colors.text },
  forgot: { flexDirection: 'row', justifyContent: 'center', marginTop: 24 },
  forgotText: { fontSize: 13, lineHeight: 16, color: Colors.text },
  forgotLink: {
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '700',
    color: Colors.purple,
  },
  button: {
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.purple,
  },
  // The purple at 40%, but solid, so nothing shows through the button.
  buttonOff: { backgroundColor: '#B3AAE0' },
  buttonText: { fontSize: 15, fontWeight: '600', color: '#fff' },
});
