import { useState } from 'react';
import { Alert, Linking, ScrollView, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Button, Pill, ui } from '../../../components/UI';
import { RevisionProgressHeader } from '../../../components/revision/RevisionProgressHeader';
import { PreviousSolutionCard } from '../../../components/revision/PreviousSolutionCard';
import { LoadingState } from '../../../components/common/LoadingState';
import { ErrorState } from '../../../components/common/ErrorState';
import { useRevisionContext } from '../../../hooks/useRevisionContext';
import { markRevisionReviewed } from '../../../services/revisionService';
import { COLORS as C } from '../../../constants/topics';
import { useThemeColors } from '../../../constants/theme';

export default function Review() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, loading, error, retry } = useRevisionContext(id);
  const [saving, setSaving] = useState(false);
  const { C: T } = useThemeColors();

  if (loading) return <LoadingState label="Loading your previous work..." />;
  if (error || !data) return <ErrorState message={error ?? 'Revision not found.'} onRetry={retry} />;

  const next = async () => {
    setSaving(true);
    try {
      await markRevisionReviewed(id);
      router.push(`/revision/${id}/practice`);
    } catch {
    } finally {
      setSaving(false);
    }
  };

  const p = data.originalProblem;

  const openUrlSafely = async (targetUrl: string) => {
    try {
      const normalized = /^https?:\/\//i.test(targetUrl.trim())
        ? targetUrl.trim()
        : `https://${targetUrl.trim()}`;
      const supported = await Linking.canOpenURL(normalized);
      if (supported) {
        await Linking.openURL(normalized);
      } else {
        Alert.alert('Cannot open link', normalized);
      }
    } catch {
      Alert.alert('Cannot open link', 'The problem URL is invalid or unavailable.');
    }
  };

  return (
    <ScrollView style={[ui.screen, { backgroundColor: T.bg }]} contentContainerStyle={ui.content}>
      <RevisionProgressHeader step={1} />
      <Pill text={`REVISION ${data.revision.revisionNumber} OF 10`} tone="purple" />
      <Text style={[ui.title, { color: T.ink }]}>{p.name}</Text>
      <Text style={[ui.subtitle, { color: T.muted }]}>
        {p.platform} · {p.difficulty} · {p.topic}
        {p.subtopic ? ` / ${p.subtopic}` : ''}
      </Text>
      {p.pattern ? <Text style={[ui.subtitle, { color: T.muted }]}>Pattern: {p.pattern}</Text> : null}
      {p.userNotes && p.userNotes !== 'Original solution saved during study.' ? (
        <Text style={[ui.subtitle, { color: T.muted }]}>{p.userNotes}</Text>
      ) : null}

      {p.statement ? (
        <View style={[ui.card, { backgroundColor: T.card, borderColor: T.line, marginTop: 14 }]}>
          <Text style={[ui.label, { color: T.muted, marginTop: 0 }]}>PROBLEM STATEMENT</Text>
          <Text style={{ color: T.ink, fontSize: 13.5, lineHeight: 20 }}>{p.statement}</Text>
        </View>
      ) : null}

      {p.url && (
        <Button
          outline
          title="🔗 Open original problem on platform"
          onPress={() => openUrlSafely(p.url!)}
        />
      )}

      <Text style={[ui.label, { marginTop: 24, marginBottom: 8, color: T.muted }]}>ORIGINAL SOLUTION REVIEW</Text>
      <PreviousSolutionCard
        solution={data.previousSolution}
        problemUrl={p.url}
        referenceSolution={p.referenceSolution}
        referenceExplanation={p.referenceExplanation}
      />

      <View style={{ marginTop: 24 }}>
        <Button
          title={saving ? 'Recording review...' : 'Reviewed - Continue to Practice →'}
          disabled={saving}
          onPress={next}
        />
      </View>
    </ScrollView>
  );
}
