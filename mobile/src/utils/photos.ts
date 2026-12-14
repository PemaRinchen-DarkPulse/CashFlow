import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

export type PhotoKind = 'avatar' | 'cover';

// Widest a stored photo needs to be.
const MAX_WIDTH = { avatar: 512, cover: 1280 };

// Lets the person choose and crop a photo. Returns it as a base64 JPEG, or null if they cancel.
export async function pickPhoto(kind: PhotoKind): Promise<string | null> {
  const picked = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    // iOS can only crop to a square, which would cut the sides off a cover.
    allowsEditing: kind === 'avatar' || Platform.OS === 'android',
    aspect: kind === 'avatar' ? [1, 1] : [8, 5],
  });
  if (picked.canceled) return null;

  const { uri, width } = picked.assets[0];
  const context = ImageManipulator.manipulate(uri);
  if (width > MAX_WIDTH[kind]) context.resize({ width: MAX_WIDTH[kind] });
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.7, base64: true });
  return saved.base64 ?? null;
}
