import React, { useEffect } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { CheckCircle2, Cpu, HardDrive, Sparkles } from 'lucide-react-native';
import { Button, Pill, Progress, ui } from '../../../components/UI';
import { RevisionProgressHeader } from '../../../components/revision/RevisionProgressHeader';
import { LoadingState } from '../../../components/common/LoadingState';
import { ErrorState } from '../../../components/common/ErrorState';
import { useRevisionContext } from '../../../hooks/useRevisionContext';
import { clearDrafts } from '../../../services/draftService';
import { COLORS as C } from '../../../constants/topics';
import { useThemeColors } from '../../../constants/theme';
import { useStore } from '../../../store/useStore';

export default function Result() {
  const { id, timeComplexity, spaceComplexity } = useLocalSearchParams<{
    id: string;
    timeComplexity?: string;
    spaceComplexity?: string;
  }>();
  const userId = useStore(s => s.user?.id || 'anonymous');
  const { data, loading, error, retry } = useRevisionContext(id);
  const { C: T } = useThemeColors();

  useEffect(() => {
    if (data?.revision.verificationStatus === 'passed') {
      clearDrafts(id, userId);
    }
  }, [id, data, userId]);

  if (loading) return <LoadingState label="Verifying solution result..." />;
  if (error || !data) return <ErrorState message={error ?? 'Result unavailable.'} onRetry={retry} />;

  if (data.revision.verificationStatus !== 'passed' || data.revision.status !== 'completed') {
    return (
      <View style={[s.wrap, { backgroundColor: T.bg }]}>
        <ErrorState message="This revision has not passed hidden deterministic verification." />
        <View style={{ marginTop: 20, width: '100%' }}>
          <Button title="Return to compiler" onPress={() => router.replace(`/revision/${id}/compiler`)} />
        </View>
      </View>
    );
  }

  const score = data.revision.score ?? 100;
  const detTime = timeComplexity || 'O(n)';
  const detSpace = spaceComplexity || 'O(1)';

  return (
    <ScrollView style={[ui.screen, { backgroundColor: T.bg }]} contentContainerStyle={[s.container, { backgroundColor: T.bg }]}>
      <RevisionProgressHeader step={4} />

      <View style={s.celebrateBox}>
        <CheckCircle2 size={58} color={T.success} />
        <Text style={[s.title, { color: T.ink }]}>Revision Verified!</Text>
        <Text style={[s.score, { color: T.ink }]}>{score}/100</Text>
        <Pill text="ALL HIDDEN TESTS PASSED" tone="green" />
      </View>

      <Text style={[s.body, { color: T.muted }]}>
        Deterministic hidden test cases passed. Your verified solution and complexity profile have been recorded to your memory retention graph.
      </Text>

      {/* Complexity Verification Card */}
      <View style={[s.verifiedComplexityCard, { backgroundColor: T.card, borderColor: T.line }]}>
        <View style={s.complexityRow}>
          <View style={[s.metricItem, { backgroundColor: T.bg }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
              <Cpu size={14} color={T.primary} style={{ marginRight: 5 }} />
              <Text style={[s.metricLabel, { color: T.muted }]}>Time Complexity</Text>
            </View>
            <Text style={[s.metricValue, { color: T.ink }]}>{detTime}</Text>
          </View>

          <View style={[s.metricItem, { backgroundColor: T.bg }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
              <HardDrive size={14} color={T.primary} style={{ marginRight: 5 }} />
              <Text style={[s.metricLabel, { color: T.muted }]}>Space Complexity</Text>
            </View>
            <Text style={[s.metricValue, { color: T.ink }]}>{detSpace}</Text>
          </View>
        </View>
      </View>

      <View style={s.full}>
        <Progress value={score} color={T.success} />
        <View style={{ marginTop: 24 }}>
          <Button title="Back to revision queue" onPress={() => router.replace('/(tabs)/queue')} />
        </View>
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  container: {
    padding: 24,
    backgroundColor: C.bg,
    alignItems: 'center',
  },
  wrap: {
    flex: 1,
    padding: 28,
    backgroundColor: C.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  celebrateBox: {
    alignItems: 'center',
    marginTop: 10,
    marginBottom: 8,
  },
  title: {
    fontSize: 24,
    fontWeight: '900',
    color: C.ink,
    marginTop: 14,
  },
  score: {
    fontSize: 42,
    fontWeight: '900',
    color: C.ink,
    marginVertical: 8,
  },
  body: {
    color: C.muted,
    textAlign: 'center',
    lineHeight: 22,
    marginVertical: 16,
    fontSize: 13.5,
    paddingHorizontal: 12,
  },
  verifiedComplexityCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 20,
  },
  complexityRow: {
    flexDirection: 'row',
    gap: 12,
  },
  metricItem: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    padding: 10,
    borderRadius: 8,
  },
  metricLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#64748B',
  },
  metricValue: {
    fontSize: 16,
    fontWeight: '900',
    color: C.ink,
  },
  full: {
    width: '100%',
  },
});
