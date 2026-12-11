import { invokeEdge } from '../lib/edgeFunctions';
import { isSupabaseConfigured } from '../lib/supabase';
import { todayInTimeZone } from '../lib/dateOnly';
import { useStore } from '../store/useStore';
import type { PracticeProblem, PreviousSolutionSnapshot, RevisionContext } from '../types/revision';
import type { SupportedLanguage } from '../types/problem';
import { getCachedRevisionContext } from './revisionCache';
import { findLeetCodeDetail } from '../lib/leetcodeDetailsLookup';
import {
  generateSimilarTopicPracticeProblem,
  type PracticeProblemWithJudge,
} from './practiceProblemGenerator';

// In-memory caches scoped strictly by userId + id so switching users never leaks problems
const practiceProblemCache = new Map<string, PracticeProblemWithJudge>();
const revisionContextCache = new Map<string, RevisionContext>();
const MAX_MEMORY_CACHE_ENTRIES = 200;

export function clearRevisionMemoryCache(): void {
  practiceProblemCache.clear();
  revisionContextCache.clear();
}

function cacheRevisionContextInMemory(userId: string, revisionId: string, ctx: RevisionContext) {
  if (revisionContextCache.size >= MAX_MEMORY_CACHE_ENTRIES) {
    revisionContextCache.clear();
  }
  revisionContextCache.set(`${userId}:${revisionId}`, ctx);
}

function getActiveUserId(): string {
  return useStore.getState().user?.id || 'anonymous';
}

function canCallAuthenticatedCloud(): boolean {
  const user = useStore.getState().user;
  return isSupabaseConfigured && Boolean(user) && user?.provider !== 'guest';
}

function cachePracticeProblem(userId: string, revisionId: string, item: PracticeProblemWithJudge) {
  if (practiceProblemCache.size >= MAX_MEMORY_CACHE_ENTRIES) {
    practiceProblemCache.clear();
  }
  practiceProblemCache.set(`${userId}:${revisionId}`, item);
  practiceProblemCache.set(`${userId}:${item.id}`, item);
}

function getDemoPreviousSolution(
  name: string,
  topic: string,
  pattern: string
): PreviousSolutionSnapshot {
  if (name.toLowerCase().includes('two sum')) {
    return {
      id: 'snap-two-sum',
      language: 'python',
      sourceCode: `class Solution:\n    def twoSum(self, nums: list[int], target: int) -> list[int]:\n        seen = {}\n        for i, num in enumerate(nums):\n            diff = target - num\n            if diff in seen:\n                return [seen[diff], i]\n            seen[num] = i\n        return []`,
      explanation: 'One-pass hash map storing number to index for O(1) complement lookup.',
      timeComplexity: 'O(n)',
      spaceComplexity: 'O(n)',
      score: 100,
      attempts: 1,
      createdAt: new Date().toISOString(),
    };
  }

  if (name.toLowerCase().includes('course schedule')) {
    return {
      id: 'snap-course-sched',
      language: 'python',
      sourceCode: `class Solution:\n    def canFinish(self, numCourses: int, prerequisites: list[list[int]]) -> bool:\n        adj = [[] for _ in range(numCourses)]\n        indegree = [0] * numCourses\n        for dest, src in prerequisites:\n            adj[src].append(dest)\n            indegree[dest] += 1\n        q = [i for i in range(numCourses) if indegree[i] == 0]\n        visited = 0\n        while q:\n            curr = q.pop(0)\n            visited += 1\n            for nxt in adj[curr]:\n                indegree[nxt] -= 1\n                if indegree[nxt] == 0:\n                    q.append(nxt)\n        return visited == numCourses`,
      explanation: 'Kahn’s algorithm using indegree array and BFS queue for topological sort cycle detection.',
      timeComplexity: 'O(V + E)',
      spaceComplexity: 'O(V + E)',
      score: 100,
      attempts: 1,
      createdAt: new Date().toISOString(),
    };
  }

  return {
    id: `snap-${Date.now()}`,
    language: 'python',
    sourceCode: `# Previous solution for ${name}\n# Algorithmic pattern: ${pattern || topic}\nclass Solution:\n    def solve(self, *args, **kwargs):\n        # Efficient ${topic} approach\n        pass`,
    explanation: `Solved using ${topic} with ${pattern} approach.`,
    timeComplexity: 'O(n)',
    spaceComplexity: 'O(1)',
    score: 95,
    attempts: 1,
    createdAt: new Date().toISOString(),
  };
}

export function buildLocalRevisionContext(revisionId: string): RevisionContext {
  const state = useStore.getState();
  const uid = state.user?.id || 'anonymous';
  const cachedCtx = revisionContextCache.get(`${uid}:${revisionId}`);

  const rev = state.revisions.find(r => r.id === revisionId);
  const problem = rev ? state.problems.find(p => p.id === rev.problem_id) : undefined;

  if (!rev || !problem) {
    if (cachedCtx) {
      return cachedCtx;
    }
    throw new Error('Revision not found. Please refresh your queue and try again.');
  }

  let prevSolution: PreviousSolutionSnapshot | null = null;

  if (problem.source_code && problem.source_code.trim()) {
    prevSolution = {
      id: `snap-${problem.id}`,
      language: (problem.language as SupportedLanguage) || 'python',
      sourceCode: problem.source_code,
      explanation: problem.explanation || `Original solution recorded for ${problem.name}.`,
      timeComplexity: problem.time_complexity || 'O(n)',
      spaceComplexity: problem.space_complexity || 'O(1)',
      score: 100,
      attempts: 1,
      createdAt: problem.created_at || new Date().toISOString(),
    };
  } else if (uid === 'demo-user' && (problem.id === 'p1' || problem.id === 'p2')) {
    prevSolution = getDemoPreviousSolution(problem.name, problem.topic, problem.pattern);
  }

  const detail = findLeetCodeDetail({ url: problem.url, name: problem.name });

  const context: RevisionContext = {
    revision: {
      id: rev.id,
      revisionNumber: rev.revision_number,
      dueDate: rev.due_date,
      status: rev.status === 'completed' ? 'completed' : 'in_progress',
      verificationStatus: rev.status === 'completed' ? 'passed' : 'reviewed',
      reviewedAt: new Date().toISOString(),
      score: rev.score ?? null,
    },
    originalProblem: {
      id: problem.id,
      name: problem.name,
      platform: problem.platform,
      difficulty: problem.difficulty,
      topic: problem.topic,
      subtopic: problem.subtopic,
      pattern: problem.pattern,
      url: problem.url ?? null,
      userNotes: problem.explanation || 'Original solution saved during study.',
      statement: detail?.st || null,
      referenceSolution: detail?.sol || null,
      referenceExplanation: detail?.exp || null,
    },
    previousSolution: prevSolution,
    practiceProblemId: `practice-${rev.id}`,
  };

  cacheRevisionContextInMemory(uid, revisionId, context);
  return context;
}

function resolveProblemMetaForRevision(
  revisionId: string,
  uid: string,
  fallbackContext?: RevisionContext
) {
  const state = useStore.getState();
  const rev = state.revisions.find(r => r.id === revisionId);
  const storeProblem = rev ? state.problems.find(p => p.id === rev.problem_id) : undefined;
  if (storeProblem) {
    return {
      name: storeProblem.name,
      topic: storeProblem.topic,
      subtopic: storeProblem.subtopic,
      pattern: storeProblem.pattern,
      difficulty: storeProblem.difficulty,
      url: storeProblem.url,
    };
  }

  const ctx = revisionContextCache.get(`${uid}:${revisionId}`) ?? fallbackContext;
  if (ctx?.originalProblem) {
    return {
      name: ctx.originalProblem.name,
      topic: ctx.originalProblem.topic ?? undefined,
      subtopic: ctx.originalProblem.subtopic ?? undefined,
      pattern: ctx.originalProblem.pattern ?? undefined,
      difficulty: ctx.originalProblem.difficulty ?? undefined,
      url: ctx.originalProblem.url ?? undefined,
    };
  }

  return undefined;
}

export function buildLocalPracticeProblem(
  revisionId: string,
  fallbackContext?: RevisionContext
): PracticeProblemWithJudge {
  const uid = getActiveUserId();
  const cacheKey = `${uid}:${revisionId}`;
  const cached = practiceProblemCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const problemMeta = resolveProblemMetaForRevision(revisionId, uid, fallbackContext);
  if (!problemMeta) {
    throw new Error('Could not find the problem for this revision. Please return to the queue and try again.');
  }

  const state = useStore.getState();
  const rev = state.revisions.find(r => r.id === revisionId);
  const generated = generateSimilarTopicPracticeProblem(revisionId, problemMeta, {
    excludeNames: state.problems.map(p => p.name),
    excludeUrls: state.problems.map(p => p.url || '').filter(Boolean),
    revisionNumber: rev?.revision_number ?? fallbackContext?.revision.revisionNumber ?? 1,
  });
  cachePracticeProblem(uid, revisionId, generated);
  return generated;
}

export function getPracticeProblemJudgeData(
  practiceProblemId: string,
  revisionId?: string
): PracticeProblemWithJudge {
  const uid = getActiveUserId();
  const byProblem = practiceProblemCache.get(`${uid}:${practiceProblemId}`);
  if (byProblem) return byProblem;
  if (revisionId) {
    const byRev = practiceProblemCache.get(`${uid}:${revisionId}`);
    if (byRev) return byRev;
  }
  return buildLocalPracticeProblem(revisionId || practiceProblemId.replace('practice-', ''));
}

export async function getRevisionContext(revisionId: string): Promise<RevisionContext> {
  const uid = getActiveUserId();
  if (canCallAuthenticatedCloud()) {
    try {
      const result = await invokeEdge<RevisionContext>('get-revision-context', { revisionId });
      if (result && result.revision) {
        cacheRevisionContextInMemory(uid, revisionId, result);
        return result;
      }
    } catch {
      // Fall back to user's isolated local revision context
    }
  }

  return buildLocalRevisionContext(revisionId);
}

export async function markRevisionReviewed(revisionId: string): Promise<{ reviewedAt: string }> {
  if (canCallAuthenticatedCloud()) {
    try {
      const result = await invokeEdge<{ reviewedAt: string }>('mark-revision-reviewed', {
        revisionId,
      });
      if (result && result.reviewedAt) {
        return result;
      }
    } catch {
      // Fall back to local timestamp
    }
  }

  return { reviewedAt: new Date().toISOString() };
}

export async function getOrGeneratePracticeProblem(revisionId: string): Promise<PracticeProblem> {
  if (canCallAuthenticatedCloud()) {
    try {
      const result = await invokeEdge<PracticeProblem>(
        'generate-practice-problem',
        { revisionId },
        25000
      );
      if (result && result.title) {
        return result;
      }
    } catch {
      // Fall back to local practice problem generator
    }
  }

  const uid = getActiveUserId();
  const cachedCtx = await getCachedRevisionContext(revisionId, uid);
  return buildLocalPracticeProblem(revisionId, cachedCtx);
}
