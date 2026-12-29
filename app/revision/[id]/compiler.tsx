import NetInfo from '@react-native-community/netinfo';
import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { ChevronDown, ChevronUp, BookOpen, Play, Send } from 'lucide-react-native';
import type { CompilerLanguage } from '../../../types/problem';
import { getCompilerStarterCode } from '../../../lib/compilerEngineClient';
import type { SubmissionResponse } from '../../../types/compiler';
import { Button, Pill, ui } from '../../../components/UI';
import { LanguageSelector } from '../../../components/compiler/LanguageSelector';
import { LightweightCodeEditor } from '../../../components/compiler/LightweightCodeEditor';
import { SubmissionStatusCard } from '../../../components/compiler/SubmissionStatusCard';
import { RevisionProgressHeader } from '../../../components/revision/RevisionProgressHeader';
import { LoadingState } from '../../../components/common/LoadingState';
import { ErrorState } from '../../../components/common/ErrorState';
import { usePracticeProblem } from '../../../hooks/usePracticeProblem';
import { useCodeDraft } from '../../../hooks/useCodeDraft';
import { runSampleTests, submitSolution } from '../../../services/compilerService';
import { COLORS as C } from '../../../constants/topics';
import { useThemeColors } from '../../../constants/theme';

export default function Compiler() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const nav = useNavigation();
  const { data, loading, error, retry } = usePracticeProblem(id);
  const { C: T } = useThemeColors();
  const [language, setLanguage] = useState<CompilerLanguage>('python');
  const [busy, setBusy] = useState(false);
  const [showProblemDetail, setShowProblemDetail] = useState(false);
  const [result, setResult] = useState<SubmissionResponse>();
  const scrollRef = useRef<ScrollView>(null);
  const starterForLanguage = getCompilerStarterCode(language, data?.starterCode);
  const { source, setSource } = useCodeDraft(id, language, starterForLanguage);

  useEffect(() => {
    const warn = () => {
      if (!source.trim()) return false;
      Alert.alert('Leave compiler?', 'Your draft is saved on this device.');
      return false;
    };
    const back = BackHandler.addEventListener('hardwareBackPress', warn);
    const unsub = nav.addListener('beforeRemove', e => {
      if (busy) e.preventDefault();
    });
    return () => {
      back.remove();
      unsub();
    };
  }, [source, busy, nav]);

  if (loading) return <LoadingState label="Loading compiler & problem environment..." />;
  if (error || !data) return <ErrorState message={error ?? 'Compiler unavailable.'} onRetry={retry} />;

  const execute = async (mode: 'run' | 'submit') => {
    setBusy(true);
    setResult(undefined);
    try {
      const fn = mode === 'run' ? runSampleTests : submitSolution;
      const r = await fn({
        revisionId: id,
        practiceProblemId: data.id,
        language,
        sourceCode: source,
      });
      setResult(r);
      if (mode === 'submit' && r.status === 'accepted') {
        router.replace({
          pathname: '/revision/[id]/result',
          params: {
            id,
            submissionId: r.submissionId,
            score: String(r.score ?? 100),
            tests: String(r.testsTotal),
            timeComplexity: r.complexity?.detectedTimeComplexity ?? 'O(n)',
            spaceComplexity: r.complexity?.detectedSpaceComplexity ?? 'O(1)',
          },
        });
      }
    } catch (e) {
      Alert.alert('Execution note', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={{ flex: 1, backgroundColor: T.bg }}
    >
      <ScrollView
        ref={scrollRef}
        style={[ui.screen, { backgroundColor: T.bg }]}
        contentContainerStyle={[ui.content, { paddingBottom: 60 }]}
        keyboardShouldPersistTaps="handled"
      >
        <RevisionProgressHeader step={3} />

        {/* Problem Header */}
        <View style={s.problemHeader}>
          <View style={s.titleRow}>
            <Text style={[s.problemTitle, { color: T.ink }]}>{data.title}</Text>
            <Pill text={data.difficulty} tone={data.difficulty === 'Easy' ? 'green' : data.difficulty === 'Medium' ? 'orange' : 'purple'} />
          </View>
          <Text style={[s.topicTag, { color: T.primary }]}>
            {data.topic}{data.pattern ? ` · ${data.pattern}` : ''}
          </Text>
        </View>

        {/* Quick Problem Sheet Toggle */}
        <Pressable
          style={[s.accordionToggle, { backgroundColor: T.card, borderColor: T.line }]}
          onPress={() => setShowProblemDetail(!showProblemDetail)}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <BookOpen size={16} color={T.primary} style={{ marginRight: 8 }} />
            <Text style={[s.accordionTitle, { color: T.ink }]}>
              {showProblemDetail ? 'Hide Problem Statement & Examples' : 'View Problem Statement & Examples'}
            </Text>
          </View>
          {showProblemDetail ? (
            <ChevronUp size={18} color={T.muted} />
          ) : (
            <ChevronDown size={18} color={T.muted} />
          )}
        </Pressable>

        {showProblemDetail && (
          <View style={[s.problemDetailBox, { backgroundColor: T.card, borderColor: T.line }]}>
            <Text style={[s.statementText, { color: T.ink }]}>{data.statement}</Text>

            {data.constraints && data.constraints.length > 0 && (
              <View style={{ marginTop: 12 }}>
                <Text style={[s.sectionLabel, { color: T.muted }]}>Constraints:</Text>
                {data.constraints.map((c, i) => (
                  <Text key={i} style={[s.constraintItem, { color: T.muted }]}>• {c}</Text>
                ))}
              </View>
            )}

            {data.examples && data.examples.length > 0 && (
              <View style={{ marginTop: 12 }}>
                <Text style={[s.sectionLabel, { color: T.muted }]}>Examples:</Text>
                {data.examples.map((ex, i) => (
                  <View key={i} style={[s.exampleCard, { backgroundColor: T.bg, borderColor: T.line }]}>
                    <Text style={[s.exampleText, { color: T.ink }]}><Text style={{ fontWeight: '700' }}>Input: </Text>{ex.input}</Text>
                    <Text style={[s.exampleText, { color: T.ink }]}><Text style={{ fontWeight: '700' }}>Output: </Text>{ex.output}</Text>
                    {ex.explanation && (
                      <Text style={[s.exampleExplanation, { color: T.muted }]}>{ex.explanation}</Text>
                    )}
                  </View>
                ))}
              </View>
            )}
          </View>
        )}

        {/* Language Selector */}
        <LanguageSelector
          extended
          value={language}
          onChange={l => {
            setLanguage(l);
            setSource(getCompilerStarterCode(l, data?.starterCode));
          }}
        />

        {/* Code Editor */}
        <LightweightCodeEditor
          value={source}
          language={language}
          onChange={setSource}
          onFocusEditor={() => {
            setTimeout(() => scrollRef.current?.scrollTo({ y: 210, animated: true }), 120);
          }}
          onReset={() => setSource(getCompilerStarterCode(language, data?.starterCode))}
        />

        {/* Action Buttons */}
        <View style={s.actionRow}>
          <View style={{ flex: 1 }}>
            <Button
              outline
              title={busy ? 'Testing...' : '▶ Run Sample Tests'}
              disabled={busy || !source.trim()}
              onPress={() => execute('run')}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              title={busy ? 'Verifying...' : '✓ Submit Solution'}
              disabled={busy || !source.trim()}
              onPress={() => execute('submit')}
            />
          </View>
        </View>

        {/* Verified Result Card */}
        {result && <SubmissionStatusCard result={result} />}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  problemHeader: {
    marginBottom: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  problemTitle: {
    flex: 1,
    fontSize: 20,
    fontWeight: '800',
    color: C.ink,
    marginRight: 8,
  },
  topicTag: {
    fontSize: 12.5,
    fontWeight: '700',
    color: C.primary,
    marginTop: 4,
  },
  accordionToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fff',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.line,
    marginTop: 8,
    marginBottom: 8,
  },
  accordionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: C.ink,
  },
  problemDetailBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 10,
  },
  statementText: {
    fontSize: 13.5,
    color: C.ink,
    lineHeight: 20,
  },
  sectionLabel: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#475569',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  constraintItem: {
    fontSize: 12,
    color: '#64748B',
    lineHeight: 18,
  },
  exampleCard: {
    backgroundColor: '#F8FAFC',
    padding: 10,
    borderRadius: 8,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  exampleText: {
    fontFamily: 'monospace',
    fontSize: 11.5,
    color: '#1E293B',
    lineHeight: 17,
  },
  exampleExplanation: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 4,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
    marginBottom: 12,
  },
});
