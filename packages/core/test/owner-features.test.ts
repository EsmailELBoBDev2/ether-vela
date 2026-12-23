import { expect, test } from 'bun:test';
import type { ServerCapabilities } from '@vela/protocol/types';
import { ownerFeatures } from '../src/store/owner-features';
import { Session } from '../src/store/session';
import type { VelaPlatform } from '../src/store/platform';
import { MemoryStore } from './helpers';

test('owner switches preserve each feature’s legacy default', () => {
  expect(ownerFeatures()).toEqual({ favoritesAllowed: true, playlistsAvailable: undefined, calendarAvailable: false, watchlistAvailable: false });
  expect(ownerFeatures({ favoritesList: { available: false } }).favoritesAllowed).toBe(true);
  expect(ownerFeatures({ favorites: { available: true }, playlists: { available: true }, calendar: { available: true } }))
    .toEqual({ favoritesAllowed: true, playlistsAvailable: true, calendarAvailable: true, watchlistAvailable: false });
  expect(ownerFeatures({ favorites: { available: false }, playlists: { available: false } }))
    .toEqual({ favoritesAllowed: false, playlistsAvailable: false, calendarAvailable: false, watchlistAvailable: false });
});

test('the same session applies new capability revisions and ignores stale answers', () => {
  const updates: ReturnType<typeof ownerFeatures>[] = [];
  const session = new Session({
    secrets: new MemoryStore(), device: { name: 'Browser', platform: 'web' }, appVersion: '0.2.90',
    media: Promise.resolve({}), artWidth: 640,
  } as unknown as VelaPlatform, next => updates.push(next));
  const capabilities = (revision: number, available: boolean) => ({
    revision, features: { favorites: { available }, playlists: { available }, calendar: { available } },
  } as ServerCapabilities);
  session.adoptCapabilities(capabilities(1, true));
  session.adoptCapabilities(capabilities(2, false), true);
  session.adoptCapabilities(capabilities(1, true));
  session.adoptCapabilities(capabilities(3, true), true);
  expect(updates).toEqual([
    { favoritesAllowed: true, playlistsAvailable: true, calendarAvailable: true, watchlistAvailable: false },
    { favoritesAllowed: false, playlistsAvailable: false, calendarAvailable: false, watchlistAvailable: false },
    { favoritesAllowed: true, playlistsAvailable: true, calendarAvailable: true, watchlistAvailable: false },
  ]);
});
