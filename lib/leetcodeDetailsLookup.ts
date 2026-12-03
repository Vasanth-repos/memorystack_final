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
