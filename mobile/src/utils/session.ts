import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { clearApiCache, type Session, type User } from '@/utils/api';

// The session token kept for "Remember Me": the keychain on phones, localStorage on web.
const KEY = 'cashflow.token';
// The email last signed in with on this device, filled in again at login. Kept after signing out.
const EMAIL_KEY = 'cashflow.email';
const web = Platform.OS === 'web';

// The signed-in session for this run of the app, whether or not it is remembered.
let current: { token: string; user: User } | null = null;

export function currentSession() {
  return current;
}

export function setSession(token: string, user: User) {
  current = { token, user };
  // Not waited for, and no harm if it fails: the email is simply typed again.
  rememberEmail(user.email).catch(() => {});
}

async function rememberEmail(email: string) {
  if (web) localStorage.setItem(EMAIL_KEY, email);
  else await SecureStore.setItemAsync(EMAIL_KEY, email);
}

export async function savedEmail() {
  try {
    return web ? localStorage.getItem(EMAIL_KEY) : await SecureStore.getItemAsync(EMAIL_KEY);
  } catch {
    // Unreadable storage: type it again.
    return null;
  }
}

export async function startSession({ token, user }: Session, remember: boolean) {
  if (remember) await rememberToken(token);
  else await forgetToken();
  setSession(token, user);
}

async function rememberToken(token: string) {
  if (web) localStorage.setItem(KEY, token);
  else await SecureStore.setItemAsync(KEY, token);
}

export async function rememberedToken() {
  return web ? localStorage.getItem(KEY) : SecureStore.getItemAsync(KEY);
}

// Reads the expiry stamped in the token. The signature is the server's to check.
function hasExpired(token: string) {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const { exp } = JSON.parse(atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, '=')));
    return exp * 1000 <= Date.now();
  } catch {
    return true;
  }
}

// The remembered token if it has time left, decided on the device so launch does not wait on the server.
export async function restorableToken() {
  try {
    const token = await rememberedToken();
    if (token && !hasExpired(token)) return token;
    if (token) await forgetToken();
  } catch {
    // Unreadable storage: sign in again.
  }
  return null;
}

// Also ends the session held in memory.
export async function forgetToken() {
  current = null;
  clearApiCache();
  if (web) localStorage.removeItem(KEY);
  else await SecureStore.deleteItemAsync(KEY);
}
