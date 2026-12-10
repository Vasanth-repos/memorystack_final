import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Progress, ui } from '../../components/UI';
import { REVISION_INTERVALS } from '../../constants/topics';
import { useThemeColors } from '../../constants/theme';
import { computeMemoryTrend } from '../../lib/memoryTrend';
import { useStore } from '../../store/useStore';

export default function Stats() {
  const problems = useStore(s => s.problems);
  const revisions = useStore(s => s.revisions);
  const strengths = useStore(s => s.strengths);
  const { C } = useThemeColors();

  const complete = revisions.filter(x => x.status === 'completed');
  const avg = complete.length
    ? Math.round(complete.reduce((a, x) => a + (x.score || 0), 0) / complete.length)
    : 0;
  const streak = complete.length ? Math.min(7, new Set(complete.map(x => x.completed_date)).size) : 0;
  const trend = computeMemoryTrend({ problems, revisions, strengths });

  return (
    <ScrollView style={[ui.screen, { backgroundColor: C.bg }]} contentContainerStyle={ui.content}>
      <Text style={[ui.title, { color: C.ink }]}>Your progress</Text>
      <Text style={[ui.subtitle, { color: C.muted }]}>Consistency turns practice into recall.</Text>

      <View style={[ui.card, { marginTop: 20, backgroundColor: C.card, borderColor: C.line }]}>
        <Text style={[ui.label, { color: C.muted }]}>ALL-TIME REVISIONS</Text>
        <Text style={[s.big, { color: C.ink }]}>{complete.length}</Text>
        <Text style={[s.caption, { color: C.muted }]}>completed · {streak}-day active streak</Text>
        <Text style={[s.positive, { color: C.success }]}>↑ Your stack is getting stronger</Text>
      </View>

      <Text style={[s.section, { color: C.ink }]}>Memory trend</Text>
      <View style={[s.chart, { backgroundColor: C.card, borderColor: C.line }]}>
        {trend.map(point => {
          const barHeight = point.value === 0 ? 4 : Math.max(10, Math.round(point.value * 0.88));
          return (
            <View key={point.date} style={s.barWrap}>
              {point.value > 0 && (
                <Text style={[s.barVal, { color: point.hasActivity ? C.primary : C.muted }]}>
                  {point.value}%
                </Text>
              )}
              <View
                style={[
                  s.bar,
                  {
                    height: barHeight,
                    backgroundColor: point.value === 0 ? C.track : point.hasActivity ? C.primary : `${C.primary}88`,
                  },
                ]}
              />
              <Text style={[s.day, { color: C.muted }]}>{point.label}</Text>
            </View>
          );
        })}
      </View>

      <View style={s.metrics}>
        <View style={[s.metric, { backgroundColor: C.card, borderColor: C.line }]}>
          <Text style={[s.value, { color: C.ink }]}>
            {avg || '—'}
            {avg ? '%' : ''}
          </Text>
          <Text style={[s.metricLabel, { color: C.muted }]}>Average score</Text>
        </View>
        <View style={[s.metric, { backgroundColor: C.card, borderColor: C.line }]}>
          <Text style={[s.value, { color: C.ink }]}>{problems.length}</Text>
          <Text style={[s.metricLabel, { color: C.muted }]}>Problems tracked</Text>
        </View>
        <View style={[s.metric, { backgroundColor: C.card, borderColor: C.line }]}>
          <Text style={[s.value, { color: C.ink }]}>{strengths.length}</Text>
          <Text style={[s.metricLabel, { color: C.muted }]}>Concepts scored</Text>
        </View>
      </View>

      <Text style={[s.section, { color: C.ink }]}>10-stage revision cycle</Text>
      <View style={[ui.card, { backgroundColor: C.card, borderColor: C.line }]}>
        {REVISION_INTERVALS.map((days, i) => {
          const done = revisions.some(r => r.revision_number === i + 1 && r.status === 'completed');
          return (
            <View key={i} style={[s.cycle, { borderBottomColor: C.line }]}>
              <View style={[s.dot, { backgroundColor: C.track }, done && { backgroundColor: C.primary }]}>
                <Text style={[s.dotText, { color: C.muted }, done && { color: '#fff' }]}>
                  {done ? '✓' : i + 1}
                </Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[s.cycleTitle, { color: C.ink }]}>Revision {i + 1}</Text>
                <Progress
                  value={
                    (revisions.filter(r => r.revision_number === i + 1 && r.status === 'completed').length /
                      Math.max(1, problems.length)) *
                    100
                  }
                />
              </View>
              <Text style={[s.interval, { color: C.muted }]}>{days === 0 ? 'Immediate' : `${days}d`}</Text>
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  big: { fontSize: 48, fontWeight: '900' },
  caption: { fontSize: 13 },
  positive: { fontSize: 11, fontWeight: '700', marginTop: 9 },
  section: { fontSize: 18, fontWeight: '800', marginTop: 24, marginBottom: 12 },
  chart: {
    height: 145,
    borderWidth: 1,
    borderRadius: 18,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-around',
  },
  barWrap: { height: 112, justifyContent: 'flex-end', alignItems: 'center' },
  barVal: { fontSize: 9, fontWeight: '700', marginBottom: 4 },
  bar: { width: 20, borderRadius: 6 },
  day: { fontSize: 10, marginTop: 8 },
  metrics: { flexDirection: 'row', gap: 8, marginTop: 12 },
  metric: { flex: 1, minHeight: 90, padding: 12, borderRadius: 14, borderWidth: 1 },
  value: { fontSize: 21, fontWeight: '900' },
  metricLabel: { fontSize: 9.5, marginTop: 5 },
  cycle: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 49, borderBottomWidth: 1 },
  dot: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  dotText: { fontSize: 9, fontWeight: '800' },
  cycleTitle: { fontSize: 12, fontWeight: '700', marginBottom: 6 },
  interval: { width: 48, textAlign: 'right', fontSize: 10 },
});
