import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import type {
  Difficulty,
  MemoryStrength,
  PendingSyncItem,
  Problem,
  Recommendation,
  Revision,
  UserProfile,
} from '../types';
import type { SupportedLanguage } from '../types/problem';
import type { LeetCodeSyncCandidate } from '../lib/leetcodeSyncHelpers';
import { generateRevisionSchedule, withOverdue } from '../lib/spacedRepetition';
import { updateMemoryStrength } from '../lib/memoryStrength';
import { todayInTimeZone } from '../lib/dateOnly';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  ACTIVE_USER_POINTER_KEY,
  safeJsonParse,
  userStoreKey,
} from '../lib/userStorageKeys';

export const DEMO_GUEST_USER: UserProfile = {
  id: 'demo-user',
  email: 'student@memorystack.app',
  name: 'Akash Sharma',
  provider: 'guest',
};

function createDemoProblems(): Problem[] {
  const today = todayInTimeZone();
  return [
    {
      id: 'p1',
      user_id: DEMO_GUEST_USER.id,
      name: 'Two Sum',
      platform: 'LeetCode',
      difficulty: 'Easy',
      topic: 'Arrays',
      subtopic: 'Hashing',
      pattern: 'Complement Lookup',
      url: 'https://leetcode.com/problems/two-sum/',
      solved_date: today,
      created_at: new Date().toISOString(),
      source_code: `class Solution:\n    def twoSum(self, nums: list[int], target: int) -> list[int]:\n        seen = {}\n        for i, num in enumerate(nums):\n            diff = target - num\n            if diff in seen:\n                return [seen[diff], i]\n            seen[num] = i\n        return []`,
      language: 'python',
      explanation: 'One-pass hash map for O(1) complement lookup.',
      time_complexity: 'O(n)',
      space_complexity: 'O(n)',
    },
    {
      id: 'p2',
      user_id: DEMO_GUEST_USER.id,
      name: 'Course Schedule',
      platform: 'LeetCode',
      difficulty: 'Medium',
      topic: 'Graphs',
      subtopic: 'Topological Sort',
      pattern: 'Kahn’s Algorithm',
      url: 'https://leetcode.com/problems/course-schedule/',
      solved_date: today,
      created_at: new Date().toISOString(),
      source_code: `class Solution:\n    def canFinish(self, numCourses: int, prerequisites: list[list[int]]) -> bool:\n        adj = [[] for _ in range(numCourses)]\n        indegree = [0] * numCourses\n        for dest, src in prerequisites:\n            adj[src].append(dest)\n            indegree[dest] += 1\n        q = [i for i in range(numCourses) if indegree[i] == 0]\n        visited = 0\n        while q:\n            curr = q.pop(0)\n            visited += 1\n            for nxt in adj[curr]:\n                indegree[nxt] -= 1\n                if indegree[nxt] == 0:\n                    q.append(nxt)\n        return visited == numCourses`,
      language: 'python',
      explanation: 'Topological sort cycle detection with BFS.',
      time_complexity: 'O(V + E)',
      space_complexity: 'O(V + E)',
    },
  ];
}

function createDemoRevisions(): Revision[] {
  const today = todayInTimeZone();
  return [
    ...generateRevisionSchedule('p1', DEMO_GUEST_USER.id, today),
    ...generateRevisionSchedule('p2', DEMO_GUEST_USER.id, today),
  ].map((r, i) =>
    i === 10
      ? {
          ...r,
          due_date: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
          status: 'overdue' as const,
        }
      : r
  ) as Revision[];
}

export interface AddProblemInput {
  id?: string;
  name: string;
  platform: string;
  difficulty: Difficulty;
  url?: string;
  solvedDate: string;
  topic?: string;
  subtopic?: string;
  pattern?: string;
  language?: SupportedLanguage;
  sourceCode?: string;
  explanation?: string;
  timeComplexity?: string;
  spaceComplexity?: string;
}

interface PersistedUserBucket {
  user: UserProfile;
  problems: Problem[];
  revisions: Revision[];
  strengths: MemoryStrength[];
  recommendations: Recommendation[];
  pendingSyncQueue: PendingSyncItem[];
  leetcodeSolved: LeetCodeSyncCandidate[];
  notificationHour: number;
  darkMode: boolean;
  lastSyncedAt?: string | null;
}

interface State {
  hydrated: boolean;
  syncing: boolean;
  lastSyncedAt: string | null;
  syncError: string | null;
  user: UserProfile | null;
  problems: Problem[];
  revisions: Revision[];
  strengths: MemoryStrength[];
  recommendations: Recommendation[];
  pendingSyncQueue: PendingSyncItem[];
  leetcodeSolved: LeetCodeSyncCandidate[];
  notificationHour: number;
  darkMode: boolean;
  setUser: (u: UserProfile | null) => void;
  setSyncStatus: (patch: { syncing?: boolean; lastSyncedAt?: string | null; syncError?: string | null }) => void;
  hydrate: () => Promise<void>;
  switchToUser: (u: UserProfile, options?: { seedDemo?: boolean }) => Promise<void>;
  signOut: () => Promise<void>;
  applyCloudSnapshot: (
    userId: string,
    payload: {
      problems: Problem[];
      revisions: Revision[];
      strengths: MemoryStrength[];
    }
  ) => void;
  enqueuePendingSync: (item: Omit<PendingSyncItem, 'id' | 'createdAt'>) => void;
  removePendingSyncIds: (ids: string[]) => void;
  addProblem: (input: AddProblemInput) => Problem;
  deleteProblem: (problemId: string) => void;
  addLeetCodeSolvedItems: (items: LeetCodeSyncCandidate[]) => number;
  removeLeetCodeSolvedItem: (titleSlug: string) => void;
  completeRevision: (
    id: string,
    data: {
      score: number;
      timeTaken: number;
      attempts: number;
      timeComplexity: string;
      spaceComplexity: string;
      recommendation?: Recommendation;
    }
  ) => void;
  addRecommendation: (r: Recommendation) => void;
  setNotificationHour: (h: number) => void;
  setDarkMode: (v: boolean) => void;
  resetDemo: () => void;
}

const buildBucketSnapshot = (s: State): PersistedUserBucket | null => {
  if (!s.user) return null;
  return {
    user: s.user,
    problems: s.problems,
    revisions: s.revisions,
    strengths: s.strengths,
    recommendations: s.recommendations,
    pendingSyncQueue: s.pendingSyncQueue,
    leetcodeSolved: s.leetcodeSolved,
    notificationHour: s.notificationHour,
    darkMode: s.darkMode,
    lastSyncedAt: s.lastSyncedAt,
  };
};

let saveTimer: ReturnType<typeof setTimeout> | undefined;

const cancelPendingPersist = () => {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = undefined;
  }
};

const persist = (get: () => State) => {
  const uid = get().user?.id;
  if (!uid) return;
  cancelPendingPersist();
  saveTimer = setTimeout(() => {
    const currentState = get();
    // Guard against cross-user async writes if user switched or signed out
    if (currentState.user?.id !== uid) return;
    const snap = buildBucketSnapshot(currentState);
    if (!snap) return;
    AsyncStorage.setItem(userStoreKey(uid), JSON.stringify(snap)).catch(() => {});
  }, 50);
};

async function loadUserBucket(
  uid: string,
  fallbackUser: UserProfile,
  seedDemo = false
): Promise<PersistedUserBucket> {
  try {
    const raw = await AsyncStorage.getItem(userStoreKey(uid));
    const parsed = safeJsonParse<Partial<PersistedUserBucket> | null>(raw, null);
    if (parsed && Array.isArray(parsed.problems) && Array.isArray(parsed.revisions)) {
      return {
        user: parsed.user ? { ...fallbackUser, ...parsed.user, id: uid } : fallbackUser,
        problems: parsed.problems,
        revisions: withOverdue(parsed.revisions),
        strengths: Array.isArray(parsed.strengths) ? parsed.strengths : [],
        recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : [],
        pendingSyncQueue: Array.isArray(parsed.pendingSyncQueue) ? parsed.pendingSyncQueue : [],
        leetcodeSolved: Array.isArray(parsed.leetcodeSolved) ? parsed.leetcodeSolved : [],
        notificationHour: typeof parsed.notificationHour === 'number' ? parsed.notificationHour : 9,
        darkMode: Boolean(parsed.darkMode),
        lastSyncedAt: parsed.lastSyncedAt ?? null,
      };
    }
  } catch {
    // Fall back cleanly below
  }

  return {
    user: fallbackUser,
    problems: seedDemo ? createDemoProblems() : [],
    revisions: seedDemo ? createDemoRevisions() : [],
    strengths: [],
    recommendations: [],
    pendingSyncQueue: [],
    leetcodeSolved: [],
    notificationHour: 9,
    darkMode: false,
    lastSyncedAt: null,
  };
}

export function supabaseUserToProfile(u: {
  id: string;
  email?: string;
  user_metadata?: Record<string, unknown>;
  app_metadata?: Record<string, unknown>;
}): UserProfile {
  const meta = u.user_metadata ?? {};
  const appMeta = u.app_metadata ?? {};
  const email = u.email || (typeof meta.email === 'string' ? meta.email : '') || 'student@memorystack.app';
  const rawName =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    email.split('@')[0] ||
    'Learner';
  const avatarUrl =
    (typeof meta.avatar_url === 'string' && meta.avatar_url) ||
    (typeof meta.picture === 'string' && meta.picture) ||
    null;
  const provider = appMeta.provider === 'google' ? 'google' : 'email';

  return {
    id: u.id,
    email,
    name: rawName,
    avatarUrl,
    provider,
  };
}

export const useStore = create<State>((set, get) => ({
  hydrated: false,
  syncing: false,
  lastSyncedAt: null,
  syncError: null,
  user: null,
  problems: [],
  revisions: [],
  strengths: [],
  recommendations: [],
  pendingSyncQueue: [],
  leetcodeSolved: [],
  notificationHour: 9,
  darkMode: false,

  setUser: u => {
    if (!u) {
      get().signOut().catch(() => {});
      return;
    }
    get().switchToUser(u, { seedDemo: u.id === DEMO_GUEST_USER.id }).catch(() => {});
  },

  setSyncStatus: patch => {
    set(s => ({
      syncing: patch.syncing ?? s.syncing,
      lastSyncedAt: patch.lastSyncedAt !== undefined ? patch.lastSyncedAt : s.lastSyncedAt,
      syncError: patch.syncError !== undefined ? patch.syncError : s.syncError,
    }));
  },

  hydrate: async () => {
    try {
      if (isSupabaseConfigured) {
        const { data } = await supabase.auth.getSession();
        const sessionUser = data.session?.user;
        if (sessionUser) {
          const profile = supabaseUserToProfile(sessionUser);
          const bucket = await loadUserBucket(profile.id, profile, false);
          await AsyncStorage.setItem(ACTIVE_USER_POINTER_KEY, profile.id).catch(() => {});
          set({
            ...bucket,
            hydrated: true,
            syncing: false,
            syncError: null,
          });
          return;
        }
        // Always start logged-out at the Login screen when there is no active session
        await AsyncStorage.removeItem(ACTIVE_USER_POINTER_KEY).catch(() => {});
        set({
          hydrated: true,
          user: null,
          problems: [],
          revisions: [],
          strengths: [],
          recommendations: [],
          pendingSyncQueue: [],
          leetcodeSolved: [],
          lastSyncedAt: null,
        });
        return;
      }

      // Offline/unconfigured mode: restore ONLY an explicit prior active sign-in (never auto-login on fresh install)
      const activeUid = await AsyncStorage.getItem(ACTIVE_USER_POINTER_KEY);
      if (activeUid) {
        const raw = await AsyncStorage.getItem(userStoreKey(activeUid));
        const parsed = safeJsonParse<Partial<PersistedUserBucket> | null>(raw, null);
        if (parsed && parsed.user?.id === activeUid) {
          const bucket = await loadUserBucket(
            activeUid,
            parsed.user,
            activeUid === DEMO_GUEST_USER.id
          );
          set({
            ...bucket,
            hydrated: true,
            syncing: false,
            syncError: null,
          });
          return;
        }
      }

      set({
        hydrated: true,
        user: null,
        problems: [],
        revisions: [],
        strengths: [],
        recommendations: [],
        pendingSyncQueue: [],
        leetcodeSolved: [],
        lastSyncedAt: null,
      });
    } catch {
      set({
        hydrated: true,
        user: null,
        problems: [],
        revisions: [],
        strengths: [],
        recommendations: [],
        pendingSyncQueue: [],
        leetcodeSolved: [],
      });
    }
  },

  switchToUser: async (nextUser, options) => {
    cancelPendingPersist();
    const isDemo = options?.seedDemo ?? nextUser.id === DEMO_GUEST_USER.id;
    const bucket = await loadUserBucket(nextUser.id, nextUser, isDemo);
    await AsyncStorage.setItem(ACTIVE_USER_POINTER_KEY, nextUser.id).catch(() => {});
    await AsyncStorage.setItem(userStoreKey(nextUser.id), JSON.stringify(bucket)).catch(() => {});
    set({
      ...bucket,
      user: bucket.user,
      hydrated: true,
      syncing: false,
      syncError: null,
    });
  },

  signOut: async () => {
    cancelPendingPersist();
    await AsyncStorage.removeItem(ACTIVE_USER_POINTER_KEY).catch(() => {});
    if (isSupabaseConfigured) {
      await supabase.auth.signOut().catch(() => {});
    }
    set({
      user: null,
      problems: [],
      revisions: [],
      strengths: [],
      recommendations: [],
      pendingSyncQueue: [],
      leetcodeSolved: [],
      syncing: false,
      lastSyncedAt: null,
      syncError: null,
    });
  },

  applyCloudSnapshot: (userId, payload) => {
    const current = get();
    if (!current.user || current.user.id !== userId) return;

    // Preserve any locally added problems that haven't finished flushing to cloud yet
    const pendingAddProblemIds = new Set(
      current.pendingSyncQueue
        .filter(q => q.kind === 'add_problem' && typeof q.payload.localProblemId === 'string')
        .map(q => q.payload.localProblemId as string)
    );
    const cloudProblemIds = new Set(payload.problems.map(p => p.id));
    const unsyncedProblems = current.problems.filter(
      p => pendingAddProblemIds.has(p.id) && !cloudProblemIds.has(p.id)
    );
    const mergedProblems = [...unsyncedProblems, ...payload.problems];

    const cloudRevIds = new Set(payload.revisions.map(r => r.id));
    const localCompletedById = new Map(
      current.revisions
        .filter(r => r.status === 'completed')
        .map(r => [r.id, r])
    );
    const mergedCloudRevisions = payload.revisions.map(r => {
      if (r.status !== 'completed' && localCompletedById.has(r.id)) {
        return localCompletedById.get(r.id)!;
      }
      return r;
    });
    const unsyncedRevs = current.revisions.filter(
      r => pendingAddProblemIds.has(r.problem_id) && !cloudRevIds.has(r.id)
    );
    const mergedRevisions = withOverdue([...unsyncedRevs, ...mergedCloudRevisions]);

    const mergedStrengths = payload.strengths.length > 0 ? payload.strengths : current.strengths;

    set({
      problems: mergedProblems,
      revisions: mergedRevisions,
      strengths: mergedStrengths,
      lastSyncedAt: new Date().toISOString(),
      syncError: null,
    });
    persist(get);
  },

  enqueuePendingSync: item => {
    const uid = get().user?.id;
    if (!uid) return;
    const entry: PendingSyncItem = {
      id: `sync-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      kind: item.kind,
      payload: item.payload,
      createdAt: new Date().toISOString(),
    };
    set(s => ({ pendingSyncQueue: [...s.pendingSyncQueue, entry] }));
    persist(get);
  },

  removePendingSyncIds: ids => {
    if (ids.length === 0) return;
    const drop = new Set(ids);
    set(s => ({
      pendingSyncQueue: s.pendingSyncQueue.filter(item => !drop.has(item.id)),
    }));
    persist(get);
  },

  addProblem: input => {
    const u = get().user || DEMO_GUEST_USER;
    const pid = input.id || `p-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const p: Problem = {
      id: pid,
      user_id: u.id,
      name: input.name,
      platform: input.platform,
      difficulty: input.difficulty,
      topic: input.topic?.trim() || 'Algorithms',
      subtopic: input.subtopic?.trim() || 'General',
      pattern: input.pattern?.trim() || 'Standard Pattern',
      url: input.url?.trim() || undefined,
      solved_date: input.solvedDate,
      created_at: new Date().toISOString(),
      source_code: input.sourceCode?.trim() || undefined,
      language: input.language,
      explanation: input.explanation?.trim() || undefined,
      time_complexity: input.timeComplexity?.trim() || undefined,
      space_complexity: input.spaceComplexity?.trim() || undefined,
    };

    set(s => ({
      problems: [p, ...s.problems],
      revisions: [...withOverdue(generateRevisionSchedule(p.id, u.id, input.solvedDate)), ...s.revisions],
    }));
    persist(get);
    return p;
  },

  deleteProblem: problemId => {
    set(s => ({
      problems: s.problems.filter(p => p.id !== problemId),
      revisions: s.revisions.filter(r => r.problem_id !== problemId),
      pendingSyncQueue: s.pendingSyncQueue.filter(
        q => q.payload.localProblemId !== problemId
      ),
    }));
    persist(get);
  },

  addLeetCodeSolvedItems: items => {
    if (items.length === 0) return 0;
    let addedCount = 0;
    set(s => {
      const existingBySlug = new Set(s.leetcodeSolved.map(x => x.titleSlug.toLowerCase()));
      const nextNew: LeetCodeSyncCandidate[] = [];
      for (const item of items) {
        const slug = item.titleSlug.toLowerCase();
        if (!existingBySlug.has(slug)) {
          existingBySlug.add(slug);
          nextNew.push(item);
          addedCount += 1;
        }
      }
      if (nextNew.length === 0) return s;
      const merged = [...nextNew, ...s.leetcodeSolved].sort((a, b) =>
        b.solvedDate.localeCompare(a.solvedDate)
      );
      return { leetcodeSolved: merged };
    });
    if (addedCount > 0) persist(get);
    return addedCount;
  },

  removeLeetCodeSolvedItem: titleSlug => {
    const clean = titleSlug.toLowerCase();
    set(s => ({
      leetcodeSolved: s.leetcodeSolved.filter(x => x.titleSlug.toLowerCase() !== clean),
    }));
    persist(get);
  },

  completeRevision: (id, data) => {
    const today = todayInTimeZone();
    const rev = get().revisions.find(r => r.id === id);
    if (!rev) return;
    const problem = get().problems.find(p => p.id === rev.problem_id);
    if (!problem) return;
    const next = get().revisions.find(
      r => r.problem_id === rev.problem_id && r.revision_number === rev.revision_number + 1
    );
    const current = get().strengths.find(x => x.topic === problem.topic);
    const strength = updateMemoryStrength(
      current,
      rev.user_id,
      problem.topic,
      data.score,
      next?.due_date
    );

    set(s => ({
      revisions: s.revisions.map(r =>
        r.id === id
          ? {
              ...r,
              status: 'completed' as const,
              score: data.score,
              time_taken: data.timeTaken,
              attempts: data.attempts,
              time_complexity: data.timeComplexity,
              space_complexity: data.spaceComplexity,
              completed_date: today,
              recommended_problem_name: data.recommendation?.name,
              recommended_problem_url: data.recommendation?.url,
            }
          : r
      ),
      strengths: [strength, ...s.strengths.filter(x => x.topic !== problem.topic)],
      recommendations: s.recommendations.map(x =>
        x.id === data.recommendation?.id ? { ...x, status: 'completed' as const } : x
      ),
    }));
    persist(get);
  },

  addRecommendation: r => {
    if (!get().recommendations.some(x => x.name === r.name)) {
      set(s => ({ recommendations: [r, ...s.recommendations] }));
      persist(get);
    }
  },

  setNotificationHour: h => {
    set({ notificationHour: h });
    persist(get);
  },

  setDarkMode: v => {
    set({ darkMode: v });
    persist(get);
  },

  resetDemo: () => {
    const current = get().user;
    if (current && current.id !== DEMO_GUEST_USER.id) {
      return;
    }
    set({
      user: DEMO_GUEST_USER,
      problems: createDemoProblems(),
      revisions: createDemoRevisions(),
      strengths: [],
      recommendations: [],
      pendingSyncQueue: [],
      leetcodeSolved: [],
      notificationHour: 9,
      darkMode: false,
    });
    persist(get);
  },
}));
