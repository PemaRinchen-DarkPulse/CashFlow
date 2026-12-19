import { Ref, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import type { InputRef } from '@/components/auth-form';
import { Colors } from '@/constants/theme';

export const CODE_LENGTH = 6;
export const PIN_LENGTH = 6;

// One box per digit, drawn under one see-through input, so paste, autofill and backspace work normally.
export function CodeInput({
  value,
  onChange,
  invalid,
  length = CODE_LENGTH,
  secret,
  autoFocus = true,
  label,
  inputRef,
  fill,
}: {
  value: string;
  onChange: (code: string) => void;
  invalid?: boolean;
  /** How many digits; the emailed code has six. */
  length?: number;
  /** Shows a dot for each digit instead of the digit, for a PIN. */
  secret?: boolean;
  autoFocus?: boolean;
  label?: string;
  inputRef?: Ref<InputRef>;
  /** Boxes share the full width instead of stopping at 44. */
  fill?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const active = Math.min(value.length, length - 1);

  return (
    <View>
      <View style={styles.row}>
        {Array.from({ length }, (_, i) => (
          <View key={i} style={[styles.box, secret && styles.pinBox, fill && styles.fillBox, focused && i === active && styles.boxActive, invalid && styles.boxInvalid]}>
            {secret ? value[i] ? <View style={styles.dot} /> : null : <Text style={styles.digit}>{value[i]}</Text>}
          </View>
        ))}
      </View>
      <TextInput
        ref={inputRef}
        style={styles.input}
        value={value}
        onChangeText={(text) => onChange(text.replace(/\D/g, '').slice(0, length))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        autoFocus={autoFocus}
        caretHidden
        keyboardType="number-pad"
        secureTextEntry={secret}
        textContentType={secret ? undefined : 'oneTimeCode'}
        autoComplete={secret ? 'off' : 'one-time-code'}
        accessibilityLabel={label ?? `${length}-digit code`}
      />
    </View>
  );
}

/** A labelled row of PIN boxes with its error underneath. */
export function PinField({
  label,
  value,
  onChange,
  error,
  autoFocus,
  inputRef,
  fill,
}: {
  label: string;
  value: string;
  onChange: (pin: string) => void;
  error?: string;
  autoFocus?: boolean;
  inputRef?: Ref<InputRef>;
  fill?: boolean;
}) {
  return (
    <View style={styles.pin}>
      <Text style={styles.pinLabel}>{label}</Text>
      <CodeInput
        length={PIN_LENGTH}
        secret
        fill={fill}
        autoFocus={autoFocus}
        label={label}
        inputRef={inputRef}
        value={value}
        invalid={!!error}
        onChange={onChange}
      />
      {!!error && (
        <Text accessibilityRole="alert" style={styles.pinError}>
          {error}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  pin: { marginBottom: 16, gap: 8 },
  pinLabel: { fontSize: 14, lineHeight: 16, fontWeight: '500', color: Colors.text },
  pinError: { fontSize: 12, lineHeight: 16, color: Colors.red },
  row: { flexDirection: 'row', gap: 8 },
  box: {
    flex: 1,
    maxWidth: 44,
    aspectRatio: 1,
    borderWidth: 1,
    borderColor: Colors.inactive,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
  // Square, and never taller than the 44 tall email field beside them.
  pinBox: { maxWidth: 44 },
  fillBox: { maxWidth: undefined },
  boxActive: { borderWidth: 2, borderColor: Colors.purple },
  boxInvalid: { borderColor: Colors.red },
  // A drawn circle, because the bullet character is tiny at any sensible font size.
  dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: Colors.text },
  digit: { fontSize: 18, fontWeight: '700', color: Colors.text },
  // Not color: 'transparent', which Android draws as black. Not opacity 0, which iOS will not tap.
  input: { ...StyleSheet.absoluteFill, opacity: 0.011, outlineStyle: 'solid', outlineWidth: 0 },
});
