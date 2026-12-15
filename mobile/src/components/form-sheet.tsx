import { ReactNode, RefObject, useEffect, useRef, useState } from 'react';
import { Keyboard, LayoutChangeEvent, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { authStyles, InputRef } from '@/components/auth-form';
import { Colors } from '@/constants/theme';

// Forms in a pop-up sheet are rounder than the sign-in screens.
const CURVE = 12;

// Space kept between the box being typed in and the keyboard.
const GAP = 24;

/** Call from a box's onFocus, so the sheet can lift it above the keyboard. */
export type TrackField = (input: RefObject<InputRef | null>) => void;

// Raises the form just far enough that the box being typed in stays above the keyboard.
// Android shrinks the pop-up itself, so that is measured; an iPhone only reports the keyboard.
function useKeyboardLift() {
  const [keyboard, setKeyboard] = useState(0);
  const [fullHeight, setFullHeight] = useState(0);
  const [visibleHeight, setVisibleHeight] = useState(0);
  // Where the box being typed in ends, measured as if the form had not been raised.
  const [fieldBottom, setFieldBottom] = useState<number | null>(null);
  const raised = useRef(0);

  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) =>
      setKeyboard(e.endCoordinates.height),
    );
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboard(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const covered = Platform.OS === 'android' ? fullHeight - visibleHeight : keyboard;
  const keyboardTop = fullHeight - covered;
  const lift = fieldBottom === null ? 0 : Math.min(covered, Math.max(0, fieldBottom + GAP - keyboardTop));
  useEffect(() => {
    raised.current = lift;
  });

  const onLayout = (e: LayoutChangeEvent) => {
    const { height } = e.nativeEvent.layout;
    setVisibleHeight(height);
    // The tallest it has been is the screen without a keyboard.
    setFullHeight((full) => Math.max(full, height));
  };

  const track: TrackField = (input) =>
    input.current?.measureInWindow((_x, y, _width, height) => setFieldBottom(y + height + raised.current));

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

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.flex} onLayout={onLayout}>
        {/* Kept as tall as the screen, so the keyboard covers the form instead of pushing all of it up. */}
        <View
          style={[
            styles.modalWrap,
            fullHeight > 0 ? { height: fullHeight, flexShrink: 0 } : styles.flex,
            { paddingBottom: lift },
          ]}>
          <Pressable style={styles.backdrop} onPress={onClose} />
          <View style={styles.sheet}>
            <View style={styles.sheetHandle} />
            {/* Scrolls if the form is ever taller than the sheet. */}
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <Text style={authStyles.title} accessibilityRole="header">
                {title}
              </Text>
              {children(track)}
            </ScrollView>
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
    maxHeight: '88%',
    backgroundColor: Colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 32,
  },
  sheetHandle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 4, backgroundColor: Colors.track, marginBottom: 12 },
});
