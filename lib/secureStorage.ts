import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

export const SECURE_CHUNK_SIZE = 1800;

export function sanitizeStorageKey(key: string): string {
  return key.replace(/[^a-zA-Z0-9._-]/g, '_');
}

export function splitIntoChunks(value: string, chunkSize = SECURE_CHUNK_SIZE): string[] {
  if (value.length === 0) return [''];
  const chunks: string[] = [];
  for (let i = 0; i < value.length; i += chunkSize) {
    chunks.push(value.slice(i, i + chunkSize));
  }
  return chunks;
}

/**
 * Chunked Expo SecureStore adapter for Supabase auth sessions.
 * Stores JWTs in Android Keystore / iOS Keychain instead of plaintext AsyncStorage,
 * and transparently migrates any legacy AsyncStorage session on first read.
 */
export const secureAuthStorage = {
  async getItem(key: string): Promise<string | null> {
    const safeKey = sanitizeStorageKey(key);
    try {
      const countRaw = await SecureStore.getItemAsync(`${safeKey}.__chunks`);
      if (countRaw !== null) {
        const count = Number.parseInt(countRaw, 10);
        if (!Number.isFinite(count) || count <= 0) return null;
        const parts: string[] = [];
        for (let i = 0; i < count; i++) {
          const part = await SecureStore.getItemAsync(`${safeKey}.${i}`);
          if (part === null) return null;
          parts.push(part);
        }
        return parts.join('');
      }

      const direct = await SecureStore.getItemAsync(safeKey);
      if (direct !== null) return direct;

      // Migrate legacy plaintext AsyncStorage session if present
      const legacy = await AsyncStorage.getItem(key);
      if (legacy !== null) {
        await this.setItem(key, legacy);
        await AsyncStorage.removeItem(key).catch(() => {});
        return legacy;
      }
      return null;
    } catch {
      return null;
    }
  },

  async setItem(key: string, value: string): Promise<void> {
    const safeKey = sanitizeStorageKey(key);
    const chunks = splitIntoChunks(value);
    const prevCountRaw = await SecureStore.getItemAsync(`${safeKey}.__chunks`).catch(() => null);
    const prevCount = prevCountRaw ? Number.parseInt(prevCountRaw, 10) : 0;

    for (let i = 0; i < chunks.length; i++) {
      await SecureStore.setItemAsync(`${safeKey}.${i}`, chunks[i]);
    }
    await SecureStore.setItemAsync(`${safeKey}.__chunks`, String(chunks.length));
    await SecureStore.deleteItemAsync(safeKey).catch(() => {});

    // Clean up any leftover chunks if the new value is shorter
    if (Number.isFinite(prevCount) && prevCount > chunks.length) {
      for (let i = chunks.length; i < prevCount; i++) {
        await SecureStore.deleteItemAsync(`${safeKey}.${i}`).catch(() => {});
      }
    }
    await AsyncStorage.removeItem(key).catch(() => {});
  },

  async removeItem(key: string): Promise<void> {
    const safeKey = sanitizeStorageKey(key);
    const countRaw = await SecureStore.getItemAsync(`${safeKey}.__chunks`).catch(() => null);
    const count = countRaw ? Number.parseInt(countRaw, 10) : 0;

    if (Number.isFinite(count) && count > 0) {
      for (let i = 0; i < count; i++) {
        await SecureStore.deleteItemAsync(`${safeKey}.${i}`).catch(() => {});
      }
    }
    await SecureStore.deleteItemAsync(`${safeKey}.__chunks`).catch(() => {});
    await SecureStore.deleteItemAsync(safeKey).catch(() => {});
    await AsyncStorage.removeItem(key).catch(() => {});
  },
};
