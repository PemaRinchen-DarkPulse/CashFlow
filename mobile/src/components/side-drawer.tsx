import { ReactNode, useEffect, useState } from 'react';
import { Animated, Modal, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Colors } from '@/constants/theme';

const DURATION = 240;

// The native driver does not exist on web.
const useNativeDriver = Platform.OS !== 'web';

/** A panel that slides in from the left edge over a dimmed screen. Tapping the dimmed part closes it. */
export function SideDrawer({
  visible,
  onClose,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  // Just over two thirds of a phone's screen: room for the longest label, with the page still in view.
  const width = Math.min(Math.round((useWindowDimensions().width * 0.68) / 4) * 4, 280);
  // 0 is closed, 1 is open.
  const [progress] = useState(() => new Animated.Value(0));
  // Stays mounted while it slides shut.
  const [mounted, setMounted] = useState(visible);

  // Opening mounts it right away, so it is there to slide in.
  if (visible && !mounted) setMounted(true);

  useEffect(() => {
    Animated.timing(progress, { toValue: visible ? 1 : 0, duration: DURATION, useNativeDriver }).start(
      ({ finished }) => {
        if (finished && !visible) setMounted(false);
      },
    );
  }, [visible, progress]);

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <Animated.View style={[styles.backdrop, { top: insets.top, opacity: progress }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close menu" />
      </Animated.View>
      <Animated.View
        style={[
          styles.drawer,
          {
            width,
            // Starts where the page starts, below the status bar, which keeps the page's own plain colour.
            top: insets.top,
            transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [-width, 0] }) }],
          },
        ]}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          // Runs under the gesture area, so its content is padded clear of it.
          contentContainerStyle={{ flexGrow: 1, paddingTop: 16, paddingBottom: insets.bottom + 24 }}>
          {children}
        </ScrollView>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(20,20,43,0.45)' },
  drawer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    backgroundColor: Colors.bg,
    // A line instead of a shadow, which would spill a band onto the status bar.
    borderRightWidth: 1,
    borderRightColor: Colors.border,
  },
});
