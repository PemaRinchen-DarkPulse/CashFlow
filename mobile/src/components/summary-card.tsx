import { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { SummaryScene } from '@/components/summary-scene';

export type SummaryStat = { label: string; value: string };

/** The card's height, for the skeleton that stands in for it. */
export const SUMMARY_HEIGHT = 168;

/** The one summary card every screen shows: a headline figure, a progress bar and three smaller figures. */
export function SummaryCard({
  label,
  amount,
  sub,
  badge,
  progress,
  over = false,
  stats,
  action,
}: {
  label: string;
  amount: string;
  /** A line under the figure. */
  sub?: string;
  badge?: { value: string; word: string };
  /** How full the bar is, 0 to 100; anything outside is clamped. */
  progress: number;
  /** Turns the bar red: more was used than there was. */
  over?: boolean;
  stats: SummaryStat[];
  /** A control beside the badge. */
  action?: ReactNode;
}) {
  // Gradient ids are shared by the whole page on web, so each card needs its own. Taken from the
  // label because useId differs between the server's drawing of the web page and the browser's.
  const id = label.replace(/[^a-zA-Z0-9]/g, '');

  return (
    // The shadow is on the outer view: clipping the picture on the same one would cut it off on iOS.
    <View style={styles.shadow}>
      <View style={styles.card}>
        <SummaryScene id={id} />

        <View style={styles.top}>
          <View style={styles.figure}>
            <Text style={styles.label} numberOfLines={1}>
              {label}
            </Text>
            <Text
              style={[styles.amount, amount.length > (action && badge ? 10 : 14) && styles.amountLong]}
              numberOfLines={1}
              adjustsFontSizeToFit>
              {amount}
            </Text>
            {!!sub && (
              <Text style={styles.sub} numberOfLines={1} adjustsFontSizeToFit>
                {sub}
              </Text>
            )}
          </View>
          {action}
          {badge && (
            <View style={[styles.badge, over && styles.badgeOver]} accessible accessibilityLabel={`${badge.value} ${badge.word}`}>
              <Text style={styles.badgeValue}>{badge.value}</Text>
              <Text style={styles.badgeWord}>{badge.word}</Text>
            </View>
          )}
        </View>

        <View style={styles.bar}>
          <View
            style={[styles.fill, { width: `${Math.min(Math.max(progress, 0), 100)}%` }, over && styles.fillOver]}
          />
        </View>

        <View style={styles.stats}>
          {stats.map((stat, i) => (
            <View key={stat.label} style={styles.statSlot}>
              {i > 0 && <View style={styles.divider} />}
              <View
                style={[styles.stat, i === 0 && styles.statFirst, i === stats.length - 1 && styles.statLast]}
                accessible accessibilityLabel={`${stat.label}: ${stat.value}`}>
                <Text style={styles.statLabel} numberOfLines={1}>
                  {stat.label}
                </Text>
                <Text
                  // Web cannot shrink text to fit, so a long figure starts smaller.
                  style={[styles.statValue, stat.value.length > 12 && styles.statLong]}
                  numberOfLines={1}
                  adjustsFontSizeToFit>
                  {stat.value}
                </Text>
              </View>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shadow: {
    marginTop: 12,
    borderRadius: 12,
    backgroundColor: '#2B2470',
    shadowColor: '#2B2470',
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  // Any height to spare is shared between the rows, not left under the last one.
  card: { minHeight: SUMMARY_HEIGHT, borderRadius: 12, padding: 16, overflow: 'hidden', justifyContent: 'space-between' },

  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  figure: { flex: 1 },
  label: { color: 'rgba(255,255,255,0.85)', fontSize: 12, lineHeight: 16 },
  amount: { color: '#fff', fontSize: 24, lineHeight: 32, fontWeight: '700', textShadowColor: 'rgba(27,21,80,0.6)', textShadowRadius: 8 },
  amountLong: { fontSize: 20 },
  sub: { color: '#fff', fontSize: 11, lineHeight: 16, textShadowColor: 'rgba(27,21,80,0.9)', textShadowRadius: 4 },
  // A see-through circle: the photo shows through, and the rim keeps its shape clear.
  badge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.5)',
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Tinted with the bar's red, once more was used than there was.
  badgeOver: { borderColor: '#FF8A8F', backgroundColor: 'rgba(255,138,143,0.35)' },
  badgeValue: { color: '#fff', fontSize: 14, lineHeight: 20, fontWeight: '700', textShadowColor: 'rgba(27,21,80,0.9)', textShadowRadius: 4 },
  badgeWord: { color: '#fff', fontSize: 10, lineHeight: 12, textShadowColor: 'rgba(27,21,80,0.9)', textShadowRadius: 4 },

  bar: {
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.25)',
    marginTop: 12,
    overflow: 'hidden',
  },
  fill: { height: 8, borderRadius: 4, backgroundColor: '#fff' },
  fillOver: { backgroundColor: '#FF8A8F' },

  stats: { flexDirection: 'row', marginTop: 12 },
  statSlot: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  divider: { width: 1, height: 24, backgroundColor: 'rgba(255,255,255,0.25)' },
  stat: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  // The outer columns sit flush with the two ends of the bar.
  statFirst: { alignItems: 'flex-start', paddingLeft: 0 },
  statLast: { alignItems: 'flex-end', paddingRight: 0 },
  statLabel: { color: 'rgba(255,255,255,0.8)', fontSize: 11, lineHeight: 16 },
  statValue: { color: '#fff', fontSize: 14, lineHeight: 20, fontWeight: '700' },
  statLong: { fontSize: 12 },
});
