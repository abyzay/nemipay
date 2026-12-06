import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

const CHUNK_SIZE = 1800;
const CHUNK_META_PREFIX = '__nemipay_chunks__:';

function chunkKey(baseKey: string, index: number): string {
  return `${baseKey}.__c${index}`;
}

async function removeChunks(baseKey: string, count: number): Promise<void> {
  await Promise.all(
    Array.from({ length: count }, (_, idx) => SecureStore.deleteItemAsync(chunkKey(baseKey, idx)))
  );
}

/**
 * Adaptador cifrado basado en expo-secure-store (Keychain en iOS / Keystore en Android)
 * con fragmentación automática para sesiones Supabase que superen 2048 bytes.
 */
export const secureSupabaseStorage = {
  async getItem(key: string): Promise<string | null> {
    if (Platform.OS === 'web') {
      return null;
    }

    const raw = await SecureStore.getItemAsync(key);
    if (!raw || !raw.startsWith(CHUNK_META_PREFIX)) {
      return raw;
    }

    const count = Number.parseInt(raw.slice(CHUNK_META_PREFIX.length), 10);
    if (!Number.isFinite(count) || count <= 0) {
      return null;
    }

    const parts = await Promise.all(
      Array.from({ length: count }, (_, idx) => SecureStore.getItemAsync(chunkKey(key, idx)))
    );

    if (parts.some((part) => part === null)) {
      return null;
    }

    return parts.join('');
  },

  async setItem(key: string, value: string): Promise<void> {
    if (Platform.OS === 'web') {
      return;
    }

    const existing = await SecureStore.getItemAsync(key);
    const prevCount =
      existing && existing.startsWith(CHUNK_META_PREFIX)
        ? Number.parseInt(existing.slice(CHUNK_META_PREFIX.length), 10)
        : 0;

    if (value.length <= CHUNK_SIZE) {
      await SecureStore.setItemAsync(key, value);
      if (Number.isFinite(prevCount) && prevCount > 0) {
        await removeChunks(key, prevCount);
      }
      return;
    }

    const chunks: string[] = [];
    for (let offset = 0; offset < value.length; offset += CHUNK_SIZE) {
      chunks.push(value.slice(offset, offset + CHUNK_SIZE));
    }

    await Promise.all(
      chunks.map((chunk, idx) => SecureStore.setItemAsync(chunkKey(key, idx), chunk))
    );
    await SecureStore.setItemAsync(key, `${CHUNK_META_PREFIX}${chunks.length}`);

    if (Number.isFinite(prevCount) && prevCount > chunks.length) {
      await Promise.all(
        Array.from({ length: prevCount - chunks.length }, (_, offset) =>
          SecureStore.deleteItemAsync(chunkKey(key, chunks.length + offset))
        )
      );
    }
  },

  async removeItem(key: string): Promise<void> {
    if (Platform.OS === 'web') {
      return;
    }

    const existing = await SecureStore.getItemAsync(key);
    const prevCount =
      existing && existing.startsWith(CHUNK_META_PREFIX)
        ? Number.parseInt(existing.slice(CHUNK_META_PREFIX.length), 10)
        : 0;

    await SecureStore.deleteItemAsync(key);
    if (Number.isFinite(prevCount) && prevCount > 0) {
      await removeChunks(key, prevCount);
    }
  },
};
