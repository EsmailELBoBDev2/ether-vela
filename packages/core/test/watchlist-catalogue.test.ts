import { expect, test } from 'bun:test';
import { Catalogue, libraryKey } from '../src/store/catalogue';
import { StateBox } from '../src/store/state';
import type { VelaState } from '../src/store';
import type { Session } from '../src/store/session';
import { watchlistVisible } from '../src/store/watchlist';
import { WATCHLIST_ID } from '../src/watchlist';
import type { LibraryContents } from '../src/wire';
import { libraries, libraryEntries } from '@vela/protocol/fixtures/libraries';

const baseState = () => ({
  library: {}, titles: {}, related: {}, rows: {}, collections: {}, watchlist: { count: 1, revision: 0 },
  titleFeedback: { hidden: new Set(), revision: 0 },
  home: { load: 'ready', value: undefined },
  search: { sections: [], fast: { items: [] }, descriptive: { items: [] }, ai: { items: [] } },
} as unknown as VelaState);

test('watchlist pages through the synthetic library and learns the count from its total', async () => {
  const box = new StateBox(baseState());
  const items = libraryEntries('movies').slice(0, 3);
  const library: LibraryContents['library'] = { ...libraries[0]!, id: WATCHLIST_ID, name: 'Watchlist', kind: 'mixed' };
  const session = {
    epoch: 0, onReset() {},
    async ready() {
      return {
        adapter: {
          library: async (_id: string, query: { cursor?: string }) => {
            const offset = Number(query.cursor ?? 0);
            return { library, items: [items[offset]!], sort: 'added', direction: 'desc',
              continuation: offset < 2 ? 'more' : 'exhausted', nextCursor: offset < 2 ? String(offset + 1) : undefined, total: 3 } as LibraryContents;
          },
        },
        images: async () => ({ origin: 'https://fixture.test' }),
      };
    },
  };
  const catalogue = new Catalogue(box, session as unknown as Session, () => 640);
  await catalogue.library(WATCHLIST_ID, {}, 1);
  await catalogue.library(WATCHLIST_ID, {}, 3);
  const key = libraryKey(WATCHLIST_ID, {});
  expect(box.get().library[key]?.value?.items).toHaveLength(3);
  expect(box.get().library[key]?.value?.canAvailability).toBe(true);
  expect(box.get().watchlist.count).toBe(3);
});

test('a failed watchlist request undoes the optimistic count; a confirmed one keeps it', async () => {
  for (const fail of [true, false]) {
    const state = baseState();
    (state as unknown as { titles: unknown }).titles = {
      film: { load: 'ready', value: {
        title: [{ id: 'film', kind: 'movie', name: 'Film', summary: '', airDate: '', year: 2026, rating: '', durationSeconds: 3600,
          progressSeconds: 0, played: false, favorite: false, watchlisted: false, showId: '', showName: '', episodeContext: '', contextParts: [],
          seasonId: '', seasonNumber: 0, episodeNumber: 0, genres: [], durationLabel: '', yearLabel: '', progressLabel: '',
          seasonNumberLabel: '', episodeNumberLabel: '', facts: '', poster: '', backdrop: '', logo: '', accent: '', receipt: '' }],
        ratings: [], trailerId: '', trailerReady: false, themeMusicUrl: '', themeMusicExpiresAt: 0, related: [], mediaFacts: [],
        resumePosition: '', crew: [], crewPeople: [], canPlay: true, resumeSeconds: 0, seasons: [], episodes: [], extras: [], cast: [], castPeople: [], pending: [],
      } },
    };
    const box = new StateBox(state);
    const adapter = {
      titleActions: async () => null,
      setTitleWatch: async () => { if (fail) throw new Error('refused'); },
      detail: async () => ({ title: { id: 'film', kind: 'movie', name: 'Film', summary: '', genres: [], artwork: [], watch: { positionSeconds: 0, played: false, favorite: false, watchlisted: !fail } }, extras: [], chapters: [], cast: [] }),
    };
    const session = { epoch: 0, onReset() {}, key: () => 'k', check() {}, async ready() { return { adapter, images: async () => ({ origin: 'https://fixture.test' }) }; } };
    const catalogue = new Catalogue(box, session as unknown as Session, () => 640);
    const mutation = catalogue.setTitleWatch('film', { watchlisted: true });
    await Promise.resolve();
    expect(box.get().watchlist.count).toBe(2);
    if (fail) {
      await expect(mutation).rejects.toThrow("That action couldn't be completed.");
      expect(box.get().watchlist.count).toBe(1);
    } else {
      await mutation;
      expect(box.get().watchlist.count).toBe(2);
    }
  }
});

test('without a count, removing a title keeps the tab until the list itself says it is empty', async () => {
  for (const left of [1, 0]) {
    const box = new StateBox({ ...baseState(), watchlist: { any: true, revision: 0 },
      auth: { phase: 'signed-in', serverKind: 'ether' }, ownerFeatures: { watchlistAvailable: true } } as unknown as VelaState);
    const library: LibraryContents['library'] = { ...libraries[0]!, id: WATCHLIST_ID, name: 'Watchlist', kind: 'mixed' };
    let reads = 0;
    const adapter = {
      titleActions: async () => null,
      setTitleWatch: async () => {},
      detail: async () => { throw new Error('not read'); },
      library: async () => { reads++; return { library, items: libraryEntries('movies').slice(0, left), sort: 'added', direction: 'desc', continuation: 'exhausted' } as LibraryContents; },
    };
    const session = { epoch: 0, onReset() {}, key: () => 'k', check() {}, async ready() { return { adapter, images: async () => ({ origin: 'https://fixture.test' }) }; } };
    const catalogue = new Catalogue(box, session as unknown as Session, () => 640);
    await catalogue.setTitleWatch('film', { watchlisted: false });
    expect(watchlistVisible(box.get())).toBe(true);
    await catalogue.library(WATCHLIST_ID, {}, 1);
    expect(reads).toBe(1);
    expect(box.get().watchlist).toEqual({ count: left, any: left > 0, revision: 1 });
    expect(watchlistVisible(box.get())).toBe(left > 0);
  }
});
