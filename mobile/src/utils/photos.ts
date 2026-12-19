import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

export type PhotoKind = 'avatar' | 'cover';

// Widest a stored photo needs to be.
const MAX_WIDTH: Record<PhotoKind, number> = { avatar: 512, cover: 1280 };

// Width to height of the crop box.
const ASPECT: Record<PhotoKind, [number, number]> = { avatar: [1, 1], cover: [8, 5] };

// Lets the person choose and crop a photo. Returns it as a base64 JPEG, or null if they cancel.
export async function pickPhoto(kind: PhotoKind): Promise<string | null> {
  const picked = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    // iOS can only crop to a square, which would cut the sides off a cover.
    allowsEditing: ASPECT[kind][0] === ASPECT[kind][1] || Platform.OS === 'android',
    aspect: ASPECT[kind],
  });
  if (picked.canceled) return null;

  const { uri, width, height } = picked.assets[0];
  const context = ImageManipulator.manipulate(uri);
  // A square kind is always square when stored, even if the picker did not crop it.
  const square = ASPECT[kind][0] === ASPECT[kind][1];
  const side = Math.min(width, height);
  if (square && width !== height) {
    context.crop({ originX: Math.floor((width - side) / 2), originY: Math.floor((height - side) / 2), width: side, height: side });
  }
  const outWidth = square ? side : width;
  if (outWidth > MAX_WIDTH[kind]) context.resize({ width: MAX_WIDTH[kind] });
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.7, base64: true });
  return saved.base64 ?? null;
}
