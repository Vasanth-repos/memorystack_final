import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ExternalLink } from 'lucide-react-native';
import type { ProblemCatalogItem } from '../../types/problem';
import { useThemeColors } from '../../constants/theme';

export function ProblemSuggestionRow({
  item,
  onPress,
}: {
  item: ProblemCatalogItem;
  onPress: () => void;
}) {
  const { C } = useThemeColors();
  return (
    <Pressable onPress={onPress} style={[s.row, { borderBottomColor: C.line }]}>
      <View style={s.content}>
        <Text numberOfLines={2} style={[s.title, { color: C.ink }]}>
          {item.title}
        </Text>
        <Text style={[s.meta, { color: C.muted }]}>
          {item.difficulty} · {(item.topics ?? []).slice(0, 2).join(' · ') || item.platform}
        </Text>
      </View>
      <ExternalLink size={16} color={C.muted} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  row: {
    minHeight: 60,
    padding: 12,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  content: { flex: 1 },
  title: { fontWeight: '700' },
  meta: { fontSize: 11, marginTop: 4 },
});
