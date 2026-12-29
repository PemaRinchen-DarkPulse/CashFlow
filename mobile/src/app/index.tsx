import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AuthButton, AuthField, authStyles, GoogleOption, InputRef, useBusy } from '@/components/auth-form';
import { AuthShell } from '@/components/auth-shell';
import { PinField } from '@/components/code-input';
import { Colors } from '@/constants/theme';
import { api, Session } from '@/utils/api';
import { restorableToken, startSession } from '@/utils/session';

type Errors = { email?: string; pin?: string };

export default function LoginScreen() {
  const [email, setEmail] = useState('');
  const [pin, setPin] = useState('');
  const [remember, setRemember] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const emailRef = useRef<InputRef>(null);
  const [busy, run] = useBusy();
  // Keeps the form hidden until it is known that nobody is signed in.
  const [restoring, setRestoring] = useState(true);

  // Skip this screen if a remembered session is still good.
  useEffect(() => {
    // Not waited for: wakes the server and its database while the email and PIN are being typed.
    api('/warm');
    let cancelled = false;
    restorableToken().then((token) => {
      if (cancelled) return;
      if (token) router.replace('/home');
      else setRestoring(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const login = () => {
    const next: Errors = {};
    if (!email.trim()) next.email = 'Enter your email address.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
      next.email = 'Enter a valid email address, like name@example.com.';
    if (!/^\d{6}$/.test(pin)) next.pin = 'Enter your 6-digit PIN.';

    setErrors(next);
    setNotice(null);
    if (next.email) emailRef.current?.focus();
    else {
      run(async () => {
        const result = await api<Session>('/api/auth/login', { body: { email: email.trim(), pin } });
        if (result.ok) {
          await startSession(result.data, remember);
          router.replace('/home');
        } else if (result.code === 'bad_credentials' || result.code === 'invalid_pin') {
          setErrors({ pin: result.message });
        } else if (result.code === 'invalid_email') {
          setErrors({ email: result.message });
        } else setNotice(result.message);
      });
    }
  };

  if (restoring) return <View style={styles.restoring} />;

  return (
    <AuthShell push={16}>
      <Text style={authStyles.title}>Welcome back</Text>

      {notice && <Text style={authStyles.notice}>{notice}</Text>}

      <AuthField
        ref={emailRef}
        label="Login ID"
        placeholder="Enter your email address"
        value={email}
        onChangeText={(value) => {
          setEmail(value);
          setErrors((e) => ({ ...e, email: undefined }));
        }}
        error={errors.email}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="username"
        returnKeyType="done"
      />
      <PinField
        label="PIN"
        autoFocus={false}
        value={pin}
        error={errors.pin}
        onChange={(value) => {
          setPin(value);
          setErrors((e) => ({ ...e, pin: undefined }));
        }}
      />

      <View style={styles.options}>
        <Pressable
          style={styles.remember}
          onPress={() => setRemember((v) => !v)}
          hitSlop={12}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: remember }}>
          <View style={[styles.box, remember && styles.boxOn]}>
            {remember && <Ionicons name="checkmark" size={12} color="#fff" />}
          </View>
          <Text style={authStyles.text}>Remember Me</Text>
        </Pressable>
        <Pressable
          onPress={() => router.push({ pathname: '/forgot-password', params: { email: email.trim() } })}
          hitSlop={12}
          accessibilityRole="button">
          <Text style={[authStyles.text, { color: Colors.muted }]}>Forgot PIN?</Text>
        </Pressable>
      </View>

      <AuthButton label="Log in" onPress={login} busy={busy} />

      <GoogleOption
        label="Log in with Google"
        onPress={() => setNotice('Google sign-in is not connected yet.')}
      />

      <View style={authStyles.linkRow}>
        <Text style={authStyles.text}>Not registered?</Text>
        <Pressable onPress={() => router.push('/sign-up')} hitSlop={12} accessibilityRole="button">
          <Text style={authStyles.link}>Sign up</Text>
        </Pressable>
      </View>
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  restoring: { flex: 1, backgroundColor: Colors.bg },
  options: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  remember: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  box: {
    width: 16,
    height: 16,
    borderWidth: 1,
    borderColor: Colors.inactive,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: Colors.purple, borderColor: Colors.purple },
});
