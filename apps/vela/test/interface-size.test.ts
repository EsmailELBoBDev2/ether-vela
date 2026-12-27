import { expect, test } from 'bun:test';
import type { SecretStore } from '@vela/core';
import { readInterfaceSize, saveInterfaceSize } from '../src/interface-size';

test('a television defaults to Normal and each choice survives reading device storage again', () => {
  const values = new Map<string, string>();
  const storage: SecretStore = { get: key => values.get(key) ?? null, set: (key, value) => { values.set(key, value); } };
  expect(readInterfaceSize(storage, true)).toBe('normal');
  for (const size of ['small', 'normal', 'large'] as const) {
    saveInterfaceSize(storage, size);
    expect(readInterfaceSize(storage, true)).toBe(size);
  }
  expect(readInterfaceSize(storage, false)).toBeUndefined();
});

test('non-TV hosts skip the preference and TVs tolerate unavailable or invalid storage', () => {
  const missing: SecretStore = { get: () => { throw new Error('Unavailable'); }, set() {} };
  const invalid: SecretStore = { get: () => 'toString', set() {} };
  expect(readInterfaceSize(missing, true)).toBe('normal');
  expect(readInterfaceSize(invalid, true)).toBe('normal');
  const unread: SecretStore = { get: () => { throw new Error('Non-TV should skip storage'); }, set() {} };
  expect(readInterfaceSize(unread, false)).toBeUndefined();
});
