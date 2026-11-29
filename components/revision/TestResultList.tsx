import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Check, X } from 'lucide-react-native';
import type { TestResult } from '../../types/compiler';
import { COLORS as C } from '../../constants/topics';

export function TestResultList({ results }: { results: TestResult[] }) {
  return (
    <View style={s.container}>
      {results.map(r => {
        const isPassed = r.passed;
        return (
          <View
            key={r.index}
            style={[
              s.card,
              isPassed ? s.cardPass : s.cardFail,
            ]}
          >
            <View style={s.header}>
              <View style={s.statusRow}>
                {isPassed ? (
                  <View style={[s.iconCircle, { backgroundColor: '#DCFCE7' }]}>
                    <Check size={12} color="#059669" />
                  </View>
                ) : (
                  <View style={[s.iconCircle, { backgroundColor: '#FEE2E2' }]}>
                    <X size={12} color="#DC2626" />
                  </View>
                )}
                <Text
                  style={[
                    s.statusText,
                    { color: isPassed ? '#059669' : '#DC2626' },
                  ]}
                >
                  Test Case {r.index}: {isPassed ? 'Passed' : 'Failed'}
                </Text>
              </View>

              {r.runtimeMs != null && (
                <Text style={s.runtimeText}>{r.runtimeMs} ms</Text>
              )}
            </View>

            {r.input && (
              <View style={s.detailRow}>
                <Text style={s.label}>Input:</Text>
                <Text selectable style={s.codeText}>{r.input}</Text>
              </View>
            )}

            {!isPassed && (
              <View style={s.diffBox}>
                <View style={s.detailRow}>
                  <Text style={[s.label, { color: '#059669' }]}>Expected:</Text>
                  <Text selectable style={[s.codeText, { color: '#059669' }]}>
                    {r.expected ?? '(none)'}
                  </Text>
                </View>
                <View style={s.detailRow}>
                  <Text style={[s.label, { color: '#DC2626' }]}>Received:</Text>
                  <Text selectable style={[s.codeText, { color: '#DC2626' }]}>
                    {r.actual || '(no output / undefined)'}
                  </Text>
                </View>
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  container: {
    gap: 8,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 10,
    borderWidth: 1,
  },
  cardPass: {
    borderColor: '#BBF7D0',
    backgroundColor: '#F9FEFB',
  },
  cardFail: {
    borderColor: '#FECACA',
    backgroundColor: '#FFF8F8',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 6,
  },
  statusText: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  runtimeText: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '600',
  },
  detailRow: {
    marginTop: 4,
  },
  label: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#64748B',
    marginBottom: 2,
  },
  codeText: {
    fontFamily: 'monospace',
    fontSize: 11,
    color: '#1E293B',
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 4,
  },
  diffBox: {
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
});
