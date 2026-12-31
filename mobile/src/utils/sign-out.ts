import { router } from 'expo-router';

import { confirm } from '@/utils/confirm';
import { forgetToken } from '@/utils/session';

export async function signOut() {
  await forgetToken();
  router.replace('/');
}

export function confirmSignOut() {
  confirm('Log out?', 'You will need your PIN to sign in again.', 'Log out', signOut);
}
