import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  localUserIdFromEmail,
  safeFirstName,
  safeInitials,
  safeJsonParse,
  userDraftKey,
  userQueueCacheKey,
  userQueueDateKey,
  userRevisionContextKey,
  userStoreKey,
} from '../lib/userStorageKeys.ts';
import { evaluateCodeSubmission } from '../lib/codeEvaluator.ts';
import { analyzeComplexity } from '../lib/complexityAnalyzer.ts';
import { generateDynamicPracticeProblem, generateTemplatePracticeProblem } from '../services/practiceProblemGenerator.ts';
import { searchLocalCatalog } from '../lib/localCatalogSearch.ts';
import { REVISION_INTERVALS } from '../constants/topics.ts';
import { generateRevisionSchedule, withOverdue } from '../lib/spacedRepetition.ts';
import { updateMemoryStrength } from '../lib/memoryStrength.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('1000+ user account and cache isolation has zero collisions and handles malformed input safely', () => {
  const userIds = new Set<string>();
  const storeKeys = new Set<string>();
  const queueKeys = new Set<string>();
  const draftKeys = new Set<string>();
  const revContextKeys = new Set<string>();

  const domains = ['gmail.com', 'outlook.com', 'yahoo.com', 'proton.me'];
  for (let i = 0; i < 600; i++) {
    const email = `Tester.${i}@${domains[i % domains.length]} `;
    const localUid = localUserIdFromEmail(email);
    const googleUid = `google-uuid-${i}`;

    assert.equal(localUserIdFromEmail(email), localUserIdFromEmail(email.trim().toLowerCase()));

    for (const uid of [localUid, googleUid]) {
      userIds.add(uid);
      storeKeys.add(userStoreKey(uid));
      queueKeys.add(userQueueCacheKey(uid));
      draftKeys.add(userDraftKey(uid, 'rev-1', 'python'));
      revContextKeys.add(userRevisionContextKey(uid, 'rev-1'));
      assert.notEqual(userQueueDateKey(uid), userQueueCacheKey(uid));
    }
  }

  assert.equal(userIds.size, 1200);
  assert.equal(storeKeys.size, 1200);
  assert.equal(queueKeys.size, 1200);
  assert.equal(draftKeys.size, 1200);
  assert.equal(revContextKeys.size, 1200);

  // Crash safety for null/undefined/malformed user metadata and storage
  assert.equal(safeFirstName(undefined, undefined), 'Learner');
  assert.equal(safeFirstName('', 'alice@gmail.com'), 'alice');
  assert.equal(safeFirstName('  Kishore Kumar  ', null), 'Kishore');
  assert.equal(safeInitials(undefined, undefined), 'MS');
  assert.equal(safeInitials('Akash Sharma', 'a@b.com'), 'AS');
  assert.deepEqual(safeJsonParse('{broken json', { ok: false }), { ok: false });
  assert.deepEqual(safeJsonParse(null, []), []);
});

test('database schema, RLS, intervals, optional-code RPC, and Edge Functions match client attributes', () => {
  const baseSchema = fs.readFileSync(path.join(ROOT, 'supabase/schema.sql'), 'utf8');
  const v2Migration = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/20260803_compiler_revision_upgrade.sql'),
    'utf8'
  );
  const v3Migration = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/20261130_multiuser_scale_and_google_auth.sql'),
    'utf8'
  );
  const addEdge = fs.readFileSync(
    path.join(ROOT, 'supabase/functions/add-solved-problem/index.ts'),
    'utf8'
  );
  const rateLimitEdge = fs.readFileSync(
    path.join(ROOT, 'supabase/functions/_shared/rateLimit.ts'),
    'utf8'
  );
  const syncServiceSrc = fs.readFileSync(
    path.join(ROOT, 'services/syncService.ts'),
    'utf8'
  );

  // Core multi-user tables & RLS
  assert.match(baseSchema, /create table if not exists problems/i);
  assert.match(baseSchema, /create table if not exists revisions/i);
  assert.match(baseSchema, /create table if not exists memory_strength/i);
  assert.match(v2Migration, /create table if not exists public\.solution_snapshots/i);
  assert.match(v2Migration, /create table if not exists public\.practice_problems/i);
  assert.match(v2Migration, /create table if not exists public\.practice_problem_judge_data/i);
  assert.match(v2Migration, /create table if not exists public\.code_submissions/i);
  assert.match(v3Migration, /create table if not exists public\.user_profiles/i);
  assert.match(v3Migration, /trg_sync_auth_user_to_profile/i);
  assert.match(v3Migration, /own_user_profiles_select/i);

  // Optional source code & metadata parity
  assert.match(v3Migration, /alter table public\.solution_snapshots alter column source_code drop not null/i);
  assert.match(v3Migration, /p_source_code text default null/i);
  assert.match(addEdge, /optionalStr\(b\.sourceCode,\s*null/i);
  assert.doesNotMatch(addEdge, /required\(b\.sourceCode/);

  // Interval parity between client constants and Postgres add_solved_problem_atomic
  const expectedIntervalSql = `array[${REVISION_INTERVALS.join(', ')}]`;
  assert.ok(
    v3Migration.includes(expectedIntervalSql),
    `Expected SQL intervals to match ${expectedIntervalSql}`
  );

  // Atomic rate limiter for 1000+ concurrent public users
  assert.match(v3Migration, /check_and_increment_rate_limit/i);
  assert.match(v3Migration, /on conflict \(user_id, action, window_started_at\)/i);
  assert.match(rateLimitEdge, /check_and_increment_rate_limit/);

  // Bounded Edge Function timeouts prevent infinite loading on slow cellular networks
  const edgeFnSrc = fs.readFileSync(path.join(ROOT, 'lib/edgeFunctions.ts'), 'utf8');
  assert.match(edgeFnSrc, /Promise\.race/);
  assert.match(edgeFnSrc, /timeoutMs/);

  // Client sync service filters explicitly by user_id
  assert.match(syncServiceSrc, /\.from\('problems'\)\s*\.select\('\*'\)\s*\.eq\('user_id', userId\)/);
  assert.match(syncServiceSrc, /\.from\('solution_snapshots'\)[\s\S]*?\.eq\('user_id', userId\)/);
  assert.match(syncServiceSrc, /\.from\('revisions'\)[\s\S]*?\.eq\('user_id', userId\)/);
  assert.match(syncServiceSrc, /\.from\('memory_strength'\)[\s\S]*?\.eq\('user_id', userId\)/);
});

test('all 8 practice templates expose empty starter stubs (no solution leaks) and passing reference solutions', () => {
  const templates = [
    { name: 'Two Sum', topic: 'Arrays' },
    { name: 'Longest Substring', topic: 'Strings' },
    { name: 'Valid Parentheses', topic: 'Stack' },
    { name: 'Search Rotated Array', topic: 'Binary Search' },
    { name: 'Climbing Stairs', topic: 'Dynamic Programming' },
    { name: 'Course Schedule', topic: 'Graphs' },
    { name: 'Merge Intervals', topic: 'Intervals' },
    { name: 'Single Number', topic: 'Bit Manipulation' },
    { name: 'Permutations', topic: 'Array', subtopic: 'Backtracking' },
    { name: 'Binary Tree Level Order', topic: 'Tree' },
    { name: 'Merge Two Sorted Lists', topic: 'Linked List' },
  ];

  for (const meta of templates) {
    const prob = generateTemplatePracticeProblem(`rev-${meta.topic}`, meta);

    // Starter code must NOT leak reference algorithmic solution logic
    assert.ok(prob.starterCode.python?.includes('# Write your code here'));
    assert.ok((prob.starterCode.python?.split('\n').length ?? 0) <= 5, `${meta.name} python starter should be a short stub`);
    assert.ok((prob.starterCode.cpp?.split('\n').length ?? 0) <= 12);
    assert.ok((prob.starterCode.java?.split('\n').length ?? 0) <= 10);

    const refPy = prob.referenceSolutions?.python;
    assert.ok(refPy && refPy.trim().length > 20);

    const visibleRes = evaluateCodeSubmission({
      language: 'python',
      sourceCode: refPy,
      tests: prob.visibleTests,
      checkerType: prob.checkerType ?? 'trimmed',
    });
    assert.equal(
      visibleRes.status,
      'accepted',
      `${prob.title} visible tests failed: ${visibleRes.compilerOutput}`
    );

    const hiddenRes = evaluateCodeSubmission({
      language: 'python',
      sourceCode: refPy,
      tests: prob.hiddenTests,
      checkerType: prob.checkerType ?? 'trimmed',
    });
    assert.equal(
      hiddenRes.status,
      'accepted',
      `${prob.title} hidden tests failed: ${hiddenRes.compilerOutput}`
    );

    const complexity = analyzeComplexity(
      refPy,
      'python',
      prob.expectedTimeComplexity,
      prob.expectedSpaceComplexity
    );
    assert.ok(complexity.detectedTimeComplexity.startsWith('O('));
    assert.ok(complexity.detectedSpaceComplexity.startsWith('O('));
  }
});

test('end-to-end local catalog search and 10-stage revision flow work smoothly at scale', () => {
  // Simulate high-volume catalog queries across platforms
  for (let i = 0; i < 200; i++) {
    const res = searchLocalCatalog('LeetCode', 'two sum', 10);
    assert.ok(res.items.length > 0);
    assert.equal(res.items[0].platform, 'LeetCode');
  }
  assert.ok(searchLocalCatalog('Codeforces', 'watermelon', 10).items.length > 0);
  assert.ok(searchLocalCatalog('CodeChef', 'turbo', 10).items.length > 0);

  // Full 10-stage schedule + overdue marking + memory strength update
  const revs = generateRevisionSchedule('prob-e2e', 'user-e2e', '2026-01-01');
  assert.equal(revs.length, 10);
  const flagged = withOverdue(revs);
  assert.equal(flagged[0].status, 'overdue');

  const strength1 = updateMemoryStrength(undefined, 'user-e2e', 'Graphs', 95, revs[1].due_date);
  assert.equal(strength1.strength_score, 95);
  assert.equal(strength1.revision_count, 1);

  const strength2 = updateMemoryStrength(strength1, 'user-e2e', 'Graphs', 100, revs[2].due_date);
  assert.equal(strength2.revision_count, 2);
  assert.equal(strength2.success_rate, 100);
  assert.ok(strength2.strength_score > 95);
});
