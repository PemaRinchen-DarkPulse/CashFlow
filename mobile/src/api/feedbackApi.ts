import { request, upload, type ApiResult } from '@/src/api/client';
import type { ImageUpload } from '@/src/utils/goalImage';
import type { DeviceContext } from '@/src/utils/deviceContext';

export type FeedbackPayload = {
  message: string;
  context: DeviceContext;
  image?: ImageUpload | null;
};

export function sendFeedback(
  token: string,
  payload: FeedbackPayload
): Promise<ApiResult<{ feedback: { id: string } }>> {
  const fields = {
    message: payload.message,
    appVersion: payload.context.appVersion,
    os: payload.context.os,
    screen: payload.context.screen,
  };

  if (payload.image) {
    return upload('/api/feedback', {
      method: 'POST',
      token,
      file: { field: 'image', ...payload.image },
      fields,
    });
  }

  return request('/api/feedback', { method: 'POST', body: fields, token });
}
