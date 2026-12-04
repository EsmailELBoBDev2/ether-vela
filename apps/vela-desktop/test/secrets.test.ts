import { expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { protectedSecrets } = require('../secrets');

test('protected secrets persist ciphertext and distinguish an empty value from a missing key', () => {
  const directory = mkdtempSync(join(tmpdir(), 'vela-secret-test-'));
  const provider = {
    isEncryptionAvailable: () => true,
    encryptString: (value: string) => Buffer.from(value).reverse(),
    decryptString: (bytes: Buffer) => Buffer.from(bytes).reverse().toString(),
  };
  try {
    const store = protectedSecrets(directory, provider);
    expect(store.get('vela.session')).toBeNull();
    store.set('vela.session', 'test credential');
    const root = join(directory, 'protected-secrets');
    const [file] = readdirSync(root);
    expect(readFileSync(join(root, file), 'utf8')).not.toContain('test credential');
    expect(protectedSecrets(directory, provider).get('vela.session')).toBe('test credential');
    store.set('vela.session', '');
    expect(store.get('vela.session')).toBe('');
    expect(readdirSync(root)).toHaveLength(1);
    expect(() => store.set('../outside', 'test')).toThrow('Invalid secret key');
    const fallback = protectedSecrets(directory, { ...provider, getSelectedStorageBackend: () => 'basic_text' });
    expect(() => fallback.set('vela.session', 'fallback')).toThrow('OS credential storage is unavailable');
    expect(() => fallback.get('vela.session')).toThrow('OS credential storage is unavailable');
    expect(store.get('vela.session')).toBe('');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
