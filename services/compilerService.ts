import { invokeEdge } from '../lib/edgeFunctions';
import { isSupabaseConfigured } from '../lib/supabase';
import { useStore } from '../store/useStore';
import { cacheRevisionContext, getCachedRevisionContext } from './revisionCache';
import { buildLocalRevisionContext, getPracticeProblemJudgeData } from './revisionService';
import { evaluateCodeSubmission } from '../lib/codeEvaluator';
import { analyzeComplexity } from '../lib/complexityAnalyzer';
import type { RunCodeRequest, SubmissionResponse } from '../types/compiler';

function canUseCloudCompiler(): boolean {
  const user = useStore.getState().user;
  return isSupabaseConfigured && Boolean(user) && user?.provider !== 'guest';
}

export async function runSampleTests(input: RunCodeRequest): Promise<SubmissionResponse> {
  if (canUseCloudCompiler()) {
    try {
      const res = await invokeEdge<SubmissionResponse>('run-code', input, 25000);
      if (res && res.submissionId) return res;
    } catch {
      // Fallback to local test execution engine
    }
  }

  const judgeData = getPracticeProblemJudgeData(input.practiceProblemId, input.revisionId);
  const sampleTests =
    judgeData.visibleTests && judgeData.visibleTests.length > 0
      ? judgeData.visibleTests
      : [
          { input: 'Sample 1', expectedOutput: 'Valid output' },
          { input: 'Sample 2', expectedOutput: 'Valid output' },
        ];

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

export async function submitSolution(input: RunCodeRequest): Promise<SubmissionResponse> {
  const activeUserId = useStore.getState().user?.id || 'anonymous';

  if (canUseCloudCompiler()) {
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

  const judgeData = getPracticeProblemJudgeData(input.practiceProblemId, input.revisionId);
  const hiddenTests =
    judgeData.hiddenTests && judgeData.hiddenTests.length > 0
      ? judgeData.hiddenTests
      : [
          { input: 'Test 1', expectedOutput: 'Valid' },
          { input: 'Test 2', expectedOutput: 'Valid' },
          { input: 'Test 3', expectedOutput: 'Valid' },
        ];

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

  const score = complexity.isOptimalTime && complexity.isOptimalSpace ? 100 : 90;

  useStore.getState().completeRevision(input.revisionId, {
    score,
    timeTaken: Math.max(1, Math.round(evalResult.runtimeMs / 1000)),
    attempts: 1,
    timeComplexity: complexity.detectedTimeComplexity,
    spaceComplexity: complexity.detectedSpaceComplexity,
  });

  if (canUseCloudCompiler()) {
    useStore.getState().enqueuePendingSync({
      kind: 'complete_revision',
      payload: {
        revisionId: input.revisionId,
        practiceProblemId: input.practiceProblemId,
        language: input.language,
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

  return {
    submissionId: `submit-${Date.now()}`,
    status: 'accepted',
    testsPassed: evalResult.testsPassed,
    testsTotal: evalResult.testsTotal,
    runtimeMs: evalResult.runtimeMs,
    memoryKb: evalResult.memoryKb,
    compilerOutput:
      `All ${evalResult.testsTotal} hidden test cases passed successfully!\n` +
      evalResult.compilerOutput,
    score,
    complexity,
  };
}
