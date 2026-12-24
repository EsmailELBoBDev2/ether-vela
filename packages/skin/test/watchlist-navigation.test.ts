import { expect, test } from 'bun:test';
import { ready } from '../../core/src/store/state';
import type { Destination, VelaState } from '@vela/core';
import { navigationOf, WATCHLIST_DESTINATION } from '../../../apps/vela/src/navigation';

const library = (id: string, kind = 'movies'): Destination => ({ id, name: id, kind, dateDisplay: 'year', backdrop: '' });
const server = [library('movies'), library('shows', 'shows'), library('music', 'music')];
const state = (watchlist: object, watchlistAvailable = true, calendarAvailable = false) => ({
  auth: { phase: 'signed-in', serverKind: 'ether', serverId: 'srv-1', viewerId: 'viewer-a' },
  libraries: ready(server),
  home: ready({ screens: [], liveAvailable: false }),
  libraryOrders: {},
  ownerFeatures: { favoritesAllowed: true, playlistsAvailable: undefined, calendarAvailable, watchlistAvailable },
  watchlist,
} as unknown as VelaState);

test('watchlist sits after calendar, or at its place without one', () => {
  expect(navigationOf(state({ count: 2 }, true, true)).map(d => d.id))
    .toEqual(['movies', 'shows', '@vela/calendar', WATCHLIST_DESTINATION, 'music']);
  expect(navigationOf(state({ count: 2 }, true, false)).map(d => d.id))
    .toEqual(['movies', 'shows', WATCHLIST_DESTINATION, 'music']);
});

test('watchlist is hidden when empty, unoffered, or on an older server', () => {
  expect(navigationOf(state({ count: 0 })).map(d => d.id)).not.toContain(WATCHLIST_DESTINATION);
  expect(navigationOf(state({ any: false })).map(d => d.id)).not.toContain(WATCHLIST_DESTINATION);
  expect(navigationOf(state({ count: 5 }, false)).map(d => d.id)).not.toContain(WATCHLIST_DESTINATION);
  expect(navigationOf(state({ any: true })).map(d => d.id)).toContain(WATCHLIST_DESTINATION);
});
