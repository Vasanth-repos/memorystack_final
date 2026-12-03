import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { ExternalLink, RefreshCw } from 'lucide-react-native';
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
import { Pill } from '../UI';

export function LeetCodeSyncCard({
  onSynced,
}: {
  onSynced?: (addedCount: number) => void;
}) {
  const { C } = useThemeColors();
  const userId = useStore(s => s.user?.id || 'anonymous');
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

  const handleSync = async () => {
    const clean = normalizeLeetCodeUsername(username);
    if (!clean) {
      Alert.alert('Username required', 'Enter your public LeetCode username to sync.');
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
      const note =
        queued > 0
          ? `Added ${added} problem${added === 1 ? '' : 's'} (${queued} queued for cloud sync).`
          : `Added ${added} problem${added === 1 ? '' : 's'} to your revision stack.`;
      setStatusNote(note);
      Alert.alert('LeetCode Sync Complete', note);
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
    <View style={[s.card, { backgroundColor: C.card, borderColor: C.line }]}>
      <View style={s.header}>
        <View style={{ flex: 1 }}>
          <Text style={[s.title, { color: C.ink }]}>LeetCode Sync</Text>
          <Text style={[s.subtitle, { color: C.muted }]}>
            Automatically import recent accepted submissions into your revision stack.
          </Text>
        </View>
        <Pill text="Optional" tone="purple" />
      </View>

      <View style={s.row}>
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
          placeholder="Public LeetCode username"
          placeholderTextColor={C.muted}
          autoCapitalize="none"
          autoCorrect={false}
          editable={!loading}
        />
        <Pressable
          style={[s.syncBtn, { backgroundColor: C.primary }, loading && s.syncBtnDisabled]}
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
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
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
  },
  subtitle: {
    fontSize: 12,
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
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 13.5,
  },
  syncBtn: {
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: 10,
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
});
