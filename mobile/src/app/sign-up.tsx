import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AuthButton, authStyles, GoogleOption, InputRef, useBusy } from '@/components/auth-form';
import { authLook, AuthLayout } from '@/components/auth-layout';
import { CODE_LENGTH, CodeInput, PIN_LENGTH } from '@/components/code-input';
import { FloatingField, FloatingPin } from '@/components/floating-field';
import { Colors } from '@/constants/theme';
import { api, Session } from '@/utils/api';
import { maskEmail } from '@/utils/format';
import { startSession } from '@/utils/session';

// Matches the server's resend cooldown.
const RESEND_SECONDS = 30;

const STEPS = ['details', 'code', 'pin'] as const;
const TITLES = { details: 'Create account', code: 'Verify email', pin: 'Set PIN' };

type Errors = { name?: string; email?: string; code?: string; pin?: string; confirm?: string };

export default function SignUpScreen() {
  const [step, setStep] = useState<(typeof STEPS)[number]>('details');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [resendIn, setResendIn] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const nameRef = useRef<InputRef>(null);
  const emailRef = useRef<InputRef>(null);
  const pinRef = useRef<InputRef>(null);
  const confirmRef = useRef<InputRef>(null);
  // Proof the code was right, traded for the account at the last step.
  const [otpToken, setOtpToken] = useState('');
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

  const sendCode = () =>
    api('/api/auth/register/start', { body: { name: name.trim(), email: email.trim() } });

  const register = () => {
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
        else if (result.code === 'email_taken' || result.code === 'invalid_email') setErrors({ email: result.message });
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
        const result = await api<{ otpToken: string }>('/api/auth/register/verify', {
          body: { email: email.trim(), code: value },
        });
        if (result.ok) {
          setOtpToken(result.data.otpToken);
          setErrors({});
          setStep('pin');
        } else setErrors({ code: result.message });
      });
    }
  };

  const createAccount = () => {
    const next: Errors = {};
    if (!/^\d{6}$/.test(pin)) next.pin = 'Enter a 6-digit PIN.';
    if (!confirm) next.confirm = 'Enter your PIN again.';
    else if (confirm !== pin) next.confirm = 'PINs do not match.';

    setErrors(next);
    if (next.pin) pinRef.current?.focus();
    else if (next.confirm) confirmRef.current?.focus();
    else {
      run(async () => {
        setNotice(null);
        const result = await api<Session>('/api/auth/register/complete', { body: { otpToken, pin } });
        if (result.ok) {
          await startSession(result.data, false);
          // Drop the login screen underneath, so "back" cannot return to it.
          if (router.canDismiss()) router.dismissAll();
          router.replace('/home');
        } else if (result.code === 'invalid_pin') {
          setErrors({ pin: result.message });
        } else if (result.code === 'email_taken') {
          setErrors({ email: result.message });
          setStep('details');
        } else if (result.code === 'invalid_otp_token') {
          setNotice('That took too long. Register again for a new code.');
          setStep('details');
        } else setNotice(result.message);
      });
    }
  };

  return (
    <AuthLayout
      compact
      question="Already registered?"
      link="Log in"
      onLink={() => (router.canGoBack() ? router.back() : router.replace('/'))}>
      <View
        style={styles.progress}
        accessible
        accessibilityLabel={`Step ${STEPS.indexOf(step) + 1} of ${STEPS.length}`}>
        {STEPS.map((s, i) => (
          <View key={s} style={[styles.bar, i <= STEPS.indexOf(step) && styles.barOn]} />
        ))}
      </View>
      <Text style={authStyles.title}>{TITLES[step]}</Text>
      {notice && <Text style={authStyles.notice}>{notice}</Text>}

      {step === 'details' && (
        <>
          <FloatingField
            ref={nameRef}
            label="Full name"
            value={name}
            onChangeText={(value) => {
              setName(value);
              clearError('name');
            }}
            error={errors.name}
            maxLength={80}
            autoCapitalize="words"
            returnKeyType="next"
            onSubmitEditing={() => emailRef.current?.focus()}
          />
          <FloatingField
            ref={emailRef}
            label="Email address"
            value={email}
            onChangeText={(value) => {
              setEmail(value);
              clearError('email');
            }}
            error={errors.email}
            keyboardType="email-address"
            autoCapitalize="none"
            returnKeyType="go"
            onSubmitEditing={register}
          />
          <AuthButton label="Register" onPress={register} busy={busy} style={authLook.button} textStyle={authLook.buttonText} />
          <GoogleOption
            label="Sign up with Google"
            style={[authLook.button, authLook.google]}
            textStyle={[authLook.buttonText, authLook.googleText]}
            onPress={() => setNotice('Google sign-up is not connected yet.')}
          />
        </>
      )}

      {step === 'code' && (
        <>
          <Text style={styles.intro}>
            Enter the 6-digit code sent to{'\n'}
            <Text style={styles.strong}>{maskEmail(email.trim())}</Text>
          </Text>
          <CodeInput
            fill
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

          <AuthButton label="Verify" onPress={() => verify(code)} style={[authLook.button, styles.verify]} textStyle={authLook.buttonText} busy={busy} />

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

      {step === 'pin' && (
        <>
          <View style={styles.verified}>
            <Text style={styles.verifiedText}>Email verified</Text>
          </View>
          <FloatingPin
            label="PIN"
            autoFocus
            ref={pinRef}
            value={pin}
            error={errors.pin}
            onChangeText={(value) => {
              setPin(value);
              clearError('pin');
              if (value.length === PIN_LENGTH) confirmRef.current?.focus();
            }}
          />
          <FloatingPin
            label="Confirm PIN"
            ref={confirmRef}
            value={confirm}
            error={errors.confirm}
            onChangeText={(value) => {
              setConfirm(value);
              clearError('confirm');
            }}
          />
          <AuthButton label="Create account" onPress={createAccount} busy={busy} style={authLook.button} textStyle={authLook.buttonText} />
        </>
      )}

    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  progress: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginBottom: 12 },
  bar: { width: 32, height: 4, borderRadius: 4, backgroundColor: Colors.inactive, opacity: 0.45 },
  barOn: { backgroundColor: Colors.purple, opacity: 1 },
  intro: { marginTop: -8, marginBottom: 12, textAlign: 'center', fontSize: 14, lineHeight: 20, color: Colors.text },
  strong: { fontWeight: '700' },
  codeError: { marginTop: 8, textAlign: 'center', fontSize: 12, lineHeight: 16, color: Colors.red },
  verify: { marginTop: 16 },
  muted: { color: Colors.muted },
  changeEmail: { alignSelf: 'center', marginTop: 12 },
  verified: { alignItems: 'center', marginTop: -8, marginBottom: 16 },
  verifiedText: { fontSize: 13, fontWeight: '600', color: Colors.green },
});
