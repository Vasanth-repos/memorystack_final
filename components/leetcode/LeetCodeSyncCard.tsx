import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { RefreshCw } from 'lucide-react-native';
import { COLORS as C } from '../../constants/topics';
import {
  appendSyncedLeetCodeProblems,
  fetchNewLeetCodeProblems,
  getSavedLeetCodeUsername,
  normalizeLeetCodeUsername,
  saveLeetCodeUsername,
  type LeetCodeSyncCandidate,
} from '../../services/leetcodeSyncService';
import { useStore } from '../../store/useStore';
import { Pill } from '../UI';
import { LeetCodePreviewModal } from './LeetCodePreviewModal';

export function LeetCodeSyncCard({
  onSynced,
}: {
  onSynced?: (addedCount: number) => void;
}) {
  const userId = useStore(s => s.user?.id || 'anonymous');
  const [username, setUsername] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [candidates, setCandidates] = useState<LeetCodeSyncCandidate[]>([]);
  const [previewVisible, setPreviewVisible] = useState(false);
  const [statusNote, setStatusNote] = useState<string>();

  useEffect(() => {
    let mounted = true;
    getSavedLeetCodeUsername(userId).then(saved => {
      if (mounted && saved) setUsername(saved);
    });
    return () => {
      mounted = false;
    };
  }, [userId]);

  const handleSync = async () => {
    const clean = normalizeLeetCodeUsername(username);
    if (!clean) {
      Alert.alert('Username required', 'Enter your public LeetCode username to sync.');
      return;
    }
    setUsername(clean);

    setLoading(true);
    setStatusNote(undefined);
    try {
      await saveLeetCodeUsername(userId, clean);
      const { candidates: found, totalFetched } = await fetchNewLeetCodeProblems(clean);

      if (totalFetched === 0) {
        setStatusNote(`No recent accepted submissions found for "${clean}".`);
        return;
      }

      if (found.length === 0) {
        setStatusNote(`All ${totalFetched} recent accepted problems are already in your stack.`);
        return;
      }

      setCandidates(found);
      setPreviewVisible(true);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Unable to reach LeetCode right now.';
      Alert.alert('LeetCode Sync', msg);
    } finally {
      setLoading(false);
    }
  };

  const handleAppend = async (selected: LeetCodeSyncCandidate[]) => {
    if (selected.length === 0) return;
    setSaving(true);
    try {
      const { added, queued } = await appendSyncedLeetCodeProblems(selected);
      setPreviewVisible(false);
      setCandidates([]);
      const note =
        queued > 0
          ? `Added ${added} problem${added === 1 ? '' : 's'} (${queued} queued for cloud sync).`
          : `Added ${added} problem${added === 1 ? '' : 's'} to your revision stack.`;
      setStatusNote(note);
      Alert.alert('Added to Stack', note);
      onSynced?.(added);
    } catch (e) {
      Alert.alert(
        'Could not add problems',
        e instanceof Error ? e.message : 'Please try again.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={s.card}>
      <View style={s.header}>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>LeetCode Sync</Text>
          <Text style={s.subtitle}>
            Import recent accepted submissions from your public LeetCode profile.
          </Text>
        </View>
        <Pill text="Optional" tone="purple" />
      </View>

      <View style={s.row}>
        <TextInput
          style={s.input}
          value={username}
          onChangeText={setUsername}
          placeholder="Public LeetCode username"
          placeholderTextColor="#94A3B8"
          autoCapitalize="none"
          autoCorrect={false}
          editable={!loading}
        />
        <Pressable
          style={[s.syncBtn, loading && s.syncBtnDisabled]}
          onPress={handleSync}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : (
            <>
              <RefreshCw size={15} color="#fff" />
              <Text style={s.syncBtnText}>Sync</Text>
            </>
          )}
        </Pressable>
      </View>

      {statusNote ? <Text style={s.statusNote}>{statusNote}</Text> : null}

      <LeetCodePreviewModal
        visible={previewVisible}
        candidates={candidates}
        saving={saving}
        onClose={() => setPreviewVisible(false)}
        onAppend={handleAppend}
      />
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.line,
    padding: 16,
    marginBottom: 18,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  title: {
    fontSize: 15,
    fontWeight: '800',
    color: C.ink,
  },
  subtitle: {
    fontSize: 12,
    color: C.muted,
    marginTop: 3,
    lineHeight: 17,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
    alignItems: 'center',
  },
  input: {
    flex: 1,
    minHeight: 46,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 10,
    paddingHorizontal: 12,
    color: C.ink,
    backgroundColor: '#F8FAFC',
    fontSize: 13.5,
  },
  syncBtn: {
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: C.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  syncBtnDisabled: {
    opacity: 0.7,
  },
  syncBtnText: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 13,
  },
  statusNote: {
    marginTop: 10,
    fontSize: 12,
    color: C.primary,
    fontWeight: '600',
  },
});
