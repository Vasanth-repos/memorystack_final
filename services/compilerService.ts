import { invokeEdge } from '../lib/edgeFunctions';
import { isSupabaseConfigured } from '../lib/supabase';
import { useStore } from '../store/useStore';
import { cacheRevisionContext, getCachedRevisionContext } from './revisionCache';
import { buildLocalRevisionContext, getPracticeProblemJudgeData } from './revisionService';
import { evaluateCodeSubmission, parseTestInputs } from '../lib/codeEvaluator';
import { analyzeComplexity } from '../lib/complexityAnalyzer';
import {
  callCompilerEngineRunTests,
  getCompilerEngineApiKey,
  getCompilerEngineUrl,
  inferFunctionMetaFromStarter,
  isCoreSupportedLanguage,
} from '../lib/compilerEngineClient';
import type { RunCodeRequest, SubmissionResponse } from '../types/compiler';

function canUseCloudCompiler(): boolean {
  const user = useStore.getState().user;
  return isSupabaseConfigured && Boolean(user) && user?.provider !== 'guest';
}

function tryParseExpectedValue(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    return JSON.parse(trimmed);
  } catch {
    if (trimmed === 'True') return true;
    if (trimmed === 'False') return false;
    return trimmed;
  }
}

function mapCheckerMode(checkerType?: string): 'exact' | 'json' | 'tokens' | 'float' {
  if (checkerType === 'float_tolerance') return 'float';
  if (checkerType === 'token') return 'tokens';
  if (checkerType === 'exact') return 'exact';
  return 'json';
}

function prepareEngineTests(
  tests: Array<{ input: string; expectedOutput: string }>,
  pythonStarter?: string
) {
  const prepared = tests.map(t => ({
    input: t.input,
    expectedOutput: t.expectedOutput,
    parsedInputs: parseTestInputs(t.input),
    parsedExpected: tryParseExpectedValue(t.expectedOutput),
  }));
  const first = prepared[0];
  const functionMeta = inferFunctionMetaFromStarter(
    pythonStarter,
    first?.parsedInputs,
    first?.parsedExpected
  );
  return { prepared, functionMeta };
}

async function tryRemoteCompilerEngine(
  input: RunCodeRequest,
  judgeData: ReturnType<typeof getPracticeProblemJudgeData>,
  tests: Array<{ input: string; expectedOutput: string }>,
  mode: 'run' | 'submit'
): Promise<SubmissionResponse | null> {
  const baseUrl = getCompilerEngineUrl();
  if (!baseUrl) return null;

  const { prepared, functionMeta } = prepareEngineTests(tests, judgeData.starterCode?.python);
  if (functionMeta && input.language === 'cpp' && judgeData.starterCode?.cpp?.includes('class Solution')) {
    functionMeta.callStyle = 'method';
  }
  const res = await callCompilerEngineRunTests({
    baseUrl,
    apiKey: getCompilerEngineApiKey(),
    language: input.language,
    sourceCode: input.sourceCode,
    problemId: judgeData.id,
    comparisonMode: functionMeta ? mapCheckerMode(judgeData.checkerType) : 'tokens',
    unordered: /unordered|any order/i.test(`${judgeData.title ?? ''} ${judgeData.statement ?? ''}`),
    functionMeta,
    tests: prepared.map(t => ({ ...t, isHidden: mode === 'submit' })),
    mode,
    timeoutMs: 30000,
  });

  res.complexity = analyzeComplexity(
    input.sourceCode,
    input.language,
    judgeData.expectedTimeComplexity || 'O(n)',
    judgeData.expectedSpaceComplexity || 'O(1)',
    res.runtimeMs ?? 0
  );
  return res;
}

function engineUnavailableResponse(
  language: RunCodeRequest['language'],
  testsTotal: number,
  reason: string
): SubmissionResponse {
  return {
    submissionId: `err-${Date.now()}`,
    status: 'internal_error',
    testsPassed: 0,
    testsTotal,
    compilerOutput: reason,
    failureSummary: `Real compiler execution is required for ${language}.`,
  };
}

export async function runSampleTests(input: RunCodeRequest): Promise<SubmissionResponse> {
  const judgeData = getPracticeProblemJudgeData(input.practiceProblemId, input.revisionId);
  const sampleTests =
    judgeData.visibleTests && judgeData.visibleTests.length > 0
      ? judgeData.visibleTests
      : [
          { input: 'Sample 1', expectedOutput: 'Valid output' },
          { input: 'Sample 2', expectedOutput: 'Valid output' },
        ];

  // 1. Prefer standalone multi-language Judge0 compiler engine when configured
  if (getCompilerEngineUrl()) {
    try {
      const engineRes = await tryRemoteCompilerEngine(input, judgeData, sampleTests, 'run');
      if (engineRes) return engineRes;
    } catch (err) {
      if (!isCoreSupportedLanguage(input.language)) {
        return engineUnavailableResponse(
          input.language,
          sampleTests.length,
          err instanceof Error ? err.message : 'Compiler engine is unreachable.'
        );
      }
      // Core 3 languages fall through to Supabase Edge / local fallback below
    }
  } else if (!isCoreSupportedLanguage(input.language)) {
    return engineUnavailableResponse(
      input.language,
      sampleTests.length,
      `Set EXPO_PUBLIC_COMPILER_API_URL to run ${input.language} code on the Judge0 compiler engine.`
    );
  }

  // 2. Existing Supabase Edge Function path (core 3 languages)
  if (canUseCloudCompiler() && isCoreSupportedLanguage(input.language)) {
    try {
      const res = await invokeEdge<SubmissionResponse>('run-code', input, 25000);
      if (res && res.submissionId) return res;
    } catch {
      // Fallback to local test execution engine
    }
  }

  // 3. Existing local test execution fallback (offline / guest mode for core 3 languages)
  const evalResult = evaluateCodeSubmission({
    language: input.language,
    sourceCode: input.sourceCode,
    tests: sampleTests,
    checkerType: judgeData.checkerType || 'trimmed',
    problemContext: `${judgeData.title ?? ''} ${judgeData.statement ?? ''}`,
  });

  const complexity = analyzeComplexity(
    input.sourceCode,
    input.language,
    judgeData.expectedTimeComplexity || 'O(n)',
    judgeData.expectedSpaceComplexity || 'O(1)',
    evalResult.runtimeMs
  );

  return {
    submissionId: `run-${Date.now()}`,
    status: evalResult.status,
    testsPassed: evalResult.testsPassed,
    testsTotal: evalResult.testsTotal,
    runtimeMs: evalResult.runtimeMs,
    memoryKb: evalResult.memoryKb,
    compilerOutput: evalResult.compilerOutput,
    failureSummary: evalResult.failureSummary,
    visibleResults: evalResult.results,
    complexity,
  };
}

async function recordAcceptedSubmission(
  input: RunCodeRequest,
  res: SubmissionResponse,
  activeUserId: string
): Promise<SubmissionResponse> {
  const score =
    res.score ??
    (res.complexity?.isOptimalTime && res.complexity?.isOptimalSpace ? 100 : 90);

  useStore.getState().completeRevision(input.revisionId, {
    score,
    timeTaken: Math.max(1, Math.round((res.runtimeMs ?? 1000) / 1000)),
    attempts: 1,
    timeComplexity: res.complexity?.detectedTimeComplexity ?? 'O(n)',
    spaceComplexity: res.complexity?.detectedSpaceComplexity ?? 'O(1)',
  });

  if (canUseCloudCompiler()) {
    useStore.getState().enqueuePendingSync({
      kind: 'complete_revision',
      payload: {
        revisionId: input.revisionId,
        practiceProblemId: input.practiceProblemId,
        language: isCoreSupportedLanguage(input.language) ? input.language : 'python',
        sourceCode: input.sourceCode,
      },
    });
  }

  let context = await getCachedRevisionContext(input.revisionId, activeUserId);
  if (!context) {
    context = buildLocalRevisionContext(input.revisionId);
  }
  context.revision.status = 'completed';
  context.revision.verificationStatus = 'passed';
  context.revision.score = score;
  await cacheRevisionContext(input.revisionId, context, activeUserId);

  return { ...res, score };
}

export async function submitSolution(input: RunCodeRequest): Promise<SubmissionResponse> {
  const activeUserId = useStore.getState().user?.id || 'anonymous';
  const judgeData = getPracticeProblemJudgeData(input.practiceProblemId, input.revisionId);
  const hiddenTests =
    judgeData.hiddenTests && judgeData.hiddenTests.length > 0
      ? judgeData.hiddenTests
      : [
          { input: 'Test 1', expectedOutput: 'Valid' },
          { input: 'Test 2', expectedOutput: 'Valid' },
          { input: 'Test 3', expectedOutput: 'Valid' },
        ];

  // 1. Prefer standalone multi-language Judge0 compiler engine when configured
  if (getCompilerEngineUrl()) {
    try {
      const engineRes = await tryRemoteCompilerEngine(input, judgeData, hiddenTests, 'submit');
      if (engineRes) {
        if (engineRes.status === 'accepted') {
          return recordAcceptedSubmission(input, engineRes, activeUserId);
        }
        return engineRes;
      }
    } catch (err) {
      if (!isCoreSupportedLanguage(input.language)) {
        return engineUnavailableResponse(
          input.language,
          hiddenTests.length,
          err instanceof Error ? err.message : 'Compiler engine is unreachable.'
        );
      }
    }
  } else if (!isCoreSupportedLanguage(input.language)) {
    return engineUnavailableResponse(
      input.language,
      hiddenTests.length,
      `Set EXPO_PUBLIC_COMPILER_API_URL to submit ${input.language} code on the Judge0 compiler engine.`
    );
  }

  // 2. Existing Supabase Edge Function path (core 3 languages)
  if (canUseCloudCompiler() && isCoreSupportedLanguage(input.language)) {
    try {
      const res = await invokeEdge<SubmissionResponse>('submit-solution', input, 25000);
      if (res && res.submissionId) {
        if (res.status === 'accepted') {
          const score = res.score ?? 100;
          useStore.getState().completeRevision(input.revisionId, {
            score,
            timeTaken: Math.max(1, Math.round((res.runtimeMs ?? 1000) / 1000)),
            attempts: 1,
            timeComplexity: res.complexity?.detectedTimeComplexity ?? 'O(n)',
            spaceComplexity: res.complexity?.detectedSpaceComplexity ?? 'O(1)',
          });
        }
        return res;
      }
    } catch {
      // Fallback to local submission evaluator
    }
  }

  // 3. Existing local submission evaluator fallback (core 3 languages)
  const evalResult = evaluateCodeSubmission({
    language: input.language,
    sourceCode: input.sourceCode,
    tests: hiddenTests,
    checkerType: judgeData.checkerType || 'trimmed',
    problemContext: `${judgeData.title ?? ''} ${judgeData.statement ?? ''}`,
  });

  const complexity = analyzeComplexity(
    input.sourceCode,
    input.language,
    judgeData.expectedTimeComplexity || 'O(n)',
    judgeData.expectedSpaceComplexity || 'O(1)',
    evalResult.runtimeMs
  );

  if (evalResult.status !== 'accepted') {
    return {
      submissionId: `submit-${Date.now()}`,
      status: evalResult.status,
      testsPassed: evalResult.testsPassed,
      testsTotal: evalResult.testsTotal,
      runtimeMs: evalResult.runtimeMs,
      memoryKb: evalResult.memoryKb,
      compilerOutput: evalResult.compilerOutput,
      failureSummary: evalResult.failureSummary || 'One or more hidden test cases failed.',
      visibleResults: evalResult.results,
      complexity,
    };
  }

  return recordAcceptedSubmission(
    input,
    {
      submissionId: `submit-${Date.now()}`,
      status: 'accepted',
      testsPassed: evalResult.testsPassed,
      testsTotal: evalResult.testsTotal,
      runtimeMs: evalResult.runtimeMs,
      memoryKb: evalResult.memoryKb,
      compilerOutput:
        `All ${evalResult.testsTotal} hidden test cases passed successfully!\n` +
        evalResult.compilerOutput,
      complexity,
    },
    activeUserId
  );
}
