import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Trash2 } from 'lucide-react-native';
import { COLORS as C } from '../constants/topics';
import { useThemeColors } from '../constants/theme';
import type { Problem, Revision } from '../types';
import { Pill } from './UI';

export function ProblemCard({
  revision,
  problem,
  onDelete,
}: {
  revision: Revision;
  problem: Problem;
  onDelete?: () => void;
}) {
  const { C } = useThemeColors();
  return (
    <Pressable
      style={[s.card, { backgroundColor: C.card, borderColor: C.line }]}
      onPress={() =>
        router.push({ pathname: '/revision/[id]/review', params: { id: revision.id } })
      }
    >
      <View style={s.top}>
        <View style={s.details}>
          <Text style={[s.name, { color: C.ink }]}>{problem.name}</Text>
          <Text style={[s.meta, { color: C.muted }]}>
            {problem.topic} · R{revision.revision_number} of 10
          </Text>
        </View>
        <Pill
          text={revision.status === 'overdue' ? 'Overdue' : problem.difficulty}
          tone={
            revision.status === 'overdue'
              ? 'red'
              : problem.difficulty === 'Easy'
                ? 'green'
                : 'orange'
          }
        />
      </View>
      <View style={s.bottom}>
        <Text style={[s.platform, { color: C.muted }]}>
          {problem.platform} · Due {revision.due_date}
        </Text>
        <View style={s.actions}>
          {onDelete && (
            <Pressable
              onPress={e => {
                e.stopPropagation();
                onDelete();
              }}
              hitSlop={8}
              style={[s.deleteBtn, { backgroundColor: C.dangerSoft }]}
              accessibilityLabel={`Delete ${problem.name}`}
            >
              <Trash2 size={15} color={C.danger} />
            </Pressable>
          )}
          <Text style={[s.start, { color: C.primary }]}>Start →</Text>
        </View>
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 18,
    padding: 17,
    marginBottom: 11,
  },
  top: { flexDirection: 'row', justifyContent: 'space-between' },
  details: { flex: 1, paddingRight: 8 },
  name: { fontSize: 15, fontWeight: '800', color: C.ink, lineHeight: 21 },
  meta: { fontSize: 11, color: C.muted, marginTop: 5 },
  bottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 16,
  },
  platform: { fontSize: 11, color: C.muted },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  deleteBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: '#FEF2F2',
  },
  start: { fontSize: 12, fontWeight: '800', color: C.primary },
});
