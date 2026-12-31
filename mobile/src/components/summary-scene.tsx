import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

// Rinpung Dzong, Paro. Photo by Wonderlane, released as CC0 (no credit required):
// https://www.flickr.com/photos/71401718@N00/3291888329
const PHOTO = require('../../assets/images/summary-dzong.jpg');

export function SummaryScene({ id }: { id: string }) {
  return (
    <View
      style={[StyleSheet.absoluteFill, styles.still]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      {/* Held at the right, so the dzong stays in view whatever shape the card is. */}
      <Image source={PHOTO} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="right center" />
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
        <Defs>
          {/* Solid behind the headline figures, clearing towards the dzong. */}
          <LinearGradient id={`side${id}`} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor="#2A2270" stopOpacity="0.95" />
            <Stop offset="0.42" stopColor="#332A80" stopOpacity="0.7" />
            <Stop offset="0.72" stopColor="#4B3CA8" stopOpacity="0.1" />
            <Stop offset="1" stopColor="#5B4AA8" stopOpacity="0" />
          </LinearGradient>
          <LinearGradient id={`shade${id}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0.5" stopColor="#1E1858" stopOpacity="0" />
            <Stop offset="1" stopColor="#1E1858" stopOpacity="0.8" />
          </LinearGradient>
        </Defs>

        {/* Turns the daylight colours to the card's purple. */}
        <Rect width="100%" height="100%" fill="#4B3CA8" opacity="0.2" />
        <Rect width="100%" height="100%" fill={`url(#side${id})`} />
        <Rect width="100%" height="100%" fill={`url(#shade${id})`} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  still: { pointerEvents: 'none' },
});
