import { describe, expect, test } from 'bun:test';
import { adjustWatchlist, offersWatchlist, watchlistBootstrap, watchlistVisible, watchlistWireQuery, WATCHLIST_ID } from '../src/store/watchlist';
import { ownerFeatures } from '../src/store/owner-features';
import { libraryKey } from '../src/store/catalogue';
import type { VelaState } from '../src/store';

const state = (watchlist: object, features?: object, kind = 'ether') => ({
  auth: { phase: 'signed-in', serverKind: kind },
  ownerFeatures: ownerFeatures(features as never),
  watchlist,
} as unknown as VelaState);

describe('watchlist offer and visibility', () => {
  test('older servers and other servers offer nothing', () => {
    expect(offersWatchlist('ether', undefined)).toBe(false);
    expect(offersWatchlist('ether', { available: false })).toBe(false);
    expect(offersWatchlist('plex', { available: true })).toBe(false);
    expect(ownerFeatures().watchlistAvailable).toBe(false);
    expect(watchlistVisible(state({ count: 3 }, {}))).toBe(false);
    expect(watchlistVisible(state({ count: 3 }, { watchlist: { available: true } }, 'plex'))).toBe(false);
  });

  test('both bootstrap shapes', () => {
    expect(watchlistBootstrap({ count: 2 })).toEqual({ count: 2, revision: 0 });
    expect(watchlistBootstrap({ any: true })).toEqual({ any: true, revision: 0 });
    expect(watchlistBootstrap({ any: false })).toEqual({ any: false, revision: 0 });
    expect(watchlistBootstrap(undefined)).toBeUndefined();
  });

  test('shows only with at least one title', () => {
    const feature = { watchlist: { available: true } };
    expect(watchlistVisible(state({ count: 1 }, feature))).toBe(true);
    expect(watchlistVisible(state({ count: 0 }, feature))).toBe(false);
    expect(watchlistVisible(state({ any: true }, feature))).toBe(true);
    expect(watchlistVisible(state({ any: false }, feature))).toBe(false);
    expect(watchlistVisible(state({}, feature))).toBe(false);
  });

  test('add and remove adjust the count at once', () => {
    expect(adjustWatchlist({ count: 1, revision: 0 }, true)).toEqual({ count: 2, any: true, revision: 0 });
    expect(adjustWatchlist({ count: 1, revision: 0 }, false)).toEqual({ count: 0, any: false, revision: 0 });
    expect(adjustWatchlist({ any: true, revision: 0 }, true)).toEqual({ any: true, revision: 0 });
    expect(adjustWatchlist({ any: true, revision: 0 }, false)).toEqual({ any: false, revision: 0 });
  });

  test('query parameters follow the contract defaults', () => {
    expect(watchlistWireQuery({})).toEqual({ sort: 'added', direction: 'desc' });
    expect(watchlistWireQuery({ sort: 'title', direction: 'asc', kind: 'show', availability: 'waiting', cursor: 'c', limit: 50 }))
      .toEqual({ cursor: 'c', limit: 50, sort: 'title', direction: 'asc', kind: 'show', availability: 'waiting' });
    expect(watchlistWireQuery({ sort: 'year', kind: 'episode', availability: 'soon' } as never)).toEqual({ sort: 'added', direction: 'desc' });
    expect(WATCHLIST_ID).toBe('@vela/watchlist');
    expect(libraryKey(WATCHLIST_ID, { availability: 'available' })).not.toBe(libraryKey(WATCHLIST_ID, {}));
  });
});
