import { upload, request, type ApiResult } from '@/src/api/client';
import type { ApiUser } from '@/src/api/authApi';
import type { ImageUpload } from '@/src/utils/goalImage';

/**
 * Replace or clear the profile picture and/or cover. A file goes through the
 * native uploader; a removal is JSON.
 */
export function updateServerPhotos(
  token: string,
  options: {
    avatar?: ImageUpload | null;
    cover?: ImageUpload | null;
    removeAvatar?: boolean;
    removeCover?: boolean;
  }
): Promise<ApiResult<{ user: ApiUser }>> {
  const file = options.avatar
    ? { field: 'avatar', ...options.avatar }
    : options.cover
      ? { field: 'cover', ...options.cover }
      : null;

  if (file) {
    return upload('/api/me/photos', {
      method: 'PATCH',
      token,
      file,
      fields: {
        ...(options.removeAvatar ? { removeAvatar: 'true' } : {}),
        ...(options.removeCover ? { removeCover: 'true' } : {}),
      },
    });
  }

  return request('/api/me/photos', {
    method: 'PATCH',
    token,
    body: {
      ...(options.removeAvatar ? { removeAvatar: true } : {}),
      ...(options.removeCover ? { removeCover: true } : {}),
    },
  });
}
