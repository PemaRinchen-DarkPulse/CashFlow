import { Ionicons } from '@expo/vector-icons';
import { ComponentRef, ReactNode, Ref, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';

import { GoogleIcon } from '@/components/google-icon';
import { Colors } from '@/constants/theme';

export type InputRef = ComponentRef<typeof TextInput>;

type FieldProps = TextInputProps & {
  label: string;
  error?: string;
  /** Hides the text and adds the show/hide eye. */
  password?: boolean;
  ref?: Ref<InputRef>;
  containerStyle?: StyleProp<ViewStyle>;
  inputStyle?: StyleProp<TextStyle>;
};

export function AuthField({ label, error, password, ref, containerStyle, inputStyle, ...input }: FieldProps) {
  const [visible, setVisible] = useState(false);

  return (
    <View style={[styles.fieldGap, containerStyle]}>
      <Text style={styles.label}>{label}</Text>
      <View>
        <TextInput
          ref={ref}
          style={[styles.field, password && styles.passwordField, error && styles.fieldError, inputStyle]}
          placeholderTextColor={Colors.muted}
          secureTextEntry={password && !visible}
          autoCapitalize={password ? 'none' : input.autoCapitalize}
          autoCorrect={false}
          accessibilityLabel={label}
          {...input}
        />
        {password && (
          <Pressable
            style={styles.eye}
            onPress={() => setVisible((v) => !v)}
            accessibilityRole="button"
            accessibilityLabel={visible ? 'Hide PIN' : 'Show PIN'}>
            <Ionicons name={visible ? 'eye-off-outline' : 'eye-outline'} size={22} color={Colors.muted} />
          </Pressable>
        )}
      </View>
      {error && (
        <Text accessibilityRole="alert" style={styles.errorText}>
          {error}
        </Text>
      )}
    </View>
  );
}

// One request at a time: a second tap while one is in flight does nothing.
export function useBusy() {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);

  const run = async (task: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await task();
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  return [busy, run] as const;
}

export function AuthButton({
  label,
  onPress,
  icon,
  style,
  busy,
  textStyle,
}: {
  label: string;
  onPress: () => void;
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
  busy?: boolean;
  textStyle?: StyleProp<TextStyle>;
}) {
  return (
    <Pressable
      style={({ pressed }) => [styles.action, style, pressed && styles.pressed]}
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy }}>
      {busy ? (
        <ActivityIndicator color="#fff" />
      ) : (
        <>
          {icon}
          <Text style={[styles.actionText, textStyle]}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

// "Or" divider and the Google button.
export function GoogleOption({
  label,
  onPress,
  style,
  textStyle,
}: {
  label: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}) {
  return (
    <>
      <View style={styles.or}>
        <View style={styles.rule} />
        <Text style={styles.orText}>Or</Text>
        <View style={styles.rule} />
      </View>
      <AuthButton label={label} icon={<GoogleIcon />} style={[styles.google, style]} textStyle={textStyle} onPress={onPress} />
    </>
  );
}

export const authStyles = StyleSheet.create({
  title: {
    marginBottom: 16,
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '700',
    textAlign: 'center',
    color: Colors.text,
  },
  notice: { marginBottom: 16, textAlign: 'center', fontSize: 13, color: Colors.purple },
  linkRow: { flexDirection: 'row', justifyContent: 'center', gap: 4, marginTop: 20 },
  text: { fontSize: 13, lineHeight: 16, color: Colors.text },
  link: { fontSize: 13, lineHeight: 16, fontWeight: '700', color: Colors.purple },
});

const styles = StyleSheet.create({
  fieldGap: { marginBottom: 20 },
  label: { fontSize: 14, lineHeight: 16, fontWeight: '500', color: Colors.text },
  field: {
    height: 44,
    marginTop: 8,
    paddingHorizontal: 16,
    paddingVertical: 0,
    borderWidth: 1,
    borderColor: Colors.inactive,
    borderRadius: 8,
    backgroundColor: '#fff',
    fontSize: 15,
    color: Colors.text,
  },
  passwordField: { paddingRight: 48 },
  fieldError: { borderColor: Colors.red },
  errorText: { marginTop: 4, fontSize: 12, lineHeight: 16, color: Colors.red },
  eye: { position: 'absolute', right: 0, top: 8, width: 48, height: 44, alignItems: 'center', justifyContent: 'center' },

  action: {
    height: 44,
    flexDirection: 'row',
    gap: 8,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.purple,
  },
  actionText: { fontSize: 13, fontWeight: '500', textTransform: 'uppercase', color: '#fff' },
  pressed: { opacity: 0.8 },
  google: { backgroundColor: '#131314' },
  or: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 19, marginBottom: 13 },
  rule: { flex: 1, height: 1, backgroundColor: Colors.border },
  orText: { fontSize: 13, lineHeight: 16, color: Colors.muted },
});
