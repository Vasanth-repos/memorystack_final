import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useThemeColors } from '../../constants/theme';

export function LoadingState({ label = 'Loading...' }: { label?: string }) {
  const { C } = useThemeColors();
  return (
    <View style={[s.wrap, { backgroundColor: C.bg }]}>
      <ActivityIndicator color={C.primary} />
      <Text style={[s.text, { color: C.muted }]}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, padding: 32, alignItems: 'center', justifyContent: 'center' },
  text: { marginTop: 10, fontSize: 13 },
});
