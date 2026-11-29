import { Redirect, Stack } from 'expo-router';
import { useStore } from '../../../store/useStore';

export default function RevisionLayout() {
  const hydrated = useStore(s => s.hydrated);
  const user = useStore(s => s.user);

  if (hydrated && !user) {
    return <Redirect href="/(auth)/login" />;
  }

  return (
    <Stack screenOptions={{ headerBackTitle: 'Back' }}>
      <Stack.Screen name="review" options={{ title: 'Review previous solution' }} />
      <Stack.Screen name="practice" options={{ title: 'Practice problem' }} />
      <Stack.Screen name="compiler" options={{ title: 'Compiler' }} />
      <Stack.Screen name="result" options={{ title: 'Verified result', headerBackVisible: false }} />
    </Stack>
  );
}
