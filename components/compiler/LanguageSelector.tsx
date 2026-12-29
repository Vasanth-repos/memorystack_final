import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { CompilerLanguage, SupportedLanguage } from '../../types/problem';
import { COMPILER_LANGUAGE_OPTIONS } from '../../lib/compilerEngineClient';
import { useThemeColors } from '../../constants/theme';

const CORE_NAMES: { value: SupportedLanguage; label: string }[] = [
  { value: 'python', label: 'Python 3' },
  { value: 'cpp', label: 'C++17' },
  { value: 'java', label: 'Java 17' },
];

export function LanguageSelector<L extends CompilerLanguage = SupportedLanguage>({
  value,
  onChange,
  extended = false,
}: {
  value: L;
  onChange: (v: L) => void;
  extended?: boolean;
}) {
  const { C } = useThemeColors();
  const options = extended ? COMPILER_LANGUAGE_OPTIONS : CORE_NAMES;

  const chips = options.map(x => (
    <Pressable
      key={x.value}
      onPress={() => onChange(x.value as L)}
      style={[
        extended ? s.scrollItem : s.item,
        { borderColor: C.line, backgroundColor: C.card },
        x.value === value && { backgroundColor: C.primary, borderColor: C.primary },
      ]}
    >
      <Text style={[s.text, { color: C.muted }, x.value === value && s.activeText]}>
        {x.label}
      </Text>
    </Pressable>
  ));

  if (extended) {
    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.scrollRow}
      >
        {chips}
      </ScrollView>
    );
  }

  return <View style={s.row}>{chips}</View>;
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: 6 },
  scrollRow: { flexDirection: 'row', gap: 6, paddingBottom: 2 },
  item: { flex: 1, minHeight: 42, borderWidth: 1, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  scrollItem: { minWidth: 78, paddingHorizontal: 12, minHeight: 42, borderWidth: 1, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  text: { fontSize: 11, fontWeight: '700' },
  activeText: { color: '#fff' },
});
