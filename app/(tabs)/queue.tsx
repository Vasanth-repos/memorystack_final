import { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Empty, ui } from '../../components/UI';
import { ProblemCard } from '../../components/ProblemCard';
import { COLORS as C } from '../../constants/topics';
import { useThemeColors } from '../../constants/theme';
import { deleteProblemFromStack } from '../../services/problemSearchService';
import { useStore } from '../../store/useStore';
import { todayInTimeZone } from '../../lib/dateOnly';
import { selectActiveRevisionsPerProblem } from '../../lib/spacedRepetition';
import type { Problem } from '../../types';

export default function Queue() {
  const problems = useStore(s => s.problems);
  const revisions = useStore(s => s.revisions);
  const [filter, setFilter] = useState<'All' | 'Due' | 'Overdue' | 'Completed'>('Due');
  const { C: T } = useThemeColors();
  const today = todayInTimeZone();

  const list = useMemo(() => {
    if (filter === 'Completed') {
      return revisions
        .filter(r => r.status === 'completed')
        .sort((a, b) => (b.completed_date || b.due_date).localeCompare(a.completed_date || a.due_date));
    }

    const activePerProblem = selectActiveRevisionsPerProblem(revisions);
    return activePerProblem
      .filter(r => {
        if (filter === 'All') return true;
        if (filter === 'Due') return r.due_date <= today;
        return r.status === 'overdue' || r.due_date < today;
      })
      .sort((a, b) => a.due_date.localeCompare(b.due_date));
  }, [revisions, filter, today]);

  const confirmDelete = (problem: Problem) => {
    Alert.alert(
      'Delete Problem',
      `Remove "${problem.name}" and all its scheduled revisions from your queue?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            deleteProblemFromStack(problem.id);
          },
        },
      ]
    );
  };

  return (
    <ScrollView style={[ui.screen, { backgroundColor: T.bg }]} contentContainerStyle={ui.content}>
      <Text style={[ui.title, { color: T.ink }]}>Revision queue</Text>
      <Text style={[ui.subtitle, { color: T.muted }]}>Priority-ordered reviews across every concept.</Text>
      <View style={s.filters}>
        {(['All', 'Due', 'Overdue', 'Completed'] as const).map(x => (
          <Pressable
            key={x}
            onPress={() => setFilter(x)}
            style={[
              s.filter,
              { backgroundColor: T.card, borderColor: T.line },
              filter === x && { backgroundColor: T.primary, borderColor: T.primary },
            ]}
          >
            <Text style={[s.filterText, { color: T.muted }, filter === x && { color: '#fff' }]}>{x}</Text>
          </Pressable>
        ))}
      </View>
      {list.length ? (
        list.map(r => {
          const p = problems.find(x => x.id === r.problem_id);
          return p ? (
            <ProblemCard key={r.id} revision={r} problem={p} onDelete={() => confirmDelete(p)} />
          ) : null;
        })
      ) : (
        <Empty title="Nothing here" body="This part of your queue is clear." />
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  filters: { flexDirection: 'row', gap: 7, marginVertical: 20 },
  filter: {
    minHeight: 42,
    paddingHorizontal: 13,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: '#fff',
    justifyContent: 'center',
  },
  active: { backgroundColor: C.ink, borderColor: C.ink },
  filterText: { fontSize: 11, color: C.muted, fontWeight: '700' },
});
