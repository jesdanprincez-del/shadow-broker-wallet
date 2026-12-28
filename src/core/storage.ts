import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * AsyncStorage holds only non-secret data (settings, encrypted vault blobs,
 * local activity journal). Recovery phrases and private keys never go here in
 * plaintext.
 */
export const STORAGE_KEYS = {
  VAULT: 'sbw.vault.v1',
  VAULT_META: 'sbw.vault.meta.v1',
  SETTINGS: 'sbw.settings.v1',
  ACTIVITY: 'sbw.activity.v1',
  LOGO_CACHE: 'sbw.tokenlogos.v1',
} as const;

export async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (raw == null) {
      return fallback;
    }
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function writeJson(key: string, value: unknown): Promise<void> {
  await AsyncStorage.setItem(key, JSON.stringify(value));
}

export async function removeKey(key: string): Promise<void> {
  await AsyncStorage.removeItem(key);
}
