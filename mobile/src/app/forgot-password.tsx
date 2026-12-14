import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AuthButton, AuthField, authStyles, InputRef, useBusy } from '@/components/auth-form';
import { AuthShell } from '@/components/auth-shell';
import { CODE_LENGTH, CodeInput } from '@/components/code-input';
import { Colors } from '@/constants/theme';
import { api } from '@/utils/api';
import { maskEmail } from '@/utils/format';
import { currentSession, forgetToken } from '@/utils/session';

// Matches the server's resend cooldown.
const RESEND_SECONDS = 30;

const STEPS = ['details', 'code', 'password'] as const;
const TITLES = { details: 'Forgot password', code: 'Verify email', password: 'New password' };

type Errors = { name?: string; email?: string; code?: string; password?: string; confirm?: string };

const backToLogin = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function ForgotPasswordScreen() {
  // Whatever was already typed on the login screen.
  const params = useLocalSearchParams<{ name?: string; email?: string }>();
  // Opened from the profile screen rather than from login.
  const [signedIn] = useState(() => currentSession() !== null);
  const [step, setStep] = useState<(typeof STEPS)[number]>('details');
  const [name, setName] = useState(params.name ?? '');
  const [email, setEmail] = useState(params.email ?? '');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [resendIn, setResendIn] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const nameRef = useRef<InputRef>(null);
  const emailRef = useRef<InputRef>(null);
  const passwordRef = useRef<InputRef>(null);
  const confirmRef = useRef<InputRef>(null);
  // Proof the code was right, needed to save the new password.
  const [resetToken, setResetToken] = useState('');
  const [busy, run] = useBusy();

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  const clearError = (key: keyof Errors) => setErrors((e) => ({ ...e, [key]: undefined }));

  const showCodeStep = () => {
    setCode('');
    setErrors({});
    setResendIn(RESEND_SECONDS);
    setStep('code');
  };

  const sendCode = () => api('/api/auth/password/start', { body: { name: name.trim(), email: email.trim() } });

  const start = () => {
    setNotice(null);
    const next: Errors = {};
    if (!name.trim()) next.name = 'Enter your name.';
    if (!email.trim()) next.email = 'Enter your email address.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
      next.email = 'Enter a valid email address, like name@example.com.';

    setErrors(next);
    if (next.name) nameRef.current?.focus();
    else if (next.email) emailRef.current?.focus();
    else {
      run(async () => {
        const result = await sendCode();
        // Too soon means a code is already on its way to this address.
        if (result.ok || result.code === 'resend_too_soon') showCodeStep();
        else if (result.code === 'no_account' || result.code === 'invalid_email') setErrors({ email: result.message });
        else if (result.code === 'invalid_name') setErrors({ name: result.message });
        else setNotice(result.message);
      });
    }
  };

  const resend = () =>
    run(async () => {
      setNotice(null);
      const result = await sendCode();
      if (result.ok) {
        showCodeStep();
        setNotice('A new code is on its way.');
      } else setErrors({ code: result.message });
    });

  const verify = (value: string) => {
    if (value.length < CODE_LENGTH) setErrors({ code: 'Enter all 6 digits.' });
    else {
      run(async () => {
        setNotice(null);
        const result = await api<{ resetToken: string }>('/api/auth/password/verify', {
          body: { email: email.trim(), code: value },
        });
        if (result.ok) {
          setResetToken(result.data.resetToken);
          setPassword('');
          setConfirm('');
          setErrors({});
          setStep('password');
        } else setErrors({ code: result.message });
      });
    }
  };

  const savePassword = () => {
    const next: Errors = {};
    if (password.length < 8) next.password = 'Use at least 8 characters.';
    if (!confirm) next.confirm = 'Enter your password again.';
    else if (confirm !== password) next.confirm = 'Passwords do not match.';

    setErrors(next);
    if (next.password) passwordRef.current?.focus();
    else if (next.confirm) confirmRef.current?.focus();
    else {
      run(async () => {
        setNotice(null);
        const result = await api('/api/auth/password/complete', { body: { resetToken, password } });
        if (result.ok) {
          // Any remembered sign-in on this device predates the new password.
          await forgetToken();
          if (!signedIn) backToLogin();
          else {
            if (router.canDismiss()) router.dismissAll();
            router.replace('/');
          }
        } else if (result.code === 'invalid_password') {
          setErrors({ password: result.message });
        } else if (result.code === 'invalid_reset_token') {
          setNotice('That took too long. Send a new code to try again.');
          setStep('details');
        } else setNotice(result.message);
      });
    }
  };

  return (
    <AuthShell>
      <View
        style={styles.progress}
        accessible
        accessibilityLabel={`Step ${STEPS.indexOf(step) + 1} of ${STEPS.length}`}>
        {STEPS.map((s, i) => (
          <View key={s} style={[styles.bar, i <= STEPS.indexOf(step) && styles.barOn]} />
        ))}
      </View>
      <Text style={authStyles.title}>{signedIn && step === 'details' ? 'Change password' : TITLES[step]}</Text>
      {notice && <Text style={authStyles.notice}>{notice}</Text>}

      {step === 'details' && (
        <>
          <AuthField
            ref={nameRef}
            label="Name"
            placeholder="Enter your full name"
            value={name}
            onChangeText={(value) => {
              setName(value);
              // "No account matches" is shown under the email but may be about the name.
              setErrors((e) => ({ ...e, name: undefined, email: undefined }));
            }}
            error={errors.name}
            maxLength={80}
            autoCapitalize="words"
            autoComplete="name"
            returnKeyType="next"
            onSubmitEditing={() => emailRef.current?.focus()}
          />
          <AuthField
            ref={emailRef}
            label="Email"
            placeholder="Enter your email address"
            value={email}
            onChangeText={(value) => {
              setEmail(value);
              clearError('email');
            }}
            error={errors.email}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            returnKeyType="go"
            onSubmitEditing={start}
          />
          <AuthButton label="Send code" onPress={start} busy={busy} />
        </>
      )}

      {step === 'code' && (
        <>
          <Text style={styles.intro}>
            Enter the 6-digit code sent to{'\n'}
            <Text style={styles.strong}>{maskEmail(email.trim())}</Text>
          </Text>
          <CodeInput
            value={code}
            invalid={!!errors.code}
            onChange={(value) => {
              setCode(value);
              clearError('code');
              if (value.length === CODE_LENGTH) verify(value);
            }}
          />
          {errors.code && (
            <Text accessibilityRole="alert" style={styles.codeError}>
              {errors.code}
            </Text>
          )}

          <AuthButton label="Verify" onPress={() => verify(code)} style={styles.verify} busy={busy} />

          <View style={authStyles.linkRow}>
            <Text style={authStyles.text}>Didn&apos;t get the code?</Text>
            {resendIn > 0 ? (
              <Text style={[authStyles.text, styles.muted]}>Resend in {resendIn}s</Text>
            ) : (
              <Pressable onPress={resend} disabled={busy} hitSlop={12} accessibilityRole="button">
                <Text style={authStyles.link}>Resend</Text>
              </Pressable>
            )}
          </View>
          <Pressable
            style={styles.changeEmail}
            onPress={() => {
              setErrors({});
              setNotice(null);
              setStep('details');
            }}
            disabled={busy}
            hitSlop={12}
            accessibilityRole="button">
            <Text style={authStyles.link}>Change email</Text>
          </Pressable>
        </>
      )}

      {step === 'password' && (
        <>
          <View style={styles.verified}>
            <Ionicons name="checkmark-circle" size={18} color={Colors.green} />
            <Text style={styles.verifiedText}>Email verified</Text>
          </View>
          <AuthField
            ref={passwordRef}
            label="New password"
            placeholder="At least 8 characters"
            password
            value={password}
            onChangeText={(value) => {
              setPassword(value);
              clearError('password');
            }}
            error={errors.password}
            autoComplete="new-password"
            returnKeyType="next"
            onSubmitEditing={() => confirmRef.current?.focus()}
          />
          <AuthField
            ref={confirmRef}
            label="Confirm password"
            placeholder="Enter your password again"
            password
            value={confirm}
            onChangeText={(value) => {
              setConfirm(value);
              clearError('confirm');
            }}
            error={errors.confirm}
            autoComplete="new-password"
            returnKeyType="go"
            onSubmitEditing={savePassword}
          />
          {signedIn && <Text style={styles.intro}>You will need to log in again with the new password.</Text>}
          <AuthButton label={signedIn ? 'Change password' : 'Reset password'} onPress={savePassword} busy={busy} />
        </>
      )}

      <View style={authStyles.linkRow}>
        <Text style={authStyles.text}>{signedIn ? 'Changed your mind?' : 'Remembered it?'}</Text>
        <Pressable onPress={backToLogin} hitSlop={12} accessibilityRole="button">
          <Text style={authStyles.link}>{signedIn ? 'Go back' : 'Log in'}</Text>
        </Pressable>
      </View>
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  progress: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginBottom: 16 },
  bar: { width: 32, height: 4, borderRadius: 2, backgroundColor: Colors.inactive, opacity: 0.45 },
  barOn: { backgroundColor: Colors.purple, opacity: 1 },
  intro: { marginTop: -12, marginBottom: 12, textAlign: 'center', fontSize: 14, lineHeight: 20, color: Colors.text },
  strong: { fontWeight: '700' },
  codeError: { marginTop: 8, textAlign: 'center', fontSize: 12, lineHeight: 16, color: Colors.red },
  verify: { marginTop: 20 },
  muted: { color: Colors.muted },
  changeEmail: { alignSelf: 'center', marginTop: 12 },
  verified: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, marginTop: -12, marginBottom: 16 },
  verifiedText: { fontSize: 13, fontWeight: '600', color: Colors.green },
});
