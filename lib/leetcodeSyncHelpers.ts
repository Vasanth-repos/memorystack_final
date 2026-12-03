import { BUNDLED_PROBLEM_CATALOG } from '../constants/catalogData.ts';
import { getDeviceTimeZone, todayInTimeZone } from './dateOnly.ts';
import type { Problem } from '../types/index.ts';
import type { Difficulty, ProblemCatalogItem, SupportedLanguage } from '../types/problem.ts';

export interface RawLeetCodeSubmission {
  id?: string;
  title: string;
  titleSlug: string;
  timestamp: string;
  lang: string;
}

export interface LeetCodeSyncCandidate {
  id: string;
  title: string;
  titleSlug: string;
  difficulty: Exclude<Difficulty, 'Unknown'>;
  topic: string;
  subtopic: string;
  topics: string[];
  url: string;
  solvedDate: string;
  language: SupportedLanguage;
  catalogProblemId?: string;
}

let catalogBySlugCache: Map<string, ProblemCatalogItem> | null = null;

function getLeetCodeCatalogBySlug(): Map<string, ProblemCatalogItem> {
  if (catalogBySlugCache) return catalogBySlugCache;
  const map = new Map<string, ProblemCatalogItem>();
  for (const item of BUNDLED_PROBLEM_CATALOG) {
    if (item.platform === 'LeetCode' && item.slug) {
      map.set(item.slug.toLowerCase(), item);
    }
  }
  catalogBySlugCache = map;
  return map;
}

export function normalizeLeetCodeUsername(raw?: string | null): string {
  if (!raw) return '';
  let clean = raw.trim();
  // Support full profile URLs like https://leetcode.com/u/username/ or https://leetcode.com/username/
  const urlMatch = clean.match(/leetcode\.com\/(?:u\/)?([^/?#\s]+)/i);
  if (urlMatch?.[1]) {
    clean = urlMatch[1];
  }
  clean = clean.replace(/^@+/, '').replace(/\/+$/, '').trim();
  return clean;
}

export function extractLeetCodeSlug(rawUrl?: string | null): string | null {
  if (!rawUrl) return null;
  const match = rawUrl.toLowerCase().match(/leetcode\.com\/problems\/([a-z0-9-]+)/i);
  return match ? match[1].toLowerCase() : null;
}

export function mapLeetCodeLanguage(lang?: string | null): SupportedLanguage {
  const clean = (lang || '').toLowerCase();
  if (clean.includes('cpp') || clean.includes('c++')) return 'cpp';
  if (clean.includes('java') && !clean.includes('javascript')) return 'java';
  return 'python';
}

export function timestampToLocalDate(
  unixSeconds: string | number,
  timeZone = getDeviceTimeZone()
): string {
  const sec = Number(unixSeconds);
  if (!Number.isFinite(sec) || sec <= 0) {
    return todayInTimeZone(timeZone);
  }
  const date = new Date(sec * 1000);
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const get = (t: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === t)?.value;
    const y = get('year');
    const m = get('month');
    const d = get('day');
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback below if Intl throws
  }
  return date.toISOString().slice(0, 10);
}

export function isCandidateInStack(
  candidate: Pick<LeetCodeSyncCandidate, 'title' | 'titleSlug'>,
  existingProblems: Pick<Problem, 'name' | 'platform' | 'url'>[]
): boolean {
  const slugLower = candidate.titleSlug.toLowerCase();
  const titleLower = candidate.title.trim().toLowerCase();
  for (const p of existingProblems) {
    const pSlug = extractLeetCodeSlug(p.url);
    if (pSlug && pSlug === slugLower) return true;
    if (p.platform === 'LeetCode' && p.name && p.name.trim().toLowerCase() === titleLower) {
      return true;
    }
  }
  return false;
}

export function enrichSubmissions(
  submissions: RawLeetCodeSubmission[],
  timeZone = getDeviceTimeZone()
): LeetCodeSyncCandidate[] {
  const catalog = getLeetCodeCatalogBySlug();
  const seenBatchSlugs = new Set<string>();
  const candidates: LeetCodeSyncCandidate[] = [];

  for (const sub of submissions) {
    const slug = (sub.titleSlug || '').trim().toLowerCase();
    if (!slug || seenBatchSlugs.has(slug)) continue;
    seenBatchSlugs.add(slug);

    const cat = catalog.get(slug);
    const title = cat?.title || sub.title?.trim() || slug;
    const topics = cat?.topics ?? [];
    const rawDiff = cat?.difficulty;
    const difficulty: Exclude<Difficulty, 'Unknown'> =
      rawDiff === 'Easy' || rawDiff === 'Medium' || rawDiff === 'Hard' ? rawDiff : 'Medium';

    candidates.push({
      id: sub.id || `lc-sync-${slug}`,
      title,
      titleSlug: slug,
      difficulty,
      topic: topics[0] || 'Algorithms',
      subtopic: topics[1] || 'General',
      topics,
      url: cat?.url || `https://leetcode.com/problems/${slug}`,
      solvedDate: timestampToLocalDate(sub.timestamp, timeZone),
      language: mapLeetCodeLanguage(sub.lang),
      catalogProblemId: cat?.id,
    });
  }

  return candidates;
}

export function enrichAndFilterSubmissions(
  submissions: RawLeetCodeSubmission[],
  existingProblems: Pick<Problem, 'name' | 'platform' | 'url'>[],
  timeZone = getDeviceTimeZone()
): LeetCodeSyncCandidate[] {
  return enrichSubmissions(submissions, timeZone).filter(
    candidate => !isCandidateInStack(candidate, existingProblems)
  );
}
