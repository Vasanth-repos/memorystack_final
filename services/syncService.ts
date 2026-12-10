import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { invokeEdge } from '../lib/edgeFunctions';
import { useStore } from '../store/useStore';
import type { MemoryStrength, Problem, Revision, UserProfile } from '../types';
import type { AddSolvedProblemInput } from '../types/problem';

let inFlightSync: Promise<void> | null = null;

export async function upsertUserProfileInCloud(user: UserProfile): Promise<void> {
  if (!isSupabaseConfigured || user.provider === 'guest') return;
  try {
    await supabase.from('user_profiles').upsert(
      {
        id: user.id,
        email: user.email,
        full_name: user.name,
        avatar_url: user.avatarUrl ?? null,
        auth_provider: user.provider ?? 'email',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
  } catch {
    // Profile table may not exist prior to running migration; non-fatal
  }
}

export async function flushPendingSync(userId: string): Promise<void> {
  if (!isSupabaseConfigured) return;
  const state = useStore.getState();
  if (state.user?.id !== userId || state.user.provider === 'guest') return;
  if (state.pendingSyncQueue.length === 0) return;

  const syncedIds: string[] = [];

  for (const item of state.pendingSyncQueue) {
    if (useStore.getState().user?.id !== userId) break;
    try {
      if (item.kind === 'add_problem') {
        const input = item.payload.input as AddSolvedProblemInput;
        await invokeEdge<{ problemId: string; snapshotId?: string | null }>(
          'add-solved-problem',
          input
        );
        syncedIds.push(item.id);
      } else if (item.kind === 'complete_revision') {
        await invokeEdge('submit-solution', item.payload, 25000);
        syncedIds.push(item.id);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      // Drop permanently invalid 4xx payloads so they don't block newer queued items forever;
      // stop on transient network/5xx errors so items stay safely queued.
      if (/^(Invalid|Unsupported|Could not add|Problem URL)/i.test(msg)) {
        syncedIds.push(item.id);
        continue;
      }
      break;
    }
  }

  if (syncedIds.length > 0) {
    useStore.getState().removePendingSyncIds(syncedIds);
  }
}

/**
 * Pulls the authenticated user's isolated rows from Supabase (enforced by both RLS and explicit user_id filter).
 * Re-attaches latest solution snapshot code/complexity onto each Problem object.
 */
export async function syncUserDataFromCloud(
  userId: string,
  options?: { force?: boolean }
): Promise<void> {
  if (!isSupabaseConfigured || !userId || userId === 'demo-user') return;
  if (inFlightSync) {
    if (options?.force) {
      await inFlightSync.catch(() => {});
    } else {
      return inFlightSync;
    }
  }

  const run = (async () => {
    const store = useStore.getState();
    if (store.user?.id !== userId || store.user.provider === 'guest') return;

    store.setSyncStatus({ syncing: true, syncError: null });

    try {
      await upsertUserProfileInCloud(store.user);
      await flushPendingSync(userId);

      const [problemsRes, snapshotsRes, revisionsRes, strengthRes] = await Promise.all([
        supabase
          .from('problems')
          .select('*')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(500),
        supabase
          .from('solution_snapshots')
          .select('problem_id, language, source_code, explanation, time_complexity, space_complexity, created_at, is_successful')
          .eq('user_id', userId)
          .eq('is_successful', true)
          .order('created_at', { ascending: false })
          .limit(1000),
        supabase
          .from('revisions')
          .select('*')
          .eq('user_id', userId)
          .order('due_date', { ascending: true })
          .limit(5000),
        supabase
          .from('memory_strength')
          .select('*')
          .eq('user_id', userId)
          .limit(200),
      ]);

      if (problemsRes.error) throw new Error(problemsRes.error.message);
      if (snapshotsRes.error) throw new Error(snapshotsRes.error.message);
      if (revisionsRes.error) throw new Error(revisionsRes.error.message);
      if (strengthRes.error) throw new Error(strengthRes.error.message);

      // Map most recent successful solution snapshot per problem
      const latestSnapByProblem = new Map<
        string,
        {
          language?: string | null;
          source_code?: string | null;
          explanation?: string | null;
          time_complexity?: string | null;
          space_complexity?: string | null;
        }
      >();
      if (Array.isArray(snapshotsRes.data)) {
        for (const snap of snapshotsRes.data) {
          if (snap?.problem_id && !latestSnapByProblem.has(snap.problem_id)) {
            latestSnapByProblem.set(snap.problem_id, snap);
          }
        }
      }

      const hydratedProblems: Problem[] = (problemsRes.data ?? []).map((row: any) => {
        const snap = latestSnapByProblem.get(row.id);
        return {
          id: row.id,
          user_id: row.user_id,
          name: row.name,
          platform: row.platform,
          difficulty: row.difficulty || 'Medium',
          topic: row.topic || 'Algorithms',
          subtopic: row.subtopic || 'General',
          pattern: row.pattern || 'Standard Pattern',
          url: row.url ?? undefined,
          solved_date: row.solved_date,
          created_at: row.created_at,
          source_code: snap?.source_code ?? undefined,
          language: snap?.language ?? row.preferred_language ?? undefined,
          explanation: snap?.explanation ?? row.user_notes ?? undefined,
          time_complexity: snap?.time_complexity ?? undefined,
          space_complexity: snap?.space_complexity ?? undefined,
        };
      });

      const hydratedRevisions: Revision[] = (revisionsRes.data ?? []).map((row: any) => ({
        id: row.id,
        problem_id: row.problem_id,
        user_id: row.user_id,
        revision_number: row.revision_number,
        due_date: row.due_date,
        status: row.status === 'in_progress' ? 'pending' : row.status,
        score: row.score ?? undefined,
        time_taken: row.time_taken ?? undefined,
        time_complexity: row.time_complexity ?? undefined,
        space_complexity: row.space_complexity ?? undefined,
        attempts: row.attempts ?? undefined,
        completed_date: row.completed_date ?? undefined,
        recommended_problem_name: row.recommended_problem_name ?? undefined,
        recommended_problem_url: row.recommended_problem_url ?? undefined,
      }));

      const hydratedStrengths: MemoryStrength[] = (strengthRes.data ?? []).map((row: any) => ({
        id: row.id,
        user_id: row.user_id,
        topic: row.topic,
        strength_score: row.strength_score ?? 0,
        revision_count: row.revision_count ?? 0,
        success_rate: row.success_rate ?? 0,
        avg_score: row.avg_score ?? 0,
        last_revision_date: row.last_revision_date ?? undefined,
        next_revision_date: row.next_revision_date ?? undefined,
      }));

      useStore.getState().applyCloudSnapshot(userId, {
        problems: hydratedProblems,
        revisions: hydratedRevisions,
        strengths: hydratedStrengths,
      });
    } catch (e) {
      useStore.getState().setSyncStatus({
        syncError: e instanceof Error ? e.message : 'Unable to sync with cloud right now.',
      });
    } finally {
      useStore.getState().setSyncStatus({ syncing: false });
      inFlightSync = null;
    }
  })();

  inFlightSync = run;
  return run;
}
