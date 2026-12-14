import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { ActivityIndicator, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { Colors } from '@/constants/theme';
import type { User } from '@/utils/api';
import type { PhotoKind } from '@/utils/photos';

const HEIGHT = 190;
const AVATAR = 112;

// First letter of the first and last names.
function initials(name: string) {
  const words = name.trim().split(/\s+/);
  const picked = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  // Array.from keeps an emoji or other two-unit character whole.
  return picked.map((w) => Array.from(w)[0] ?? '').join('').toUpperCase();
}

// Signed links change on every visit; without this each one would download the photo again.
const source = (url: string) => ({ uri: url, cacheKey: url.split('?')[0] });

// What shows until a cover photo is uploaded.
function CoverArt({ width, height }: { width: number; height: number }) {
  return (
    <Svg width={width} height={height}>
      <Defs>
        <LinearGradient id="cover" x1="0" y1="1" x2="1" y2="0">
          <Stop offset="0" stopColor={Colors.purple} />
          <Stop offset="0.55" stopColor={Colors.lightPurple} />
          <Stop offset="1" stopColor={Colors.pink} />
        </LinearGradient>
      </Defs>
      <Rect width={width} height={height} fill="url(#cover)" />
      {/* Soft rings and discs, so the flat colour has some depth. */}
      <Circle cx={width - 30} cy={150} r={90} fill="#fff" opacity={0.1} />
      <Circle cx={width - 30} cy={150} r={56} fill="#fff" opacity={0.1} />
      <Circle cx={36} cy={24} r={70} stroke="#fff" strokeWidth={22} fill="none" opacity={0.08} />
      <Circle cx={width * 0.56} cy={28} r={9} fill={Colors.orange} opacity={0.85} />
      <Circle cx={width * 0.22} cy={132} r={5} fill="#fff" opacity={0.5} />
    </Svg>
  );
}

export function ProfileCover({
  user,
  topInset,
  uploading,
  onPickPhoto,
}: {
  user: User;
  /** Status bar height: the cover runs behind it. */
  topInset: number;
  uploading: PhotoKind | null;
  onPickPhoto: (kind: PhotoKind) => void;
}) {
  const { width } = useWindowDimensions();
  const { name, avatar, cover } = user;
  const height = HEIGHT + topInset;

  return (
    <View style={{ height: height + AVATAR / 2 }}>
      <View style={[styles.cover, { height }]}>
        {cover ? (
          <>
            <Image source={source(cover)} style={StyleSheet.absoluteFill} contentFit="cover" accessibilityLabel="Cover photo" />
            {/* Keeps the white title readable over any picture. */}
            <View style={[StyleSheet.absoluteFill, styles.scrim]} />
          </>
        ) : (
          <CoverArt width={width} height={height} />
        )}
        <Text style={[styles.title, { top: topInset + 16 }]} accessibilityRole="header">
          Profile
        </Text>
        <Pressable
          style={({ pressed }) => [styles.editCover, { top: topInset + 14 }, pressed && styles.pressed]}
          onPress={() => onPickPhoto('cover')}
          disabled={uploading === 'cover'}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Change cover photo"
          accessibilityState={{ busy: uploading === 'cover' }}>
          {uploading === 'cover' ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <Ionicons name="image-outline" size={16} color="#fff" />
          )}
          <Text style={styles.editCoverText}>Edit cover</Text>
        </Pressable>
      </View>

      <Pressable
        style={({ pressed }) => [
          styles.avatarButton,
          { left: (width - AVATAR) / 2, top: height - AVATAR / 2 },
          pressed && styles.pressed,
        ]}
        onPress={() => onPickPhoto('avatar')}
        disabled={uploading === 'avatar'}
        accessibilityRole="button"
        accessibilityLabel="Change profile photo"
        accessibilityState={{ busy: uploading === 'avatar' }}>
        <View style={styles.avatar}>
          {avatar ? (
            <Image source={source(avatar)} style={styles.face} contentFit="cover" />
          ) : (
            <Text style={styles.initials}>{initials(name)}</Text>
          )}
        </View>
        <View style={styles.camera}>
          {uploading === 'avatar' ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <Ionicons name="camera" size={16} color="#fff" />
          )}
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { overflow: 'hidden', borderBottomLeftRadius: 28, borderBottomRightRadius: 28 },
  scrim: { backgroundColor: 'rgba(20,20,43,0.3)' },
  pressed: { opacity: 0.75 },
  title: { position: 'absolute', left: 20, fontSize: 24, fontWeight: '700', color: '#fff' },
  editCover: {
    position: 'absolute',
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: 'rgba(20,20,43,0.3)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
  },
  editCoverText: { fontSize: 12, fontWeight: '600', color: '#fff' },
  avatarButton: { position: 'absolute', width: AVATAR, height: AVATAR },
  avatar: {
    width: AVATAR,
    height: AVATAR,
    borderRadius: AVATAR / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.tint,
    borderWidth: 5,
    borderColor: Colors.bg,
  },
  face: { width: '100%', height: '100%', borderRadius: AVATAR / 2 },
  initials: { fontSize: 34, fontWeight: '700', color: Colors.purple },
  camera: {
    position: 'absolute',
    right: 2,
    bottom: 4,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.purple,
    borderWidth: 3,
    borderColor: Colors.bg,
  },
});
