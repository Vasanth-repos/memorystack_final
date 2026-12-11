import test from 'node:test';
import assert from 'node:assert/strict';
import { checkOutput } from '../lib/outputChecker.ts';
import { judgeLanguageEnv } from '../lib/languageMapping.ts';
import { mapJudgeStatus } from '../lib/judgeStatus.ts';
import { calculateVerifiedScore } from '../lib/revisionScore.ts';
import { isDateOnly } from '../lib/dateOnly.ts';
import { isDraftFresh, DRAFT_TTL_MS } from '../lib/draftExpiry.ts';
import { mapCatalogRow } from '../lib/problemMapping.ts';
import { createDebouncer } from '../lib/debounce.ts';
import { selectActiveRevisionsPerProblem } from '../lib/spacedRepetition.ts';

test('output checkers are deterministic', () => {
  assert.equal(checkOutput('1\n', '1', 'exact'), false);
  assert.equal(checkOutput('1\n', '1', 'trimmed'), true);
  assert.equal(checkOutput('1  2', '1\n2', 'token'), true);
  assert.equal(checkOutput('1.001', '1', 'float_tolerance', 0.01), true);
  assert.equal(checkOutput('[1, 0]', '[0, 1]', 'unordered'), true);
  assert.equal(
    checkOutput('[["tea","eat","ate"],["bat"]]', '[["bat"],["ate","eat","tea"]]', 'unordered'),
    true
  );
  assert.equal(checkOutput('[1, 2]', '[0, 1]', 'unordered'), false);
});

test('language and judge status mapping', () => {
  assert.equal(judgeLanguageEnv('cpp'), 'JUDGE_LANG_CPP_ID');
  assert.equal(mapJudgeStatus(3), 'accepted');
  assert.equal(mapJudgeStatus(6), 'compile_error');
  assert.equal(mapJudgeStatus(999), 'internal_error');
});

test('verified scoring requires all tests', () => {
  assert.equal(calculateVerifiedScore(4, 5, 1), 0);
  assert.equal(calculateVerifiedScore(5, 5, 1), 100);
  assert.ok(calculateVerifiedScore(5, 5, 20) >= 60);
});

test('date-only validation rejects rolled dates', () => {
  assert.equal(isDateOnly('2026-02-28'), true);
  assert.equal(isDateOnly('2026-02-30'), false);
});

test('draft expiry is bounded', () => {
  const now = 1_000_000_000;
  assert.equal(isDraftFresh(now - DRAFT_TTL_MS, now), true);
  assert.equal(isDraftFresh(now - DRAFT_TTL_MS - 1, now), false);
});

test('catalog rows map to bounded client shape', () => {
  const x = mapCatalogRow({ id: '1', platform: 'Codeforces', slug: 'a', title: 'A', url: 'https://example.com' });
  assert.equal(x.difficulty, 'Unknown');
  assert.deepEqual(x.topics, []);
});

test('debouncer only invokes latest value', async () => {
  const seen: string[] = [];
  const d = createDebouncer((x: string) => seen.push(x), 10);
  d.invoke('a');
  d.invoke('b');
  await new Promise(r => setTimeout(r, 25));
  assert.deepEqual(seen, ['b']);
});

test('selectActiveRevisionsPerProblem keeps only the immediate next uncompleted revision per problem', () => {
  const revisions = [
    { id: 'p1-r1', problem_id: 'p1', user_id: 'u1', revision_number: 1, due_date: '2026-11-20', status: 'completed' as const },
    { id: 'p1-r2', problem_id: 'p1', user_id: 'u1', revision_number: 2, due_date: '2026-11-21', status: 'overdue' as const },
    { id: 'p1-r3', problem_id: 'p1', user_id: 'u1', revision_number: 3, due_date: '2026-11-23', status: 'overdue' as const },
    { id: 'p1-r4', problem_id: 'p1', user_id: 'u1', revision_number: 4, due_date: '2026-12-10', status: 'pending' as const },
    { id: 'p2-r1', problem_id: 'p2', user_id: 'u1', revision_number: 1, due_date: '2026-12-03', status: 'pending' as const },
    { id: 'p2-r2', problem_id: 'p2', user_id: 'u1', revision_number: 2, due_date: '2026-12-04', status: 'pending' as const },
  ];

  const active = selectActiveRevisionsPerProblem(revisions);
  assert.deepEqual(
    active.map(r => r.id),
    ['p1-r2', 'p2-r1']
  );
});
