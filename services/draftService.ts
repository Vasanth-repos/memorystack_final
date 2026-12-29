import AsyncStorage from '@react-native-async-storage/async-storage';
import type { CompilerLanguage } from '../types/problem';
import { isDraftFresh } from '../lib/draftExpiry';
import { safeJsonParse, userDraftKey } from '../lib/userStorageKeys';

export async function loadDraft(
  id: string,
  language: CompilerLanguage,
  userId = 'anonymous'
): Promise<string | null> {
  try {
    const storageKey = userDraftKey(userId, id, language);
    const raw = await AsyncStorage.getItem(storageKey);
    if (!raw) return null;
    const value = safeJsonParse<{ source?: string; savedAt?: number } | null>(raw, null);
    if (!value || typeof value.source !== 'string' || typeof value.savedAt !== 'number') {
      await AsyncStorage.removeItem(storageKey).catch(() => {});
      return null;
    }
    if (!isDraftFresh(value.savedAt)) {
      await AsyncStorage.removeItem(storageKey).catch(() => {});
      return null;
    }
    return value.source;
  } catch {
    return null;
  }
}

export async function saveDraft(
  id: string,
  language: CompilerLanguage,
  source: string,
  userId = 'anonymous'
): Promise<void> {
  try {
    await AsyncStorage.setItem(
      userDraftKey(userId, id, language),
      JSON.stringify({ source, savedAt: Date.now() })
    );
  } catch {
    // Keep editor responsive even if storage quota is temporarily full
  }
}

export async function clearDrafts(id: string, userId = 'anonymous'): Promise<void> {
  try {
    await Promise.all(
      (['python', 'cpp', 'java', 'javascript', 'c', 'go', 'php', 'ruby'] as CompilerLanguage[]).map(l =>
        AsyncStorage.removeItem(userDraftKey(userId, id, l))
      )
    );
  } catch {
    // Non-fatal cleanup
  }
}
