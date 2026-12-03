import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Check, X } from 'lucide-react-native';
import { COLORS as C } from '../../constants/topics';
import type { LeetCodeSyncCandidate } from '../../services/leetcodeSyncService';
import { Pill } from '../UI';

interface LeetCodePreviewModalProps {
  visible: boolean;
  candidates: LeetCodeSyncCandidate[];
  saving: boolean;
  onClose: () => void;
  onAppend: (selected: LeetCodeSyncCandidate[]) => void;
}

export function LeetCodePreviewModal({
  visible,
  candidates,
  saving,
  onClose,
  onAppend,
}: LeetCodePreviewModalProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (visible) {
      setSelectedIds(new Set(candidates.map(c => c.id)));
    }
  }, [visible, candidates]);

  const toggle = (id: string) => {
    if (saving) return;
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allSelected = candidates.length > 0 && selectedIds.size === candidates.length;
  const toggleAll = () => {
    if (saving) return;
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(candidates.map(c => c.id)));
    }
  };

  const selectedItems = candidates.filter(c => selectedIds.has(c.id));
  const heading = `${candidates.length} New Accepted ${
    candidates.length === 1 ? 'Problem' : 'Problems'
  } Found`;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={s.backdrop}>
        <View style={s.sheet}>
          <View style={s.header}>
            <View style={{ flex: 1 }}>
              <Text style={s.title}>{heading}</Text>
              <Text style={s.subtitle}>
                Select problems to schedule for spaced repetition (code stays optional).
              </Text>
            </View>
            <Pressable onPress={onClose} disabled={saving} style={s.closeBtn} hitSlop={8}>
              <X size={20} color={C.muted} />
            </Pressable>
          </View>

          <View style={s.toolbar}>
            <Text style={s.countText}>
              {selectedItems.length} of {candidates.length} selected
            </Text>
            <Pressable onPress={toggleAll} disabled={saving} hitSlop={6}>
              <Text style={s.toggleAllText}>{allSelected ? 'Deselect all' : 'Select all'}</Text>
            </Pressable>
          </View>

          <ScrollView style={s.list} contentContainerStyle={{ paddingBottom: 12 }}>
            {candidates.map(item => {
              const checked = selectedIds.has(item.id);
              const tone =
                item.difficulty === 'Easy'
                  ? 'green'
                  : item.difficulty === 'Medium'
                    ? 'orange'
                    : 'red';
              return (
                <Pressable
                  key={item.id}
                  onPress={() => toggle(item.id)}
                  style={[s.row, checked && s.rowChecked]}
                >
                  <View style={[s.checkbox, checked && s.checkboxActive]}>
                    {checked && <Check size={14} color="#fff" strokeWidth={3} />}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.itemTitle} numberOfLines={2}>
                      {item.title}
                    </Text>
                    <Text style={s.itemMeta}>
                      {item.topic} · Solved {item.solvedDate}
                    </Text>
                  </View>
                  <Pill text={item.difficulty} tone={tone} />
                </Pressable>
              );
            })}
          </ScrollView>

          <View style={s.footer}>
            <Pressable
              onPress={() => onAppend(selectedItems)}
              disabled={saving || selectedItems.length === 0}
              style={[
                s.appendBtn,
                (saving || selectedItems.length === 0) && s.appendBtnDisabled,
              ]}
            >
              {saving ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={s.appendBtnText}>
                  Append to Stack ({selectedItems.length})
                </Text>
              )}
            </Pressable>
            <Pressable onPress={onClose} disabled={saving} style={s.cancelBtn}>
              <Text style={s.cancelBtnText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '85%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  title: {
    fontSize: 18,
    fontWeight: '900',
    color: C.ink,
  },
  subtitle: {
    fontSize: 12,
    color: C.muted,
    marginTop: 4,
    lineHeight: 17,
  },
  closeBtn: {
    padding: 4,
  },
  toolbar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 14,
    marginBottom: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: C.line,
  },
  countText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.muted,
  },
  toggleAllText: {
    fontSize: 12,
    fontWeight: '800',
    color: C.primary,
  },
  list: {
    maxHeight: 360,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: '#fff',
    marginBottom: 8,
  },
  rowChecked: {
    borderColor: C.primary,
    backgroundColor: '#F8FAFF',
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
  checkboxActive: {
    backgroundColor: C.primary,
    borderColor: C.primary,
  },
  itemTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: C.ink,
  },
  itemMeta: {
    fontSize: 11,
    color: C.muted,
    marginTop: 3,
  },
  footer: {
    gap: 8,
    marginTop: 10,
  },
  appendBtn: {
    minHeight: 50,
    borderRadius: 12,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  appendBtnDisabled: {
    opacity: 0.5,
  },
  appendBtnText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '800',
  },
  cancelBtn: {
    minHeight: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    color: C.muted,
    fontSize: 14,
    fontWeight: '700',
  },
});
