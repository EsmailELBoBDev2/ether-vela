import type { SecretStore } from '@vela/core';

export const SECRET_STORAGE_PREFIX = 'vela.secret.v1.';
export const SECRET_KEY_ALIAS = 'org.vela.vega.secrets.v1';

export type KeystoreSecurityLevel = 'tee' | 'software' | 'unavailable';
export type SecretVaultBackend = 'tee' | 'software' | 'memory-only';

export interface NativeVelaKeystore {
  setDataDirectory?(dataDir: string): boolean;
  isAvailable(): boolean;
  getSecurityLevel(): string;
  getDiagnostics?(): string;
  seal(keyAlias: string, aad: string, plaintext: string): string;
  unseal(keyAlias: string, aad: string, envelope: string): string;
  deleteKey?(keyAlias: string): boolean;
}

export type NativeKeystoreProvider = NativeVelaKeystore | null | (() => NativeVelaKeystore | null);

export interface SecretBackingStorage {
  getAllKeys(): Promise<readonly string[]>;
  multiGet(keys: readonly string[]): Promise<readonly [string, string | null][]>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export interface SecretVault {
  readonly store: SecretStore;
  load(): Promise<SecretVaultBackend>;
  backend(): SecretVaultBackend;
  flush(): Promise<void>;
}

function normalizeLevel(raw: string | undefined): KeystoreSecurityLevel {
  if (raw === 'tee' || raw === 'software') return raw;
  return 'unavailable';
}

export function normalizeDataDirectory(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let path = raw.trim();
  if (path.startsWith('file://')) path = path.slice('file://'.length);
  while (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
  if (path.length < 2 || !path.startsWith('/')) return null;
  if (path.split('/').includes('..')) return null;
  return path;
}

/**
 * Encrypted secret vault for Vega OS.
 *
 * - Plaintext values live only in process memory for synchronous `@vela/core` reads.
 * - Persisted entries in AsyncStorage are authenticated AES-256-GCM envelopes sealed
 *   by the native `VelaKeystore` TurboModule (AAD-bound to the storage key name so
 *   ciphertext cannot be transplanted).
 * - When Vega OS exposes a TEE private keystore to 3P apps (`backend === 'tee'`), the
 *   key is hardware-backed and non-exportable.
 * - On Vega OS 2.1, 3P apps do not have access to a hardware-backed private keystore;
 *   `VelaKeystore` falls back to **software-only encryption** (`backend === 'software'`):
 *   native OS `ICrypto` AES-256-GCM using a `0600` key file inside the app's private
 *   data directory (`FileSystem.documentDirectory`). That fallback is **software-only
 *   (key stored on device) and is NOT hardware-backed**.
 * - If the native module or app private data directory is unavailable or sealing fails,
 *   secrets remain strictly in memory (`memory-only`) and are NEVER written in plaintext
 *   to AsyncStorage.
 */
export function createSecretVault(
  backing: SecretBackingStorage,
  nativeOrProvider: NativeKeystoreProvider,
  options?: {
    keyAlias?: string;
    prefix?: string;
    dataDirectory?: string | null | (() => string | null | undefined);
    warn?: (message: string, detail?: unknown) => void;
  },
): SecretVault {
  const keyAlias = options?.keyAlias ?? SECRET_KEY_ALIAS;
  const prefix = options?.prefix ?? SECRET_STORAGE_PREFIX;
  const warn = options?.warn ?? ((message: string, detail?: unknown) => console.warn(message, detail ?? ''));

  const cache = new Map<string, string>();
  const pendingWrites = new Map<string, Promise<void>>();
  let resolvedNative: NativeVelaKeystore | null =
    typeof nativeOrProvider === 'function' ? null : nativeOrProvider;
  let currentBackend: SecretVaultBackend = 'memory-only';

  function resolveNative(): NativeVelaKeystore | null {
    if (resolvedNative) return resolvedNative;
    if (typeof nativeOrProvider === 'function') {
      try {
        resolvedNative = nativeOrProvider();
      } catch (error) {
        warn('Vela Vega keystore lookup failed; keeping secrets in memory only', error);
        resolvedNative = null;
      }
    }
    return resolvedNative;
  }

  function resolveDataDirectory(): string | null {
    const raw = typeof options?.dataDirectory === 'function'
      ? options.dataDirectory()
      : options?.dataDirectory;
    return normalizeDataDirectory(raw);
  }

  function probeBackend(): SecretVaultBackend {
    const native = resolveNative();
    if (!native) return 'memory-only';
    try {
      const dataDir = resolveDataDirectory();
      if (dataDir && typeof native.setDataDirectory === 'function') {
        native.setDataDirectory(dataDir);
      }
      if (!native.isAvailable()) return 'memory-only';
      const level = normalizeLevel(native.getSecurityLevel());
      return level === 'unavailable' ? 'memory-only' : level;
    } catch (error) {
      warn('Vela Vega keystore probe failed; keeping secrets in memory only', error);
      return 'memory-only';
    }
  }

  function enqueue(key: string, task: () => Promise<void>): void {
    const prev = pendingWrites.get(key) ?? Promise.resolve();
    const next = prev.then(task, task).catch(error => {
      warn(`Vela Vega secret write failed for ${key}`, error);
    });
    pendingWrites.set(key, next);
    void next.finally(() => {
      if (pendingWrites.get(key) === next) pendingWrites.delete(key);
    });
  }

  async function load(): Promise<SecretVaultBackend> {
    currentBackend = probeBackend();
    const native = resolveNative();
    if (currentBackend === 'memory-only' || !native) {
      return currentBackend;
    }

    const keys = (await backing.getAllKeys()).filter(key => key.startsWith(prefix));
    if (!keys.length) return currentBackend;

    const entries = await backing.multiGet(keys);
    for (const [storageKey, envelope] of entries) {
      if (!envelope) continue;
      const logicalKey = storageKey.slice(prefix.length);
      if (!logicalKey) continue;
      try {
        const plaintext = native.unseal(keyAlias, storageKey, envelope);
        cache.set(logicalKey, plaintext);
      } catch (error) {
        warn(`Vela Vega discarded unreadable secret entry ${logicalKey}`, error);
      }
    }
    return currentBackend;
  }

  const store: SecretStore = {
    get(key: string): string | null {
      return cache.get(key) ?? null;
    },
    set(key: string, value: string): void {
      const storageKey = prefix + key;
      if (!value) {
        cache.delete(key);
        if (currentBackend !== 'memory-only') {
          enqueue(key, () => backing.removeItem(storageKey));
        }
        return;
      }

      cache.set(key, value);
      const native = resolveNative();
      if (currentBackend === 'memory-only' || !native) {
        // Strict invariant: never persist plaintext when device keystore is unavailable.
        return;
      }

      let sealed: string;
      try {
        sealed = native.seal(keyAlias, storageKey, value);
      } catch (error) {
        warn(`Vela Vega could not seal secret ${key}; keeping in memory only`, error);
        return;
      }

      if (!sealed.startsWith('v1:')) {
        warn(`Vela Vega refused to persist non-enveloped secret for ${key}`);
        return;
      }

      enqueue(key, () => backing.setItem(storageKey, sealed));
    },
  };

  async function flush(): Promise<void> {
    await Promise.all([...pendingWrites.values()]);
  }

  return {
    store,
    load,
    backend: () => currentBackend,
    flush,
  };
}
