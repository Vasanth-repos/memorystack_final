import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { HttpError } from './errors.ts';

export async function enforceRateLimit(
  client: SupabaseClient,
  userId: string,
  action: string,
  limit: number,
  windowSeconds: number
) {
  const { data: allowed, error: rpcError } = await client.rpc('check_and_increment_rate_limit', {
    p_user_id: userId,
    p_action: action,
    p_limit: limit,
    p_window_seconds: windowSeconds,
  });

  if (!rpcError && typeof allowed === 'boolean') {
    if (!allowed) {
      throw new HttpError(429, 'Rate limit reached. Try again later.');
    }
    return;
  }

  // Fallback for environments where the 20261130 atomic RPC migration has not run yet
  const now = Date.now();
  const start = new Date(Math.floor(now / (windowSeconds * 1000)) * windowSeconds * 1000).toISOString();
  const { data } = await client
    .from('api_rate_limits')
    .select('request_count')
    .eq('user_id', userId)
    .eq('action', action)
    .eq('window_started_at', start)
    .maybeSingle();

  const count = (data?.request_count ?? 0) + 1;
  if (count > limit) {
    throw new HttpError(429, 'Rate limit reached. Try again later.');
  }

  const { error } = await client.from('api_rate_limits').upsert({
    user_id: userId,
    action,
    window_started_at: start,
    request_count: count,
  });
  if (error) {
    throw new HttpError(500, 'Unable to enforce request limits.');
  }
}
