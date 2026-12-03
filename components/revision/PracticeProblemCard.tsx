import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { PracticeProblem } from '../../types/revision';
import { Pill, ui } from '../UI';
import { COLORS as C } from '../../constants/topics';
import { useThemeColors } from '../../constants/theme';
import { Zap, BookOpen, Layers } from 'lucide-react-native';

export function PracticeProblemCard({ problem }: { problem: PracticeProblem }) {
  const { C: T } = useThemeColors();
  const tone = problem.difficulty === 'Easy' ? 'green' : problem.difficulty === 'Medium' ? 'orange' : 'purple';

  return (
    <View style={s.container}>
      {problem.basedOnProblem ? (
        <View style={{ marginBottom: 8 }}>
          <Pill text={`PRACTICE FOR: ${problem.basedOnProblem.toUpperCase()}`} tone="purple" />
        </View>
      ) : null}

      {/* Title and Difficulty */}
      <View style={s.header}>
        <Text style={[s.title, { color: T.ink }]}>{problem.title}</Text>
        <Pill text={problem.difficulty} tone={tone} />
      </View>

      {/* Topic & Algorithmic Pattern */}
      <View style={s.topicRow}>
        <Layers size={14} color={T.primary} style={{ marginRight: 5 }} />
        <Text style={[s.meta, { color: T.muted }]}>
          {problem.topic}{problem.pattern ? ` · ${problem.pattern}` : ''}
          {problem.subtopic ? ` (${problem.subtopic})` : ''}
        </Text>
      </View>

      {/* Problem Statement */}
      <Text style={[s.statement, { color: T.ink }]}>{problem.statement}</Text>

      {/* Constraints */}
      {problem.constraints && problem.constraints.length > 0 && (
        <View style={s.section}>
          <Text style={[s.heading, { color: T.ink }]}>Constraints</Text>
          {problem.constraints.map((x, i) => (
            <Text key={i} style={[s.constraintItem, { color: T.muted }]}>• {x}</Text>
          ))}
        </View>
      )}

      {/* Examples */}
      {problem.examples && problem.examples.length > 0 && (
        <View style={s.section}>
          <Text style={[s.heading, { color: T.ink }]}>Examples</Text>
          {problem.examples.map((x, i) => (
            <View key={i} style={[s.exampleCard, { backgroundColor: T.card, borderColor: T.line }]}>
              <Text style={[s.codeLine, { color: T.ink }]}>
                <Text style={{ fontWeight: '700', color: T.muted }}>Input: </Text>
                {x.input}
              </Text>
              <Text style={[s.codeLine, { color: T.ink }]}>
                <Text style={{ fontWeight: '700', color: T.muted }}>Output: </Text>
                {x.output}
              </Text>
              {x.explanation && (
                <Text style={[s.exampleExplanation, { color: T.muted }]}>{x.explanation}</Text>
              )}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  container: {
    marginBottom: 20,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    flex: 1,
    fontSize: 22,
    fontWeight: '900',
    color: C.ink,
    lineHeight: 28,
  },
  topicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
    marginBottom: 14,
  },
  meta: {
    color: C.primary,
    fontWeight: '700',
    fontSize: 13,
  },
  statement: {
    color: C.ink,
    fontSize: 14,
    lineHeight: 22,
  },
  section: {
    marginTop: 18,
  },
  heading: {
    fontWeight: '800',
    fontSize: 12.5,
    color: '#334155',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  constraintItem: {
    color: '#64748B',
    fontSize: 12.5,
    lineHeight: 20,
    marginBottom: 2,
  },
  exampleCard: {
    backgroundColor: '#F8FAFC',
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 8,
  },
  codeLine: {
    fontFamily: 'monospace',
    color: '#0F172A',
    fontSize: 12,
    lineHeight: 18,
  },
  exampleExplanation: {
    color: '#64748B',
    fontSize: 11.5,
    lineHeight: 16,
    marginTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#EEF2F6',
    paddingTop: 6,
  },
});
