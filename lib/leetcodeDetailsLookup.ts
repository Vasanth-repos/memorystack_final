import leetcodeDetails, { type PreprocessedLeetCodeDetail } from '../constants/leetcodeDetails.js';
import { extractLeetCodeSlug } from './leetcodeSyncHelpers.ts';

let titleIndexCache: Map<string, PreprocessedLeetCodeDetail> | null = null;

function getTitleIndex(): Map<string, PreprocessedLeetCodeDetail> {
  if (titleIndexCache) return titleIndexCache;
  const map = new Map<string, PreprocessedLeetCodeDetail>();
  for (const key of Object.keys(leetcodeDetails)) {
    const entry = leetcodeDetails[key];
    if (entry?.t) {
      map.set(entry.t.trim().toLowerCase(), entry);
    }
  }
  titleIndexCache = map;
  return map;
}

export function findLeetCodeDetail(params: {
  slug?: string | null;
  url?: string | null;
  name?: string | null;
}): PreprocessedLeetCodeDetail | undefined {
  const directSlug = params.slug?.trim().toLowerCase();
  if (directSlug && leetcodeDetails[directSlug]) {
    return leetcodeDetails[directSlug];
  }

  const urlSlug = extractLeetCodeSlug(params.url);
  if (urlSlug && leetcodeDetails[urlSlug]) {
    return leetcodeDetails[urlSlug];
  }

  const nameLower = params.name?.trim().toLowerCase();
  if (nameLower) {
    const byTitle = getTitleIndex().get(nameLower);
    if (byTitle) return byTitle;

    const guessedSlug = nameLower.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (guessedSlug && leetcodeDetails[guessedSlug]) {
      return leetcodeDetails[guessedSlug];
    }
  }

  return undefined;
}

const TOPIC_ALIASES: Record<string, string[]> = {
  arrays: ['array', 'arrays', 'hashing', 'hash table', 'two pointers', 'sliding window', 'prefix sum'],
  array: ['array', 'arrays', 'hashing', 'hash table'],
  strings: ['string', 'strings', 'sliding window', 'two pointers'],
  string: ['string', 'strings'],
  trees: ['tree', 'trees', 'binary tree', 'binary search tree', 'depth-first search', 'breadth-first search'],
  tree: ['tree', 'trees', 'binary tree', 'binary search tree'],
  graphs: ['graph', 'graphs', 'depth-first search', 'breadth-first search', 'union find', 'topological sort'],
  graph: ['graph', 'graphs', 'depth-first search', 'breadth-first search'],
  dp: ['dynamic programming', 'memoization'],
  'dynamic programming': ['dynamic programming', 'memoization'],
  hashing: ['hash table', 'hashing', 'array'],
  'linked list': ['linked list', 'two pointers'],
  stack: ['stack', 'monotonic stack'],
  heap: ['heap (priority queue)', 'sorting'],
};

let allDetailsList: Array<{ slug: string; detail: PreprocessedLeetCodeDetail }> | null = null;
function getAllDetails(): Array<{ slug: string; detail: PreprocessedLeetCodeDetail }> {
  if (allDetailsList) return allDetailsList;
  allDetailsList = Object.entries(leetcodeDetails)
    .filter(([, d]) => Boolean(d?.st) && Array.isArray(d?.vt) && d.vt.length > 0)
    .map(([slug, detail]) => ({ slug, detail }));
  return allDetailsList;
}

/**
 * Finds an unsolved preprocessed problem from the same topic (preferring subtopic & difficulty)
 * so the user practices a fresh, similar problem rather than repeating the exact same problem.
 */
export function findSimilarUnsolvedLeetCodeDetail(params: {
  topic?: string | null;
  subtopic?: string | null;
  difficulty?: string | null;
  excludeNames?: string[];
  excludeUrls?: string[];
  seed?: number;
}): PreprocessedLeetCodeDetail | undefined {
  const excludedNames = new Set((params.excludeNames ?? []).map(n => n.trim().toLowerCase()).filter(Boolean));
  const excludedSlugs = new Set(
    (params.excludeUrls ?? [])
      .map(u => extractLeetCodeSlug(u))
      .filter((s): s is string => Boolean(s))
  );

  const rawTopic = (params.topic ?? '').trim().toLowerCase();
  const rawSub = (params.subtopic ?? '').trim().toLowerCase();
  const wantedTopics = new Set<string>([
    ...(rawTopic ? TOPIC_ALIASES[rawTopic] ?? [rawTopic] : []),
    ...(rawSub ? TOPIC_ALIASES[rawSub] ?? [rawSub] : []),
  ]);

  if (wantedTopics.size === 0) return undefined;

  const candidates = getAllDetails().filter(({ slug, detail }) => {
    if (excludedSlugs.has(slug)) return false;
    if (excludedNames.has(detail.t.trim().toLowerCase())) return false;
    const itemTopics = (detail.tp ?? []).map(t => t.trim().toLowerCase());
    return itemTopics.some(t => wantedTopics.has(t));
  });

  if (candidates.length === 0) return undefined;

  const targetDiff = (params.difficulty ?? '').trim().toLowerCase();
  const scored = candidates.map(c => {
    const itemTopics = (c.detail.tp ?? []).map(t => t.trim().toLowerCase());
    let score = 0;
    if (rawSub && itemTopics.includes(rawSub)) score += 3;
    if (rawTopic && itemTopics.includes(rawTopic)) score += 2;
    if (targetDiff && c.detail.d.toLowerCase() === targetDiff) score += 2;
    return { ...c, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const topScore = scored[0].score;
  const topPool = scored.filter(s => s.score >= Math.max(1, topScore - 1)).slice(0, 15);
  const idx = Math.abs(params.seed ?? 0) % topPool.length;
  return topPool[idx]?.detail;
}
