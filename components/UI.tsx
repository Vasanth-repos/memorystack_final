import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { COLORS as C } from '../constants/topics';
import { useThemeColors } from '../constants/theme';

export function Progress({ value, color }: { value: number; color?: string }) {
  const { C: T } = useThemeColors();
  return (
    <View style={[s.track, { backgroundColor: T.track }]}>
      <View
        style={[
          s.fill,
          {
            width: `${Math.max(2, Math.min(100, value))}%`,
            backgroundColor: color ?? T.primary,
          },
        ]}
      />
    </View>
  );
}

export function Pill({
  text,
  tone = 'purple',
}: {
  text: string;
  tone?: 'purple' | 'red' | 'green' | 'orange' | 'gray';
}) {
  const { C: T } = useThemeColors();
  const m = {
    purple: [T.soft, T.primary],
    red: [T.pillRedBg, T.danger],
    green: [T.pillGreenBg, T.success],
    orange: [T.pillOrangeBg, T.warning],
    gray: [T.pillGrayBg, T.muted],
  }[tone];
  return (
    <View style={[s.pill, { backgroundColor: m[0] }]}>
      <Text style={[s.pillText, { color: m[1] }]}>{text}</Text>
    </View>
  );
}

export function Button({
  title,
  onPress,
  disabled,
  outline = false,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  outline?: boolean;
}) {
  const { C: T } = useThemeColors();
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[
        s.button,
        { backgroundColor: T.primary },
        outline && { backgroundColor: 'transparent', borderWidth: 1, borderColor: T.primary },
        disabled && { opacity: 0.5 },
      ]}
    >
      <Text style={[s.buttonText, outline && { color: T.primary }]}>{title}</Text>
    </Pressable>
  );
}

export function Skeleton() {
  const { C: T } = useThemeColors();
  return (
    <View style={[s.skeletonCard, { backgroundColor: T.soft }]}>
      <ActivityIndicator color={T.primary} />
      <Text style={[s.skeletonText, { color: T.primary }]}>
        AI is identifying concept and pattern…
      </Text>
    </View>
  );
}

export function Empty({ title, body }: { title: string; body: string }) {
  const { C: T } = useThemeColors();
  return (
    <View style={s.empty}>
      <Text style={[s.emptyIcon, { color: T.success }]}>✓</Text>
      <Text style={[s.emptyTitle, { color: T.ink }]}>{title}</Text>
      <Text style={[s.emptyBody, { color: T.muted }]}>{body}</Text>
    </View>
  );
}

export const ui = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  content: { padding: 20, paddingBottom: 40 },
  title: { fontSize: 28, fontWeight: '800', color: C.ink, letterSpacing: -0.7 },
  subtitle: { fontSize: 14, color: C.muted, lineHeight: 21, marginTop: 5 },
  card: {
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 18,
    padding: 17,
    marginBottom: 12,
  },
  label: {
    fontSize: 10,
    letterSpacing: 1,
    fontWeight: '800',
    color: C.muted,
    marginBottom: 8,
    marginTop: 14,
  },
  input: {
    minHeight: 52,
    borderWidth: 1,
    borderColor: '#DFDFE4',
    borderRadius: 13,
    paddingHorizontal: 14,
    color: C.ink,
    backgroundColor: '#FBFBFC',
  },
  row: { flexDirection: 'row', alignItems: 'center' },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});

const s = StyleSheet.create({
  track: { height: 6, borderRadius: 99, backgroundColor: '#ECECF0', overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 99 },
  pill: { borderRadius: 99, paddingHorizontal: 10, paddingVertical: 6, alignSelf: 'flex-start' },
  pillText: { fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  button: {
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 15,
    marginTop: 12,
  },
  buttonText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  skeletonCard: {
    height: 120,
    borderRadius: 18,
    backgroundColor: C.soft,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
  },
  skeletonText: { color: C.primary, fontWeight: '700', fontSize: 12, marginTop: 10 },
  empty: { alignItems: 'center', paddingVertical: 60 },
  emptyIcon: { fontSize: 34, color: C.success },
  emptyTitle: { fontSize: 17, fontWeight: '800', color: C.ink, marginTop: 12 },
  emptyBody: { fontSize: 13, color: C.muted, marginTop: 6, textAlign: 'center' },
});
