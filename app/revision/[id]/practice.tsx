import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Button, ui } from '../../../components/UI';
import { RevisionProgressHeader } from '../../../components/revision/RevisionProgressHeader';
import { PracticeProblemCard } from '../../../components/revision/PracticeProblemCard';
import { LoadingState } from '../../../components/common/LoadingState';
import { ErrorState } from '../../../components/common/ErrorState';
import { useThemeColors } from '../../../constants/theme';
import { usePracticeProblem } from '../../../hooks/usePracticeProblem';

export default function Practice() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, loading, error, retry } = usePracticeProblem(id);
  const { C: T } = useThemeColors();

  if (loading) return <LoadingState label="Synthesizing related concept problem..." />;
  if (error || !data) return <ErrorState message={error ?? 'Practice problem unavailable.'} onRetry={retry} />;

  return (
    <ScrollView style={[ui.screen, { backgroundColor: T.bg }]} contentContainerStyle={[ui.content, { paddingBottom: 40 }]}>
      <RevisionProgressHeader step={2} />
      <PracticeProblemCard problem={data} />
      <View style={{ marginTop: 24 }}>
        <Button
          title="Start coding in compiler →"
          onPress={() =>
            router.push({
              pathname: '/revision/[id]/compiler',
              params: { id, practiceProblemId: data.id },
            })
          }
        />
      </View>
    </ScrollView>
  );
}
