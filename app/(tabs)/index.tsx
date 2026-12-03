import NetInfo from '@react-native-community/netinfo';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, Empty, Pill, Progress, ui } from '../../components/UI';
import { LeetCodeSyncButton } from '../../components/leetcode/LeetCodeSyncButton';
import { ProblemCard } from '../../components/ProblemCard';
import { COLORS as C } from '../../constants/topics';
import { useThemeColors } from '../../constants/theme';
import { todayInTimeZone } from '../../lib/dateOnly';
import { selectActiveRevisionsPerProblem } from '../../lib/spacedRepetition';
import { cacheQueue } from '../../lib/offline';
import { isSupabaseConfigured } from '../../lib/supabase';
import { safeFirstName } from '../../lib/userStorageKeys';
import { syncUserDataFromCloud } from '../../services/syncService';
import { useStore } from '../../store/useStore';

export default function Home() {
  const problems = useStore(s => s.problems);
  const revisions = useStore(s => s.revisions);
  const strengths = useStore(s => s.strengths);
  const user = useStore(s => s.user);
  const syncing = useStore(s => s.syncing);
  const { C: T } = useThemeColors();
  const [refreshing, setRefreshing] = useState(false);
  const [online, setOnline] = useState(true);

  useEffect(() => NetInfo.addEventListener(x => setOnline(x.isConnected !== false)), []);

  const today = todayInTimeZone();
  const due = useMemo(
    () =>
      selectActiveRevisionsPerProblem(revisions)
        .filter(r => r.due_date <= today)
        .sort((a, b) => a.due_date.localeCompare(b.due_date)),
    [revisions, today]
  );

  useEffect(() => {
    if (user?.id) {
      cacheQueue(due, user.id).catch(() => {});
    }
  }, [due, user?.id]);

  const completed = revisions.filter(
    r => r.status === 'completed' && r.completed_date === today
  ).length;

  const hasProblems = problems.length > 0;
  const strength = !hasProblems
    ? null
    : strengths.length
      ? Math.round(strengths.reduce((a, x) => a + x.strength_score, 0) / strengths.length)
      : 0;

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      if (isSupabaseConfigured && user && user.provider !== 'guest') {
        await syncUserDataFromCloud(user.id);
      }
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <ScrollView
      style={[ui.screen, { backgroundColor: T.bg }]}
      contentContainerStyle={ui.content}
      refreshControl={<RefreshControl refreshing={refreshing || syncing} onRefresh={handleRefresh} />}
    >
      {!online && (
        <View style={[s.offline, { backgroundColor: T.pillOrangeBg }]}>
          <Text style={[s.offlineText, { color: T.warning }]}>Offline · showing your saved account cache</Text>
        </View>
      )}
      <Text style={[s.eyebrow, { color: T.muted }]}>
        {new Date()
          .toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
          .toUpperCase()}
      </Text>
      <Text style={[ui.title, { color: T.ink }]}>Good to see you, {safeFirstName(user?.name, user?.email)} 👋</Text>
      <Text style={[ui.subtitle, { color: T.muted }]}>Small reviews. Strong memories.</Text>

      <View style={s.focus}>
        <View style={ui.between}>
          <Pill text="DAILY FOCUS" />
          <Text style={s.spark}>✦</Text>
        </View>
        <Text style={s.number}>{due.length}</Text>
        <Text style={s.focusTitle}>revisions due today</Text>
        <Text style={s.focusMeta}>
          {due.filter(x => x.status === 'overdue').length} overdue · About{' '}
          {Math.max(5, due.length * 6)} minutes
        </Text>
        <Button
          title={due.length ? 'Start today’s stack →' : 'Explore your queue →'}
          onPress={() =>
            due[0]
              ? router.push({ pathname: '/revision/[id]/review', params: { id: due[0].id } })
              : router.push('/(tabs)/queue')
          }
        />
      </View>

      <LeetCodeSyncButton onSynced={() => router.push('/(tabs)/leetcode')} />

      <View style={s.metrics}>
        <View style={[s.metric, { backgroundColor: T.card, borderColor: T.line }]}>
          <Text style={[s.metricValue, { color: T.ink }]}>{strength !== null ? `${strength}%` : '—'}</Text>
          <Text style={[s.metricLabel, { color: T.muted }]}>Memory strength</Text>
          <Progress value={strength ?? 0} />
        </View>
        <View style={[s.metric, { backgroundColor: T.card, borderColor: T.line }]}>
          <Text style={[s.metricValue, { color: T.ink }]}>{completed}</Text>
          <Text style={[s.metricLabel, { color: T.muted }]}>Completed today</Text>
          <Text style={[s.keep, { color: T.success }]}>↑ Keep going</Text>
        </View>
      </View>

      <View style={s.section}>
        <Text style={[s.sectionTitle, { color: T.ink }]}>Up next</Text>
        <Text onPress={() => router.push('/(tabs)/queue')} style={[s.link, { color: T.primary }]}>
          View queue
        </Text>
      </View>

      {due.length ? (
        due.slice(0, 3).map(r => {
          const p = problems.find(x => x.id === r.problem_id);
          return p ? <ProblemCard key={r.id} revision={r} problem={p} /> : null;
        })
      ) : (
        <Empty
          title="All caught up!"
          body={
            problems.length === 0
              ? 'Add your first solved problem in the Add tab to start your 10-stage revision cycle.'
              : 'No revisions are due today.'
          }
        />
      )}

      <View style={[s.insight, { backgroundColor: T.soft }]}>
        <Text style={s.spark}>✦</Text>
        <View style={{ flex: 1 }}>
          <Text style={[s.insightTitle, { color: T.primary }]}>Memory insight</Text>
          <Text style={[s.insightText, { color: T.ink }]}>
            {strengths.length
              ? `Your strongest concept is ${[...strengths].sort((a, b) => b.strength_score - a.strength_score)[0].topic}.`
              : 'Complete your first revision to unlock personalized insights.'}
          </Text>
        </View>
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  offline: { backgroundColor: '#FFF1E3', padding: 9, borderRadius: 10, marginBottom: 15 },
  offlineText: { fontSize: 11, color: C.warning, fontWeight: '700', textAlign: 'center' },
  eyebrow: {
    fontSize: 10,
    color: C.muted,
    fontWeight: '800',
    letterSpacing: 1.2,
    marginTop: 4,
    marginBottom: 8,
  },
  focus: { backgroundColor: C.ink, borderRadius: 24, padding: 22, marginTop: 22 },
  spark: { color: '#9D88FF', fontSize: 22 },
  number: { fontSize: 52, fontWeight: '900', color: '#fff', marginTop: 12 },
  focusTitle: { fontSize: 17, fontWeight: '700', color: '#fff' },
  focusMeta: { color: '#AEB0BA', fontSize: 12, marginTop: 7, marginBottom: 7 },
  metrics: { flexDirection: 'row', gap: 12, marginTop: 14 },
  metric: {
    flex: 1,
    minHeight: 112,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 18,
    padding: 16,
  },
  metricValue: { fontSize: 25, fontWeight: '900', color: C.ink },
  metricLabel: { fontSize: 11, color: C.muted, marginTop: 5, marginBottom: 12 },
  keep: { color: C.success, fontSize: 11, fontWeight: '700' },
  section: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 25,
    marginBottom: 12,
  },
  sectionTitle: { fontSize: 18, fontWeight: '800', color: C.ink },
  link: { fontSize: 12, fontWeight: '800', color: C.primary },
  insight: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: C.soft,
    borderRadius: 18,
    padding: 16,
    marginTop: 4,
  },
  insightTitle: { fontSize: 13, fontWeight: '800', color: C.primary },
  insightText: { fontSize: 12, lineHeight: 18, color: '#5B527C', marginTop: 4 },
});
