import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

/**
 * A picture chosen on the device, on its way to the server.
 *
 * The URI is a file in the app cache. The picker may hand back a content://
 * path that fetch cannot attach, so the bytes are copied here first.
 */
export type ImageUpload = {
  uri: string;
  name: string;
  /** MIME type, e.g. `image/jpeg`. The server checks the bytes as well. */
  type: string;
};

export type PickResult =
  | { ok: true; image: ImageUpload }
  | { ok: false; reason: 'cancelled' | 'denied' | 'failed' };

/**
 * Recompressed on the way out. A modern phone camera file is several megabytes,
 * the server refuses anything over eight, and none of that detail survives
 * being drawn at avatar or cover size.
 */
const QUALITY = 0.55;

/**
 * Android 13+ uses the system photo picker, which does not need
 * READ_MEDIA_IMAGES. Expo Go still grants that permission, so a hard "must be
 * granted" check only broke the installed APK.
 */
function usesSystemPhotoPicker(): boolean {
  return Platform.OS === 'android' && Number(Platform.Version) >= 33;
}

async function ensureLibraryAccess(): Promise<boolean> {
  if (usesSystemPhotoPicker()) return true;
  try {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    return permission.granted || permission.accessPrivileges === 'limited';
  } catch {
    return false;
  }
}

function mimeOf(asset: ImagePicker.ImagePickerAsset): string {
  if (asset.mimeType?.startsWith('image/')) return asset.mimeType;
  return 'image/jpeg';
}

function extensionOf(mime: string): string {
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'jpg';
  const subtype = mime.split('/')[1];
  return subtype && /^[a-z0-9]+$/i.test(subtype) ? subtype : 'jpg';
}

/**
 * Copy the picker result into the app cache so the upload is a file:// path
 * with a name and type the server will accept.
 */
async function toUpload(asset: ImagePicker.ImagePickerAsset, namePrefix: string): Promise<ImageUpload> {
  const type = mimeOf(asset);
  const name = `${namePrefix}-${Date.now()}.${extensionOf(type)}`;
  const cache = FileSystem.cacheDirectory;
  if (!cache) {
    return { uri: asset.uri, name, type };
  }

  const dest = `${cache}${name}`;
  try {
    await FileSystem.copyAsync({ from: asset.uri, to: dest });
    return { uri: dest, name, type };
  } catch {
    const uri = asset.uri.startsWith('/') ? `file://${asset.uri}` : asset.uri;
    return { uri, name, type };
  }
}

/**
 * Open the photo library, let the user crop to `aspect`, and hand back the file.
 */
export async function pickImage(options: {
  aspect: [number, number];
  namePrefix: string;
}): Promise<PickResult> {
  try {
    if (!(await ensureLibraryAccess())) return { ok: false, reason: 'denied' };

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: options.aspect,
      quality: QUALITY,
      preferredAssetRepresentationMode:
        ImagePicker.UIImagePickerPreferredAssetRepresentationMode?.Compatible,
    });
    if (result.canceled || !result.assets?.length) return { ok: false, reason: 'cancelled' };

    return { ok: true, image: await toUpload(result.assets[0], options.namePrefix) };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

/** Square, matching the goal card and the profile avatar. */
export function pickGoalImage(): Promise<PickResult> {
  return pickImage({ aspect: [1, 1], namePrefix: 'goal' });
}

export function pickAvatarImage(): Promise<PickResult> {
  return pickImage({ aspect: [1, 1], namePrefix: 'avatar' });
}

/** Wide crop for the profile banner. */
export function pickCoverImage(): Promise<PickResult> {
  return pickImage({ aspect: [16, 9], namePrefix: 'cover' });
}

/** A screenshot for feedback — no crop, the whole frame is the point. */
export async function pickScreenshot(): Promise<PickResult> {
  try {
    if (!(await ensureLibraryAccess())) return { ok: false, reason: 'denied' };

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: QUALITY,
    });
    if (result.canceled || !result.assets?.length) return { ok: false, reason: 'cancelled' };

    return { ok: true, image: await toUpload(result.assets[0], 'feedback') };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}
