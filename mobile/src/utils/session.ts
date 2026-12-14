import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

// The session token kept for "Remember Me": the keychain on phones, localStorage on web.
const KEY = 'cashflow.token';
const web = Platform.OS === 'web';

export async function rememberToken(token: string) {
  if (web) localStorage.setItem(KEY, token);
  else await SecureStore.setItemAsync(KEY, token);
}

export async function rememberedToken() {
  return web ? localStorage.getItem(KEY) : SecureStore.getItemAsync(KEY);
}

export async function forgetToken() {
  if (web) localStorage.removeItem(KEY);
  else await SecureStore.deleteItemAsync(KEY);
}
