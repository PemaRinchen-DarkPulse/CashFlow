import { ReactNode, useEffect, useState } from 'react';
import { Animated, DimensionValue, Platform, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

import { Colors } from '@/constants/theme';

// The native driver does not exist on web.
const useNativeDriver = Platform.OS !== 'web';

/** Pulses the placeholders inside it together, and reads them out as one "loading" message. */
export function SkeletonGroup({ label, children }: { label: string; children: ReactNode }) {
  const [opacity] = useState(() => new Animated.Value(1));

  useEffect(() => {
    const fade = (toValue: number) => Animated.timing(opacity, { toValue, duration: 700, useNativeDriver });
    const pulse = Animated.loop(Animated.sequence([fade(0.45), fade(1)]));
    pulse.start();
    return () => pulse.stop();
  }, [opacity]);

  return (
    <View accessible accessibilityLabel={label} accessibilityState={{ busy: true }}>
      <Animated.View style={{ opacity }}>{children}</Animated.View>
    </View>
  );
}

/** A grey block standing in for content that has not arrived yet. */
export function Skeleton({
  width = '100%',
  height,
  radius = 8,
  style,
}: {
  width?: DimensionValue;
  height: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={[styles.block, { width, height, borderRadius: radius }, style]} />;
}

const styles = StyleSheet.create({
  block: { backgroundColor: Colors.track },
});
