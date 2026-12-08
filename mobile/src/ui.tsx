import { useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Animated, Easing, FlatList, Pressable, ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { addDays, dateParts, daysBetween, longDate, todayLocal } from './format';
import { useReduceMotion } from './hooks';
import { colors, control, fonts, radius, spacing, type } from './theme';

// ---------- Surfaces ----------

export function Card({ children, onPress, style }: { children: ReactNode; onPress?: () => void; style?: object }) {
  const base = [styles.card, style];
  if (!onPress) return <View style={base}>{children}</View>;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [...base, pressed && { backgroundColor: colors.bg2 }]}>
      {children}
    </Pressable>
  );
}

// A titled run of rows: the title, a small detail, then a hairline rule across the page.
export function GroupHeader({ title, detail }: { title: string; detail?: string }) {
  return (
    <View style={styles.groupHeader} accessibilityRole="header">
      <Text style={[type.h3, { fontSize: 17 }]}>{title}</Text>
      {detail ? <Text style={type.caption}>{detail}</Text> : null}
      <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
    </View>
  );
}

export function ListRow({ children, onPress, last, label }: { children: ReactNode; onPress?: () => void; last?: boolean; label?: string }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={label}
      style={({ pressed }) => [styles.row, !last && styles.rowDivider, pressed && { backgroundColor: colors.bg2 }]}
    >
      {children}
    </Pressable>
  );
}

export function Chip({ label, tone = 'solid' }: { label: string; tone?: 'solid' | 'outline' | 'tint' }) {
  const look =
    tone === 'solid'
      ? { backgroundColor: colors.navy, borderColor: colors.navy, color: colors.onNavy }
      : tone === 'tint'
        ? { backgroundColor: colors.bg2, borderColor: colors.bg2, color: colors.navy }
        : { backgroundColor: colors.surface, borderColor: colors.navy, color: colors.navy };
  return (
    <View style={[styles.chip, { backgroundColor: look.backgroundColor, borderColor: look.borderColor }]}>
      <Text style={{ fontFamily: fonts.sansMedium, fontSize: 12.5, color: look.color }}>{label}</Text>
    </View>
  );
}

// Filter chips and segmented choices. Off is a white chip with a navy outline.
export function Segmented<T extends string>({ options, value, onChange }: { options: { key: T; label: string }[]; value: T; onChange: (key: T) => void }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => onChange(o.key)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={o.label}
            style={[styles.segment, on ? { backgroundColor: colors.navy, borderColor: colors.navy } : { backgroundColor: colors.surface, borderColor: colors.navy }]}
          >
            <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 14, color: on ? colors.onNavy : colors.navy }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Stepper({ value, min, max, onChange, label }: { value: number; min: number; max: number; onChange: (n: number) => void; label: string }) {
  const btn = (text: string, next: number, disabled: boolean, name: string) => (
    <Pressable
      onPress={() => onChange(next)}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={name}
      style={({ pressed }) => [styles.stepBtn, pressed && { backgroundColor: colors.bg2 }, disabled && { opacity: 0.45 }]}
    >
      <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 22, color: colors.navy }}>{text}</Text>
    </Pressable>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }} accessible accessibilityLabel={`${label}: ${value}`}>
      {btn('−', value - 1, value <= min, `Fewer ${label}`)}
      <Text style={{ fontFamily: fonts.display, fontSize: 28, color: colors.navy, minWidth: 44, textAlign: 'center', fontVariant: ['tabular-nums'] }}>{value}</Text>
      {btn('+', value + 1, value >= max, `More ${label}`)}
    </View>
  );
}

// A caution banner: white card with a danger bar on its left edge.
export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={[styles.banner, { borderLeftColor: colors.danger }]} accessibilityRole="alert">
      <Text style={[type.body, { flex: 1 }]}>{message}</Text>
      {onRetry ? (
        <Pressable onPress={onRetry} accessibilityRole="button" accessibilityLabel="Try again" style={{ paddingLeft: spacing.md, minHeight: 32, justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.sansSemiBold, color: colors.navy }}>Try again</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

// A thin navy line across the top while the app is busy.
export function LoadingLine({ show }: { show: boolean }) {
  if (!show) return null;
  return <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 3, backgroundColor: colors.navy, zIndex: 10 }} />;
}

// ---------- Motion ----------

// Rows fade in and rise a few points, a little later each. Off when "reduce motion" is on.
export function Reveal({ index = 0, children }: { index?: number; children: ReactNode }) {
  const reduce = useReduceMotion();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce) {
      v.setValue(1);
      return;
    }
    Animated.timing(v, { toValue: 1, duration: 220, delay: Math.min(index, 8) * 30, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [reduce, index, v]);
  return (
    <Animated.View style={{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }}>{children}</Animated.View>
  );
}

// ---------- Date strip: a row of days that snaps into place as it scrolls ----------

const DAY_W = 60;
const DAY_GAP = 8;
const DAY_STEP = DAY_W + DAY_GAP;
const DAY_COUNT = 240;

export function DateStrip({ label, value, onChange }: { label: string; value: string; onChange: (date: string) => void }) {
  // The strip starts today, or at the selected day if that is earlier. It only ever moves earlier,
  // so the days do not shift under the person's finger.
  const startRef = useRef(todayLocal());
  if (value && value < startRef.current) startRef.current = value;
  const start = startRef.current;
  const count = Math.max(DAY_COUNT, value ? daysBetween(start, value) + 30 : 0);
  const days = useMemo(() => Array.from({ length: count }, (_, i) => addDays(start, i)), [start, count]);
  const index = Math.max(0, days.indexOf(value));
  const list = useRef<FlatList<string>>(null);

  // When the value arrives later (an exam being edited), bring that day into view.
  useEffect(() => {
    list.current?.scrollToIndex({ index, animated: false });
  }, [index, start]);

  return (
    <View style={{ marginBottom: spacing.lg }}>
      <Text style={[type.label, { marginBottom: spacing.xs + 2 }]}>{label}</Text>
      <Text style={[type.caption, { marginBottom: spacing.sm }]}>{value ? longDate(value) : 'Pick a day'}</Text>
      <FlatList
        ref={list}
        horizontal
        data={days}
        keyExtractor={(d) => d}
        showsHorizontalScrollIndicator={false}
        snapToInterval={DAY_STEP}
        snapToAlignment="start"
        decelerationRate="fast"
        initialScrollIndex={index}
        getItemLayout={(_, i) => ({ length: DAY_STEP, offset: DAY_STEP * i, index: i })}
        ItemSeparatorComponent={() => <View style={{ width: DAY_GAP }} />}
        renderItem={({ item }) => {
          const p = dateParts(item);
          const on = item === value;
          return (
            <Pressable
              onPress={() => onChange(item)}
              accessibilityRole="button"
              accessibilityLabel={longDate(item)}
              accessibilityState={{ selected: on }}
              style={[styles.day, on ? { backgroundColor: colors.navy, borderColor: colors.navy } : { backgroundColor: colors.surface, borderColor: colors.line }]}
            >
              <Text style={{ fontFamily: fonts.sansMedium, fontSize: 12, color: on ? colors.onNavyMuted : colors.muted }}>{p.weekday}</Text>
              <Text style={{ fontFamily: fonts.display, fontSize: 26, lineHeight: 28, color: on ? colors.onNavy : colors.navy }}>{p.day}</Text>
              <Text style={{ fontFamily: fonts.sansMedium, fontSize: 12, color: on ? colors.onNavyMuted : colors.muted }}>{p.month}</Text>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

// ---------- Time wheel: hours and minutes that snap, on a 24-hour clock ----------

const ROW_H = 44;

function Wheel({ values, selected, onSelect, name }: { values: number[]; selected: number; onSelect: (n: number) => void; name: string }) {
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const index = Math.max(0, values.indexOf(selected));

  useEffect(() => {
    ref.current?.scrollTo({ y: index * ROW_H, animated: false });
  }, [index]);

  function settle(e: NativeSyntheticEvent<NativeScrollEvent>) {
    const i = Math.min(values.length - 1, Math.max(0, Math.round(e.nativeEvent.contentOffset.y / ROW_H)));
    if (values[i] !== selected) onSelect(values[i]);
  }

  return (
    <View style={{ height: ROW_H * 3, width: 72 }} accessible accessibilityRole="adjustable" accessibilityLabel={`${name} ${String(selected).padStart(2, '0')}`}>
      <ScrollView
        ref={ref}
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        snapToInterval={ROW_H}
        decelerationRate="fast"
        onMomentumScrollEnd={settle}
        onScrollEndDrag={settle}
        contentContainerStyle={{ paddingVertical: ROW_H }}
      >
        {values.map((n) => (
          <Pressable key={n} onPress={() => onSelect(n)} style={{ height: ROW_H, alignItems: 'center', justifyContent: 'center' }}>
            <Text
              style={{
                fontFamily: n === selected ? fonts.sansSemiBold : fonts.sans,
                fontSize: n === selected ? 24 : 18,
                color: n === selected ? colors.navy : colors.muted,
                fontVariant: ['tabular-nums'],
              }}
            >
              {String(n).padStart(2, '0')}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

export function TimeWheel({ label, value, onChange }: { label: string; value: string; onChange: (time: string) => void }) {
  const [open, setOpen] = useState(false);
  const [h, m] = value.split(':').map(Number);
  const hours = useMemo(() => Array.from({ length: 24 }, (_, i) => i), []);
  // Every five minutes, plus the current minute if it is not one of them (for example 10:01 from the server).
  const minutes = useMemo(() => {
    const base = Array.from({ length: 12 }, (_, i) => i * 5);
    return base.includes(m) ? base : [...base, m].sort((a, b) => a - b);
  }, [m]);
  const set = (hh: number, mm: number) => onChange(`${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`);

  // Closed, the time is a plain field: nothing here scrolls, so a swipe on the page never changes it.
  return (
    <View style={{ marginBottom: spacing.lg }}>
      <Text style={[type.label, { marginBottom: spacing.xs + 2 }]}>{label}</Text>
      {!open ? (
        <Pressable
          onPress={() => setOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={`${label}, ${value}. Change`}
          style={({ pressed }) => [styles.timeField, pressed && { backgroundColor: colors.bg2 }]}
        >
          <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 20, color: colors.navy, fontVariant: ['tabular-nums'] }}>{value}</Text>
          <Text style={type.caption}>Change</Text>
        </Pressable>
      ) : (
        <View>
          <View style={styles.wheelBox}>
            <View pointerEvents="none" style={styles.wheelBand} />
            <Wheel name={`${label} hour`} values={hours} selected={h} onSelect={(n) => set(n, m)} />
            <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 24, color: colors.navy, width: 16, textAlign: 'center' }}>:</Text>
            <Wheel name={`${label} minute`} values={minutes} selected={m} onSelect={(n) => set(h, n)} />
          </View>
          <Pressable
            onPress={() => setOpen(false)}
            accessibilityRole="button"
            accessibilityLabel={`Done, ${label} ${value}`}
            style={[styles.segment, { alignSelf: 'flex-start', marginTop: spacing.sm, backgroundColor: colors.surface, borderColor: colors.navy }]}
          >
            <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 14, color: colors.navy }}>Done</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, padding: spacing.lg },
  groupHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xl, marginBottom: spacing.xs },
  row: { minHeight: control.minHeight + 8, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'center' },
  rowDivider: { borderBottomWidth: 1, borderBottomColor: colors.line },
  chip: { alignSelf: 'flex-start', borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: spacing.sm + 2, paddingVertical: 3 },
  segment: { minHeight: 40, paddingHorizontal: spacing.lg, borderWidth: 1.5, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  stepBtn: { width: control.minHeight, height: control.minHeight, borderRadius: radius.md, borderWidth: control.borderWidth, borderColor: colors.navy, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  banner: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderLeftWidth: 4, borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.lg },
  day: { width: DAY_W, height: 76, borderWidth: 1, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  timeField: { minHeight: control.minHeight, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.surface, borderWidth: control.borderWidth, borderColor: colors.inputBorder, borderRadius: radius.md, paddingHorizontal: spacing.md + 2 },
  wheelBox: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, paddingHorizontal: spacing.lg },
  wheelBand: { position: 'absolute', left: spacing.sm, right: spacing.sm, top: ROW_H, height: ROW_H, borderTopWidth: 1.5, borderBottomWidth: 1.5, borderColor: colors.navy, borderRadius: radius.sm },
});
