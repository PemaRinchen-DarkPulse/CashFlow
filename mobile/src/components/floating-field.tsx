import { Ionicons } from '@expo/vector-icons';
import { ReactNode, Ref, useEffect, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, TextInput, TextInputProps, View } from 'react-native';

import type { InputRef } from '@/components/auth-form';
import { Colors } from '@/constants/theme';

const HEIGHT = 48;

type Props = TextInputProps & {
  label: string;
  value: string;
  error?: string;
  ref?: Ref<InputRef>;
  /** A control at the right, inside the box. */
  right?: ReactNode;
};

/** An outlined box whose label rests inside, then moves up into the top line once there is something to type. */
export function FloatingField({ label, value, error, ref, right, onFocus, onBlur, ...input }: Props) {
  const [focused, setFocused] = useState(false);
  const up = focused || value.length > 0;
  // 0 is resting inside the box, 1 is up on the line.
  const [lift] = useState(() => new Animated.Value(up ? 1 : 0));

  useEffect(() => {
    // The native driver cannot move `top` or change the font size.
    Animated.timing(lift, { toValue: up ? 1 : 0, duration: 160, useNativeDriver: false }).start();
  }, [up, lift]);

  const color = error ? Colors.red : focused ? Colors.purple : Colors.muted;

  return (
    <View style={styles.field}>
      <View style={[styles.box, { borderColor: color }]}>
        <TextInput
          ref={ref}
          style={styles.input}
          value={value}
          accessibilityLabel={label}
          // No box of saved values over the form.
          autoComplete="off"
          textContentType="none"
          importantForAutofill="no"
          {...input}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
        />
        {right}
      </View>

      {/* Over the box, letting touches through to it. Its white backing breaks the line it sits on. */}
      <Animated.View
        style={[styles.labelSlot, { top: lift.interpolate({ inputRange: [0, 1], outputRange: [(HEIGHT - 20) / 2, -8] }) }]}>
        <Animated.Text
          style={[styles.label, { color, fontSize: lift.interpolate({ inputRange: [0, 1], outputRange: [16, 12] }) }]}>
          {label}
        </Animated.Text>
      </Animated.View>

      {!!error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
    </View>
  );
}

/** A six-digit PIN in the same box, hidden until the eye is tapped. */
export function FloatingPin({ onChangeText, ...props }: Omit<Props, 'right'>) {
  const [shown, setShown] = useState(false);

  return (
    <FloatingField
      {...props}
      onChangeText={(text) => onChangeText?.(text.replace(/\D/g, '').slice(0, 6))}
      keyboardType="number-pad"
      secureTextEntry={!shown}
      maxLength={6}
      returnKeyType="done"
      right={
        <Pressable
          onPress={() => setShown((v) => !v)}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel={shown ? `Hide ${props.label}` : `Show ${props.label}`}>
          <Ionicons name={shown ? 'eye-off-outline' : 'eye-outline'} size={24} color={Colors.muted} />
        </Pressable>
      }
    />
  );
}

const styles = StyleSheet.create({
  field: { marginBottom: 12 },
  box: {
    height: HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 12,
  },
  input: {
    flex: 1,
    height: '100%',
    // Android adds padding of its own to a text box, which would push the text further in than the label.
    padding: 0,
    fontSize: 16,
    color: Colors.text,
    // The box's own line shows which field has focus; web would draw a second one.
    outlineStyle: 'solid',
    outlineWidth: 0,
  },
  labelSlot: { position: 'absolute', left: 8, pointerEvents: 'none' },
  label: { paddingHorizontal: 4, lineHeight: 20, backgroundColor: Colors.card },
  error: { marginTop: 4, fontSize: 12, lineHeight: 16, color: Colors.red },
});
