/**
 * The one place the app talks to the network.
 *
 * Every call resolves — nothing here throws — because each caller turns the
 * result straight into either a screen transition or a toast, and a rejected
 * promise would just be a try/catch at every site doing the same mapping.
 */

import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system/legacy';

/**
 * The API a released build talks to. Preview deploys get a new host every
 * ship; this is the stable one.
 */
const RELEASED_API_URL = 'https://cash-flow-server-fawn.vercel.app';

/**
 * Where the server is.
 *
 * While Metro is running (`__DEV__`), the phone uses the same machine that
 * served the bundle — never `localhost`, which on a phone is the phone itself.
 * The port is the one the local API listens on.
 *
 * An installed APK / TestFlight build has no Metro, so it uses the Vercel
 * deployment. `EXPO_PUBLIC_API_URL` can override that for a one-off release.
 *
 * `expo start --tunnel` still cannot reach a local API: the tunnel forwards
 * Metro only.
 */
function resolveBaseUrl(): string {
  if (!__DEV__) {
    const released = process.env.EXPO_PUBLIC_API_URL || RELEASED_API_URL;
    return released.replace(/\/+$/, '');
  }

  // Shaped like "192.168.0.95:8081" — Metro's port, which is not the API's.
  // Bracketed IPv6 keeps its brackets; only a trailing ":port" comes off.
  const host = Constants.expoConfig?.hostUri?.match(/^(\[[^\]]+\]|[^:/]+)/)?.[1];
  const port = process.env.EXPO_PUBLIC_API_PORT || '5000';
  if (!host) return '';

  return `http://${host}:${port}`;
}

const BASE_URL = resolveBaseUrl();

/** Give up before the user does; a phone on a bad network can hang far longer. */
const TIMEOUT_MS = 15000;
/** Photos go to Vercel then object storage — fifteen seconds is not enough. */
const UPLOAD_TIMEOUT_MS = 60000;

export type ApiSuccess<T> = { ok: true; data: T };
export type ApiFailure = { ok: false; code: string; message: string };
export type ApiResult<T> = ApiSuccess<T> | ApiFailure;

/** Shape the server uses for every error it means the app to show. */
type ErrorBody = { error?: string; message?: string };

function failure(code: string, message: string): ApiFailure {
  return { ok: false, code, message };
}

function parseBody<T>(raw: string, status: number): ApiResult<T> {
  if (status === 204) return { ok: true, data: undefined as T };

  let payload: unknown;
  try {
    payload = raw ? JSON.parse(raw) : {};
  } catch {
    return failure('bad_response', 'Server sent something unexpected');
  }

  if (status < 200 || status >= 300) {
    const { error, message } = (payload ?? {}) as ErrorBody;
    return failure(error ?? 'server_error', message ?? 'Something went wrong');
  }

  return { ok: true, data: payload as T };
}

export function isApiConfigured(): boolean {
  return BASE_URL.length > 0;
}

export type UploadFile = {
  field: string;
  uri: string;
  name: string;
  type: string;
};

function fileUri(uri: string): string {
  if (uri.startsWith('file://') || uri.startsWith('content://')) return uri;
  return uri.startsWith('/') ? `file://${uri}` : uri;
}

/**
 * Send a local file as multipart.
 *
 * Release Android's `fetch` cannot attach a `file://` photo — the request
 * dies as a network error before it leaves the phone. The FileSystem uploader
 * talks to OkHttp directly, which is what actually works in the APK.
 */
export async function upload<T>(
  path: string,
  options: {
    method?: 'POST' | 'PATCH';
    token?: string | null;
    file: UploadFile;
    fields?: Record<string, string>;
  }
): Promise<ApiResult<T>> {
  if (!BASE_URL) {
    return failure('no_base_url', 'App is not pointed at a server');
  }

  const { method = 'POST', token, file, fields } = options;

  try {
    const result = await Promise.race([
      FileSystem.uploadAsync(`${BASE_URL}${path}`, fileUri(file.uri), {
        httpMethod: method,
        uploadType: FileSystem.FileSystemUploadType.MULTIPART,
        fieldName: file.field,
        mimeType: file.type,
        parameters: fields && Object.keys(fields).length ? fields : undefined,
        headers: {
          accept: 'application/json',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
      }),
      new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error('timeout')), UPLOAD_TIMEOUT_MS);
      }),
    ]);

    if (!result.status) {
      return failure('network_error', 'Cannot reach the server');
    }

    return parseBody<T>(result.body, result.status);
  } catch (error) {
    const timedOut = error instanceof Error && error.message === 'timeout';
    return failure(
      timedOut ? 'timeout' : 'network_error',
      timedOut ? 'Server took too long to answer' : 'Cannot reach the server'
    );
  }
}

export async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; token?: string | null } = {}
): Promise<ApiResult<T>> {
  if (!BASE_URL) {
    return failure('no_base_url', 'App is not pointed at a server');
  }

  const { method = 'GET', body, token } = options;

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: {
        accept: 'application/json',
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch {
    return failure(
      timedOut ? 'timeout' : 'network_error',
      timedOut ? 'Server took too long to answer' : 'Cannot reach the server'
    );
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 204) return { ok: true, data: undefined as T };

  let raw = '';
  try {
    raw = await response.text();
  } catch {
    return failure('bad_response', 'Server sent something unexpected');
  }

  return parseBody<T>(raw, response.status);
}
