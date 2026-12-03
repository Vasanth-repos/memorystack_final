import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { RefreshCw, X } from 'lucide-react-native';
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
import { LeetCodePreviewModal } from './LeetCodePreviewModal';

export function LeetCodeSyncButton({
  onSynced,
}: {
  onSynced?: (addedCount: number) => void;
}) {
  const userId = useStore(s => s.user?.id || 'anonymous');
  const [modalOpen, setModalOpen] = useState(false);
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

  const handleFetch = async () => {
    const clean = normalizeLeetCodeUsername(username);
    if (!clean) {
      Alert.alert('Username required', 'Enter your public LeetCode username.');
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

      setModalOpen(false);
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
    <>
      <Pressable style={s.triggerBtn} onPress={() => setModalOpen(true)}>
        <RefreshCw size={16} color={C.primary} />
        <Text style={s.triggerText}>
          {username ? `Sync LeetCode (${username})` : 'Sync from LeetCode'}
        </Text>
      </Pressable>

      <Modal
        visible={modalOpen}
        animationType="fade"
        transparent
        onRequestClose={() => !loading && setModalOpen(false)}
      >
        <View style={s.backdrop}>
          <View style={s.dialog}>
            <View style={s.dialogHeader}>
              <Text style={s.dialogTitle}>Sync from LeetCode</Text>
              <Pressable onPress={() => setModalOpen(false)} disabled={loading} hitSlop={8}>
                <X size={20} color={C.muted} />
              </Pressable>
            </View>
            <Text style={s.dialogSub}>
              Enter your public LeetCode username to fetch your last 20 accepted submissions.
            </Text>

            <TextInput
              style={s.input}
              value={username}
              onChangeText={setUsername}
              placeholder="e.g. rahul_dev"
              placeholderTextColor="#94A3B8"
              autoCapitalize="none"
              autoCorrect={false}
              editable={!loading}
            />

            {statusNote ? <Text style={s.statusNote}>{statusNote}</Text> : null}

            <Pressable
              style={[s.fetchBtn, loading && s.fetchBtnDisabled]}
              onPress={handleFetch}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={s.fetchBtnText}>Fetch Recent Solved</Text>
              )}
            </Pressable>
          </View>
        </View>
      </Modal>

      <LeetCodePreviewModal
        visible={previewVisible}
        candidates={candidates}
        saving={saving}
        onClose={() => setPreviewVisible(false)}
        onAppend={handleAppend}
      />
    </>
  );
}

const s = StyleSheet.create({
  triggerBtn: {
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: C.primary,
    backgroundColor: C.soft,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 12,
    marginBottom: 4,
    paddingHorizontal: 16,
  },
  triggerText: {
    color: C.primary,
    fontSize: 14,
    fontWeight: '800',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    padding: 20,
  },
  dialog: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 20,
  },
  dialogHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dialogTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: C.ink,
  },
  dialogSub: {
    fontSize: 12.5,
    color: C.muted,
    marginTop: 6,
    lineHeight: 18,
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 12,
    paddingHorizontal: 14,
    color: C.ink,
    backgroundColor: '#F8FAFC',
    fontSize: 14,
    marginTop: 14,
  },
  statusNote: {
    marginTop: 10,
    fontSize: 12,
    color: C.primary,
    fontWeight: '600',
  },
  fetchBtn: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
  },
  fetchBtnDisabled: {
    opacity: 0.7,
  },
  fetchBtnText: {
    color: '#fff',
    fontSize: 14.5,
    fontWeight: '800',
  },
});
