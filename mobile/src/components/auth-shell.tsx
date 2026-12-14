import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import { ReactNode, useEffect, useState } from 'react';
import { Keyboard, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

// Navy the photo fades into below the card.
const BACKDROP = '#1B2433';

// Photo backdrop, brand and glass card shared by the login and sign-up screens.
export function AuthShell({ children }: { children: ReactNode }) {
  // Measured after layout (so web pre-rendering matches) and only ever grows, so the photo never
  // moves or squashes when the keyboard shrinks the screen.
  const [screenH, setScreenH] = useState(0);
  // While typing, the screen holds still: nothing moves and nothing scrolls.
  const [typing, setTyping] = useState(false);

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setTyping(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setTyping(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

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
          scrollEnabled={!typing}
          bounces={false}
          overScrollMode="never"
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

          <View style={styles.card}>{children}</View>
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
});
