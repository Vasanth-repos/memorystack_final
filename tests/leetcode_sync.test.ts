import test from 'node:test';
import assert from 'node:assert/strict';
import {
  enrichAndFilterSubmissions,
  enrichSubmissions,
  extractLeetCodeSlug,
  isCandidateInStack,
  mapLeetCodeLanguage,
  normalizeLeetCodeUsername,
  timestampToLocalDate,
} from '../lib/leetcodeSyncHelpers.ts';

test('leetcode sync helpers map language, slug, and timestamp', () => {
  assert.equal(normalizeLeetCodeUsername(' https://leetcode.com/u/lee215/ '), 'lee215');
  assert.equal(normalizeLeetCodeUsername('@rahul_dev'), 'rahul_dev');
  assert.equal(normalizeLeetCodeUsername('leetcode.com/neal_wu'), 'neal_wu');
  assert.equal(mapLeetCodeLanguage('python3'), 'python');
  assert.equal(mapLeetCodeLanguage('cpp'), 'cpp');
  assert.equal(mapLeetCodeLanguage('java'), 'java');
  assert.equal(mapLeetCodeLanguage('javascript'), 'python');

  assert.equal(
    extractLeetCodeSlug('https://leetcode.com/problems/zigzag-conversion/description/'),
    'zigzag-conversion'
  );
  assert.equal(extractLeetCodeSlug('https://codeforces.com/problemset/problem/1/A'), null);

  // 2026-12-03T00:30:00Z -> 2026-12-03 in Asia/Kolkata (+05:30)
  const ts = Math.floor(Date.UTC(2026, 11, 3, 0, 30, 0) / 1000);
  assert.equal(timestampToLocalDate(ts, 'Asia/Kolkata'), '2026-12-03');
});

test('enrichAndFilterSubmissions enriches from catalog and deduplicates against stack', () => {
  const submissions = [
    { id: '1', title: 'Two Sum', titleSlug: 'two-sum', timestamp: '1700000000', lang: 'python3' },
    { id: '2', title: 'Zigzag Conversion', titleSlug: 'zigzag-conversion', timestamp: '1700000500', lang: 'cpp' },
    { id: '3', title: 'Zigzag Conversion', titleSlug: 'zigzag-conversion', timestamp: '1700000100', lang: 'python3' },
    { id: '4', title: 'Course Schedule', titleSlug: 'course-schedule', timestamp: '1700001000', lang: 'java' },
  ];

  const existing = [
    { name: 'Two Sum', platform: 'LeetCode' as const, url: 'https://leetcode.com/problems/two-sum/' },
    { name: 'Custom Name', platform: 'LeetCode' as const, url: 'https://leetcode.com/problems/course-schedule' },
  ];

  const result = enrichAndFilterSubmissions(submissions, existing, 'UTC');
  assert.equal(result.length, 1);
  assert.equal(result[0].title, 'Zigzag Conversion');
  assert.equal(result[0].titleSlug, 'zigzag-conversion');
  assert.equal(result[0].difficulty, 'Medium');
  assert.equal(result[0].topic, 'String');
  assert.equal(result[0].url, 'https://leetcode.com/problems/zigzag-conversion');
  assert.equal(result[0].language, 'cpp');
  assert.equal(result[0].catalogProblemId, 'lc-6');

  const allEnriched = enrichSubmissions(submissions, 'UTC');
  assert.equal(allEnriched.length, 3);
  assert.equal(isCandidateInStack(allEnriched[0], existing), true);
  assert.equal(isCandidateInStack(allEnriched[1], existing), false);
});
