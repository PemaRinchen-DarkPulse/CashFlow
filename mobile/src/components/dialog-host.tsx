import { useSyncExternalStore } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors } from '@/constants/theme';
import { dialogStore } from '@/utils/confirm';

/** Draws the pop-up that confirm() and notify() ask for. Mount it once, at the root. */
export function DialogHost() {
  const dialog = useSyncExternalStore(dialogStore.subscribe, dialogStore.get, dialogStore.get);
  if (!dialog) return null;

  const asking = !!dialog.onConfirm;
  const accept = () => {
    dialogStore.close();
    dialog.onConfirm?.();
  };

  return (
    <Modal transparent statusBarTranslucent animationType="fade" visible onRequestClose={dialogStore.close}>
      <View style={styles.center}>
        <Pressable style={styles.backdrop} onPress={dialogStore.close} accessibilityLabel="Close" />
        <View style={styles.card} accessibilityViewIsModal>
          <Text style={styles.title} accessibilityRole="header">
            {dialog.title}
          </Text>
          <Text style={styles.message}>{dialog.message}</Text>

          <View style={styles.buttons}>
            {asking && (
              <Pressable
                style={({ pressed }) => [styles.button, styles.cancel, pressed && styles.pressed]}
                onPress={dialogStore.close}
                accessibilityRole="button"
              >
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
            )}
            <Pressable
              style={({ pressed }) => [styles.button, asking ? styles.danger : styles.ok, pressed && styles.pressed]}
              onPress={accept}
              accessibilityRole="button"
            >
              <Text style={styles.actionText}>{dialog.action}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(20,20,43,0.45)' },
  pressed: { opacity: 0.7 },

  card: {
    width: '100%',
    maxWidth: 360,
    padding: 24,
    borderRadius: 24,
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  title: { fontSize: 20, lineHeight: 28, fontWeight: '700', color: Colors.text },
  message: { marginTop: 8, fontSize: 14, lineHeight: 20, color: Colors.muted },

  buttons: { flexDirection: 'row', gap: 12, marginTop: 24 },
  button: { flex: 1, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  cancel: { backgroundColor: Colors.tint },
  cancelText: { fontSize: 15, fontWeight: '600', color: Colors.purple },
  danger: { backgroundColor: Colors.red },
  ok: { backgroundColor: Colors.purple },
  actionText: { fontSize: 15, fontWeight: '600', color: '#fff' },
});
