import AsyncStorage from '@react-native-async-storage/async-storage';
import { todayInTimeZone } from './dateOnly';
import { safeJsonParse, userQueueCacheKey, userQueueDateKey } from './userStorageKeys';

export async function cacheQueue(queue: unknown[], userId = 'anonymous') {
  try {
    await AsyncStorage.setItem(userQueueCacheKey(userId), JSON.stringify(queue));
    await AsyncStorage.setItem(userQueueDateKey(userId), todayInTimeZone());
  } catch {
    // Non-fatal storage failure
  }
}

export async function getCachedQueue<T = unknown>(userId = 'anonymous'): Promise<T[]> {
  try {
    const data = await AsyncStorage.getItem(userQueueCacheKey(userId));
    const parsed = safeJsonParse<T[]>(data, []);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
