import { expect, test } from 'bun:test';
import type { ServerAdapter } from '../src/adapter';
import { hasPasswordSignIn } from '../src/adapter/capabilities';
import { nativeConnection } from '../src/adapter/connection';
import { EtherAdapter } from '../src/adapter/ether';
import { FakeCredentials } from './helpers';

const origin = 'https://media.example';
const credentials = new FakeCredentials(null);

test.each(['jellyfin', 'emby', 'silo', 'plex'] as const)('%s advertises its password sign-in requirements', kind => {
  const { adapter } = nativeConnection({ id: kind, kind, name: kind, origin, basePath: '/' }, credentials, () => {});
  expect(hasPasswordSignIn(adapter)).toBe(kind !== 'plex');
  expect(hasPasswordSignIn(adapter) && adapter.allowsEmptyPassword === true).toBe(kind === 'jellyfin' || kind === 'emby');
});

test('Ether requires a password', () => {
  const adapter: ServerAdapter = new EtherAdapter(origin, credentials, 'test');
  expect(hasPasswordSignIn(adapter)).toBe(true);
  expect(hasPasswordSignIn(adapter) && adapter.allowsEmptyPassword === true).toBe(false);
});
