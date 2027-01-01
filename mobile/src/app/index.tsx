import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AuthButton, authStyles, GoogleOption, InputRef, useBusy } from '@/components/auth-form';
import { authLook, AuthLayout } from '@/components/auth-layout';
import { FloatingField, FloatingPin } from '@/components/floating-field';
import { Colors } from '@/constants/theme';
import { api, Session } from '@/utils/api';
import { restorableToken, SavedAccount, savedAccount, startSession } from '@/utils/session';

type Errors = { email?: string; pin?: string };

export default function LoginScreen() {
  const [email, setEmail] = useState('');
  const [pin, setPin] = useState('');
  const [remember, setRemember] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const emailRef = useRef<InputRef>(null);
  const pinRef = useRef<InputRef>(null);
  const [busy, run] = useBusy();
  // Keeps the form hidden until it is known that nobody is signed in.
  const [restoring, setRestoring] = useState(true);
  // Set when someone has signed in on this device before: their email is filled in and only the PIN is asked.
  const [account, setAccount] = useState<SavedAccount | null>(null);

  // Skip this screen if a remembered session is still good.
  useEffect(() => {
    // Not waited for: wakes the server and its database while the email and PIN are being typed.
    api('/warm');
    let cancelled = false;
    Promise.all([restorableToken(), savedAccount()]).then(([token, last]) => {
      if (cancelled) return;
      if (token) return router.replace('/home');
      if (last) {
        setAccount(last);
        setEmail(last.email);
      }
      setRestoring(false);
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

  const useAnotherAccount = () => {
    setAccount(null);
    setEmail('');
    setPin('');
    setErrors({});
    setNotice(null);
  };

  if (restoring) return <View style={styles.restoring} />;

  return (
    <AuthLayout question="Not registered?" link="Sign up" onLink={() => router.push('/sign-up')}>
      {notice && <Text style={authStyles.notice}>{notice}</Text>}

      {account ? (
        <View style={styles.account}>
          <Text style={styles.welcome} numberOfLines={1}>
            Welcome back{account.name ? `, ${account.name.trim().split(/\s+/)[0]}` : ''}
          </Text>
          <Text style={styles.accountEmail} numberOfLines={1}>
            {account.email}
          </Text>
          <Pressable onPress={useAnotherAccount} hitSlop={12} accessibilityRole="button">
            <Text style={styles.forgot}>Use another account</Text>
          </Pressable>
        </View>
      ) : (
        <FloatingField
          ref={emailRef}
          label="Email address"
          value={email}
          error={errors.email}
          onChangeText={(value) => {
            setEmail(value);
            setErrors((e) => ({ ...e, email: undefined }));
          }}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => pinRef.current?.focus()}
        />
      )}

      <FloatingPin
        ref={pinRef}
        label="6-digit PIN"
        value={pin}
        error={errors.pin}
        onChangeText={(value) => {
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
            {remember && <Ionicons name="checkmark" size={16} color="#fff" />}
          </View>
          <Text style={styles.rememberText}>Remember me</Text>
        </Pressable>
        <Pressable
          onPress={() => router.push({ pathname: '/forgot-password', params: { email: email.trim() } })}
          hitSlop={12}
          accessibilityRole="button">
          <Text style={styles.forgot}>Forgot PIN?</Text>
        </Pressable>
      </View>

      <AuthButton label="Log in" onPress={login} busy={busy} style={authLook.button} textStyle={authLook.buttonText} />

      <GoogleOption
        label="Log in with Google"
        style={[authLook.button, authLook.google]}
        textStyle={[authLook.buttonText, authLook.googleText]}
        onPress={() => setNotice('Google sign-in is not connected yet.')}
      />
    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  restoring: { flex: 1, backgroundColor: Colors.card },
  account: { alignItems: 'center', gap: 4, marginBottom: 20 },
  welcome: { fontSize: 16, fontWeight: '700', color: Colors.text },
  accountEmail: { fontSize: 13, color: Colors.muted },
  options: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  remember: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  box: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: Colors.muted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: Colors.purple, borderColor: Colors.purple },
  rememberText: { fontSize: 14, color: Colors.text },
  forgot: { fontSize: 14, fontWeight: '600', color: Colors.purple },
});
