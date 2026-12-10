import type { MemoryStrength, Problem, Revision } from '../types';
import { todayInTimeZone } from './dateOnly.ts';

export interface MemoryTrendPoint {
  date: string;
  label: string;
  value: number;
  hasActivity: boolean;
}

const WEEKDAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function shiftDateOnly(dateOnly: string, deltaDays: number): string {
  const [y, m, d] = dateOnly.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function weekdayLabel(dateOnly: string): string {
  const [y, m, d] = dateOnly.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return WEEKDAY_LABELS[dt.getUTCDay()] ?? '';
}

/**
 * Computes a real 7-day memory strength trend from solved problems,
 * completed revisions, and current topic memory strengths.
 */
export function computeMemoryTrend(params: {
  problems: Pick<Problem, 'solved_date'>[];
  revisions: Pick<Revision, 'status' | 'completed_date' | 'score'>[];
  strengths: Pick<MemoryStrength, 'strength_score'>[];
  today?: string;
}): MemoryTrendPoint[] {
  const today = params.today || todayInTimeZone();
  const windowDates = Array.from({ length: 7 }, (_, i) => shiftDateOnly(today, i - 6));
  const firstDate = windowDates[0];

  const completed = params.revisions.filter(
    r => r.status === 'completed' && typeof r.completed_date === 'string'
  );
  const priorCompleted = completed.filter(r => r.completed_date! < firstDate);

  const overallStrength = params.strengths.length
    ? Math.round(
        params.strengths.reduce((sum, s) => sum + s.strength_score, 0) / params.strengths.length
      )
    : 0;

  // Baseline running strength from activity prior to the 7-day window
  let running = priorCompleted.length
    ? Math.round(
        priorCompleted.reduce((sum, r) => sum + (r.score ?? 70), 0) / priorCompleted.length
      )
    : 0;

  return windowDates.map((date, idx) => {
    const dayRevisions = completed.filter(r => r.completed_date === date);
    const daySolved = params.problems.filter(p => p.solved_date === date);
    const hasActivity = dayRevisions.length > 0 || daySolved.length > 0;

    if (dayRevisions.length > 0) {
      const dayAvg =
        dayRevisions.reduce((sum, r) => sum + (r.score ?? 75), 0) / dayRevisions.length;
      running = running > 0 ? Math.round(running * 0.6 + dayAvg * 0.4) : Math.round(dayAvg);
    } else if (daySolved.length > 0) {
      running = Math.max(running, overallStrength || 55);
    } else if (running > 0) {
      running = Math.max(15, Math.round(running * 0.96));
    }

    // Anchor today's bar to live overall memory strength when strengths exist
    const value =
      idx === windowDates.length - 1 && overallStrength > 0
        ? overallStrength
        : Math.max(0, Math.min(100, running));

    return {
      date,
      label: weekdayLabel(date),
      value,
      hasActivity,
    };
  });
}
