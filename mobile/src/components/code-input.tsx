import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { Colors } from '@/constants/theme';

export const CODE_LENGTH = 6;

// Six boxes drawn under one see-through input, so paste, autofill and backspace work normally.
export function CodeInput({
  value,
  onChange,
  invalid,
}: {
  value: string;
  onChange: (code: string) => void;
  invalid?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const active = Math.min(value.length, CODE_LENGTH - 1);

  return (
    <View>
      <View style={styles.row}>
        {Array.from({ length: CODE_LENGTH }, (_, i) => (
          <View key={i} style={[styles.box, focused && i === active && styles.boxActive, invalid && styles.boxInvalid]}>
            <Text style={styles.digit}>{value[i]}</Text>
          </View>
        ))}
      </View>
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={(text) => onChange(text.replace(/\D/g, '').slice(0, CODE_LENGTH))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        autoFocus
        caretHidden
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        accessibilityLabel="6-digit code"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  box: {
    flex: 1,
    height: 52,
    borderWidth: 1,
    borderColor: Colors.inactive,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
  boxActive: { borderWidth: 2, borderColor: Colors.purple },
  boxInvalid: { borderColor: Colors.red },
  digit: { fontSize: 22, fontWeight: '700', color: Colors.text },
  // Not color: 'transparent', which Android draws as black. Not opacity 0, which iOS will not tap.
  input: { ...StyleSheet.absoluteFill, opacity: 0.011, outlineStyle: 'solid', outlineWidth: 0 },
});
