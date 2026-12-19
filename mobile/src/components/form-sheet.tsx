import { ReactNode, RefObject, useEffect, useRef, useState } from 'react';
import { Keyboard, LayoutChangeEvent, Modal, Platform, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';

import { authStyles, InputRef } from '@/components/auth-form';
import { Colors } from '@/constants/theme';

// Forms in a pop-up sheet are rounder than the sign-in screens.
const CURVE = 12;

// How far the keyboard may cover the bottom edge of the box being typed in before the form moves. The padding
// under the text can be hidden; the text itself never is.
const HIDDEN_OK = 16;

// Tallest the sheet may be, as a share of the full screen.
const SHEET_MAX = 0.88;

/** Call from a box's onFocus, so the sheet can lift it above the keyboard. */
export type TrackField = (input: RefObject<InputRef | null>) => void;

// Raises the form just far enough that the box being typed in stays above the keyboard, and no further.
// The keyboard's position comes from its own event, since the pop-up is not resized for it.
function useKeyboardLift() {
  const [keyboard, setKeyboard] = useState<{ top: number; height: number } | null>(null);
  const [fullHeight, setFullHeight] = useState(0);
  // Where the box being typed in ends, measured as if the form had not been raised.
  const [fieldBottom, setFieldBottom] = useState<number | null>(null);
  const raised = useRef(0);

  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) =>
      setKeyboard({ top: e.endCoordinates.screenY, height: e.endCoordinates.height }),
    );
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboard(null));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  // Should the event carry no position, the keyboard is taken to rise from the bottom of the screen.
  const keyboardTop = keyboard && (keyboard.top > 0 ? keyboard.top : fullHeight - keyboard.height);
  // The form stays still while the text is clear of the keyboard. Once it is covered, the form rises by just
  // enough to uncover the text (leaving HIDDEN_OK of the box's edge under the keyboard), and no more.
  const covered = keyboard && keyboardTop !== null && fieldBottom !== null ? fieldBottom - keyboardTop : 0;
  const lift = keyboard && covered > HIDDEN_OK ? Math.min(keyboard.height, covered - HIDDEN_OK) : 0;
  useEffect(() => {
    raised.current = lift;
  });

  const onLayout = (e: LayoutChangeEvent) => {
    // The tallest it has been is the screen without a keyboard.
    setFullHeight((full) => Math.max(full, e.nativeEvent.layout.height));
  };

  // Android measures from below the status bar, but the keyboard's position is from the top of the screen.
  const statusBar = Platform.OS === 'android' ? (StatusBar.currentHeight ?? 0) : 0;
  const track: TrackField = (input) =>
    input.current?.measureInWindow((_x, y, _width, height) =>
      setFieldBottom(y + height + raised.current + statusBar),
    );

  return { fullHeight, lift, onLayout, track };
}

/** The bottom sheet every add/edit form shares: backdrop, handle, title, and a keyboard that never covers the box. */
export function FormSheet({
  visible,
  onClose,
  title,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: (track: TrackField) => ReactNode;
}) {
  const { fullHeight, lift, onLayout, track } = useKeyboardLift();

  // statusBarTranslucent draws the pop-up full-screen, so Android does not resize it when the keyboard opens:
  // the sheet is lifted here instead.
  return (
    <Modal visible={visible} transparent statusBarTranslucent animationType="slide" onRequestClose={onClose}>
      <View style={styles.flex} onLayout={onLayout}>
        {/* Kept as tall as the screen, so the keyboard covers the form instead of pushing all of it up. */}
        <View
          style={[
            styles.modalWrap,
            fullHeight > 0 ? { height: fullHeight, flexShrink: 0 } : styles.flex,
          ]}>
          <Pressable style={styles.backdrop} onPress={onClose} />
          {/* Lifted with a transform, so nothing in the sheet has to be laid out again. */}
          {/* The height cap is in pixels of the full screen. As a percentage it would shrink with the window
              when the keyboard opens, squashing tall forms instead of letting the keyboard cover them. */}
          <View
            style={[
              styles.sheet,
              fullHeight > 0 && { maxHeight: Math.floor(fullHeight * SHEET_MAX) },
              { transform: [{ translateY: -lift }] },
            ]}>
            <View style={styles.sheetHandle} />
            {/* Not scrollable: the sheet rises above the keyboard instead of its contents scrolling. */}
            <Text style={authStyles.title} accessibilityRole="header">
              {title}
            </Text>
            {children(track)}
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** Looks shared by the boxes, buttons and messages inside a FormSheet. */
export const formStyles = StyleSheet.create({
  curved: { borderRadius: CURVE },
  error: { marginBottom: 8, fontSize: 12, lineHeight: 16, color: Colors.red },
});

const styles = StyleSheet.create({
  flex: { flex: 1 },
  modalWrap: { justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(20,20,43,0.45)' },
  sheet: {
    // Only until the screen has been measured; after that the cap is set in pixels.
    maxHeight: '88%',
    backgroundColor: Colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 32,
  },
  sheetHandle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 4, backgroundColor: Colors.track, marginBottom: 12 },
});
