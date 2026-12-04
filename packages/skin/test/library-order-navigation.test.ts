// The shell's navigation follows the viewer's library order and leaves out the libraries they
// hid (apps/vela/src/navigation.ts), while everything else reads every library.
import { describe, expect, test } from 'bun:test';
import { ready } from '../../core/src/store/state';
import { homeHiddenLibraries, LIVE_TV_DESTINATION_ID, manageableLibraries, viewerLibraryOrder } from '../../core/src/store/library-orders';
import { libraryOrderKey, setLibraryHidden, type LibraryOrder } from '../../core/src/library-order';
import type { Destination, HomeModel, Row, ScreenNav, VelaState } from '@vela/core';
import { mergeRow, Rows } from '../../core/src/store/rows';
import { StateBox } from '../../core/src/store/state';
import type { Session } from '../../core/src/store/session';
import { HIDDEN_PAGES_READ_ON, homeForNavigation, memoHomeForNavigation, navigationOf, readOnPastHidden, rowAsRead, rowForNavigation, shownHeroes } from '../../../apps/vela/src/navigation';
import * as navigation from '../../../apps/vela/src/navigation';
import { homeHeroes } from '../../core/src/adapter/home-heroes';
import { homeModel } from '../../core/src/discovery/models';
import { adoptHome } from '../../core/src/discovery/progress';
import { Home, HOME_REFRESH_SPACING_MS, initialHome } from '../../core/src/store/home';
import type { Bootstrap, Row as WireRow } from '../../core/src/wire';
import { withScreens } from '../../../apps/vela/src/plugin-screens';
import { accessor, collection, type Ctx, type Env } from '../src/vocabulary';

const { rowLink } = navigation;
const library = (id: string, kind = 'movies'): Destination => ({ id, name: id, kind, dateDisplay: 'year', backdrop: '' });
const server = [library('movies'), library('shows', 'shows'), library('live', 'live'), library('music', 'music')];
const sports = [{ id: 'sports', title: 'Sports' }] as ScreenNav[];
const state = (preference?: LibraryOrder, screens?: ScreenNav[]) => ({
  auth: { serverId: 'srv-1', viewerId: 'viewer-a' },
  libraries: ready(server),
  home: ready({ screens, liveAvailable: true }),
  libraryOrders: preference ? { [libraryOrderKey('srv-1', 'viewer-a')]: preference } : {},
}) as unknown as VelaState;
// The environment as env.ts builds it: every library, and the navigation beside it.
const fromState = (s: VelaState, extra: Partial<Env> = {}) => {
  const navigation = navigationOf(s);
  return {
    section: 'home', flags: [], canLive: navigation.some(item => item.kind === 'live'),
    libraries: withScreens(manageableLibraries(s), s.home.value?.screens), navigation, ...extra,
  } as Env;
};
const env = (preference?: LibraryOrder, screens?: ScreenNav[], extra?: Partial<Env>) => fromState(state(preference, screens), extra);
const destinations = (e: Env) => collection('nav.destinations', { index: 0 }, e, 100).map(c => c.dest!.id);
const read = (key: string, e: Env, dest?: Ctx['dest']) => accessor(key)!({ index: 0, dest }, e);

describe('navigation in the viewer order', () => {
  test('without a preference the navigation is exactly what it was', () => {
    expect(navigationOf(state())).toBe(server);
    expect(navigationOf(state({ order: [], hidden: [] }))).toBe(server);
    expect(navigationOf(state(undefined, sports))).toEqual(withScreens(server, sports));
    expect(destinations(env(undefined, sports))).toEqual(['movies', 'shows', 'live', 'screen:sports', 'music']);
  });

  test('the menu lists the libraries in the viewer order, without the hidden ones', () => {
    const e = env({ order: ['music', 'movies', 'live', 'shows'], hidden: ['shows'] });
    expect(destinations(e)).toEqual(['music', 'movies', 'live']);
    expect(read('env.libraryCount', e)).toBe('3');
    // Search, Live TV and the guide still read every library.
    expect(e.libraries.map(item => item.id)).toEqual(['movies', 'shows', 'live', 'music']);
  });

  test('the wide row sends the same order to More', () => {
    const e = env({ order: ['music', 'shows', 'movies', 'live'], hidden: [] }, undefined, { navOut: ['live', 'shows', 'movies'] });
    const more = collection('nav.destinations', { index: 0 }, e, 100).filter(c => read('dest.more', e, c.dest) === 'true').map(c => c.dest!.id);
    expect(more).toEqual(['shows', 'movies', 'live']);
  });

  test('hiding a Live TV library does not bring back the separate Live TV entry', () => {
    const e = env({ order: [], hidden: ['live'] });
    expect(destinations(e)).toEqual(['movies', 'shows', 'music']);
    expect(read('env.hasLiveLibrary', e)).toBe('true');
  });

  test('plugin screens stay in the navigation when Live TV is moved or hidden', () => {
    expect(destinations(env({ order: ['live', 'movies'], hidden: [] }, sports))).toEqual(['live', 'screen:sports', 'movies', 'shows', 'music']);
    expect(destinations(env({ order: [], hidden: ['live'] }, sports))).toEqual(['movies', 'shows', 'music', 'screen:sports']);
    expect(destinations(env({ order: [], hidden: ['movies', 'shows', 'live', 'music'] }, sports))).toEqual(['screen:sports']);
  });

  test('the phone menu button still names a hidden library while it is on screen', () => {
    const e = env({ order: [], hidden: ['shows'] }, undefined, { section: 'shows' });
    expect(destinations(e)).not.toContain('shows');
    expect(read('nav.sectionName', e)).toBe('shows');
  });

  test('another viewer on the same server keeps the server order', () => {
    const other = { ...state({ order: ['music'], hidden: ['movies'] }), auth: { serverId: 'srv-1', viewerId: 'viewer-b' } } as unknown as VelaState;
    expect(navigationOf(other)).toBe(server);
  });
});

describe('Live TV in the navigation (nav.showLive)', () => {
  test('a visible Live TV library keeps Live TV in the navigation', () => {
    expect(read('nav.showLive', env())).toBe('true');
    expect(read('nav.showLive', env({ order: ['live'], hidden: ['shows'] }))).toBe('true');
  });

  test('a hidden Live TV library takes Live TV out of navigation and Home', () => {
    const e = env({ order: [], hidden: ['live'] });
    expect(read('nav.showLive', e)).toBe('false');
    expect(read('env.canLive', e)).toBe('false');
  });

  test('an offered guide gets one ordered destination even without a Live TV library', () => {
    const id = LIVE_TV_DESTINATION_ID;
    const guideOnly = (preference?: LibraryOrder) => ({
      ...state(preference), libraries: ready(server.filter(item => item.kind !== 'live')),
    });
    const shown = fromState(guideOnly({ order: ['movies', id], hidden: [] }));
    expect(destinations(shown)).toEqual(['movies', id, 'shows', 'music']);
    expect(read('nav.showLive', shown)).toBe('true');
    const hidden = fromState(guideOnly({ order: [id], hidden: [id] }));
    expect(destinations(hidden)).toEqual(['movies', 'shows', 'music']);
    expect(read('nav.showLive', hidden)).toBe('false');
  });

  test('an empty guide or absent capability suppresses a listed Live TV library', () => {
    const s = state();
    for (const home of [{ ...s.home, liveChannels: 'empty' as const }, { ...s.home, value: { ...s.home.value!, liveAvailable: false } }]) {
      const e = fromState({ ...s, home });
      expect(destinations(e)).toEqual(['movies', 'shows', 'music']);
      expect(read('nav.showLive', e)).toBe('false');
    }
  });

  test('hidden Live TV removes live shelves and channel rows from Home', () => {
    const home = { rows: [
      { id: 'ordinary', purpose: 'recent', items: [{ kind: 'movie' }] },
      { id: 'on-now', purpose: 'live', items: [{ kind: 'movie' }] },
      { id: 'channels', purpose: 'recommendation', items: [{ kind: 'channel' }] },
    ] } as VelaState['home']['value'];
    expect(homeForNavigation(home, true)).toBe(home);
    expect(homeForNavigation(home, false)?.rows.map(row => row.id)).toEqual(['ordinary']);
    expect(home?.rows).toHaveLength(3);
  });

  test('Sports stays in the navigation while Live TV is hidden', () => {
    const e = env({ order: [], hidden: ['movies', 'shows', 'live', 'music'] }, sports);
    expect(destinations(e)).toEqual(['screen:sports']);
    expect(read('nav.showLive', e)).toBe('false');
  });
});

describe('Home without the libraries the viewer hid', () => {
  const card = (id: string, libraryId?: string) => ({ id, kind: 'movie', ...(libraryId ? { libraryId } : {}) });
  const home = {
    hero: [card('heat', 'movies'), card('pilot', 'shows'), card('noir')],
    heroActions: ['heat', 'pilot', 'noir'].map(heroId => ({ heroId })),
    heroPreviewIds: ['heat', 'pilot'],
    rows: [
      { id: 'continue', purpose: 'continue', items: [card('heat', 'movies'), card('pilot', 'shows')] },
      { id: 'new-shows', purpose: 'recentlyAdded', items: [card('pilot', 'shows'), card('finale', 'shows')] },
      { id: 'picks', purpose: 'recommendation', items: [card('noir'), { id: 'box', kind: 'collection' }] },
      { id: 'plugin', purpose: 'recommendation', surface: 'sports', items: [] },
    ],
  } as unknown as HomeModel;
  const rowIds = (value: HomeModel | undefined) => value?.rows.map(row => `${row.id}: ${row.items.map(item => item.id).join(' ')}`);
  const withHome = (preference: LibraryOrder | undefined, auth = { serverId: 'srv-1', viewerId: 'viewer-a' }) =>
    ({ ...state(preference), home: ready(home), auth }) as unknown as VelaState;
  const hiddenOf = (s: VelaState) => viewerLibraryOrder(s)?.hidden;

  test('rows lose the titles of a hidden library, and a row left with none of its titles goes', () => {
    const shown = homeForNavigation(home, true, ['shows']);
    expect(rowIds(shown)).toEqual(['continue: heat', 'picks: box', 'plugin: ']);
    // A plugin's row that has no items of its own stays as it was.
    expect(shown?.rows[2]).toBe(home.rows[3]!);
    expect(home.rows).toHaveLength(4);
  });

  test('a hero from a hidden library goes, with its action and its preview', () => {
    const shown = homeForNavigation(home, true, ['shows']);
    expect(shown?.hero.map(item => item.id)).toEqual(['heat']);
    expect(shown?.heroActions.map(action => action.heroId)).toEqual(['heat']);
    expect(shown?.heroPreviewIds).toEqual(['heat']);
    // The hero rotation and trailer previews count the same heroes.
    expect(shownHeroes(withHome({ order: [], hidden: ['shows'] })).map(item => item.id)).toEqual(['heat']);
  });

  test('with nothing hidden Home is exactly what it was, titles that name no library included', () => {
    expect(homeForNavigation(home, true)).toBe(home);
    expect(homeForNavigation(home, true, [])).toBe(home);
    expect(shownHeroes(withHome(undefined))).toBe(home.hero);
    expect(shownHeroes(withHome({ order: [], hidden: [] }))).toBe(home.hero);
  });

  test('while any library is hidden, a title that names no library is on no Home surface', () => {
    // Hiding a library none of Home's placed titles is in still leaves out the one it cannot place.
    const shown = homeForNavigation(home, true, ['music']);
    expect(rowIds(shown)).toEqual(['continue: heat pilot', 'new-shows: pilot finale', 'picks: box', 'plugin: ']);
    expect(shown?.hero.map(item => item.id)).toEqual(['heat', 'pilot']);
    expect(shown?.heroActions.map(action => action.heroId)).toEqual(['heat', 'pilot']);
    expect(shownHeroes(withHome({ order: [], hidden: ['music'] })).map(item => item.id)).toEqual(['heat', 'pilot']);
    expect(rowIds(homeForNavigation(home, true, ['movies', 'shows']))).toEqual(['picks: box', 'plugin: ']);
    expect(homeForNavigation(home, true, ['movies', 'shows'])?.hero).toEqual([]);
    // Continue Watching and Next Up on Apple TV's Top Shelf are Home's rows as shown (showLive on).
    const shelf = homeForNavigation(home, true, ['music'])!.rows.find(row => row.purpose === 'continue')!;
    expect(shelf.items.map(item => item.id)).toEqual(['heat', 'pilot']);
    // A shelf with more to read, left with no title it can show, stays empty with its See all.
    const pending = { ...home, rows: [{ id: 'latest', purpose: 'recentlyAdded', items: [card('noir'), card('ronin')], continuation: 'more', nextCursor: '20' }] } as unknown as HomeModel;
    expect(rowIds(homeForNavigation(pending, true, ['music']))).toEqual(['latest: ']);
    const done = { ...pending, rows: [{ ...pending.rows[0]!, continuation: 'exhausted', nextCursor: '' }] } as unknown as HomeModel;
    expect(rowIds(homeForNavigation(done, true, ['music']))).toEqual([]);
  });

  test('on an Ether or Silo server, whose Home titles name no library, Home leaves nothing out; on Plex, Jellyfin and Emby it does', () => {
    const preference = { order: [], hidden: ['shows'] };
    for (const serverKind of ['ether', 'silo']) {
      const other = withHome(preference, { serverId: 'srv-1', viewerId: 'viewer-a', serverKind } as never);
      expect(homeHiddenLibraries(other)).toBeUndefined();
      expect(shownHeroes(other)).toBe(home.hero);
    }
    for (const serverKind of ['plex', 'jellyfin', 'emby']) {
      const direct = withHome(preference, { serverId: 'srv-1', viewerId: 'viewer-a', serverKind } as never);
      expect(homeHiddenLibraries(direct)).toEqual(['shows']);
      expect(shownHeroes(direct).map(item => item.id)).toEqual(['heat']);
    }
  });

  test('another viewer on the server, and the same viewer on another server, keep their whole Home', () => {
    const preference = { order: [], hidden: ['shows'] };
    expect(rowIds(homeForNavigation(home, true, hiddenOf(withHome(preference))))).toEqual(['continue: heat', 'picks: box', 'plugin: ']);
    const otherViewer = withHome(preference, { serverId: 'srv-1', viewerId: 'viewer-b' });
    const otherServer = withHome(preference, { serverId: 'srv-2', viewerId: 'viewer-a' });
    for (const other of [otherViewer, otherServer]) {
      expect(homeForNavigation(home, true, hiddenOf(other))).toBe(home);
      expect(shownHeroes(other)).toBe(home.hero);
    }
  });

  test('showing the library again brings its titles back from the Home already read', () => {
    const hidden = setLibraryHidden(server, undefined, 'shows', true);
    expect(rowIds(homeForNavigation(home, true, hidden.hidden))).toEqual(['continue: heat', 'picks: box', 'plugin: ']);
    const shownAgain = setLibraryHidden(server, hidden, 'shows', false);
    expect(homeForNavigation(home, true, shownAgain.hidden)).toBe(home);
  });

  describe('See all', () => {
    // The full-row page's own cache: the row as read, every title in it.
    const page = (id: string, items: unknown[], extra: object = {}) => ({ id, name: id, purpose: 'recentlyAdded', items, continuation: 'more', nextCursor: '1', ...extra }) as unknown as Row;
    const itemIds = (row: Row | undefined) => row?.items.map(item => item.id);

    test('reading further brings no title of a hidden library back', () => {
      const first = page('continue', [card('heat', 'movies'), card('pilot', 'shows')]);
      const more = mergeRow(first, page('continue', [card('finale', 'shows'), card('noir'), card('ronin', 'movies')], { continuation: 'exhausted', nextCursor: '' }));
      expect(itemIds(rowForNavigation(first, true, ['shows']))).toEqual(['heat']);
      expect(itemIds(rowForNavigation(more, true, ['shows']))).toEqual(['heat', 'ronin']);
      expect(itemIds(more)).toEqual(['heat', 'pilot', 'finale', 'noir', 'ronin']);
    });

    test('a page opened by its link, without Home handing it over, is filtered the same way', () => {
      const read = page('picks', [card('pilot', 'shows'), card('noir'), { id: 'box', kind: 'collection' }]);
      expect(itemIds(rowForNavigation(read, true, ['shows']))).toEqual(['box']);
      expect(rowForNavigation(read, true, undefined)).toBe(read);
    });

    test('hiding a library, then showing it again, applies to a page already read', () => {
      const read = page('continue', [card('heat', 'movies'), card('pilot', 'shows')]);
      const hidden = setLibraryHidden(server, undefined, 'shows', true);
      expect(itemIds(rowForNavigation(read, true, hidden.hidden))).toEqual(['heat']);
      expect(rowForNavigation(read, true, setLibraryHidden(server, hidden, 'shows', false).hidden)).toBe(read);
      expect(rowForNavigation(read, true, undefined)).toBe(read);
    });

    test('opened from a filtered shelf, the page starts from the row as read: showing the library again, and reading further, lose nothing', async () => {
      // Plex-like titles in two libraries; Home read the first 2 of 5, the next read starts at 2.
      const all = [['heat', 'movies'], ['pilot', 'shows'], ['finale', 'shows'], ['noir', ''], ['ronin', 'movies']] as const;
      const wireRow = (from: number, count: number) => ({ id: 'mixed', name: 'Mixed', purpose: 'recentlyAdded', receiptToken: '',
        items: all.slice(from, from + count).map(([id, libraryId]) => ({ id, kind: 'title', receiptToken: '',
          title: { id, kind: 'movie', name: id, summary: '', genres: [], artwork: [], ...(libraryId ? { libraryId } : {}) } })),
        ...(from + count < all.length ? { continuation: 'more', nextCursor: String(from + count) } : { continuation: 'exhausted' }) });
      const shelf = { ...page('mixed', [card('heat', 'movies'), card('pilot', 'shows')]), nextCursor: '2' };
      const read = { ...home, rows: [shelf] } as HomeModel;
      const box = new StateBox({ home: ready(read), rows: {} } as unknown as VelaState);
      const session = { epoch: 0, onReset() {}, ready: async () => ({ adapter: { row: async (_id: string, cursor?: string) => wireRow(Number(cursor ?? 0), 2) }, images: async () => undefined }) };
      const rows = new Rows(box, session as unknown as Session, () => 640);
      // The viewer hid Shows, then opened See all on the shelf Home drew for them.
      const drawn = homeForNavigation(read, true, ['shows'])!.rows[0]!;
      expect(itemIds(drawn)).toEqual(['heat']);
      rows.seed(rowAsRead(read, drawn, true));
      const cached = () => box.get().rows['mixed']!.value;
      expect(itemIds(rowForNavigation(cached(), true, ['shows']))).toEqual(['heat']);
      // Showing Shows again, the page (reopened or not) has every title Home read.
      expect(itemIds(rowForNavigation(cached(), true, []))).toEqual(['heat', 'pilot']);
      // Reading further goes on from Home's cursor, so nothing between is skipped.
      await rows.load('mixed', true);
      await rows.load('mixed', true);
      expect(itemIds(cached())).toEqual(['heat', 'pilot', 'finale', 'noir', 'ronin']);
      // Noir names no library: while a library is hidden it is left out too.
      expect(itemIds(rowForNavigation(cached(), true, ['shows']))).toEqual(['heat', 'ronin']);
    });

    test('only a See all opened from Home starts from Home\'s row; a library\'s own row with the same id starts from itself', () => {
      // Jellyfin with Latest exclusions: a library's Recently Added has the id of a Home row, which is
      // shorter there because Home's heroes came out of it.
      const homeRow = page('library:l1:latest', [card('heat', 'movies'), card('pilot', 'shows')], { nextCursor: '20' });
      const libraryRow = page('library:l1:latest', ['heat', 'pilot', 'noir', 'ronin', 'finale'].map(id => card(id, 'l1')), { nextCursor: '20' });
      const read = { ...home, rows: [homeRow] } as HomeModel;
      expect(rowAsRead(read, libraryRow, false)).toBe(libraryRow);
      expect(itemIds(rowAsRead(read, libraryRow, false))).toEqual(['heat', 'pilot', 'noir', 'ronin', 'finale']);
      const drawn = homeForNavigation(read, true, ['shows'])!.rows[0]!;
      expect(rowAsRead(read, drawn, true)).toBe(homeRow);
      // Nothing hidden: Home hands in its own row, the seed it always was.
      expect(rowAsRead(read, homeRow, true)).toBe(homeRow);
    });

    test('a page read further that adds no card the viewer sees reads on by itself, a few pages at most', () => {
      const read = (items: unknown[], extra: object = {}) => page('continue', items, extra);
      // Two cards shown when the viewer asked for more; the page read added only hidden titles.
      expect(readOnPastHidden(2, read([card('heat'), card('noir')]), 0)).toBe(true);
      expect(readOnPastHidden(2, read([card('heat'), card('noir'), card('ronin')]), 0)).toBe(false);
      expect(readOnPastHidden(2, read([card('heat'), card('noir')]), HIDDEN_PAGES_READ_ON - 1)).toBe(true);
      expect(readOnPastHidden(2, read([card('heat'), card('noir')]), HIDDEN_PAGES_READ_ON)).toBe(false);
      expect(readOnPastHidden(2, read([card('heat'), card('noir')], { continuation: 'exhausted', nextCursor: '' }), 0)).toBe(false);
      expect(readOnPastHidden(2, undefined, 0)).toBe(false);
    });

    test('a row Home does not show, such as a library\'s own row, stays whole', () => {
      const own = page('/hubs/sections/2/recentlyAdded', [card('pilot', 'shows'), card('finale', 'shows')]);
      expect(rowForNavigation(own, false, ['shows'])).toBe(own);
    });

    test('a link saved from Home keeps Home\'s filter, whether or not Home has loaded or still draws the shelf', () => {
      expect(rowLink('library:l1:latest', true)).toBe('/row/library%3Al1%3Alatest?from=home');
      expect(rowLink('library:l1:latest', false)).toBe('/row/library%3Al1%3Alatest');
      // Every card Home read is hidden and the shelf has no more, so Home draws no shelf for it (or Home has not loaded yet).
      const read = page('continue', [card('pilot', 'shows'), card('finale', 'shows'), card('noir', 'movies')]);
      expect(homeForNavigation({ ...home, rows: [{ ...read, items: read.items.slice(0, 2), continuation: 'exhausted', nextCursor: '' }] } as HomeModel, true, ['shows'])!.rows).toEqual([]);
      expect(itemIds(rowForNavigation(read, true, ['shows']))).toEqual(['noir']);
      expect(rowForNavigation(read, false, ['shows'])).toBe(read);
    });
  });

  test('the filtered Home is the same object while Home, Live TV and the hidden libraries are', () => {
    const shown = memoHomeForNavigation();
    const first = shown(home, true, ['shows']);
    expect(first).not.toBe(home);
    expect(shown(home, true, ['shows'])).toBe(first);
    expect(shown(home, false, ['shows'])).not.toBe(first);
    expect(shown(home, true, ['shows', 'movies'])).not.toBe(first);
    expect(shown(home, true, [])).toBe(home);
  });

  test('heroes hidden from the first six slots give way to the next ranked ones, and come back when shown again', () => {
    const art = [{ kind: 'backdrop', sizes: [{ width: 1920, height: 1080, url: 'https://media.example/b.jpg' }] }];
    const ranked = [...['k1', 'k2', 'k3', 'k4', 'k5', 'k6'].map(id => [id, 'kids']), ['heat', 'movies'], ['ronin', 'movies']].map(([id, libraryId]) =>
      ({ kind: 'title', receiptToken: '', title: { id, kind: 'movie', name: id, summary: '', genres: [], artwork: art, libraryId } }));
    const { heroes } = homeHeroes([{ id: 'recent', name: 'Recent', purpose: 'recentlyAdded', receiptToken: '', items: ranked, continuation: 'exhausted' }] as unknown as WireRow[], 'plex', url => url);
    const off = { available: false };
    const model = homeModel({ viewer: { id: 'v', name: 'Viewer' }, defaultSkinId: 'cinematic', heroes, rows: [],
      capabilities: { skins: [], features: { liveTV: off, aiSearch: off, descriptiveSearch: off } } } as unknown as Bootstrap);
    const read = { ...home, hero: model.hero, heroActions: model.heroActions, heroPreviewIds: model.heroPreviewIds } as HomeModel;
    const withHidden = (hidden: string[]) => ({ ...state({ order: [], hidden }), home: ready(read) }) as unknown as VelaState;
    const ids = (cards: { id: string }[] | undefined) => cards?.map(item => item.id);
    expect(ids(homeForNavigation(read, true, ['kids'])?.hero)).toEqual(['heat', 'ronin']);
    expect(ids(homeForNavigation(read, true, ['kids'])?.heroActions.map(action => ({ id: action.heroId })))).toEqual(['heat', 'ronin']);
    expect(ids(shownHeroes(withHidden(['kids'])))).toEqual(['heat', 'ronin']);
    // Shown again: the first six, as before they were hidden.
    expect(ids(homeForNavigation(read, true, [])?.hero)).toEqual(['k1', 'k2', 'k3', 'k4', 'k5', 'k6']);
    expect(ids(shownHeroes(withHidden([])))).toEqual(['k1', 'k2', 'k3', 'k4', 'k5', 'k6']);
  });

  /** Home over an adapter whose Home holds `shelves`, each with one hidden title on its first page and
   * more after it (and `later` the same on Home's second page of rows); `page` answers their next
   * pages. Home reads a hidden shelf on by itself. */
  const readOnHome = (page: (id: string, cursor: string) => Promise<unknown> | unknown, shelves = ['kids'], minted = (id: string) => id, later: string[] = []) => {
    const wire = (id: string, libraryId?: string) => ({ id, kind: 'title', receiptToken: '',
      title: { id, kind: 'movie', name: id, summary: '', genres: [], artwork: [], ...(libraryId ? { libraryId } : {}) } });
    const box = new StateBox({ ...state({ order: [], hidden: ['shows'] }), rows: {}, home: initialHome } as unknown as VelaState);
    const calls: string[] = [];
    const shelf = (id: string) => ({ id: minted(id), key: id, name: id, purpose: 'recentlyAdded', receiptToken: '', items: [wire(`${id}-0`, 'shows')], continuation: 'more', nextCursor: '1' });
    const adapter = {
      home: async (fresh?: boolean) => {
        calls.push(fresh ? 'refresh' : 'load');
        return { viewer: { id: 'viewer-a', name: 'A' }, heroes: [], defaultSkinId: 'cinematic', capabilities: { skins: [], features: {} },
          rows: shelves.map(shelf), ...(later.length ? { nextCursor: 'rows-2' } : {}) };
      },
      rows: async ({ cursor }: { cursor?: string }) => {
        calls.push(`rows@${cursor}`);
        return { items: later.map(shelf), continuation: 'exhausted' };
      },
      row: async (id: string, cursor = '0') => {
        calls.push(`${id}@${cursor}`);
        return page(id, cursor);
      },
    };
    const session = { epoch: 0, onReset() {}, check() {}, adoptCapabilities() {}, async negotiate() {}, ready: async () => ({ adapter, images: async () => undefined }) };
    const store = new Home(box, session as unknown as Session, () => 640);
    const settle = () => new Promise(resolve => setTimeout(resolve, 5));
    const shown = () => rowIds(homeForNavigation(box.get().home.value, true, ['shows']));
    const hiddenPage = (id: string, cursor: string) => ({ id, name: id, purpose: 'recentlyAdded', receiptToken: '', items: [wire(`${id}-${cursor}`, 'shows')], continuation: 'more', nextCursor: String(Number(cursor) + 1) });
    return { box, store, calls, settle, shown, wire, hiddenPage, session };
  };

  test('a shelf whose first page is all hidden is read on once per Home read, and a visible card on page two brings it back', async () => {
    let failing = true;
    // Mixed has a visible card on page two; Kids has only hidden titles, page after page.
    const h = readOnHome((id, cursor) => {
      if (failing) throw new Error('offline');
      return id === 'mixed' ? { id, name: id, purpose: 'recentlyAdded', receiptToken: '', items: [h.wire('noir', 'movies'), h.wire('pilot-2', 'shows')], continuation: 'exhausted' } : h.hiddenPage(id, cursor);
    }, ['mixed', 'kids']);
    await h.store.load();
    await h.settle();
    // The first read fails: nothing is read again until Home is read again. Both shelves stay, empty, with their See all.
    expect(h.calls).toEqual(['load', 'mixed@1', 'kids@1']);
    expect(h.shown()).toEqual(['mixed: ', 'kids: ']);
    h.store.readOnHidden();
    await h.settle();
    expect(h.calls).toHaveLength(3);
    // Home reloads (its second read): each shelf is read on again, and Mixed's visible card on page two appears.
    failing = false;
    await h.store.load();
    await h.settle();
    expect(h.calls.filter(call => call.startsWith('mixed'))).toEqual(['mixed@1', 'mixed@1']);
    expect(h.shown()).toEqual(['mixed: noir', 'kids: ']);
    // A shelf that stays hidden after its read is not read again in the same Home read.
    const calls = h.calls.length;
    h.store.readOnHidden();
    await h.settle();
    expect(h.calls).toHaveLength(calls);
  });

  test('a shelf hidden for its first six pages keeps its See all, which pages on to a title the viewer sees on page seven', async () => {
    const h = readOnHome((id, cursor) => cursor === '6' ? { ...h.hiddenPage(id, cursor), items: [h.wire('noir', 'movies')] } : h.hiddenPage(id, cursor));
    const rows = new Rows(h.box, h.session as unknown as Session, () => 640);
    await h.store.load();
    await h.settle();
    // Home read on by itself as far as it goes (pages two to six), and found nothing the viewer sees.
    expect(h.calls).toEqual(['load', 'kids@1', 'kids@2', 'kids@3', 'kids@4', 'kids@5']);
    const drawn = homeForNavigation(h.box.get().home.value, true, ['shows'])!.rows;
    // The shelf stays, empty, with its See all.
    expect(h.shown()).toEqual(['kids: ']);
    expect(drawn[0]!.continuation).toBe('more');
    // See all starts where Home stopped and reaches page seven.
    rows.seed(rowAsRead(h.box.get().home.value, drawn[0]!, true));
    await rows.load('kids', true);
    expect(h.calls.at(-1)).toBe('kids@6');
    expect(rowForNavigation(h.box.get().rows['kids']!.value, true, ['shows'])?.items.map(item => item.id)).toEqual(['noir']);
  });

  test('relabelling a shelf already read on does not start its read-on again; the next Home read does, identical or not', async () => {
    const h = readOnHome((id, cursor) => h.hiddenPage(id, cursor));
    await h.store.load();
    await h.settle();
    expect(h.calls).toHaveLength(6);
    // A late library replaces the shelf (same id, same place): no second read-on in this Home read.
    h.box.update('home', value => ({ ...value, value: { ...value.value!, rows: value.value!.rows.map(row => ({ ...row, items: [...row.items] })) } }));
    h.store.readOnHidden();
    await h.settle();
    expect(h.calls).toHaveLength(6);
    // Home read again (its refresh reads again the pages the shelf holds): one more read-on, from where the last stopped.
    await h.store.refresh('mutation');
    await h.settle();
    expect(h.calls.slice(6)).toEqual(['refresh', 'kids@1', 'kids@2', 'kids@3', 'kids@4', 'kids@5', 'kids@6', 'kids@7', 'kids@8', 'kids@9', 'kids@10']);
    h.store.readOnHidden();
    await h.settle();
    expect(h.calls).toHaveLength(17);
  });

  test('a shelf the server re-minted keeps the read-on its old id had', async () => {
    let mint = 0;
    const h = readOnHome((id, cursor) => h.hiddenPage(id, cursor), ['kids'], id => `${id}-${mint}`);
    await h.store.load();
    await h.settle();
    expect(h.calls).toEqual(['load', 'kids-0@1', 'kids-0@2', 'kids-0@3', 'kids-0@4', 'kids-0@5']);
    // A See all finds its row under a new id (Home read afresh for it): that read grants no read-on.
    mint = 1;
    const row = h.box.get().home.value!.rows[0]!;
    expect((await h.store.resolveRow(row))?.id).toBe('kids-1');
    await h.settle();
    expect(h.box.get().home.value!.rows.map(value => value.id)).toEqual(['kids-1']);
    h.store.readOnHidden();
    await h.settle();
    expect(h.calls.slice(6)).toEqual(['refresh']);
    expect(h.shown()).toEqual(['kids-1: ']);
  });

  test('a hidden shelf that comes with Home\'s next page of rows reads on too, once, and that page is no Home read', async () => {
    // Films stays hidden as far as its read-on goes; Kids, on Home's second page of rows, has a title the viewer sees next.
    const h = readOnHome((id, cursor) => id === 'kids' ? { ...h.hiddenPage(id, cursor), items: [h.wire('kids-seen', 'movies')], continuation: 'exhausted', nextCursor: undefined } : h.hiddenPage(id, cursor),
      ['films'], id => id, ['kids']);
    await h.store.load();
    await h.settle();
    expect(h.calls).toEqual(['load', 'films@1', 'films@2', 'films@3', 'films@4', 'films@5']);
    await h.store.moreRows();
    await h.settle();
    expect(h.calls.slice(6)).toEqual(['rows@rows-2', 'kids@1']);
    expect(h.shown()).toEqual(['films: ', 'kids: kids-seen']);
    h.store.readOnHidden();
    await h.settle();
    expect(h.calls).toHaveLength(8);
  });

  test('a Home reload while a shelf reads on gets its own read-on once that read ends', async () => {
    const first = Promise.withResolvers<void>();
    let reads = 0;
    const h = readOnHome(async (id, cursor) => {
      if (++reads === 1) { await first.promise; throw new Error('page two failed'); }
      return { ...h.hiddenPage(id, cursor), items: [h.wire('second', 'movies')], continuation: 'exhausted', nextCursor: undefined };
    });
    await h.store.load();
    await h.settle();
    expect(h.calls).toEqual(['load', 'kids@1']);
    await h.store.load();
    await h.settle();
    expect(h.calls).toEqual(['load', 'kids@1', 'load']);
    first.resolve();
    await h.settle();
    expect(h.calls).toEqual(['load', 'kids@1', 'load', 'kids@1']);
    expect(h.shown()).toEqual(['kids: second']);
  });

  test('a Home read the same as the last after a failed read-on tries the shelf again, exactly once', async () => {
    let failing = true;
    const h = readOnHome((id, cursor) => {
      if (failing) throw new Error('page two failed');
      return { ...h.hiddenPage(id, cursor), items: [h.wire('second', 'movies')], continuation: 'exhausted', nextCursor: undefined };
    });
    await h.store.load();
    await h.settle();
    expect(h.calls).toEqual(['load', 'kids@1']);
    failing = false;
    // The ambient refresh brings the same Home.
    const before = h.box.get().home;
    await h.store.refresh('ambient', Date.now() + HOME_REFRESH_SPACING_MS + 1);
    expect(h.box.get().home.value).toBe(before.value);
    await h.settle();
    expect(h.calls).toEqual(['load', 'kids@1', 'refresh', 'kids@1']);
    expect(h.shown()).toEqual(['kids: second']);
    h.store.readOnHidden();
    await h.settle();
    expect(h.calls).toHaveLength(4);
  });

  test('a later Home read that names a hero\'s library takes it to the hero already shown: a shown one appears, a hidden one never does', () => {
    const unknown = { ...home, hero: [card('pilot'), card('heat', 'movies')], heroActions: [{ heroId: 'pilot' }, { heroId: 'heat' }], heroPreviewIds: [] } as unknown as HomeModel;
    const named = { ...unknown, hero: [card('pilot', 'shows'), card('heat', 'movies')] } as unknown as HomeModel;
    // Not placed yet: left out while a library is hidden.
    expect(homeForNavigation(unknown, true, ['shows'])?.hero.map(item => item.id)).toEqual(['heat']);
    const adopted = adoptHome(unknown, named);
    expect(homeForNavigation(adopted, true, ['shows'])?.hero.map(item => item.id)).toEqual(['heat']);
    expect(homeForNavigation(adopted, true, ['music'])?.hero.map(item => item.id)).toEqual(['pilot', 'heat']);
    // Nothing new to take, or a read that has not named it yet: the same Home.
    expect(adoptHome(adopted, named)).toBe(adopted);
    expect(adoptHome(adopted, unknown)).toBe(adopted);
  });

  describe('a series hero whose action plays one of its episodes', () => {
    // Plex: Recently Added lists series 10 (library 1); Next Up lists its episode 11, part watched.
    const art = [{ kind: 'backdrop', sizes: [{ width: 1920, height: 1080, url: 'https://media.example/b.jpg' }] }];
    const series = { id: '10', kind: 'show', name: 'Series', summary: '', genres: [], artwork: art, libraryId: '1' };
    const model = (episodeLibrary?: string) => {
      const episode = { id: '11', kind: 'episode', name: 'Episode', summary: '', genres: [], artwork: [], showId: '10', seasonNumber: 3, episodeNumber: 7,
        durationSeconds: 1000, watch: { positionSeconds: 300, played: false, favorite: false, watchlisted: false }, ...(episodeLibrary ? { libraryId: episodeLibrary } : {}) };
      const rows = [
        { id: 'recent', name: 'Recent', purpose: 'recentlyAdded', receiptToken: '', items: [{ id: '10', kind: 'title', receiptToken: '', title: series }], continuation: 'exhausted' },
        { id: 'next', name: 'Next Up', purpose: 'nextUp', receiptToken: '', items: [{ id: '11', kind: 'title', receiptToken: '', title: episode }], continuation: 'exhausted' },
      ];
      const off = { available: false };
      return homeModel({ viewer: { id: 'v', name: 'Viewer' }, defaultSkinId: 'cinematic', rows,
        heroes: [{ title: series, receiptToken: '', reason: 'featured', action: { kind: 'details', titleId: '10' } }],
        capabilities: { skins: [], features: { liveTV: off, aiSearch: off, descriptiveSearch: off } } } as unknown as Bootstrap);
    };
    const action = (value: HomeModel | undefined) => value?.heroActions.map(item => `${item.heroId} ${item.action} ${item.targetId} ${item.targetKind}`);

    test('an episode no library names: the hero stays and offers its details, not that episode', () => {
      const read = model();
      expect(action(read)).toEqual(['10 resume 11 episode']);
      const shown = homeForNavigation(read, true, ['2']);
      expect(rowIds(shown)).toEqual(['recent: 10']);
      expect(shown?.hero.map(item => item.id)).toEqual(['10']);
      expect(action(shown)).toEqual(['10 details 10 show']);
      expect(shown?.heroActions[0]).toMatchObject({ actionDetail: '', progress: 0 });
      expect(shown?.heroActions[0]!.actionLabel).not.toContain('7');
    });

    test('an episode in a shown library keeps the action; one in a hidden library drops it; nothing hidden changes nothing', () => {
      const placed = model('1');
      expect(action(homeForNavigation(placed, true, ['2']))).toEqual(['10 resume 11 episode']);
      expect(homeForNavigation(placed, true, ['2'])).toBe(placed);
      expect(action(homeForNavigation(model('2'), true, ['2']))).toEqual(['10 details 10 show']);
      const read = model();
      expect(homeForNavigation(read, true, [])).toBe(read);
    });

    test('an episode Home shows in one shelf keeps the action though another shelf repeats it with no library', () => {
      // Continue Watching has episode 11 in library 1; Next Up repeats it with none.
      const read = model('1');
      const unplaced = { ...read.rows[1]!.items[0]!, libraryId: undefined };
      const repeated = { ...read, rows: [read.rows[0]!, read.rows[1]!, { ...read.rows[1]!, id: 'next-again', items: [unplaced] }] } as HomeModel;
      const shown = homeForNavigation(repeated, true, ['2']);
      expect(rowIds(shown)).toEqual(['recent: 10', 'next: 11']);
      expect(action(shown)).toEqual(['10 resume 11 episode']);
    });
  });

  test('with nothing hidden and seven heroes, Home shows six heroes and their six actions', () => {
    const ids = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7'];
    const seven = { ...home, hero: ids.map(id => card(id)), heroActions: ids.map(heroId => ({ heroId, targetId: heroId, action: 'play' })), heroPreviewIds: [] } as unknown as HomeModel;
    const shown = homeForNavigation(seven, true);
    expect(shown?.hero.map(item => item.id)).toEqual(ids.slice(0, 6));
    expect(shown?.heroActions.map(item => item.heroId)).toEqual(ids.slice(0, 6));
  });

  test('a See all page reopened from Home after the library became known filters the card it already held', () => {
    const box = new StateBox({ home: ready(home), rows: {} } as unknown as VelaState);
    const session = { epoch: 0, onReset() {}, ready: async () => ({ adapter: {}, images: async () => undefined }) };
    const rows = new Rows(box, session as unknown as Session, () => 640);
    const row = (items: unknown[]) => ({ id: 'continue', name: 'Continue', purpose: 'continue', items, continuation: 'exhausted' }) as unknown as Row;
    rows.seed(row([card('pilot'), card('heat', 'movies')]));
    const cached = () => box.get().rows['continue']!.value;
    expect(rowForNavigation(cached(), true, ['shows'])?.items.map(item => item.id)).toEqual(['heat']);
    expect(rowForNavigation(cached(), true, ['music'])?.items.map(item => item.id)).toEqual(['heat']);
    rows.seed(row([card('pilot', 'shows'), card('heat', 'movies')]));
    expect(rowForNavigation(cached(), true, ['shows'])?.items.map(item => item.id)).toEqual(['heat']);
    expect(rowForNavigation(cached(), true, ['music'])?.items.map(item => item.id)).toEqual(['pilot', 'heat']);
  });

  test('a hidden Live TV and a hidden library both leave Home', () => {
    const live = { ...home, rows: [...home.rows, { id: 'on-now', purpose: 'live', items: [card('news')] }] } as HomeModel;
    expect(rowIds(homeForNavigation(live, false, ['shows']))).toEqual(['continue: heat', 'picks: box', 'plugin: ']);
  });
});

describe('the hero on show follows its title when the shown heroes change', () => {
  const { heroAfter } = navigation as unknown as { heroAfter?: (before: readonly string[], index: number, after: readonly string[]) => number };
  const after = (before: string[], index: number, next: string[]) => heroAfter!(before, index, next);

  test('a late lookup that places a higher-ranked title first keeps the hero shown, at its new index', () => {
    expect(after(['heat', 'pilot', 'noir'], 0, ['ronin', 'heat', 'pilot', 'noir'])).toBe(1);
    expect(after(['heat', 'pilot', 'noir'], 2, ['ronin', 'heat', 'pilot', 'noir'])).toBe(3);
    // Rotation goes on from the title kept.
    expect(['ronin', 'heat', 'pilot', 'noir'][(after(['heat', 'pilot', 'noir'], 0, ['ronin', 'heat', 'pilot', 'noir']) + 1) % 4]).toBe('pilot');
  });

  test('a hero no longer shown gives way to the first shown hero', () => {
    expect(after(['heat', 'pilot', 'noir'], 1, ['heat', 'noir'])).toBe(0);
    expect(after(['heat', 'pilot'], 0, ['pilot', 'noir'])).toBe(0);
    expect(after(['heat'], 0, [])).toBe(0);
  });

  test('with no change the index stays as it was', () => {
    expect(after(['heat', 'pilot', 'noir'], 2, ['heat', 'pilot', 'noir'])).toBe(2);
    expect(after([], 0, ['heat', 'pilot'])).toBe(0);
  });
});

describe('the sixth hero on show when a late library places a title ahead of it', () => {
  const { heroOnShow } = navigation;
  const card = (id: string, libraryId?: string) => ({ id, kind: 'movie', ...(libraryId ? { libraryId } : {}) });
  const ranked = (late?: string) => [card('h1', 'movies'), card('x', late), ...['h2', 'h3', 'h4', 'h5'].map(id => card(id, 'movies')), card('h6', 'shows')];
  const stateOf = (late: string | undefined, hidden: string[]) => ({ ...state({ order: [], hidden }),
    home: ready({ rows: [], hero: ranked(late), heroActions: [], heroPreviewIds: [] }) }) as unknown as VelaState;
  const heroesOf = (s: VelaState) => (held?: string) => shownHeroes(s, held).map(item => item.id);
  const before = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'];

  test('the sixth hero stays on show, and the next turn goes on from it', () => {
    expect(heroesOf(stateOf(undefined, ['music']))()).toEqual(before);
    const named = stateOf('movies', ['music']);
    // Without it, the sixth would fall out of the six shown.
    expect(heroesOf(named)()).toEqual(['h1', 'x', 'h2', 'h3', 'h4', 'h5']);
    const kept = heroOnShow(before, 5, heroesOf(named));
    expect(kept.ids[kept.index]).toBe('h6');
    expect(kept.held).toBe('h6');
    // What Home draws holds the same hero at that index.
    const drawn = homeForNavigation(named.home.value, true, ['music'], kept.held);
    expect(drawn?.hero.map(item => item.id)).toEqual([...kept.ids]);
    // The next turn: the first hero, then the six as they are now.
    const turned = (kept.index + 1) % kept.ids.length;
    const next = heroOnShow(kept.ids, turned, heroesOf(named));
    expect(next.held).toBeUndefined();
    expect([...next.ids]).toEqual(['h1', 'x', 'h2', 'h3', 'h4', 'h5']);
    expect(next.ids[next.index]).toBe('h1');
    expect(next.ids[(next.index + 1) % next.ids.length]).toBe('x');
  });

  test('the sixth hero whose library is hidden gives way to the first shown hero', () => {
    const hidden = stateOf(undefined, ['music', 'shows']);
    const after = heroOnShow(before, 5, heroesOf(hidden));
    expect(after.held).toBeUndefined();
    expect(after.index).toBe(0);
    expect(after.ids[0]).toBe('h1');
    expect(after.ids).not.toContain('h6');
  });
});
