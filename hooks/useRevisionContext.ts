import { useCallback, useEffect, useState } from 'react';
import type { RevisionContext } from '../types/revision';
import { getRevisionContext } from '../services/revisionService';
import { cacheRevisionContext, getCachedRevisionContext } from '../services/revisionCache';
import { useStore } from '../store/useStore';

export function useRevisionContext(id: string) {
  const userId = useStore(s => s.user?.id || 'anonymous');
  const [data, setData] = useState<RevisionContext>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  const load = useCallback(() => {
    setLoading(true);
    setError(undefined);
    getRevisionContext(id)
      .then(v => {
        setData(v);
        cacheRevisionContext(id, v, userId).catch(() => {});
      })
      .catch(async e => {
        const cached = await getCachedRevisionContext(id, userId);
        if (cached) setData(cached);
        else setError(e instanceof Error ? e.message : 'Unable to load revision.');
      })
      .finally(() => setLoading(false));
  }, [id, userId]);

  useEffect(load, [load]);

  return { data, loading, error, retry: load };
}
