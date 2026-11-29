import AsyncStorage from '@react-native-async-storage/async-storage';
import type { RevisionContext } from '../types/revision';
import { safeJsonParse, userRevisionContextKey } from '../lib/userStorageKeys';

export async function cacheRevisionContext(
  id: string,
  value: RevisionContext,
  userId = 'anonymous'
): Promise<void> {
  try {
    await AsyncStorage.setItem(userRevisionContextKey(userId, id), JSON.stringify(value));
  } catch {
    // Non-fatal cache write
  }
}

export async function getCachedRevisionContext(
  id: string,
  userId = 'anonymous'
): Promise<RevisionContext | undefined> {
  try {
    const raw = await AsyncStorage.getItem(userRevisionContextKey(userId, id));
    const parsed = safeJsonParse<RevisionContext | undefined>(raw, undefined);
    if (parsed && parsed.revision && parsed.originalProblem) {
      return parsed;
    }
    return undefined;
  } catch {
    return undefined;
  }
}
