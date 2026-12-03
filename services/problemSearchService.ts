import { invokeEdge } from '../lib/edgeFunctions';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { searchLocalCatalog } from '../lib/localCatalogSearch';
import { useStore } from '../store/useStore';
import type { Platform, ProblemSearchResponse, AddSolvedProblemInput } from '../types/problem';

export { searchLocalCatalog };

export async function searchProblems(platform: Platform, query: string, signal?: AbortSignal): Promise<ProblemSearchResponse> {
  if (isSupabaseConfigured) {
    try {
      const res = await invokeEdge<ProblemSearchResponse>('search-problems', {
        platform,
        query,
        limit: 10,
      });
      if (res && Array.isArray(res.items) && res.items.length > 0) {
        return res;
      }
    } catch {
      // Fallback to local catalog if edge function fails or is unreachable
    }
  }

  return searchLocalCatalog(platform, query, 10);
}

export async function addSolvedProblem(input: AddSolvedProblemInput): Promise<{ problemId: string; snapshotId: string }> {
  return invokeEdge<{ problemId: string; snapshotId: string }>('add-solved-problem', input);
}

export async function deleteProblemFromStack(problemId: string): Promise<void> {
  const store = useStore.getState();
  const currentUser = store.user;
  store.deleteProblem(problemId);

  if (isSupabaseConfigured && currentUser && currentUser.provider !== 'guest') {
    try {
      await supabase
        .from('problems')
        .delete()
        .eq('id', problemId)
        .eq('user_id', currentUser.id);
    } catch {
      // Best-effort cloud cleanup; local state is already updated
    }
  }
}
