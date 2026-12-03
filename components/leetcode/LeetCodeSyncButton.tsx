import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { ExternalLink, RefreshCw, X } from 'lucide-react-native';
import { useThemeColors } from '../../constants/theme';
import {
  appendSyncedLeetCodeProblems,
  fetchNewLeetCodeProblems,
  getSavedLeetCodeUsername,
  LeetCodePrivacyError,
  normalizeLeetCodeUsername,
  saveLeetCodeUsername,
} from '../../services/leetcodeSyncService';
import { useStore } from '../../store/useStore';

export function LeetCodeSyncButton({
  onSynced,
}: {
  onSynced?: (addedCount: number) => void;
}) {
  const { C } = useThemeColors();
  const userId = useStore(s => s.user?.id || 'anonymous');
  const [modalOpen, setModalOpen] = useState(false);
  const [username, setUsername] = useState('');
  const [loading, setLoading] = useState(false);
  const [statusNote, setStatusNote] = useState<string>();
  const [needsPrivacyToggle, setNeedsPrivacyToggle] = useState(false);

  useEffect(() => {
    let mounted = true;
    getSavedLeetCodeUsername(userId).then(saved => {
      if (mounted && saved) setUsername(saved);
    });
    return () => {
      mounted = false;
    };
  }, [userId]);

  const handleFetchAndAdd = async () => {
    const clean = normalizeLeetCodeUsername(username);
    if (!clean) {
      Alert.alert('Username required', 'Enter your public LeetCode username.');
      return;
    }
    setUsername(clean);
    setLoading(true);
    setStatusNote(undefined);
    setNeedsPrivacyToggle(false);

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

      const { added, queued } = await appendSyncedLeetCodeProblems(found);
      setModalOpen(false);
      const msg =
        queued > 0
          ? `Added ${added} new solved problem${added === 1 ? '' : 's'} to your revision stack (${queued} queued for cloud sync).`
          : `Added ${added} new solved problem${added === 1 ? '' : 's'} to your revision stack.`;
      Alert.alert('LeetCode Sync Complete', msg);
      onSynced?.(added);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Unable to reach LeetCode right now.';
      if (e instanceof LeetCodePrivacyError) {
        setNeedsPrivacyToggle(true);
        setStatusNote(msg);
      } else {
        Alert.alert('LeetCode Sync', msg);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Pressable
        style={[s.triggerBtn, { borderColor: C.primary, backgroundColor: C.soft }]}
        onPress={() => setModalOpen(true)}
      >
        <RefreshCw size={16} color={C.primary} />
        <Text style={[s.triggerText, { color: C.primary }]}>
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
          <View style={[s.dialog, { backgroundColor: C.card, borderColor: C.line, borderWidth: 1 }]}>
            <View style={s.dialogHeader}>
              <Text style={[s.dialogTitle, { color: C.ink }]}>Sync from LeetCode</Text>
              <Pressable onPress={() => setModalOpen(false)} disabled={loading} hitSlop={8}>
                <X size={20} color={C.muted} />
              </Pressable>
            </View>
            <Text style={[s.dialogSub, { color: C.muted }]}>
              Enter your public LeetCode username. New accepted submissions will be added directly to your revision stack.
            </Text>

            <TextInput
              style={[
                s.input,
                {
                  borderColor: C.inputBorder,
                  color: C.ink,
                  backgroundColor: C.inputBg,
                },
              ]}
              value={username}
              onChangeText={setUsername}
              placeholder="e.g. rahul_dev"
              placeholderTextColor={C.muted}
              autoCapitalize="none"
              autoCorrect={false}
              editable={!loading}
            />

            {statusNote ? (
              <Text style={[s.statusNote, { color: needsPrivacyToggle ? C.warning : C.primary }]}>
                {statusNote}
              </Text>
            ) : null}

            {needsPrivacyToggle ? (
              <Pressable
                style={[s.privacyBtn, { borderColor: C.line, backgroundColor: C.bg }]}
                onPress={() => Linking.openURL('https://leetcode.com/profile/')}
              >
                <ExternalLink size={14} color={C.primary} />
                <Text style={[s.privacyBtnText, { color: C.primary }]}>
                  Open LeetCode Privacy Settings
                </Text>
              </Pressable>
            ) : null}

            <Pressable
              style={[
                s.fetchBtn,
                { backgroundColor: C.primary },
                loading && s.fetchBtnDisabled,
              ]}
              onPress={handleFetchAndAdd}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={s.fetchBtnText}>Sync & Add to Stack</Text>
              )}
            </Pressable>
          </View>
        </View>
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  triggerBtn: {
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 12,
    marginBottom: 4,
    paddingHorizontal: 16,
  },
  triggerText: {
    fontSize: 14,
    fontWeight: '800',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  dialog: {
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
  },
  dialogSub: {
    fontSize: 12.5,
    marginTop: 6,
    lineHeight: 18,
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 14,
    marginTop: 14,
  },
  statusNote: {
    marginTop: 10,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
  },
  privacyBtn: {
    marginTop: 10,
    minHeight: 40,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
  },
  privacyBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  fetchBtn: {
    minHeight: 48,
    borderRadius: 12,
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
