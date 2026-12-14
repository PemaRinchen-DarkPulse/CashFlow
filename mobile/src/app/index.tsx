import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AuthButton, AuthField, authStyles, GoogleOption, InputRef, useBusy } from '@/components/auth-form';
import { AuthShell } from '@/components/auth-shell';
import { Colors } from '@/constants/theme';
import { api, Session } from '@/utils/api';
import { forgetToken, rememberedToken, rememberToken } from '@/utils/session';

type Errors = { email?: string; password?: string };

export default function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const emailRef = useRef<InputRef>(null);
  const passwordRef = useRef<InputRef>(null);
  const [busy, run] = useBusy();

  // Skip this screen if a remembered session is still good.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const token = await rememberedToken();
      if (!token) return;
      const result = await api('/api/auth/me', { token });
      if (cancelled) return;
      if (result.ok) router.replace('/home');
      // Kept when the server is merely unreachable.
      else if (result.code === 'invalid_session' || result.code === 'no_session') await forgetToken();
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = () => {
    const next: Errors = {};
    if (!email.trim()) next.email = 'Enter your email address.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
      next.email = 'Enter a valid email address, like name@example.com.';
    if (!password) next.password = 'Enter your password.';

    setErrors(next);
    setNotice(null);
    if (next.email) emailRef.current?.focus();
    else if (next.password) passwordRef.current?.focus();
    else {
      run(async () => {
        const result = await api<Session>('/api/auth/login', { body: { email: email.trim(), password } });
        if (result.ok) {
          if (remember) await rememberToken(result.data.token);
          else await forgetToken();
          router.replace('/home');
        } else if (result.code === 'bad_credentials' || result.code === 'invalid_password') {
          setErrors({ password: result.message });
        } else if (result.code === 'invalid_email') {
          setErrors({ email: result.message });
        } else setNotice(result.message);
      });
    }
  };

  return (
    <AuthShell>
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
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
      />
      <AuthField
        ref={passwordRef}
        label="Password"
        placeholder="Enter your password"
        password
        value={password}
        onChangeText={(value) => {
          setPassword(value);
          setErrors((e) => ({ ...e, password: undefined }));
        }}
        error={errors.password}
        autoComplete="current-password"
        returnKeyType="go"
        onSubmitEditing={login}
        containerStyle={styles.passwordGap}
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
          <Text style={[authStyles.text, { color: Colors.muted }]}>Forgot Password?</Text>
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
  passwordGap: { marginBottom: 10 },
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
