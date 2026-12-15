import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { ActivityIndicator, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { Skeleton } from '@/components/skeleton';
import { Colors } from '@/constants/theme';
import type { User } from '@/utils/api';
import { formatDate } from '@/utils/date';
import type { PhotoKind } from '@/utils/photos';

const HEIGHT = 156;
const AVATAR = 128;
// The avatar's face, inside its ring.
const FACE = AVATAR - 16;

// First letter of the first and last names.
function initials(name: string) {
  const words = name.trim().split(/\s+/);
  const picked = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  // Array.from keeps an emoji or other two-unit character whole.
  return picked.map((w) => Array.from(w)[0] ?? '').join('').toUpperCase();
}

// Signed links change on every visit; without this each one would download the photo again.
const source = (url: string) => ({ uri: url, cacheKey: url.split('?')[0] });

// What shows until a cover photo is uploaded: a soft wash with one large disc.
function CoverArt({ width, height }: { width: number; height: number }) {
  return (
    <Svg width={width} height={height}>
      <Defs>
        <LinearGradient id="cover" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={Colors.tint} />
          <Stop offset="1" stopColor={Colors.bg} />
        </LinearGradient>
      </Defs>
      <Rect width={width} height={height} fill="url(#cover)" />
      <Circle cx={width * 0.83} cy={height * 0.2} r={width * 0.3} fill={Colors.lightPurple} opacity={0.18} />
    </Svg>
  );
}

// Purple disc behind the initials.
function InitialsArt() {
  return (
    <Svg width={FACE} height={FACE} style={StyleSheet.absoluteFill}>
      <Defs>
        <LinearGradient id="face" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={Colors.lightPurple} />
          <Stop offset="1" stopColor={Colors.purple} />
        </LinearGradient>
      </Defs>
      <Circle cx={FACE / 2} cy={FACE / 2} r={FACE / 2} fill="url(#face)" />
    </Svg>
  );
}

// Takes the same room as the cover, so nothing below moves when the real one arrives.
export function ProfileCoverSkeleton({ topInset }: { topInset: number }) {
  const height = HEIGHT + topInset;

  return (
    <View style={{ height: height + AVATAR / 2 }}>
      <Skeleton height={height} radius={0} />
      <View style={[styles.avatarButton, styles.avatar, styles.centered, { top: height - AVATAR / 2 }]}>
        <Skeleton width={FACE} height={FACE} radius={FACE / 2} />
      </View>
    </View>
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
  const { name, avatar, cover, createdAt } = user;
  const height = HEIGHT + topInset;
  const joined = Date.parse(createdAt);

  return (
    <View style={{ height: height + AVATAR / 2 }}>
      <View style={[styles.cover, { height }]}>
        {cover ? (
          <>
            <Image source={source(cover)} style={StyleSheet.absoluteFill} contentFit="cover" accessibilityLabel="Cover photo" />
            {/* Keeps the status bar readable over any picture. */}
            <View style={[StyleSheet.absoluteFill, styles.scrim]} />
          </>
        ) : (
          <CoverArt width={width} height={height} />
        )}
        {/* Accounts created before the date was recorded report zero. */}
        {joined > 0 && (
          <View style={[styles.since, { top: topInset + 12 }]}>
            <Ionicons name="calendar-outline" size={16} color={Colors.purple} />
            <Text style={styles.sinceText}>Since {formatDate(joined)}</Text>
          </View>
        )}
        <Pressable
          style={({ pressed }) => [styles.editCover, { top: topInset + 12 }, pressed && styles.pressed]}
          onPress={() => onPickPhoto('cover')}
          disabled={uploading === 'cover'}
          accessibilityRole="button"
          accessibilityLabel="Change cover photo"
          accessibilityState={{ busy: uploading === 'cover' }}>
          {uploading === 'cover' ? (
            <ActivityIndicator size="small" color={Colors.purple} />
          ) : (
            <Ionicons name="camera" size={20} color={Colors.text} />
          )}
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
            <>
              <InitialsArt />
              <Text style={styles.initials}>{initials(name)}</Text>
            </>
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
  cover: { overflow: 'hidden' },
  scrim: { backgroundColor: 'rgba(20,20,43,0.3)' },
  pressed: { opacity: 0.75 },
  since: {
    position: 'absolute',
    left: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 1000,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.card,
  },
  sinceText: { fontSize: 13, fontWeight: '600', color: Colors.text },
  editCover: {
    position: 'absolute',
    right: 20,
    width: 44,
    height: 44,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.card,
    elevation: 4,
  },
  avatarButton: { position: 'absolute', width: AVATAR, height: AVATAR },
  // Does not wait for the screen width, which the web build lacks on its first draw.
  centered: { left: '50%', marginLeft: -AVATAR / 2 },
  avatar: {
    width: AVATAR,
    height: AVATAR,
    borderRadius: AVATAR / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.tint,
    borderWidth: (AVATAR - FACE) / 2,
    borderColor: Colors.bg,
  },
  face: { width: '100%', height: '100%', borderRadius: AVATAR / 2 },
  initials: { fontSize: 40, fontWeight: '700', color: '#fff' },
  camera: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.purple,
    borderWidth: 4,
    borderColor: Colors.bg,
  },
});
