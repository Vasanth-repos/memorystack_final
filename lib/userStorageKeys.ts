import type { SupportedLanguage } from '../types/problem.ts';

export const ACTIVE_USER_POINTER_KEY = 'memory-stack-active-uid-v2';

function sanitizeId(userId: string): string {
  const clean = userId.trim();
  if (!clean) return 'anonymous';
  return encodeURIComponent(clean);
}

/**
 * Storage keys strictly scoped by userId so switching accounts or sharing a device
 * can never leak data, drafts, or queue caches between users.
 */
export function userStoreKey(userId: string): string {
  return `memory-stack-user:${sanitizeId(userId)}`;
}

export function userQueueCacheKey(userId: string): string {
  return `cached_queue:${sanitizeId(userId)}`;
}

export function userQueueDateKey(userId: string): string {
  return `cache_date:${sanitizeId(userId)}`;
}

export function userDraftKey(userId: string, revisionId: string, language: SupportedLanguage): string {
  return `compiler-draft:${sanitizeId(userId)}:${revisionId}:${language}`;
}

export function userRevisionContextKey(userId: string, revisionId: string): string {
  return `revision-context:${sanitizeId(userId)}:${revisionId}`;
}

/**
 * Deterministic ID for local-only email accounts when Supabase cloud is not configured,
 * ensuring the same email reloads its own separate local data across sign-outs.
 */
export function localUserIdFromEmail(email: string): string {
  const normalized = email.trim().toLowerCase();
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `local-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Crash-safe JSON parsing helper that never throws on corrupted cache entries.
 */
export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : (parsed as T);
  } catch {
    return fallback;
  }
}

/**
 * Safely extract a user's display name or fallback cleanly without calling .split on undefined.
 */
export function safeFirstName(name?: string | null, email?: string | null): string {
  const clean = (name || '').trim();
  if (clean) {
    return clean.split(/\s+/)[0] || 'Learner';
  }
  const cleanEmail = (email || '').trim();
  if (cleanEmail.includes('@')) {
    return cleanEmail.split('@')[0] || 'Learner';
  }
  return 'Learner';
}

export function safeInitials(name?: string | null, email?: string | null): string {
  const source = (name || '').trim() || (email || '').split('@')[0] || 'MS';
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}
