import { request, type ApiResult } from '@/src/api/client';
import type { ImageUpload } from '@/src/utils/goalImage';
import type { DeviceContext } from '@/src/utils/deviceContext';

export type FeedbackPayload = {
  message: string;
  context: DeviceContext;
  image?: ImageUpload | null;
};

function toFormData(payload: FeedbackPayload): FormData {
  const form = new FormData();
  form.append('message', payload.message);
  form.append('appVersion', payload.context.appVersion);
  form.append('os', payload.context.os);
  form.append('screen', payload.context.screen);
  if (payload.image) {
    form.append('image', {
      uri: payload.image.uri,
      name: payload.image.name,
      type: payload.image.type,
    } as unknown as Blob);
  }
  return form;
}

export function sendFeedback(
  token: string,
  payload: FeedbackPayload
): Promise<ApiResult<{ feedback: { id: string } }>> {
  return request('/api/feedback', {
    method: 'POST',
    body: toFormData(payload),
    token,
  });
}
