import { describe, expect, test } from 'bun:test';
import {
  createSecretVault,
  normalizeDataDirectory,
  SECRET_STORAGE_PREFIX,
  type NativeVelaKeystore,
  type SecretBackingStorage,
} from '../src/secret-vault';

function makeBacking(initial: Record<string, string> = {}): {
  data: Map<string, string>;
  storage: SecretBackingStorage;
} {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    storage: {
      async getAllKeys() { return [...data.keys()]; },
      async multiGet(keys) { return keys.map(k => [k, data.get(k) ?? null] as [string, string | null]); },
      async setItem(key, value) { data.set(key, value); },
      async removeItem(key) { data.delete(key); },
    },
  };
}

function makeFakeKeystore(level: 'tee' | 'software' = 'tee', options?: { requireDataDir?: boolean }): NativeVelaKeystore & { dataDir: string | null } {
  // Deterministic reversible envelope that authenticates alias + AAD without external crypto deps.
  let counter = 0;
  let dataDir: string | null = null;
  return {
    get dataDir() { return dataDir; },
    setDataDirectory(dir: string) {
      dataDir = dir;
      return true;
    },
    isAvailable: () => (options?.requireDataDir ? dataDir !== null : true),
    getSecurityLevel: () => level,
    seal(alias, aad, plaintext) {
      counter += 1;
      const iv = Buffer.from(`iv-${counter}`).toString('base64');
      const payload = Buffer.from(JSON.stringify({ alias, aad, plaintext }), 'utf8').toString('base64');
      return `v1:${iv}:${payload}`;
    },
    unseal(alias, aad, envelope) {
      const parts = envelope.split(':');
      if (parts.length !== 3 || parts[0] !== 'v1') throw new Error('bad envelope');
      const decoded = JSON.parse(Buffer.from(parts[2]!, 'base64').toString('utf8')) as {
        alias: string;
        aad: string;
        plaintext: string;
      };
      if (decoded.alias !== alias || decoded.aad !== aad) throw new Error('auth tag mismatch');
      return decoded.plaintext;
    },
  };
}

describe('Vega encrypted secret vault', () => {
  test('normalizes app private data directory URIs and rejects unsafe paths', () => {
    expect(normalizeDataDirectory('file:///data/')).toBe('/data');
    expect(normalizeDataDirectory('/data/org.vela.vega/')).toBe('/data/org.vela.vega');
    expect(normalizeDataDirectory('/')).toBeNull();
    expect(normalizeDataDirectory('/data/../etc')).toBeNull();
    expect(normalizeDataDirectory('relative/path')).toBeNull();
    expect(normalizeDataDirectory(null)).toBeNull();
  });

  test('passes the app private data directory to native keystore before probing availability', async () => {
    const { storage } = makeBacking();
    const keystore = makeFakeKeystore('software', { requireDataDir: true });

    const vault = createSecretVault(storage, keystore, {
      dataDirectory: () => 'file:///data/org.vela.vega/',
      warn: () => {},
    });
    expect(await vault.load()).toBe('software');
    expect(keystore.dataDir).toBe('/data/org.vela.vega');
  });

  test('falls back to memory-only if software fallback lacks an app private data directory', async () => {
    const { data, storage } = makeBacking();
    const keystore = makeFakeKeystore('software', { requireDataDir: true });

    const vault = createSecretVault(storage, keystore, {
      dataDirectory: () => null,
      warn: () => {},
    });
    expect(await vault.load()).toBe('memory-only');
    vault.store.set('vela.session', 'secret-token');
    await vault.flush();
    expect(data.size).toBe(0);
  });

  test('seals secrets under v1 envelopes and restores across cold restart', async () => {
    const { data, storage } = makeBacking();
    const keystore = makeFakeKeystore('tee');

    const first = createSecretVault(storage, keystore, { warn: () => {} });
    expect(await first.load()).toBe('tee');

    first.store.set('vela.session', '{"accessToken":"tok-secret-123"}');
    expect(first.store.get('vela.session')).toBe('{"accessToken":"tok-secret-123"}');
    await first.flush();

    const stored = data.get(SECRET_STORAGE_PREFIX + 'vela.session');
    expect(stored).toBeDefined();
    expect(stored!.startsWith('v1:')).toBe(true);
    expect(stored!).not.toContain('tok-secret-123');

    // Simulate process kill + cold relaunch with a fresh vault instance.
    const second = createSecretVault(storage, keystore, { warn: () => {} });
    expect(await second.load()).toBe('tee');
    expect(second.store.get('vela.session')).toBe('{"accessToken":"tok-secret-123"}');
  });

  test('resolves a lazy native keystore provider when load() runs after TurboModule init', async () => {
    const { data, storage } = makeBacking();
    let available: NativeVelaKeystore | null = null;
    const vault = createSecretVault(storage, () => available, { warn: () => {} });

    // TurboModule finishes registering after module evaluation but before load().
    available = makeFakeKeystore('tee');
    expect(await vault.load()).toBe('tee');

    vault.store.set('vela.session', 'lazy-secret');
    await vault.flush();
    expect(data.get(SECRET_STORAGE_PREFIX + 'vela.session')?.startsWith('v1:')).toBe(true);
  });

  test('rejects ciphertext transplanted across storage keys (AAD binding)', async () => {
    const { data, storage } = makeBacking();
    const keystore = makeFakeKeystore('tee');

    const writer = createSecretVault(storage, keystore, { warn: () => {} });
    await writer.load();
    writer.store.set('vela.session', 'secret-a');
    await writer.flush();

    // Transplant ciphertext from vela.session to vela.device.
    const envelope = data.get(SECRET_STORAGE_PREFIX + 'vela.session')!;
    data.set(SECRET_STORAGE_PREFIX + 'vela.device', envelope);

    const warnings: string[] = [];
    const reader = createSecretVault(storage, keystore, { warn: msg => warnings.push(msg) });
    await reader.load();

    expect(reader.store.get('vela.session')).toBe('secret-a');
    expect(reader.store.get('vela.device')).toBeNull();
    expect(warnings.length).toBe(1);
  });

  test('deletes persisted secret when cleared with empty string', async () => {
    const { data, storage } = makeBacking();
    const keystore = makeFakeKeystore('software');

    const vault = createSecretVault(storage, keystore, { warn: () => {} });
    expect(await vault.load()).toBe('software');
    vault.store.set('vela.session', 'token-1');
    vault.store.set('vela.session', '');
    await vault.flush();

    expect(vault.store.get('vela.session')).toBeNull();
    expect(data.has(SECRET_STORAGE_PREFIX + 'vela.session')).toBe(false);
  });

  test('never writes plaintext to backing storage when native keystore is unavailable', async () => {
    const { data, storage } = makeBacking();
    const vault = createSecretVault(storage, null, { warn: () => {} });
    expect(await vault.load()).toBe('memory-only');

    vault.store.set('vela.session', 'super-secret-token');
    await vault.flush();

    expect(vault.store.get('vela.session')).toBe('super-secret-token');
    expect(data.size).toBe(0);
  });

  test('never writes plaintext when native seal throws', async () => {
    const { data, storage } = makeBacking();
    const broken: NativeVelaKeystore = {
      isAvailable: () => true,
      getSecurityLevel: () => 'tee',
      seal() { throw new Error('TEE busy'); },
      unseal() { throw new Error('TEE busy'); },
    };

    const warnings: string[] = [];
    const vault = createSecretVault(storage, broken, { warn: msg => warnings.push(msg) });
    expect(await vault.load()).toBe('tee');
    vault.store.set('vela.session', 'must-not-leak');
    await vault.flush();

    expect(vault.store.get('vela.session')).toBe('must-not-leak');
    expect(data.size).toBe(0);
    expect(warnings.length).toBe(1);
  });

  test('ignores corrupted envelopes on load without failing startup', async () => {
    const { storage } = makeBacking({
      [SECRET_STORAGE_PREFIX + 'vela.session']: 'not-a-valid-envelope',
      'vela.preference.skin': 'index',
    });
    const keystore = makeFakeKeystore('tee');
    const warnings: string[] = [];
    const vault = createSecretVault(storage, keystore, { warn: msg => warnings.push(msg) });
    expect(await vault.load()).toBe('tee');
    expect(vault.store.get('vela.session')).toBeNull();
    expect(warnings.length).toBe(1);
  });
});
