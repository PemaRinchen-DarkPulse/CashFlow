import Constants from 'expo-constants';

export type ApiResult<T> = { ok: true; data: T } | { ok: false; code: string; message: string };

// avatar and cover are links that expire after a week, or null when no photo was uploaded.
export type User = {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  avatar?: string | null;
  cover?: string | null;
  /** True while the account still has the default PIN, 000000. */
  pinIsDefault?: boolean;
};
export type Session = { user: User; token: string; expiresAt: string };

// In development the API runs on the same machine as Metro, so a phone reaches it at that address.
// Set EXPO_PUBLIC_API_URL for anything else (a deployed server, tunnel mode).
const host = Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost';
const BASE_URL = process.env.EXPO_PUBLIC_API_URL ?? `http://${host}:8080`;

// Longer than the server waits on the email provider, and long enough for a sleeping Render instance
// (free tier) to wake up, so the first request after idle is slow instead of failing.
const TIMEOUT_MS = 70_000;

type Options = { body?: object; token?: string; method?: 'PATCH' | 'DELETE' };

// Reads are kept briefly so moving between screens does not wait on the server each time, and two
// screens asking for the same thing at once share one request. Anything that changes data clears it all,
// so what is shown never lags behind the app's own edits. Keyed by token, so accounts never mix.
const FRESH_MS = 20_000;
const cache = new Map<string, { at: number; result: ApiResult<any> }>();
const inFlight = new Map<string, Promise<ApiResult<any>>>();
let epoch = 0;

export function clearApiCache() {
  epoch++;
  cache.clear();
  inFlight.clear();
}

// POSTs when there is a body, otherwise GETs, unless a method is given. Never throws.
export async function api<T>(path: string, options: Options = {}): Promise<ApiResult<T>> {
  const isRead = !options.body && !options.method;
  if (!isRead) {
    clearApiCache();
    const result = await send<T>(path, options);
    // Cleared again: a read that started during the change must not keep the old answer.
    clearApiCache();
    return result;
  }

  const key = `${options.token ?? ''} ${path}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.result;
  const pending = inFlight.get(key);
  if (pending) return pending;

  const started = epoch;
  const request = send<T>(path, options)
    .then((result) => {
      // Only good answers are kept, and only if nothing was changed while this one was on its way.
      if (result.ok && started === epoch) cache.set(key, { at: Date.now(), result });
      return result;
    })
    .finally(() => {
      if (inFlight.get(key) === request) inFlight.delete(key);
    });
  inFlight.set(key, request);
  return request;
}

async function send<T>(path: string, { body, token, method }: Options): Promise<ApiResult<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${BASE_URL}${path}`, {
      method: method ?? (body ? 'POST' : 'GET'),
      headers: {
        ...(body && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body && JSON.stringify(body),
      signal: controller.signal,
    });
    // A 204 has no body.
    if (response.status === 204) return { ok: true, data: null as T };
    const data = await response.json().catch(() => null);
    if (response.ok && data) return { ok: true, data };
    return {
      ok: false,
      code: data?.error ?? 'server_error',
      message: data?.message ?? 'Something went wrong. Try again.',
    };
  } catch {
    return { ok: false, code: 'offline', message: 'Cannot reach the server. Check your connection.' };
  } finally {
    clearTimeout(timer);
  }
}
