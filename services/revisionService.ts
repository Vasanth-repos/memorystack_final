import { invokeEdge } from '../lib/edgeFunctions';
import { isSupabaseConfigured } from '../lib/supabase';
import { todayInTimeZone } from '../lib/dateOnly';
import { useStore } from '../store/useStore';
import type { PracticeProblem, PreviousSolutionSnapshot, RevisionContext } from '../types/revision';
import type { SupportedLanguage } from '../types/problem';
import {
  generateDynamicPracticeProblem,
  type PracticeProblemWithJudge,
} from './practiceProblemGenerator';

// In-memory cache scoped strictly by userId + id so switching users never leaks problems
const practiceProblemCache = new Map<string, PracticeProblemWithJudge>();
const MAX_MEMORY_CACHE_ENTRIES = 200;

export function clearRevisionMemoryCache(): void {
  practiceProblemCache.clear();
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
  const rev =
    state.revisions.find(r => r.id === revisionId) ||
    state.revisions[0] || {
      id: revisionId,
      problem_id: 'p1',
      user_id: uid,
      revision_number: 1,
      due_date: todayInTimeZone(),
      status: 'pending' as const,
    };

  const problem =
    state.problems.find(p => p.id === rev.problem_id) ||
    state.problems[0] || {
      id: 'p1',
      user_id: uid,
      name: 'Two Sum',
      platform: 'LeetCode',
      difficulty: 'Easy' as const,
      topic: 'Arrays',
      subtopic: 'Hashing',
      pattern: 'Complement Lookup',
      url: 'https://leetcode.com/problems/two-sum/',
      solved_date: todayInTimeZone(),
      created_at: new Date().toISOString(),
    };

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

  return {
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
    },
    previousSolution: prevSolution,
    practiceProblemId: `practice-${rev.id}`,
  };
}

export function buildLocalPracticeProblem(revisionId: string): PracticeProblemWithJudge {
  const uid = getActiveUserId();
  const cacheKey = `${uid}:${revisionId}`;
  const cached = practiceProblemCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const state = useStore.getState();
  const rev = state.revisions.find(r => r.id === revisionId) || state.revisions[0];
  const problem =
    state.problems.find(p => p.id === rev?.problem_id) ||
    state.problems[0] || {
      name: 'Two Sum',
      topic: 'Arrays',
      subtopic: 'Hashing',
      pattern: 'Complement Lookup',
      difficulty: 'Easy' as const,
    };

  const generated = generateDynamicPracticeProblem(revisionId, {
    name: problem.name,
    topic: problem.topic,
    subtopic: problem.subtopic,
    pattern: problem.pattern,
    difficulty: problem.difficulty,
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
  if (canCallAuthenticatedCloud()) {
    try {
      const result = await invokeEdge<RevisionContext>('get-revision-context', { revisionId });
      if (result && result.revision) {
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

  return buildLocalPracticeProblem(revisionId);
}
