import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import type { Platform, ProblemCatalogItem } from '../../types/problem';
import { useProblemSearch } from '../../hooks/useProblemSearch';
import { ProblemSuggestionRow } from './ProblemSuggestionRow';
import { useThemeColors } from '../../constants/theme';

export function ProblemAutocomplete({
  platform,
  value,
  onChange,
  onSelect,
}: {
  platform: Platform;
  value: string;
  onChange: (v: string) => void;
  onSelect: (v: ProblemCatalogItem) => void;
}) {
  const { C } = useThemeColors();
  const [open, setOpen] = useState(false);
  const { items, loading, error, hasQuery } = useProblemSearch(platform, open ? value : '');

  const handleChangeText = (v: string) => {
    setOpen(v.trim().length >= 2);
    onChange(v);
  };

  const handleSelect = (item: ProblemCatalogItem) => {
    setOpen(false);
    onSelect(item);
  };

  return (
    <View style={s.wrap}>
      <TextInput
        style={[
          s.input,
          { borderColor: C.inputBorder, color: C.ink, backgroundColor: C.inputBg },
        ]}
        value={value}
        onChangeText={handleChangeText}
        placeholder="Start typing a problem name"
        placeholderTextColor={C.muted}
      />
      {open && loading && <ActivityIndicator style={s.spinner} color={C.primary} />}
      {open && hasQuery && !loading && (
        <View style={[s.dropdown, { borderColor: C.line, backgroundColor: C.card }]}>
          {items.map(x => (
            <ProblemSuggestionRow key={x.id} item={x} onPress={() => handleSelect(x)} />
          ))}
          {items.length === 0 && (
            <Text style={[s.empty, { color: C.muted }]}>
              {error ?? 'No matches. Continue with manual entry.'}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'relative', zIndex: 5 },
  input: {
    minHeight: 52,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 14,
  },
  spinner: { position: 'absolute', right: 14, top: 16 },
  dropdown: {
    borderWidth: 1,
    borderRadius: 8,
    marginTop: 4,
    overflow: 'hidden',
  },
  empty: { padding: 14, fontSize: 12 },
});
