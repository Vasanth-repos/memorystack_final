import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { Check, ExternalLink, Plus, RefreshCw, Trash2 } from 'lucide-react-native';
import { Empty, Pill, ui } from '../../components/UI';
import { ProblemAutocomplete } from '../../components/problem-search/ProblemAutocomplete';
import { useThemeColors } from '../../constants/theme';
import {
  addCatalogProblemToLeetCodeSolved,
  appendSyncedLeetCodeProblems,
  getSavedLeetCodeUsername,
  isCandidateInStack,
  LeetCodePrivacyError,
  normalizeLeetCodeUsername,
  saveLeetCodeUsername,
  syncToLeetCodeSolvedTab,
  type LeetCodeSyncCandidate,
} from '../../services/leetcodeSyncService';
import { useStore } from '../../store/useStore';
import type { ProblemCatalogItem } from '../../types/problem';

export default function LeetCodeSolvedTab() {
  const { C } = useThemeColors();
  const userId = useStore(s => s.user?.id || 'anonymous');
  const leetcodeSolved = useStore(s => s.leetcodeSolved);
  const stackProblems = useStore(s => s.problems);
  const removeItem = useStore(s => s.removeLeetCodeSolvedItem);

  const [username, setUsername] = useState('');
  const [catalogQuery, setCatalogQuery] = useState('');
  const [fetching, setFetching] = useState(false);
  const [importing, setImporting] = useState(false);
  const [statusNote, setStatusNote] = useState<string>();
  const [needsPrivacyToggle, setNeedsPrivacyToggle] = useState(false);
  const [selectedSlugs, setSelectedSlugs] = useState<Set<string>>(new Set());

  useEffect(() => {
    let mounted = true;
    getSavedLeetCodeUsername(userId).then(saved => {
      if (mounted && saved) setUsername(saved);
    });
    return () => {
      mounted = false;
    };
  }, [userId]);

  const enrichedRows = useMemo(
    () =>
      leetcodeSolved.map(item => ({
        item,
        inQueue: isCandidateInStack(item, stackProblems),
      })),
    [leetcodeSolved, stackProblems]
  );

  const importableRows = useMemo(
    () => enrichedRows.filter(r => !r.inQueue),
    [enrichedRows]
  );

  // Drop slugs that were already imported
  useEffect(() => {
    const valid = new Set(importableRows.map(r => r.item.titleSlug));
    setSelectedSlugs(prev => {
      const next = new Set<string>();
      prev.forEach(s => {
        if (valid.has(s)) next.add(s);
      });
      return next.size === prev.size ? prev : next;
    });
  }, [importableRows]);

  const handleFetchSolved = async () => {
    const clean = normalizeLeetCodeUsername(username);
    if (!clean) {
      Alert.alert('Username required', 'Enter your public LeetCode username.');
      return;
    }
    setUsername(clean);
    setFetching(true);
    setStatusNote(undefined);
    setNeedsPrivacyToggle(false);

    try {
      await saveLeetCodeUsername(userId, clean);
      const { fetched, addedToTab } = await syncToLeetCodeSolvedTab(clean);
      if (fetched === 0) {
        setStatusNote(`No recent accepted submissions found for "${clean}".`);
      } else {
        setStatusNote(
          addedToTab > 0
            ? `Fetched ${fetched} solved problem${fetched === 1 ? '' : 's'} (${addedToTab} new added to this tab). Select any below to import.`
            : `Fetched ${fetched} solved problem${fetched === 1 ? '' : 's'} — all are already in this tab.`
        );
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Unable to reach LeetCode right now.';
      if (e instanceof LeetCodePrivacyError) {
        setNeedsPrivacyToggle(true);
        setStatusNote(msg);
      } else {
        Alert.alert('LeetCode Fetch', msg);
      }
    } finally {
      setFetching(false);
    }
  };

  const handlePickFromCatalog = (item: ProblemCatalogItem) => {
    const added = addCatalogProblemToLeetCodeSolved(item);
    setCatalogQuery('');
    setStatusNote(
      added > 0
        ? `Added "${item.title}" to LeetCode Solved. Tap Import to add it to your Revision Queue.`
        : `"${item.title}" is already in your LeetCode Solved list.`
    );
  };

  const toggleSlug = (slug: string) => {
    if (importing) return;
    setSelectedSlugs(prev => {
      const next = new Set(prev);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });
  };

  const allImportableSelected =
    importableRows.length > 0 && selectedSlugs.size === importableRows.length;

  const toggleSelectAll = () => {
    if (importing) return;
    if (allImportableSelected) {
      setSelectedSlugs(new Set());
    } else {
      setSelectedSlugs(new Set(importableRows.map(r => r.item.titleSlug)));
    }
  };

  const importItems = async (items: LeetCodeSyncCandidate[]) => {
    if (items.length === 0) return;
    setImporting(true);
    try {
      const { added, queued } = await appendSyncedLeetCodeProblems(items);
      if (added === 0) {
        Alert.alert('Already in Queue', 'All selected problems are already in your Revision Queue.');
        return;
      }
      const msg =
        queued > 0
          ? `Imported ${added} problem${added === 1 ? '' : 's'} to your Revision Queue (${queued} queued for cloud sync).`
          : `Imported ${added} problem${added === 1 ? '' : 's'} to your Revision Queue.`;
      Alert.alert('Imported to Revision Queue', msg, [
        { text: 'Stay here', style: 'cancel' },
        { text: 'Open Queue', onPress: () => router.push('/(tabs)/queue') },
      ]);
    } catch (e) {
      Alert.alert('Import Failed', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setImporting(false);
    }
  };

  const selectedItems = importableRows
    .filter(r => selectedSlugs.has(r.item.titleSlug))
    .map(r => r.item);

  return (
    <ScrollView
      style={[ui.screen, { backgroundColor: C.bg }]}
      contentContainerStyle={ui.content}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={[ui.title, { color: C.ink }]}>LeetCode Solved</Text>
      <Text style={[ui.subtitle, { color: C.muted }]}>
        Keep your solved LeetCode problems here and import only what you want into your Revision Queue.
      </Text>

      {/* Username Sync Card */}
      <View style={[s.card, { backgroundColor: C.card, borderColor: C.line }]}>
        <Text style={[ui.label, { color: C.muted, marginTop: 0 }]}>SYNC BY LEETCODE USERNAME</Text>
        <View style={s.row}>
          <TextInput
            style={[
              s.input,
              { borderColor: C.inputBorder, color: C.ink, backgroundColor: C.inputBg },
            ]}
            value={username}
            onChangeText={setUsername}
            placeholder="e.g. rahul_dev or profile URL"
            placeholderTextColor={C.muted}
            autoCapitalize="none"
            autoCorrect={false}
            editable={!fetching}
          />
          <Pressable
            style={[s.fetchBtn, { backgroundColor: C.primary }, fetching && { opacity: 0.7 }]}
            onPress={handleFetchSolved}
            disabled={fetching}
          >
            {fetching ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <>
                <RefreshCw size={15} color="#fff" />
                <Text style={s.fetchBtnText}>Fetch</Text>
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

      {/* Catalog Quick-Add Card */}
      <View style={[s.card, { backgroundColor: C.card, borderColor: C.line, zIndex: 10 }]}>
        <Text style={[ui.label, { color: C.muted, marginTop: 0 }]}>
          ADD ALREADY SOLVED PROBLEM TO THIS LIST
        </Text>
        <ProblemAutocomplete
          platform="LeetCode"
          value={catalogQuery}
          onChange={setCatalogQuery}
          onSelect={handlePickFromCatalog}
        />
      </View>

      {/* Toolbar + Bulk Import */}
      {enrichedRows.length > 0 && (
        <View style={s.toolbar}>
          <View style={{ flex: 1 }}>
            <Text style={[s.listCount, { color: C.ink }]}>
              {enrichedRows.length} Solved · {importableRows.length} Ready to Import
            </Text>
          </View>
          {importableRows.length > 0 && (
            <Pressable onPress={toggleSelectAll} hitSlop={6}>
              <Text style={[s.selectAllText, { color: C.primary }]}>
                {allImportableSelected ? 'Deselect all' : 'Select all'}
              </Text>
            </Pressable>
          )}
        </View>
      )}

      {selectedItems.length > 0 && (
        <Pressable
          style={[s.bulkImportBtn, { backgroundColor: C.primary }, importing && { opacity: 0.6 }]}
          onPress={() => importItems(selectedItems)}
          disabled={importing}
        >
          {importing ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={s.bulkImportText}>
              Import Selected to Revision Queue ({selectedItems.length})
            </Text>
          )}
        </Pressable>
      )}

      {/* List */}
      {enrichedRows.length === 0 ? (
        <Empty
          title="No solved problems listed yet"
          body="Fetch from your public LeetCode username or search above to add already-solved problems here before importing to your queue."
        />
      ) : (
        enrichedRows.map(({ item, inQueue }) => {
          const checked = selectedSlugs.has(item.titleSlug);
          const tone =
            item.difficulty === 'Easy'
              ? 'green'
              : item.difficulty === 'Medium'
                ? 'orange'
                : 'red';
          return (
            <Pressable
              key={item.titleSlug}
              onPress={() => !inQueue && toggleSlug(item.titleSlug)}
              style={[
                s.itemCard,
                { backgroundColor: C.card, borderColor: C.line },
                checked && !inQueue && { borderColor: C.primary },
              ]}
            >
              <View style={s.itemTop}>
                {!inQueue ? (
                  <View
                    style={[
                      s.checkbox,
                      { borderColor: C.line, backgroundColor: C.bg },
                      checked && { backgroundColor: C.primary, borderColor: C.primary },
                    ]}
                  >
                    {checked && <Check size={13} color="#fff" strokeWidth={3} />}
                  </View>
                ) : null}
                <View style={{ flex: 1 }}>
                  <Text style={[s.itemTitle, { color: C.ink }]}>{item.title}</Text>
                  <Text style={[s.itemMeta, { color: C.muted }]}>
                    {item.topic} · Solved {item.solvedDate}
                  </Text>
                </View>
                <Pill text={item.difficulty} tone={tone} />
              </View>

              <View style={s.itemBottom}>
                <Pressable
                  onPress={() => Linking.openURL(item.url)}
                  hitSlop={6}
                  style={s.linkWrap}
                >
                  <ExternalLink size={12} color={C.muted} />
                  <Text style={[s.linkText, { color: C.muted }]}>Open problem</Text>
                </Pressable>

                <View style={s.itemActions}>
                  <Pressable
                    onPress={() => removeItem(item.titleSlug)}
                    hitSlop={8}
                    style={[s.iconBtn, { backgroundColor: C.dangerSoft }]}
                    accessibilityLabel={`Remove ${item.title}`}
                  >
                    <Trash2 size={14} color={C.danger} />
                  </Pressable>
                  {inQueue ? (
                    <Pill text="In Queue ✓" tone="green" />
                  ) : (
                    <Pressable
                      onPress={() => importItems([item])}
                      disabled={importing}
                      style={[s.importOneBtn, { backgroundColor: C.soft }]}
                    >
                      <Plus size={14} color={C.primary} />
                      <Text style={[s.importOneText, { color: C.primary }]}>Import</Text>
                    </Pressable>
                  )}
                </View>
              </View>
            </Pressable>
          );
        })
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 15,
    marginTop: 14,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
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
  fetchBtn: {
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  fetchBtnText: {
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
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 20,
    marginBottom: 10,
  },
  listCount: {
    fontSize: 13,
    fontWeight: '800',
  },
  selectAllText: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  bulkImportBtn: {
    minHeight: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  bulkImportText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '800',
  },
  itemCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 15,
    marginBottom: 10,
  },
  itemTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  itemTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    lineHeight: 20,
  },
  itemMeta: {
    fontSize: 11,
    marginTop: 4,
  },
  itemBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
  },
  linkWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  linkText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  itemActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconBtn: {
    padding: 7,
    borderRadius: 8,
  },
  importOneBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 99,
  },
  importOneText: {
    fontSize: 12,
    fontWeight: '800',
  },
});
