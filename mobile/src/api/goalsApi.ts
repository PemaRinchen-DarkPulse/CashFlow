import { request, upload, type ApiResult } from '@/src/api/client';
import type { Goal } from '@/src/types';

/** A picture chosen on the device, on its way to the server. */
export type GoalImageUpload = {
  uri: string;
  name: string;
  /** MIME type, e.g. `image/jpeg`. The server checks the bytes as well. */
  type: string;
};

export type GoalInput = {
  name: string;
  target: number;
  saved?: number;
  /** ISO date string. */
  deadline: string;
  icon?: string;
  color?: string;
};

function fieldsOf(data: Record<string, string | number | boolean | undefined>): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined && value !== null) fields[key] = String(value);
  }
  return fields;
}

export function fetchServerGoals(token: string): Promise<ApiResult<{ goals: Goal[] }>> {
  return request('/api/goals', { token });
}

export function createServerGoal(
  token: string,
  data: GoalInput & { id?: string },
  image?: GoalImageUpload | null
): Promise<ApiResult<{ goal: Goal }>> {
  if (image) {
    return upload('/api/goals', {
      method: 'POST',
      token,
      file: { field: 'image', ...image },
      fields: fieldsOf({ ...data }),
    });
  }
  return request('/api/goals', { method: 'POST', body: data, token });
}

export function updateServerGoal(
  token: string,
  id: string,
  data: Partial<GoalInput> & { removeImage?: boolean },
  image?: GoalImageUpload | null
): Promise<ApiResult<{ goal: Goal }>> {
  const path = `/api/goals/${encodeURIComponent(id)}`;
  if (image) {
    return upload(path, {
      method: 'PATCH',
      token,
      file: { field: 'image', ...image },
      fields: fieldsOf({ ...data }),
    });
  }
  return request(path, { method: 'PATCH', body: data, token });
}

/** Resolves with no body — the server answers 204. */
export function deleteServerGoal(token: string, id: string): Promise<ApiResult<undefined>> {
  return request(`/api/goals/${encodeURIComponent(id)}`, { method: 'DELETE', token });
}
