import { Ionicons } from '@expo/vector-icons';
import { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AppIcon } from '@/components/app-icon';
import { Colors } from '@/constants/theme';

/** The card a list shows while it has nothing in it: what it is for, and the button that starts it. */
export function EmptyState({
  icon,
  title,
  text,
  action,
  onPress,
}: {
  icon: ComponentProps<typeof Ionicons>['name'];
  title: string;
  text: string;
  action: string;
  onPress: () => void;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.icon}>
        <AppIcon name={icon} size={32} color={Colors.purple} />
      </View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.text}>{text}</Text>
      <Pressable
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={action}>
        <Ionicons name="add" size={18} color="#fff" />
        <Text style={styles.buttonText}>{action}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    alignItems: 'center',
    paddingVertical: 32,
    paddingHorizontal: 24,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.card,
  },
  icon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderColor: `${Colors.purple}33`,
    backgroundColor: `${Colors.purple}1F`,
  },
  title: { marginTop: 16, fontSize: 16, fontWeight: '700', color: Colors.text },
  text: { marginTop: 8, fontSize: 13, lineHeight: 20, textAlign: 'center', color: Colors.muted },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 40,
    marginTop: 24,
    paddingHorizontal: 20,
    borderRadius: 1000,
    backgroundColor: Colors.purple,
  },
  pressed: { opacity: 0.7 },
  buttonText: { fontSize: 13, fontWeight: '600', color: '#fff' },
});
