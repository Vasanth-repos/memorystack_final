import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { SupportedLanguage } from '../../types/problem';
import { useThemeColors } from '../../constants/theme';

const names: { value: SupportedLanguage; label: string }[] = [
  { value: 'python', label: 'Python 3' },
  { value: 'cpp', label: 'C++17' },
  { value: 'java', label: 'Java 17' },
];

export function LanguageSelector({
  value,
  onChange,
}: {
  value: SupportedLanguage;
  onChange: (v: SupportedLanguage) => void;
}) {
  const { C } = useThemeColors();
  return (
    <View style={s.row}>
      {names.map(x => (
        <Pressable
          key={x.value}
          onPress={() => onChange(x.value)}
          style={[
            s.item,
            { borderColor: C.line, backgroundColor: C.card },
            x.value === value && { backgroundColor: C.primary, borderColor: C.primary },
          ]}
        >
          <Text style={[s.text, { color: C.muted }, x.value === value && s.activeText]}>
            {x.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: 6 },
  item: { flex: 1, minHeight: 42, borderWidth: 1, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  text: { fontSize: 11, fontWeight: '700' },
  activeText: { color: '#fff' },
});
