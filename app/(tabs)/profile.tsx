import { router } from 'expo-router';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Bell, LogOut, Moon, RefreshCw, RotateCcw } from 'lucide-react-native';
import { LeetCodeSyncCard } from '../../components/leetcode/LeetCodeSyncCard';
import { Pill, Progress, ui } from '../../components/UI';
import { COLORS as C } from '../../constants/topics';
import { todayInTimeZone } from '../../lib/dateOnly';
import { registerForNotifications } from '../../lib/notifications';
import { isSupabaseConfigured } from '../../lib/supabase';
import { safeInitials } from '../../lib/userStorageKeys';
import { signOutAccount } from '../../services/authService';
import { syncUserDataFromCloud } from '../../services/syncService';
import { useStore } from '../../store/useStore';

export default function Profile() {
  const user = useStore(s => s.user);
  const problems = useStore(s => s.problems);
  const revisions = useStore(s => s.revisions);
  const strengths = useStore(s => s.strengths);
  const hour = useStore(s => s.notificationHour);
  const setHour = useStore(s => s.setNotificationHour);
  const dark = useStore(s => s.darkMode);
  const setDark = useStore(s => s.setDarkMode);
  const reset = useStore(s => s.resetDemo);
  const syncing = useStore(s => s.syncing);
  const pendingCount = useStore(s => s.pendingSyncQueue.length);

  const topics = Array.from(new Set(problems.map(p => p.topic))).map(topic => {
    const p = problems.filter(x => x.topic === topic);
    const r = revisions.filter(x => p.some(y => y.id === x.problem_id) && x.status === 'completed');
    const m = strengths.find(x => x.topic === topic);
    return {
      topic,
      score: Math.round(m?.strength_score ?? 70),
      count: m?.revision_count ?? r.length,
      success: Math.round(m?.success_rate ?? 0),
      avg: Math.round(m?.avg_score ?? 0),
      next:
        m?.next_revision_date ||
        revisions.find(x => p.some(y => y.id === x.problem_id) && x.status === 'pending')
          ?.due_date,
    };
  });

  const overall = topics.length
    ? Math.round(topics.reduce((a, x) => a + x.score, 0) / topics.length)
    : 0;

  const changeHour = async () => {
    const next = hour === 9 ? 19 : hour + 1 > 21 ? 7 : hour + 1;
    setHour(next);
    const today = todayInTimeZone();
    const due = revisions.filter(x => x.status !== 'completed' && x.due_date <= today).length;
    const ok = await registerForNotifications(next, due);
    Alert.alert(
      ok ? 'Reminder updated' : 'Saved',
      `Preferred reminder time: ${next}:00${ok ? '' : ' (device permission not available)'}`
    );
  };

  const handleManualSync = async () => {
    if (!user || user.provider === 'guest' || !isSupabaseConfigured) {
      Alert.alert('Local Mode', 'Sign in with Google or Email (with cloud configured) to sync across devices.');
      return;
    }
    await syncUserDataFromCloud(user.id);
    const err = useStore.getState().syncError;
    if (err) {
      Alert.alert('Sync Notice', err);
    } else {
      Alert.alert('Synced', 'Your account data is up to date.');
    }
  };

  const handleSignOut = async () => {
    await signOutAccount();
    router.replace('/(auth)/login');
  };

  const providerLabel =
    user?.provider === 'google'
      ? 'Google Account'
      : user?.provider === 'guest'
        ? 'Guest Demo'
        : 'Email Account';

  return (
    <ScrollView style={ui.screen} contentContainerStyle={ui.content}>
      <View style={s.head}>
        <View style={s.avatar}>
          <Text style={s.avatarText}>{safeInitials(user?.name, user?.email)}</Text>
        </View>
        <Text style={ui.title}>{user?.name || 'Learner'}</Text>
        <Text style={ui.subtitle}>{user?.email || ''}</Text>
        <View style={{ marginTop: 8 }}>
          <Pill text={providerLabel} tone={user?.provider === 'google' ? 'green' : 'purple'} />
        </View>
      </View>

      <View style={ui.card}>
        <Text style={ui.label}>OVERALL MEMORY STRENGTH</Text>
        <View style={ui.between}>
          <Text style={s.big}>{topics.length > 0 ? `${overall}%` : '—'}</Text>
          <Pill
            text={
              topics.length === 0
                ? 'No problems yet'
                : overall >= 80
                  ? 'Strong'
                  : overall >= 60
                    ? 'Growing'
                    : 'Start revising'
            }
            tone={overall >= 80 ? 'green' : 'purple'}
          />
        </View>
        <Progress value={overall} />
        <Text style={s.meta}>
          {topics.length} concepts · {problems.length} solved problems
          {pendingCount > 0 ? ` · ${pendingCount} waiting for sync` : ''}
        </Text>
      </View>

      <Text style={s.section}>Concept memory</Text>
      {topics.length === 0 ? (
        <View style={s.topic}>
          <Text style={s.meta}>Add solved problems to start tracking concept strength.</Text>
        </View>
      ) : (
        topics.map((x, i) => (
          <View style={s.topic} key={x.topic}>
            <View style={[s.icon, { backgroundColor: i % 2 ? '#E8F6F3' : C.soft }]}>
              <Text>{i % 2 ? '⌁' : '◈'}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <View style={ui.between}>
                <Text style={s.topicName}>{x.topic}</Text>
                <Text style={s.topicScore}>{x.score}%</Text>
              </View>
              <Progress value={x.score} color={x.score < 60 ? C.warning : C.primary} />
              <Text style={s.meta}>
                {x.count} revisions · {x.success}% success · avg {x.avg || '—'} · next{' '}
                {x.next || '—'}
              </Text>
            </View>
          </View>
        ))
      )}

      <Text style={s.section}>Preferences & Sync</Text>
      <LeetCodeSyncCard />
      <Pressable style={s.setting} onPress={handleManualSync}>
        <RefreshCw color={C.primary} size={20} />
        <View style={{ flex: 1 }}>
          <Text style={s.settingTitle}>{syncing ? 'Syncing cloud data...' : 'Sync account data'}</Text>
          <Text style={s.meta}>
            {pendingCount > 0
              ? `${pendingCount} offline change(s) ready to upload`
              : 'Keep your problems & revision history backed up'}
          </Text>
        </View>
      </Pressable>

      <Pressable style={s.setting} onPress={changeHour}>
        <Bell color={C.primary} size={20} />
        <View style={{ flex: 1 }}>
          <Text style={s.settingTitle}>Daily reminder</Text>
          <Text style={s.meta}>{hour}:00 · tap to change</Text>
        </View>
      </Pressable>

      <View style={s.setting}>
        <Moon color={C.primary} size={20} />
        <View style={{ flex: 1 }}>
          <Text style={s.settingTitle}>Dark mode preference</Text>
          <Text style={s.meta}>Saved for your account</Text>
        </View>
        <Switch value={dark} onValueChange={setDark} trackColor={{ true: C.primary }} />
      </View>

      {user?.provider === 'guest' && (
        <Pressable
          style={s.setting}
          onPress={() => {
            reset();
            Alert.alert('Demo restored', 'Sample data and progress were reset.');
          }}
        >
          <RotateCcw color={C.warning} size={20} />
          <Text style={s.settingTitle}>Reset demo data</Text>
        </Pressable>
      )}

      <Pressable style={s.setting} onPress={handleSignOut}>
        <LogOut color={C.danger} size={20} />
        <Text style={[s.settingTitle, { color: C.danger }]}>Sign out</Text>
      </Pressable>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  head: { alignItems: 'center', marginVertical: 10, marginBottom: 22 },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  avatarText: { color: '#fff', fontSize: 20, fontWeight: '900' },
  big: { fontSize: 40, fontWeight: '900', color: C.ink, marginBottom: 12 },
  meta: { fontSize: 10.5, color: C.muted, marginTop: 7 },
  section: { fontSize: 18, fontWeight: '800', color: C.ink, marginTop: 22, marginBottom: 11 },
  topic: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: C.line,
    padding: 15,
  },
  icon: { width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  topicName: { fontSize: 13, fontWeight: '800', color: C.ink },
  topicScore: { fontSize: 13, fontWeight: '900', color: C.ink },
  setting: {
    minHeight: 66,
    flexDirection: 'row',
    gap: 13,
    alignItems: 'center',
    padding: 15,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: C.line,
  },
  settingTitle: { fontSize: 14, fontWeight: '700', color: C.ink },
});
