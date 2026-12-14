import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AuthButton } from '@/components/auth-form';
import { ScreenPlaceholder } from '@/components/screen-placeholder';
import { Colors } from '@/constants/theme';
import { forgetToken } from '@/utils/session';

export default function ProfileScreen() {
  const logOut = async () => {
    await forgetToken();
    router.replace('/');
  };

  return (
    <View style={styles.screen}>
      <ScreenPlaceholder title="Profile" />
      <AuthButton label="Log out" onPress={logOut} style={styles.logOut} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.bg },
  logOut: { margin: 16 },
});
