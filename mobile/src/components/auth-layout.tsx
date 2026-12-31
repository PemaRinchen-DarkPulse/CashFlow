import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import { ReactNode, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { authStyles } from '@/components/auth-form';
import { Colors } from '@/constants/theme';

/**
 * The frame every signed-out screen shares: the logo and form, with one link at the foot.
 * The space above the logo matches the space above that link. Nothing scrolls, and nothing moves
 * when the keyboard opens: the page keeps its full height and the keyboard covers the bottom.
 */
export function AuthLayout({
  children,
  question,
  link,
  onLink,
  compact,
}: {
  children: ReactNode;
  question: string;
  link: string;
  onLink: () => void;
  /** A smaller logo, for the screens with more to fit. */
  compact?: boolean;
}) {
  const insets = useSafeAreaInsets();
  // The whole window's height. Only ever grows, so the keyboard cannot shrink the layout.
  const [windowH, setWindowH] = useState(0);
  // Worked out from the window: measuring an inner view can catch it before the status bar and the
  // phone's own buttons are taken off, which pushes the link past the bottom.
  const pageH = windowH > 0 ? windowH - insets.top - insets.bottom : 0;
  const small = compact || (pageH > 0 && pageH < 680);

  return (
    <View
      style={[styles.root, { paddingTop: insets.top }]}
      onLayout={(e) => {
        const { height } = e.nativeEvent.layout;
        setWindowH((h) => Math.max(h, height));
      }}>
      <StatusBar style="dark" />
      <View style={styles.fill}>
        <View style={[styles.page, pageH > 0 && { height: pageH }]}>
          <View style={styles.space} />

          <View style={styles.form}>
            <View style={[styles.brand, small && styles.brandSmall]}>
              <Image
                // The mark from the icon on the phone, without its dark square.
                source={require('../../assets/images/logo-mark.png')}
                contentFit="contain"
                style={[styles.logo, small && styles.logoSmall]}
                accessibilityLabel="Cash Flow logo"
              />
              <Text style={styles.appName} accessibilityRole="header">
                Cash Flow
              </Text>
            </View>
            {children}
          </View>

          <View style={styles.space} />

          <View style={[authStyles.linkRow, styles.foot]}>
            <Text style={authStyles.text}>{question}</Text>
            <Pressable onPress={onLink} hitSlop={12} accessibilityRole="button">
              <Text style={authStyles.link}>{link}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </View>
  );
}

/** How buttons look on the signed-out screens and Change PIN. */
export const authLook = StyleSheet.create({
  button: { height: 48, borderRadius: 12 },
  buttonText: { fontSize: 16, fontWeight: '600', textTransform: 'none' },
  // Outlined, so it does not compete with the main button.
  google: { backgroundColor: Colors.card, borderWidth: 1, borderColor: Colors.border },
  googleText: { color: Colors.text },
});

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.card },
  fill: { flex: 1, overflow: 'hidden' },
  page: { flexGrow: 1, paddingHorizontal: 32, paddingBottom: 24 },
  space: { flex: 1 },
  form: { width: '100%', maxWidth: 400, alignSelf: 'center' },
  brand: { alignItems: 'center', marginBottom: 24 },
  brandSmall: { marginBottom: 8 },
  logo: { width: 144, height: 104, marginBottom: 16 },
  logoSmall: { width: 96, height: 68, marginBottom: 8 },
  appName: { fontSize: 28, lineHeight: 36, fontWeight: '700', color: Colors.text },
  foot: { marginTop: 0 },
});
