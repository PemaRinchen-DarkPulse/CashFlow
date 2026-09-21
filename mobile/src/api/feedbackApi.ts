import { request, upload, type ApiResult } from '@/src/api/client';
import type { ImageUpload } from '@/src/utils/goalImage';
import type { DeviceContext } from '@/src/utils/deviceContext';

export type FeedbackPayload = {
  message: string;
  context: DeviceContext;
  image?: ImageUpload | null;
};

export async function sendFeedback(
  token: string,
  payload: FeedbackPayload
): Promise<ApiResult<{ feedback: { id: string } }>> {
  const fields = {
    message: payload.message,
    appVersion: payload.context.appVersion,
    os: payload.context.os,
    screen: payload.context.screen,
  };

  // Text goes as JSON so the built APK can send it. A screenshot in the same
  // multipart body is what used to die as "Cannot reach the server".
  const created = await request<{ feedback: { id: string } }>('/api/feedback', {
    method: 'POST',
    body: fields,
    token,
  });
  if (!created.ok || !payload.image) return created;

  const shot = await upload<{ feedback: { id: string } }>(
    `/api/feedback/${encodeURIComponent(created.data.feedback.id)}/image`,
    {
      method: 'PATCH',
      token,
      file: { field: 'image', ...payload.image },
    }
  );
  return shot.ok ? shot : created;
}
