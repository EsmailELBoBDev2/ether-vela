import { expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { protectedSecrets, secretsReply } = require('../secrets');

test('protected secrets persist ciphertext and distinguish an empty value from a missing key', () => {
  const directory = mkdtempSync(join(tmpdir(), 'vela-secret-test-'));
  const provider = {
    isEncryptionAvailable: () => true,
    encryptString: (value: string) => Buffer.from(value).reverse(),
    decryptString: (bytes: Buffer) => Buffer.from(bytes).reverse().toString(),
  };
  try {
    const store = protectedSecrets(directory, provider);
    expect(store.canStore()).toBe(true);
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
    expect(fallback.canStore()).toBe(false);
    expect(() => fallback.set('vela.session', 'fallback')).toThrow('OS credential storage is unavailable');
    expect(() => fallback.get('vela.session')).toThrow('OS credential storage is unavailable');
    expect(store.get('vela.session')).toBe('');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('the secrets reply is decided before it is sent: stored values come back, failures and untrusted frames do not', () => {
  const store = new Map<string, string>([['vela.token', 'abc']]);
  const secrets = {
    get: (key: string) => store.get(key) ?? null,
    set: (key: string, value: string) => { if (key === 'vela.locked') throw new Error('locked'); store.set(key, value); },
  };
  expect(secretsReply(true, secrets, 'get', 'vela.token')).toEqual({ ok: true, value: 'abc' });
  expect(secretsReply(true, secrets, 'get', 'vela.missing')).toEqual({ ok: true, value: null });
  expect(secretsReply(true, secrets, 'set', 'vela.next', 'xyz')).toEqual({ ok: true });
  expect(store.get('vela.next')).toBe('xyz');
  expect(secretsReply(true, secrets, 'set', 'vela.locked', 'x')).toEqual({ ok: false });
  expect(secretsReply(false, secrets, 'get', 'vela.token')).toEqual({ ok: false });
  expect(secretsReply(true, secrets, 'delete', 'vela.token')).toEqual({ ok: false });
});

test('the shell reports a missing or locked keyring without trying to write a credential', () => {
  const directory = mkdtempSync(join(tmpdir(), 'vela-secret-test-'));
  const failure = () => { throw new Error('private provider detail'); };
  let encryptions = 0;
  try {
    for (const isEncryptionAvailable of [() => false, failure]) {
      const store = protectedSecrets(directory, {
        isEncryptionAvailable,
        encryptString: () => { encryptions++; return Buffer.from('fake'); },
      });
      expect(store.canStore()).toBe(false);
      expect(secretsReply(true, store, 'set', 'vela.session', 'fake value')).toEqual({ ok: false });
    }
    expect(encryptions).toBe(0);
    expect(readdirSync(directory)).toEqual([]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
