import { BUNDLED_PROBLEM_CATALOG } from '../constants/catalogData.ts';
import { CODECHEF_CATALOG } from '../constants/codechefCatalogData.ts';
import { CODEFORCES_CATALOG } from '../constants/codeforcesCatalogData.ts';
import type { Platform, ProblemSearchResponse, ProblemCatalogItem } from '../types/problem';

const platformCache = new Map<Platform, ProblemCatalogItem[]>();

function getPlatformCatalog(platform: Platform): ProblemCatalogItem[] {
  const cached = platformCache.get(platform);
  if (cached) return cached;

  const source =
    platform === 'Codeforces'
      ? [...CODEFORCES_CATALOG, ...BUNDLED_PROBLEM_CATALOG]
      : platform === 'CodeChef'
        ? [...CODECHEF_CATALOG, ...BUNDLED_PROBLEM_CATALOG]
        : BUNDLED_PROBLEM_CATALOG;

  const filtered = source.filter(
    item => item.platform.toLowerCase() === platform.toLowerCase()
  );
  platformCache.set(platform, filtered);
  return filtered;
}

export function searchLocalCatalog(platform: Platform, query: string, limit = 10): ProblemSearchResponse {
  const cleanQ = query.trim().toLowerCase();
  if (cleanQ.length < 2) {
    return { items: [], query, platform, hasMore: false };
  }

  const platformMatches = getPlatformCatalog(platform);

  const exactPrefix: ProblemCatalogItem[] = [];
  const titleContains: ProblemCatalogItem[] = [];
  const slugContains: ProblemCatalogItem[] = [];
  const topicContains: ProblemCatalogItem[] = [];

  for (const item of platformMatches) {
    const titleLower = item.title.toLowerCase();
    const slugLower = item.slug.toLowerCase();
    const extLower = (item.externalId || '').toLowerCase();
    const topicsLower = (item.topics || []).map(t => t.toLowerCase());

    if (titleLower.startsWith(cleanQ) || extLower === cleanQ) {
      exactPrefix.push(item);
    } else if (titleLower.includes(cleanQ)) {
      titleContains.push(item);
    } else if (slugLower.includes(cleanQ) || extLower.includes(cleanQ)) {
      slugContains.push(item);
    } else if (topicsLower.some(t => t.includes(cleanQ))) {
      topicContains.push(item);
    }
  }

  const combined = [...exactPrefix, ...titleContains, ...slugContains, ...topicContains];
  const uniqueItems: ProblemCatalogItem[] = [];
  const seenIds = new Set<string>();

  for (const item of combined) {
    if (!seenIds.has(item.id)) {
      seenIds.add(item.id);
      uniqueItems.push(item);
      if (uniqueItems.length >= limit) break;
    }
  }

  return {
    items: uniqueItems,
    query,
    platform,
    hasMore: combined.length > limit,
  };
}
