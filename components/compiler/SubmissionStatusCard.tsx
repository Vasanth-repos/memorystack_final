import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CheckCircle2, XCircle, AlertTriangle, Zap, Cpu, HardDrive } from 'lucide-react-native';
import type { SubmissionResponse } from '../../types/compiler';
import { TestResultList } from '../revision/TestResultList';
import { COLORS as C } from '../../constants/topics';

export function SubmissionStatusCard({ result }: { result: SubmissionResponse }) {
  const isAccepted = result.status === 'accepted';
  const statusTitle = result.status.replaceAll('_', ' ').toUpperCase();
  const complexity = result.complexity;

  return (
    <View style={[s.wrap, isAccepted ? s.wrapSuccess : s.wrapFailure]}>
      {/* Header Row */}
      <View style={s.headerRow}>
        <View style={s.statusBadgeRow}>
          {isAccepted ? (
            <CheckCircle2 size={20} color={C.success} style={{ marginRight: 6 }} />
          ) : (
            <XCircle size={20} color={C.danger} style={{ marginRight: 6 }} />
          )}
          <Text style={[s.title, { color: isAccepted ? C.success : C.danger }]}>
            {statusTitle}
          </Text>
        </View>

        <Text style={s.metaText}>
          {result.testsPassed}/{result.testsTotal} Passed
          {result.runtimeMs != null ? ` · ${result.runtimeMs}ms` : ''}
        </Text>
      </View>

      {/* Complexity Verification Card */}
      {complexity && (
        <View style={s.complexityCard}>
          <View style={s.complexityHeader}>
            <Zap size={15} color={C.primary} style={{ marginRight: 6 }} />
            <Text style={s.complexityHeading}>COMPLEXITY VERIFICATION</Text>
          </View>

          <View style={s.metricsRow}>
            {/* Time Complexity */}
            <View style={s.metricItem}>
              <View style={s.metricLabelRow}>
                <Cpu size={13} color="#64748B" style={{ marginRight: 4 }} />
                <Text style={s.metricLabel}>Time:</Text>
                <Text style={s.metricValue}>{complexity.detectedTimeComplexity}</Text>
              </View>
              <View
                style={[
                  s.tag,
                  complexity.isOptimalTime ? s.tagGreen : s.tagYellow,
                ]}
              >
                <Text
                  style={[
                    s.tagText,
                    { color: complexity.isOptimalTime ? '#059669' : '#D97706' },
                  ]}
                >
                  {complexity.isOptimalTime ? 'Optimal' : `Target: ${complexity.expectedTimeComplexity}`}
                </Text>
              </View>
            </View>

            {/* Space Complexity */}
            <View style={s.metricItem}>
              <View style={s.metricLabelRow}>
                <HardDrive size={13} color="#64748B" style={{ marginRight: 4 }} />
                <Text style={s.metricLabel}>Space:</Text>
                <Text style={s.metricValue}>{complexity.detectedSpaceComplexity}</Text>
              </View>
              <View
                style={[
                  s.tag,
                  complexity.isOptimalSpace ? s.tagGreen : s.tagYellow,
                ]}
              >
                <Text
                  style={[
                    s.tagText,
                    { color: complexity.isOptimalSpace ? '#059669' : '#D97706' },
                  ]}
                >
                  {complexity.isOptimalSpace ? 'Optimal' : `Target: ${complexity.expectedSpaceComplexity}`}
                </Text>
              </View>
            </View>
          </View>

          {/* Feedback Tip */}
          <Text style={s.feedbackText}>
            {complexity.timeComplexityFeedback}
          </Text>
        </View>
      )}

      {/* Failure Summary */}
      {result.failureSummary && (
        <View style={s.errorBox}>
          <AlertTriangle size={15} color={C.danger} style={{ marginRight: 6, marginTop: 2 }} />
          <Text style={s.errorText}>{result.failureSummary}</Text>
        </View>
      )}

      {/* Compiler Logs */}
      {result.compilerOutput && (
        <View style={s.logsContainer}>
          <Text style={s.logsHeader}>Compiler / Test Output</Text>
          <Text selectable style={s.output}>
            {result.compilerOutput}
          </Text>
        </View>
      )}

      {/* Test Result List */}
      {result.visibleResults && result.visibleResults.length > 0 && (
        <View style={{ marginTop: 12 }}>
          <Text style={s.testListHeader}>Test Cases Breakdown</Text>
          <TestResultList results={result.visibleResults} />
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: {
    backgroundColor: '#fff',
    borderWidth: 1.5,
    borderRadius: 14,
    padding: 16,
    marginTop: 16,
    marginBottom: 24,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  wrapSuccess: {
    borderColor: '#86EFAC',
    backgroundColor: '#F0FDF4',
  },
  wrapFailure: {
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  statusBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  title: {
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  metaText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
  },
  complexityCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    padding: 12,
    marginTop: 6,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  complexityHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  complexityHeading: {
    fontSize: 11,
    fontWeight: '800',
    color: C.primary,
    letterSpacing: 0.8,
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 8,
  },
  metricItem: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  metricLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  metricLabel: {
    fontSize: 11.5,
    color: '#64748B',
    marginRight: 4,
  },
  metricValue: {
    fontSize: 13,
    fontWeight: '800',
    color: C.ink,
  },
  tag: {
    alignSelf: 'flex-start',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  tagGreen: {
    backgroundColor: '#DCFCE7',
  },
  tagYellow: {
    backgroundColor: '#FEF3C7',
  },
  tagText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  feedbackText: {
    fontSize: 12,
    color: '#475569',
    lineHeight: 17,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#FEE2E2',
    padding: 10,
    borderRadius: 8,
    marginBottom: 12,
  },
  errorText: {
    flex: 1,
    fontSize: 12.5,
    color: '#B91C1C',
    fontWeight: '600',
    lineHeight: 18,
  },
  logsContainer: {
    backgroundColor: '#0F172A',
    borderRadius: 8,
    padding: 12,
    marginTop: 8,
  },
  logsHeader: {
    color: '#94A3B8',
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginBottom: 6,
    textTransform: 'uppercase',
  },
  output: {
    fontFamily: 'monospace',
    fontSize: 11.5,
    color: '#E2E8F0',
    lineHeight: 18,
  },
  testListHeader: {
    fontSize: 12,
    fontWeight: '800',
    color: '#334155',
    marginBottom: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
});
