import { expect, test } from 'bun:test';
import { credentialsReady } from '../src/widgets/auth/connect/model';

test('a blank password is ready only when the server supports it', () => {
  expect(credentialsReady('demo', '', true)).toBe(true);
  expect(credentialsReady('demo', '', false)).toBe(false);
  expect(credentialsReady('demo', 'secret', false)).toBe(true);
  expect(credentialsReady('  ', '', true)).toBe(false);
});
