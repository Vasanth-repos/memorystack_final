import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  enrichAndFilterSubmissions,
  enrichSubmissions,
  extractLeetCodeSlug,
  isCandidateInStack,
  mapLeetCodeLanguage,
  normalizeLeetCodeUsername,
  timestampToLocalDate,
  type LeetCodeSyncCandidate,
  type RawLeetCodeSubmission,
} from '../lib/leetcodeSyncHelpers';
import { todayInTimeZone } from '../lib/dateOnly';
import { isSupabaseConfigured } from '../lib/supabase';
import { useStore } from '../store/useStore';
import type { AddSolvedProblemInput, Difficulty, ProblemCatalogItem } from '../types/problem';
import { addSolvedProblem } from './problemSearchService';
import { syncUserDataFromCloud } from './syncService';

export {
  enrichAndFilterSubmissions,
  enrichSubmissions,
  extractLeetCodeSlug,
  isCandidateInStack,
  mapLeetCodeLanguage,
  normalizeLeetCodeUsername,
  timestampToLocalDate,
  type LeetCodeSyncCandidate,
  type RawLeetCodeSubmission,
};

const LEETCODE_GRAPHQL_URL = 'https://leetcode.com/graphql';
const USERNAME_STORAGE_PREFIX = 'ms_leetcode_username_v1:';
const AUTO_SYNC_COOLDOWN_MS = 5 * 60 * 1000;

let lastAutoSyncAt = 0;
let lastAutoSyncUserId = '';
let autoSyncInFlight: Promise<void> | null = null;

/**
 * Automatically syncs the user's saved LeetCode username in the background
 * on app open / foreground resume, with in-flight deduplication and cooldown.
 */
export async function autoSyncSavedLeetCode(
  userId: string,
  options?: { force?: boolean }
): Promise<void> {
  if (!userId) return;
  const now = Date.now();
  if (
    !options?.force &&
    lastAutoSyncUserId === userId &&
    now - lastAutoSyncAt < AUTO_SYNC_COOLDOWN_MS
  ) {
    return;
  }
  if (autoSyncInFlight) return autoSyncInFlight;

  autoSyncInFlight = (async () => {
    try {
      const saved = await getSavedLeetCodeUsername(userId);
      if (!saved) return;
      lastAutoSyncUserId = userId;
      lastAutoSyncAt = Date.now();
      await syncToLeetCodeSolvedTab(saved);
    } catch {
      // Silent background sync; offline/rate-limit errors should not interrupt app launch
    } finally {
      autoSyncInFlight = null;
    }
  })();

  return autoSyncInFlight;
}

export async function getSavedLeetCodeUsername(userId: string): Promise<string> {
  try {
    const val = await AsyncStorage.getItem(`${USERNAME_STORAGE_PREFIX}${userId || 'anonymous'}`);
    return val?.trim() || '';
  } catch {
    return '';
  }
}

export async function saveLeetCodeUsername(userId: string, username: string): Promise<void> {
  const clean = username.trim();
  const key = `${USERNAME_STORAGE_PREFIX}${userId || 'anonymous'}`;
  try {
    if (!clean) {
      await AsyncStorage.removeItem(key);
    } else {
      await AsyncStorage.setItem(key, clean);
    }
  } catch {
    // Non-fatal storage error
  }
}

export class LeetCodePrivacyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LeetCodePrivacyError';
  }
}

export async function fetchRecentLeetCodeSubmissions(
  username: string,
  limit = 20
): Promise<RawLeetCodeSubmission[]> {
  const cleanUsername = normalizeLeetCodeUsername(username);
  if (!cleanUsername) {
    throw new Error('Please enter your public LeetCode username.');
  }

  const query = `
    query recentAcSubmissions($username: String!, $limit: Int!) {
      matchedUser(username: $username) {
        username
        submitStats: submitStatsGlobal {
          acSubmissionNum {
            difficulty
            count
          }
        }
      }
      recentAcSubmissionList(username: $username, limit: $limit) {
        id
        title
        titleSlug
        timestamp
        lang
      }
      recentSubmissionList(username: $username, limit: $limit) {
        id
        title
        titleSlug
        timestamp
        statusDisplay
        lang
      }
    }
  `;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  let response: Response;
  try {
    response = await fetch(LEETCODE_GRAPHQL_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Origin: 'https://leetcode.com',
        Referer: 'https://leetcode.com',
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
      },
      body: JSON.stringify({
        query,
        variables: { username: cleanUsername, limit },
      }),
    });
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    throw new Error(`LeetCode returned HTTP ${response.status}. Please try again.`);
  }

  const payload = (await response.json()) as {
    data?: {
      matchedUser?: {
        username?: string;
        submitStats?: { acSubmissionNum?: Array<{ difficulty: string; count: number }> };
      } | null;
      recentAcSubmissionList?: RawLeetCodeSubmission[] | null;
      recentSubmissionList?: Array<RawLeetCodeSubmission & { statusDisplay?: string }> | null;
    };
    errors?: Array<{ message?: string }>;
  };

  if (payload.errors && payload.errors.length > 0) {
    throw new Error(payload.errors[0]?.message || 'Could not fetch submissions from LeetCode.');
  }

  if (!payload.data?.matchedUser) {
    throw new Error(
      `LeetCode user "${cleanUsername}" was not found. Check spelling or paste your profile URL.`
    );
  }

  const acList = Array.isArray(payload.data?.recentAcSubmissionList)
    ? payload.data.recentAcSubmissionList
    : [];
  const fallbackAc = Array.isArray(payload.data?.recentSubmissionList)
    ? payload.data.recentSubmissionList.filter(
        s => (s.statusDisplay || '').toLowerCase() === 'accepted'
      )
    : [];

  const merged = [...acList, ...fallbackAc];
  if (merged.length === 0) {
    const totalSolved =
      payload.data.matchedUser.submitStats?.acSubmissionNum?.find(x => x.difficulty === 'All')
        ?.count ?? 0;
    if (totalSolved > 0) {
      throw new LeetCodePrivacyError(
        `Found @${payload.data.matchedUser.username || cleanUsername} (${totalSolved} solved), but LeetCode is hiding recent submissions for this profile. Turn on "Display my submission history" in LeetCode Profile → Settings → Privacy, then tap Sync again.`
      );
    }
  }

  return merged;
}

export async function fetchNewLeetCodeProblems(username: string): Promise<{
  candidates: LeetCodeSyncCandidate[];
  totalFetched: number;
}> {
  const submissions = await fetchRecentLeetCodeSubmissions(username, 20);
  const existingProblems = useStore.getState().problems;
  const candidates = enrichAndFilterSubmissions(submissions, existingProblems);
  return { candidates, totalFetched: submissions.length };
}

/**
 * Fetches solved problems from LeetCode and saves them ONLY in the
 * "LeetCode Solved" tab store (never adds directly to the revision queue).
 */
export async function syncToLeetCodeSolvedTab(username: string): Promise<{
  fetched: number;
  addedToTab: number;
}> {
  const submissions = await fetchRecentLeetCodeSubmissions(username, 20);
  const enriched = enrichSubmissions(submissions);
  const addedToTab = useStore.getState().addLeetCodeSolvedItems(enriched);
  return { fetched: enriched.length, addedToTab };
}

/**
 * Adds a catalog problem directly to the "LeetCode Solved" tab list
 * without adding it to the revision queue until explicitly imported.
 */
export function addCatalogProblemToLeetCodeSolved(
  item: ProblemCatalogItem,
  solvedDate = todayInTimeZone()
): number {
  const rawDiff = item.difficulty;
  const difficulty: Exclude<Difficulty, 'Unknown'> =
    rawDiff === 'Easy' || rawDiff === 'Medium' || rawDiff === 'Hard' ? rawDiff : 'Medium';
  const topics = item.topics ?? [];
  const candidate: LeetCodeSyncCandidate = {
    id: `lc-cat-${item.slug}`,
    title: item.title,
    titleSlug: item.slug.toLowerCase(),
    difficulty,
    topic: topics[0] || 'Algorithms',
    subtopic: topics[1] || 'General',
    topics,
    url: item.url || `https://leetcode.com/problems/${item.slug}`,
    solvedDate,
    language: 'python',
    catalogProblemId: item.id,
  };
  return useStore.getState().addLeetCodeSolvedItems([candidate]);
}

export async function appendSyncedLeetCodeProblems(
  items: LeetCodeSyncCandidate[]
): Promise<{ added: number; queued: number }> {
  const store = useStore.getState();
  const toImport = items.filter(item => !isCandidateInStack(item, store.problems));
  if (toImport.length === 0) return { added: 0, queued: 0 };

  const currentUser = store.user;
  const canUseCloud = isSupabaseConfigured && Boolean(currentUser) && currentUser?.provider !== 'guest';

  let added = 0;
  let queued = 0;
  let syncedCloudAny = false;

  const processItem = async (item: LeetCodeSyncCandidate) => {
    const addPayload: AddSolvedProblemInput = {
      catalogProblemId: item.catalogProblemId,
      name: item.title,
      platform: 'LeetCode',
      difficulty: item.difficulty,
      topic: item.topic,
      subtopic: item.subtopic,
      pattern: 'Standard Pattern',
      url: item.url,
      solvedDate: item.solvedDate,
      language: item.language,
    };

    if (canUseCloud && currentUser) {
      try {
        const created = await addSolvedProblem(addPayload);
        store.addProblem({
          id: created.problemId,
          name: addPayload.name,
          platform: 'LeetCode',
          difficulty: addPayload.difficulty,
          url: addPayload.url,
          solvedDate: addPayload.solvedDate,
          topic: addPayload.topic,
          subtopic: addPayload.subtopic,
          pattern: addPayload.pattern,
          language: addPayload.language,
        });
        syncedCloudAny = true;
      } catch {
        const addedLocal = store.addProblem({
          name: addPayload.name,
          platform: 'LeetCode',
          difficulty: addPayload.difficulty,
          url: addPayload.url,
          solvedDate: addPayload.solvedDate,
          topic: addPayload.topic,
          subtopic: addPayload.subtopic,
          pattern: addPayload.pattern,
          language: addPayload.language,
        });
        store.enqueuePendingSync({
          kind: 'add_problem',
          payload: { localProblemId: addedLocal.id, input: addPayload },
        });
        queued += 1;
      }
    } else {
      store.addProblem({
        name: addPayload.name,
        platform: 'LeetCode',
        difficulty: addPayload.difficulty,
        url: addPayload.url,
        solvedDate: addPayload.solvedDate,
        topic: addPayload.topic,
        subtopic: addPayload.subtopic,
        pattern: addPayload.pattern,
        language: addPayload.language,
      });
    }
    added += 1;
  };

  const CHUNK_SIZE = 5;
  for (let i = 0; i < toImport.length; i += CHUNK_SIZE) {
    await Promise.all(toImport.slice(i, i + CHUNK_SIZE).map(processItem));
  }

  if (syncedCloudAny && currentUser) {
    await syncUserDataFromCloud(currentUser.id, { force: true }).catch(() => {});
  }

  return { added, queued };
}
