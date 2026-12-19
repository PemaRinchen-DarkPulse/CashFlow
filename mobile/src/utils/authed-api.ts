import { router } from 'expo-router';

import { api } from '@/utils/api';
import { currentSession, forgetToken, rememberedToken } from '@/utils/session';

export const isSessionError = (code: string) => code === 'invalid_session' || code === 'no_session';

async function signOut() {
  await forgetToken();
  router.replace('/');
}

/** A request as the signed-in user, which signs out if the session has ended. */
export async function call<T>(path: string, options: { body?: object; method?: 'PATCH' | 'DELETE' } = {}) {
  const token = currentSession()?.token ?? (await rememberedToken()) ?? undefined;
  const result = await api<T>(path, { ...options, token });
  if (!result.ok && isSessionError(result.code)) await signOut();
  return result;
}
