import test from 'node:test';
import assert from 'node:assert/strict';
import { computeMemoryTrend } from '../lib/memoryTrend.ts';

test('computeMemoryTrend returns zeroed 7-day baseline when user has no activity', () => {
  const trend = computeMemoryTrend({
    problems: [],
    revisions: [],
    strengths: [],
    today: '2026-12-10',
  });

  assert.equal(trend.length, 7);
  assert.equal(trend[0].date, '2026-12-04');
  assert.equal(trend[6].date, '2026-12-10');
  assert.deepEqual(
    trend.map(t => t.label),
    ['F', 'S', 'S', 'M', 'T', 'W', 'T']
  );
  assert.ok(trend.every(t => t.value === 0 && t.hasActivity === false));
});

test('computeMemoryTrend reflects solved problems, revision scores, and live strength', () => {
  const trend = computeMemoryTrend({
    problems: [{ solved_date: '2026-12-08' }],
    revisions: [
      { status: 'completed', completed_date: '2026-12-09', score: 90 },
      { status: 'completed', completed_date: '2026-12-10', score: 100 },
    ],
    strengths: [{ strength_score: 94 }],
    today: '2026-12-10',
  });

  assert.equal(trend[3].value, 0); // 2026-12-07 before activity
  assert.equal(trend[4].hasActivity, true); // 2026-12-08 solved problem
  assert.equal(trend[4].value, 94);
  assert.equal(trend[5].hasActivity, true); // 2026-12-09 revision score
  assert.equal(trend[6].value, 94); // 2026-12-10 anchored to live strength
});
