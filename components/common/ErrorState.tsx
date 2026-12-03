import { StyleSheet, Text, View } from 'react-native';
import { Button } from '../UI';
import { useThemeColors } from '../../constants/theme';

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { C } = useThemeColors();
  return (
    <View style={[s.wrap, { backgroundColor: C.bg }]}>
      <Text style={[s.title, { color: C.ink }]}>Something went wrong</Text>
      <Text style={[s.text, { color: C.muted }]}>{message}</Text>
      {onRetry && <Button title="Retry" onPress={onRetry} />}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, padding: 24, alignItems: 'center', justifyContent: 'center' },
  title: { fontWeight: '800', fontSize: 16 },
  text: { textAlign: 'center', marginTop: 8 },
});
