import { expect, test } from 'bun:test';
import { credentialsReady, openingServer, type ServerOption } from '../src/widgets/auth/connect/model';

test('a blank password is ready only when the server supports it', () => {
  expect(credentialsReady('demo', '', true)).toBe(true);
  expect(credentialsReady('demo', '', false)).toBe(false);
  expect(credentialsReady('demo', 'secret', false)).toBe(true);
  expect(credentialsReady('  ', '', true)).toBe(false);
});

test('a remote opens the server list on a server that answers', () => {
  const server = (id: string, status: ServerOption['status'], selected = false): ServerOption =>
    ({ id, name: id, kind: 'ether', kindLabel: 'Ether', selected, status, viewer: '', message: '' });
  // The one last used no longer answers.
  expect(openingServer([server('a', 'unreachable'), server('b', 'ready'), server('c', 'unreachable', true)])).toBe('b');
  expect(openingServer([server('a', 'unreachable'), server('c', 'signed-out', true)])).toBe('c');
  expect(openingServer([server('a', 'unreachable')])).toBe('a');
  expect(openingServer([])).toBeUndefined();
});
