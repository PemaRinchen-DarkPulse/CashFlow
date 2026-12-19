import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors } from '@/constants/theme';
import { MONTHS, startOfDay } from '@/utils/date';

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

/** A month calendar that sits in the page it is on, such as a form sheet, rather than in a pop-up of its own. */
export function DatePicker({
  value,
  onSelect,
  max,
}: {
  value: number | null;
  onSelect: (day: number) => void;
  /** The latest day that can be chosen; later days are dimmed. */
  max?: number;
}) {
  // Opens on the month of the chosen date, or this month when there is none.
  const start = new Date(value ?? startOfDay(new Date()));
  const [shown, setShown] = useState({ year: start.getFullYear(), month: start.getMonth() });

  const step = (by: number) => {
    const next = new Date(shown.year, shown.month + by, 1);
    setShown({ year: next.getFullYear(), month: next.getMonth() });
  };

  const canNext = max === undefined || new Date(shown.year, shown.month + 1, 1).getTime() <= max;

  // Weeks start on Sunday; days of the neighbouring months are left blank.
  const blanks = new Date(shown.year, shown.month, 1).getDay();
  const length = new Date(shown.year, shown.month + 1, 0).getDate();
  const cells: (number | null)[] = [...Array<null>(blanks).fill(null), ...Array.from({ length }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));

  return (
    <View>
      {/* Every row is seven equal columns, so the arrows, weekdays and days all line up. */}
      <View style={styles.row}>
        <Pressable
          style={styles.column}
          onPress={() => step(-1)}
          accessibilityRole="button"
          accessibilityLabel="Previous month">
          <Ionicons name="chevron-back" size={16} color={Colors.text} />
        </Pressable>
        <Text style={styles.title} accessibilityRole="header">
          {MONTHS[shown.month]} {shown.year}
        </Text>
        <Pressable
          style={[styles.column, !canNext && styles.off]}
          onPress={() => step(1)}
          disabled={!canNext}
          accessibilityRole="button"
          accessibilityLabel="Next month">
          <Ionicons name="chevron-forward" size={16} color={Colors.text} />
        </Pressable>
      </View>

      <View style={styles.row}>
        {WEEKDAYS.map((w) => (
          <View key={w} style={styles.column}>
            <Text style={styles.weekday}>{w}</Text>
          </View>
        ))}
      </View>

      {weeks.map((week, w) => (
        <View key={w} style={styles.row}>
          {week.map((day, i) => {
            if (day === null) return <View key={`blank-${i}`} style={styles.column} />;
            const ms = new Date(shown.year, shown.month, day).getTime();
            const selected = ms === value;
            const later = max !== undefined && ms > max;
            return (
              <Pressable
                key={day}
                style={[styles.column, later && styles.off]}
                disabled={later}
                onPress={() => onSelect(ms)}
                accessibilityRole="button"
                accessibilityLabel={`${day} ${MONTHS[shown.month]} ${shown.year}`}
                accessibilityState={{ selected }}>
                <View style={[styles.day, selected && styles.daySelected]}>
                  <Text style={[styles.dayText, selected && styles.dayTextSelected]}>{day}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

// The month, the weekdays and every week are rows of the same height, split into seven equal columns,
// and the chosen day is a disc in the app's purple.
const ROW = 36;
const DISC = 32;

const styles = StyleSheet.create({
  row: { flexDirection: 'row', height: ROW },
  column: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.35 },
  // Takes the five middle columns between the two arrows.
  title: { flex: 5, textAlign: 'center', fontSize: 16, lineHeight: ROW, fontWeight: '600', color: Colors.purple },
  weekday: { fontSize: 12, color: Colors.muted },
  day: { width: DISC, height: DISC, borderRadius: DISC / 2, alignItems: 'center', justifyContent: 'center' },
  daySelected: { backgroundColor: Colors.purple },
  dayText: { fontSize: 14, color: Colors.text },
  dayTextSelected: { fontWeight: '700', color: '#fff' },
});
