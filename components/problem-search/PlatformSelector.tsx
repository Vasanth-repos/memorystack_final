import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Platform } from '../../types/problem';
import { useThemeColors } from '../../constants/theme';

const values: Platform[] = ['LeetCode', 'Codeforces', 'CodeChef'];

export function PlatformSelector({
  value,
  onChange,
}: {
  value: Platform;
  onChange: (v: Platform) => void;
}) {
  const { C } = useThemeColors();
  return (
    <View style={[s.row, { borderColor: C.line, backgroundColor: C.card }]}>
      {values.map(v => (
        <Pressable
          key={v}
          onPress={() => onChange(v)}
          style={[s.item, value === v && { backgroundColor: C.primary }]}
        >
          <Text style={[s.text, { color: C.muted }, value === v && s.activeText]}>{v}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', borderWidth: 1, borderRadius: 8, overflow: 'hidden' },
  item: { flex: 1, minHeight: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 4 },
  text: { fontSize: 11, fontWeight: '700' },
  activeText: { color: '#fff' },
});
