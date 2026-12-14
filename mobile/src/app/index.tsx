import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ComponentRef, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Colors } from '@/constants/theme';

// Navy the photo fades into below the card.
const BACKDROP = '#1B2433';

type Errors = { email?: string; password?: string };

export default function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [remember, setRemember] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  // Measured after layout (so web pre-rendering matches) and only ever grows, so the photo never
  // moves or squashes when the keyboard shrinks the screen.
  const [screenH, setScreenH] = useState(0);
  const emailRef = useRef<ComponentRef<typeof TextInput>>(null);
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);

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
    else router.replace('/home');
  };

  return (
    <View
      style={styles.root}
      onLayout={(e) => {
        const { height } = e.nativeEvent.layout;
        setScreenH((h) => Math.max(h, height));
      }}>
      <StatusBar style="light" />
      {/* The photo fills the top 75% only (covering the full height zooms in too far), then fades out. */}
      <Image
        source={require('../../assets/images/login-bg.jpg')}
        contentFit="cover"
        contentPosition="left center"
        style={[styles.photo, { height: screenH * 0.75 }]}
      />
      <View style={[styles.photoFade, { top: screenH * 0.55, height: screenH * 0.2 }]} />
      <View style={[StyleSheet.absoluteFill, styles.dim]} />

      <SafeAreaView style={styles.flex}>
        <ScrollView
          contentContainerStyle={[styles.scroll, { paddingTop: screenH * 0.06 }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={styles.brand}>
            <View style={styles.logo}>
              <Image source={require('../../assets/images/logo.png')} contentFit="contain" style={styles.logoImage} />
            </View>
            <Text style={styles.appName}>Cash Flow</Text>
            <Text style={styles.tagline}>Personal Money Manager</Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.eyebrow}>Welcome back</Text>

            {notice && <Text style={styles.notice}>{notice}</Text>}

            <Text style={styles.label}>Login ID</Text>
            <View style={styles.fieldGap}>
              <TextInput
                ref={emailRef}
                style={[styles.field, errors.email && styles.fieldError]}
                value={email}
                onChangeText={(value) => {
                  setEmail(value);
                  setErrors((e) => ({ ...e, email: undefined }));
                }}
                placeholder="Enter your email address"
                placeholderTextColor={Colors.muted}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="username"
                returnKeyType="next"
                onSubmitEditing={() => passwordRef.current?.focus()}
                accessibilityLabel="Login ID"
              />
              {errors.email && (
                <Text accessibilityRole="alert" style={styles.errorText}>
                  {errors.email}
                </Text>
              )}
            </View>

            <Text style={styles.label}>Password</Text>
            <View style={styles.passwordWrap}>
              <TextInput
                ref={passwordRef}
                style={[styles.field, styles.passwordField, errors.password && styles.fieldError]}
                value={password}
                onChangeText={(value) => {
                  setPassword(value);
                  setErrors((e) => ({ ...e, password: undefined }));
                }}
                placeholder="Enter your password"
                placeholderTextColor={Colors.muted}
                secureTextEntry={!visible}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="current-password"
                returnKeyType="go"
                onSubmitEditing={login}
                accessibilityLabel="Password"
              />
              <Pressable
                style={styles.eye}
                onPress={() => setVisible((v) => !v)}
                accessibilityRole="button"
                accessibilityLabel={visible ? 'Hide password' : 'Show password'}>
                <Ionicons name={visible ? 'eye-off-outline' : 'eye-outline'} size={22} color={Colors.muted} />
              </Pressable>
              {errors.password && (
                <Text accessibilityRole="alert" style={styles.errorText}>
                  {errors.password}
                </Text>
              )}
            </View>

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
                <Text style={styles.optionText}>Remember Me</Text>
              </Pressable>
              <Pressable
                onPress={() => setNotice('Password reset is not available yet.')}
                hitSlop={12}
                accessibilityRole="button">
                <Text style={[styles.optionText, { color: Colors.muted }]}>Forgot Password?</Text>
              </Pressable>
            </View>

            <Pressable
              style={({ pressed }) => [styles.action, styles.primary, pressed && styles.pressed]}
              onPress={login}
              accessibilityRole="button">
              <Text style={styles.actionText}>Log in</Text>
            </Pressable>

            <View style={styles.or}>
              <View style={styles.rule} />
              <Text style={styles.orText}>Or</Text>
              <View style={styles.rule} />
            </View>

            <Pressable
              style={({ pressed }) => [styles.action, styles.ndi, pressed && styles.pressed]}
              onPress={() => setNotice('NDI sign-in is not connected yet.')}
              accessibilityRole="button">
              <Text style={styles.actionText}>Log in with NDI</Text>
            </Pressable>

            <View style={styles.signupRow}>
              <Text style={styles.signupText}>Not registered?</Text>
              <Pressable
                onPress={() => setNotice('Sign up is not available yet.')}
                hitSlop={12}
                accessibilityRole="button">
                <Text style={styles.signupLink}>Sign up</Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BACKDROP },
  flex: { flex: 1 },
  photo: { position: 'absolute', top: 0, left: 0, right: 0 },
  photoFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    experimental_backgroundImage: `linear-gradient(to bottom, rgba(27,36,51,0), ${BACKDROP})`,
  },
  dim: { backgroundColor: 'rgba(10,18,32,0.45)' },
  scroll: { flexGrow: 1, alignItems: 'center', gap: 24, padding: 16 },

  brand: { alignItems: 'center' },
  logo: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
  logoImage: { width: 72, height: 72 },
  appName: { marginTop: 8, fontSize: 24, lineHeight: 30, fontWeight: '700', color: '#fff' },
  tagline: { fontSize: 14, lineHeight: 20, color: 'rgba(255,255,255,0.85)' },

  card: {
    width: '100%',
    maxWidth: 420,
    paddingTop: 28,
    paddingHorizontal: 22,
    paddingBottom: 22,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.6)',
    backgroundColor: 'rgba(255,255,255,0.78)',
    boxShadow: '0 16px 40px rgba(0,0,0,0.25)',
  },
  eyebrow: {
    marginBottom: 24,
    fontSize: 20,
    lineHeight: 28,
    fontWeight: '800',
    textAlign: 'center',
    textTransform: 'uppercase',
    color: Colors.text,
  },

  notice: { marginBottom: 16, textAlign: 'center', fontSize: 13, color: Colors.purple },

  label: { fontSize: 14, lineHeight: 16, fontWeight: '500', color: Colors.text },
  field: {
    height: 44,
    marginTop: 6,
    paddingHorizontal: 14,
    paddingVertical: 0,
    borderWidth: 1,
    borderColor: Colors.inactive,
    borderRadius: 8,
    backgroundColor: '#fff',
    fontSize: 15,
    color: Colors.text,
  },
  fieldGap: { marginBottom: 20 },
  fieldError: { borderColor: Colors.red },
  errorText: { marginTop: 4, fontSize: 12, lineHeight: 16, color: Colors.red },
  passwordWrap: { marginBottom: 10 },
  passwordField: { paddingRight: 46 },
  eye: { position: 'absolute', right: 0, top: 6, width: 46, height: 44, alignItems: 'center', justifyContent: 'center' },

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
  optionText: { fontSize: 13, lineHeight: 16, color: Colors.text },

  action: { height: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  primary: { backgroundColor: Colors.purple },
  ndi: { backgroundColor: '#000' },
  actionText: { fontSize: 13, fontWeight: '500', textTransform: 'uppercase', color: '#fff' },
  signupRow: { flexDirection: 'row', justifyContent: 'center', gap: 4, marginTop: 20 },
  signupText: { fontSize: 13, lineHeight: 16, color: Colors.text },
  signupLink: { fontSize: 13, lineHeight: 16, fontWeight: '700', color: Colors.purple },
  pressed: { opacity: 0.8 },

  or: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 19, marginBottom: 13 },
  rule: { flex: 1, height: 1, backgroundColor: Colors.border },
  orText: { fontSize: 13, lineHeight: 16, color: Colors.muted },
});
