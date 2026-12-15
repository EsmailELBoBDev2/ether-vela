// A library opened afresh starts from its viewer's saved tab and sort where the library still
// offers them; the library page's presses, through the host's dispatch, against a viewer who
// already has a different choice saved: a press that changes what is on show, or a sort picked from
// the list, keeps its field.
import { expect, mock, test } from 'bun:test';
import { libraryKey, type Destination, type LibraryModel, type LibraryQuery, type LibraryViewChoice, type Vela, type VelaState } from '@vela/core';
import type { SkinHost } from '@vela/skin';
import { LibraryViews, libraryViewKey, viewerLibraryView } from '../../../packages/core/src/store/library-views';
import { StateBox } from '../../../packages/core/src/store/state';
import { actionHref } from '../src/action-href';

const routed: object[] = [];
/** Each time a page asked to start its results at the top again (a sort picked that changes nothing). */
let toTops = 0;
const navigated: unknown[] = [];
mock.module('../src/router', () => ({ router: {
  setParams: (params: object) => routed.push(params),
  push: (target: unknown) => navigated.push(target),
  replace: (target: unknown) => navigated.push(target),
} }));
const { libraryHost } = await import('../src/browse/page-host');
const { filtersToRestore, libraryOpening, libraryOpenParams, libraryRemember, libraryRouteQuery, queryOf, rejectedSavedFilters } = await import('../src/browse/library-query');
const { openLibrary } = await import('../src/browse/open');
const { prefetchLibrary } = await import('../src/browse/prefetch');

const destination = (extra: Partial<Destination> = {}): Destination => ({
  id: 'movies', name: 'Movies', kind: 'movies', experience: 'watch', dateDisplay: 'year', backdrop: '',
  tabs: [
    { id: 'recommended', label: 'Recommendations', kind: 'recommended' },
    { id: 'library', label: 'Library', kind: 'library' },
    { id: 'tv', label: 'Live', kind: 'live' },
  ],
  browse: { sorts: [{ id: 'server', directions: ['asc'] }, { id: 'year', directions: ['asc', 'desc'] }], defaultSort: 'server', defaultDirection: 'asc' },
  ...extra,
});
/** A store whose libraries are `libraries`, signed in as `viewerId` on `serverId`, with `saved` stored. */
function opener(saved: Record<string, object>, options: { libraries?: Destination[]; serverId?: string; viewerId?: string; live?: boolean; recommend?: boolean } = {}) {
  const state = {
    auth: { phase: 'signed-in', serverId: options.serverId ?? 'srv-1', viewerId: options.viewerId ?? 'viewer-a' },
    libraries: { value: options.libraries ?? [destination()] },
    home: { value: { libraryLiveAvailable: options.live ?? false } },
    libraryViews: saved,
    library: {} as VelaState['library'],
  } as unknown as VelaState;
  const reads: LibraryQuery[] = [];
  const catalogue = {
    libraryRecommendationsAvailable: options.recommend ?? true,
    async library(id: string, query: LibraryQuery) {
      reads.push(query);
      (state.library as Record<string, unknown>)[libraryKey(id, query)] = { load: 'ready', value: { tabs: destination().tabs, kind: 'movies' } };
    },
    libraryRecommendations: async () => { reads.push({ tab: 'recommendations' }); },
  };
  return { store: { getState: () => state, catalogue } as unknown as Vela, reads };
}
const key = libraryViewKey('srv-1', 'viewer-a', 'movies');

test('a fresh open starts from the viewer\'s saved tab and sort, for presses, links and the read ahead alike', async () => {
  const { store, reads } = opener({ [key]: { view: 'library', sort: 'year', direction: 'desc' } });
  expect(libraryOpenParams(store, 'movies')).toEqual({ view: 'library', sort: 'year', dir: 'desc' });
  navigated.length = 0;
  openLibrary(store, 'movies', 'home');
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(navigated).toEqual([{ pathname: '/library/[id]', params: { id: 'movies', view: 'library', sort: 'year', dir: 'desc' } }]);
  expect(actionHref({ route: 'home', entry: 'home' }, 'library', 'movies', libraryOpenParams(store, 'movies'))).toBe('/library/movies?view=library&sort=year&dir=desc');
  // The read ahead reads what that page reads: the saved sort, and no first-tab recommendations.
  await prefetchLibrary(store, 'movies');
  expect(reads).toEqual([{ sort: 'year', direction: 'desc' }]);
});

test('a saved tab or sort the library no longer offers is left out', () => {
  const saved = (choice: object, options = {}) => libraryOpenParams(opener({ [key]: choice }, options).store, 'movies');
  expect(saved({ view: 'gone', sort: 'year', direction: 'desc' })).toEqual({ sort: 'year', dir: 'desc' });
  expect(saved({ view: 'library', sort: 'rating', direction: 'desc' })).toEqual({ view: 'library' });
  // A direction the sort no longer offers drops the sort too; with no direction saved, the sort
  // only where it offers the library's default direction.
  expect(saved({ view: 'library', sort: 'server', direction: 'desc' })).toEqual({ view: 'library' });
  const descending = destination({ browse: { sorts: [{ id: 'server', directions: ['asc'] }, { id: 'added', directions: ['desc'] }], defaultSort: 'server', defaultDirection: 'asc' } });
  expect(saved({ view: 'library', sort: 'added' }, { libraries: [descending] })).toEqual({ view: 'library' });
  expect(saved({ sort: 'added', direction: 'desc' }, { libraries: [descending] })).toEqual({ sort: 'added', dir: 'desc' });
  expect(saved({ sort: 'year' })).toEqual({ sort: 'year' });
  // A server that declares no tabs or sorts: its views, Collections only where it recommends.
  const plain = destination({ tabs: undefined, browse: undefined });
  expect(saved({ view: 'collections', sort: 'year' }, { libraries: [plain] })).toEqual({ view: 'collections' });
  expect(saved({ view: 'collections' }, { libraries: [plain], recommend: false })).toEqual({});
});

test('a Live tab and Genres on a server without tabs are never opened from memory', () => {
  const saved = (choice: object, options = {}) => libraryOpenParams(opener({ [key]: choice }, options).store, 'movies');
  expect(saved({ view: 'tv', sort: 'year' })).toEqual({ sort: 'year' });
  expect(saved({ view: 'tv', sort: 'year' }, { live: true })).toEqual({ sort: 'year' });
  expect(saved({ view: 'genres' }, { libraries: [destination({ tabs: undefined })] })).toEqual({});
});

test('explicit destinations and other experiences are left as they are', async () => {
  const { store } = opener({ [key]: { view: 'library', sort: 'year' } }, { libraries: [
    destination({ id: 'tv', kind: 'live', experience: 'live' }), destination({ id: 'music', experience: 'listen' }), destination({ id: 'photos', experience: 'gallery' }),
  ] });
  const views = store.getState().libraryViews as Record<string, object>;
  for (const id of ['tv', 'music', 'photos']) views[libraryViewKey('srv-1', 'viewer-a', id)] = { view: 'library', sort: 'year' };
  expect(['music', 'photos', 'tv', 'movies', 'unknown'].map(id => libraryOpenParams(store, id))).toEqual([{}, {}, {}, {}, {}]);
  navigated.length = 0;
  openLibrary(store, 'tv', 'home');
  openLibrary(store, 'screen:sports', 'home');
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(navigated).toEqual(['/live', { pathname: '/screen/[id]', params: { id: 'sports' } }]);
  // Only a library's own address takes them; a link with its own view or a collection is its own.
  expect(actionHref({ route: 'library', entry: 'movies' }, 'select', 'c-1|collection', { view: 'library' })).toBe('/collection/c-1');
});

test('another viewer and another server open the library on its opening', () => {
  const saved = { [key]: { view: 'library', sort: 'year', direction: 'desc' } };
  expect(libraryOpenParams(opener(saved, { viewerId: 'viewer-b' }).store, 'movies')).toEqual({});
  expect(libraryOpenParams(opener(saved, { serverId: 'srv-2' }).store, 'movies')).toEqual({});
  expect(libraryOpenParams(opener(saved, { viewerId: '' }).store, 'movies')).toEqual({});
});

const tabs = [
  { id: 'recommended', label: 'Recommendations', kind: 'recommended' },
  { id: 'library', label: 'Library', kind: 'library' },
  { id: 'recent', label: 'Recently watched', kind: 'view', sort: 'lastViewed', direction: 'desc' },
];
const model = (extra: object = {}) => ({
  tabs, kind: 'movies', sort: 'server', direction: 'asc',
  sorts: [{ id: 'server', directions: ['asc'] }, { id: 'title', directions: ['asc', 'desc'] }, { id: 'year', directions: ['asc', 'desc'] }],
  ...extra,
}) as unknown as LibraryModel;

/** A library page on `tabId` (as a host sees it, for the `library` destination) for a viewer whose
 * saved choice is Library by year, descending, keeping presses as the library route does. */
function page(tabId: string, query: LibraryQuery = {}, extra: { model?: object; facetTitle?: string; view?: string; library?: Destination; saved?: LibraryViewChoice } = {}) {
  const destinationShown = extra.library ?? destination();
  const box = new StateBox({ auth: { serverId: 'srv-1', viewerId: 'viewer-a' }, libraries: { value: [destinationShown] }, libraryViews: {} } as unknown as VelaState);
  const views = new LibraryViews(box, { onForget: () => {} } as never);
  const store = { getState: box.get, catalogue: { libraryRecommendationsAvailable: true }, libraryViews: views } as unknown as Vela;
  views.remember('movies', extra.saved ?? { view: 'library', sort: 'year', direction: 'desc' }, libraryOpening(store, destinationShown).defaults);
  const library = { page: { model: model(extra.model), tabId, view: extra.view ?? (tabId === 'recent' ? 'view' : tabId), facetTitle: extra.facetTitle }, toTop: () => { toTops++; } } as never;
  const host = { env: {}, dispatch: () => {}, loadMore: () => {} } as unknown as SkinHost;
  const dispatch = libraryHost(host, 'movies', query, library, libraryRemember(store, 'movies', destinationShown)).dispatch;
  routed.length = 0;
  toTops = 0;
  return { dispatch, saved: () => viewerLibraryView(box.get(), 'movies'), toTops: () => toTops };
}
const kept = { view: 'library', sort: 'year', direction: 'desc' } as const;

test('after a link to the opening, pressing its tab on show is kept and keeps the saved sort; opening the link alone keeps nothing', () => {
  // Saved: Library by year, descending. The link `?view=recommended` shows Recommendations.
  const opening = page('recommended', {}, { model: { sort: 'server', direction: 'asc' } });
  expect(opening.saved()).toEqual(kept);
  opening.dispatch('libraryView', 'recommended');
  expect(routed).toHaveLength(1);
  expect(opening.saved()).toEqual({ sort: 'year', direction: 'desc' });
  // The saved tab pressed again on show is kept as it is.
  const library = page('library', { sort: 'year', direction: 'desc' }, { model: { sort: 'year', direction: 'desc' } });
  library.dispatch('libraryView', 'library');
  expect(library.saved()).toEqual(kept);
});

test('after a link with another direction, pressing the direction on show is kept and keeps the saved tab', () => {
  // The link `?view=library&sort=year&dir=asc` shows Year ascending; Ascending is pressed on show.
  const linked = page('library', { sort: 'year', direction: 'asc' }, { model: { sort: 'year', direction: 'asc' } });
  expect(linked.saved()).toEqual(kept);
  linked.dispatch('librarySortFlip', 'asc');
  expect(routed).toHaveLength(1);
  expect(linked.saved()).toEqual({ view: 'library', sort: 'year', direction: 'asc' });
  // The other direction pressed turns the order round, as a flip does.
  linked.dispatch('librarySortFlip', 'desc');
  expect(routed[1]).toMatchObject({ sort: 'year', dir: 'desc' });
  expect(linked.saved()).toEqual(kept);
});

test('a sort or direction picked in a Smart View keeps nothing', () => {
  // A Smart View reads with its own sort and direction, so a sort picked there changes nothing on show.
  const smart = page('recent', {}, { model: { sort: 'lastViewed', direction: 'desc' } });
  smart.dispatch('librarySort', 'title');
  smart.dispatch('librarySortFlip', '');
  smart.dispatch('librarySortFlip', 'desc');
  expect(routed).toHaveLength(3);
  expect(smart.saved()).toEqual(kept);
});

test('on a tab listing one level, which fixes no sort or direction, picking the sort or direction on show is kept', () => {
  // Audiobooks shows Added ascending; Library by year, descending is saved.
  const audiobooks = { id: 'audiobooks', label: 'Audiobooks', kind: 'library', level: 'audiobook' };
  const shown = { tabs: [...tabs, audiobooks], sort: 'added', direction: 'asc', sorts: [...model().sorts, { id: 'added', directions: ['asc', 'desc'] }] };
  const sort = page('audiobooks', { sort: 'added', direction: 'asc' }, { model: shown, view: 'library' });
  sort.dispatch('librarySort', 'added');
  expect(sort.saved()).toEqual({ view: 'library', sort: 'added', direction: 'asc' });
  const direction = page('audiobooks', { sort: 'added', direction: 'asc' }, { model: shown, view: 'library' });
  direction.dispatch('librarySortFlip', 'asc');
  expect(direction.saved()).toEqual({ view: 'library', sort: 'added', direction: 'asc' });
  // A Smart View fixing only its sort: the direction on show picked is kept, the sort on show is not.
  const recent = { id: 'recent', label: 'Recently watched', kind: 'view', sort: 'lastViewed' };
  const fixedSort = { tabs: [tabs[0], tabs[1], recent], sort: 'lastViewed', direction: 'desc', sorts: [...model().sorts, { id: 'lastViewed', directions: ['asc', 'desc'] }] };
  const smart = page('recent', {}, { model: fixedSort });
  smart.dispatch('librarySort', 'title');
  expect(smart.saved()).toEqual(kept);
  smart.dispatch('librarySortFlip', 'desc');
  expect(smart.saved()).toEqual({ view: 'library', sort: 'lastViewed', direction: 'desc' });
});

test('after a link to Library shows the default sort, picking that sort is kept and keeps the saved tab; opening the link alone keeps nothing', () => {
  // Saved: Library by year, descending. The link `?view=library` shows Library in Recommended order.
  const linked = page('library', {}, { model: { sort: 'server', direction: 'asc' } });
  expect(linked.saved()).toEqual(kept);
  // Recommended order picked from the sorts: the saved sort is cleared and the saved tab stays, so
  // the navigation opens Library in Recommended order.
  linked.dispatch('librarySort', 'server');
  expect(routed).toHaveLength(1);
  expect(linked.saved()).toEqual({ view: 'library' });
  // A sort picked that is the saved one is kept as it is.
  const again = page('library', { sort: 'year', direction: 'desc' }, { model: { sort: 'year', direction: 'desc' } });
  again.dispatch('librarySort', 'year');
  expect(again.saved()).toEqual(kept);
});

test('a sort or direction picked again that asks for what is on show starts the results at the top; a changed one waits for its answer', () => {
  // Title, ascending, named in the link: Title picked again leaves the request, and the address, as they are.
  const title = page('library', { sort: 'title', direction: 'asc' }, { model: { sort: 'title', direction: 'asc' } });
  title.dispatch('librarySort', 'title');
  expect(routed).toEqual([expect.objectContaining({ sort: 'title', dir: 'asc' })]);
  expect(title.toTops()).toBe(1);
  title.dispatch('librarySortFlip', 'asc');
  expect(title.toTops()).toBe(2);
  // Another sort, the other direction, or a flip asks for a new answer, which starts at the top when it settles.
  title.dispatch('librarySort', 'year');
  title.dispatch('librarySortFlip', 'desc');
  title.dispatch('librarySortFlip', '');
  expect(title.toTops()).toBe(2);
  // The sort on show only by default (none named) is a new request: its answer settles under another key.
  const implicit = page('library', {}, { model: { sort: 'title', direction: 'asc' } });
  implicit.dispatch('librarySort', 'title');
  expect(implicit.toTops()).toBe(0);
  // A Smart View reads with its own sort and direction: any sort or direction picked there asks for what is on show.
  const smart = page('recent', {}, { model: { sort: 'lastViewed', direction: 'desc' } });
  smart.dispatch('librarySort', 'title');
  smart.dispatch('librarySort', 'lastViewed');
  smart.dispatch('librarySortFlip', 'asc');
  expect(smart.toTops()).toBe(3);
});

test('a collection\'s page keeps nothing: neither its sort nor its heading\'s Back', () => {
  const opened = page('library', { sort: 'title', direction: 'asc' }, { facetTitle: 'Studio North', model: { sort: 'title', direction: 'asc' } });
  opened.dispatch('librarySort', 'year');
  opened.dispatch('libraryView', 'library');
  expect(routed).toHaveLength(2);
  expect(opened.saved()).toEqual(kept);
  // A collection link names the collection by its id alone.
  const linked = page('library', { collectionId: 'c-1' }, { model: { sort: 'title', direction: 'asc' } });
  linked.dispatch('librarySort', 'server');
  linked.dispatch('librarySortFlip', '');
  expect(routed).toHaveLength(2);
  expect(linked.saved()).toEqual(kept);
});

test('a press that changes what is on show is kept', () => {
  const library = page('library', { sort: 'year', direction: 'desc' }, { model: { sort: 'year', direction: 'desc' } });
  library.dispatch('librarySortFlip', '');
  expect(library.saved()).toEqual({ view: 'library', sort: 'year', direction: 'asc' });
  library.dispatch('libraryView', 'recommended');
  expect(library.saved()).toEqual({ sort: 'year', direction: 'asc' });
});

test('choosing the opening\'s own Live tab clears the saved tab and keeps the sort; Library after a first Live tab is kept', () => {
  const liveFirst = destination({ tabs: [{ id: 'tv', label: 'Live', kind: 'live' }, { id: 'library', label: 'Library', kind: 'library' }, { id: 'collections', label: 'Collections', kind: 'collections' }] });
  // The opening is the first declared tab, Live, whether or not the server plays it now.
  expect(libraryOpening(opener({}, { libraries: [liveFirst] }).store, liveFirst).defaults).toEqual({ view: 'tv', sort: 'server', direction: 'asc' });
  const year = { sort: 'year', direction: 'desc' } as const;
  const onLive = page('tv', year, { model: { tabs: liveFirst.tabs, ...year }, library: liveFirst, saved: { view: 'collections', ...year } });
  onLive.dispatch('libraryView', 'library');
  expect(onLive.saved()).toEqual({ view: 'library', ...year });
  const onLibrary = page('library', year, { model: { tabs: liveFirst.tabs, ...year }, library: liveFirst });
  onLibrary.dispatch('libraryView', 'tv');
  expect(onLibrary.saved()).toEqual(year);
  // A sort picked on the Live tab leaves the saved tab as it is.
  onLive.dispatch('librarySortFlip', '');
  expect(onLive.saved()).toEqual({ view: 'library', sort: 'year', direction: 'asc' });
  // On a server without tabs, Genres is not kept and leaves the saved choice.
  const plain = page('', year, { model: { tabs: undefined, ...year }, view: 'library', library: destination({ tabs: undefined }) });
  plain.dispatch('libraryView', 'genres');
  expect(plain.saved()).toEqual(kept);
});

test('choosing a Live tab from a route with another sort leaves the saved choice as it is', () => {
  const library = page('library', { sort: 'title', direction: 'asc' }, { model: { tabs: destination().tabs, sort: 'title', direction: 'asc' } });
  library.dispatch('libraryView', 'tv');
  expect(library.saved()).toEqual(kept);
});

test('after following a link with other values, a tab or sort the viewer picks changes only that field of the saved choice', () => {
  const withCollections = destination({ tabs: [...destination().tabs!, { id: 'collections', label: 'Collections', kind: 'collections' }] });
  const linked = () => page('collections', {}, { model: { tabs: withCollections.tabs }, library: withCollections });
  // A link to Collections with the library's default sort; the viewer picks Library: the saved sort stays.
  const tab = linked();
  tab.dispatch('libraryView', 'library');
  expect(tab.saved()).toEqual(kept);
  // Picking the library's first tab clears only the saved tab.
  const opening = linked();
  opening.dispatch('libraryView', 'recommended');
  expect(opening.saved()).toEqual({ sort: 'year', direction: 'desc' });
  // A sort picked there keeps the saved tab.
  const sorted = linked();
  sorted.dispatch('librarySort', 'title');
  expect(sorted.saved()).toEqual({ view: 'library', sort: 'title', direction: 'asc' });
  // Picking the default sort clears only the saved sort.
  const reset = page('collections', { sort: 'title', direction: 'asc' }, { model: { tabs: withCollections.tabs, sort: 'title', direction: 'asc' }, library: withCollections });
  reset.dispatch('librarySort', 'server');
  expect(reset.saved()).toEqual({ view: 'library' });
});

test('a Live tab or Genres the memory does not keep leaves the saved choice; only the opening\'s own tab clears the saved tab', () => {
  const library = page('library', {}, { model: { tabs: destination().tabs } });
  library.dispatch('libraryView', 'tv');
  expect(library.saved()).toEqual(kept);
  const plain = page('', {}, { model: { tabs: undefined }, view: 'library', library: destination({ tabs: undefined }) });
  plain.dispatch('libraryView', 'genres');
  expect(plain.saved()).toEqual(kept);
  const liveFirst = destination({ tabs: [{ id: 'tv', label: 'Live', kind: 'live' }, { id: 'library', label: 'Library', kind: 'library' }] });
  const opening = page('library', {}, { model: { tabs: liveFirst.tabs }, library: liveFirst });
  opening.dispatch('libraryView', 'tv');
  expect(opening.saved()).toEqual({ sort: 'year', direction: 'desc' });
});

test('a tab press leaves a saved sort the library does not offer right now exactly as stored', () => {
  const withoutYear = destination({ browse: { sorts: [{ id: 'server', directions: ['asc'] }, { id: 'title', directions: ['asc', 'desc'] }], defaultSort: 'server', defaultDirection: 'asc' } });
  const library = page('library', {}, { model: { tabs: destination().tabs }, library: withoutYear });
  library.dispatch('libraryView', 'recommended');
  expect(library.saved()).toEqual({ sort: 'year', direction: 'desc' });
});

test('explicit browse links take precedence over the entire saved filter snapshot', () => {
  const params = { savedFilters: JSON.stringify({ favorite: true, facets: { studios: ['north'] }, query: 'never kept' }) };
  expect(filtersToRestore(params)).toEqual({ favorite: true, facets: { studios: ['north'] } });
  for (const explicit of [{ genre: 'Drama' }, { collectionId: 'collection' }, { facets: '{"person":["p1"]}' }, { query: 'local search' }, { fav: '' }]) {
    expect(filtersToRestore({ ...params, ...explicit })).toBeUndefined();
  }
  expect(queryOf({ ...params, genre: 'Drama' })).toMatchObject({ genre: 'Drama', favorite: undefined, facets: undefined });
});

test('editing filters in an explicit browse view replaces the saved selection without keeping search', () => {
  const linked = page('library', { genre: 'Drama', query: 'stars' }, { saved: { ...kept, filters: { favorite: true } } });
  linked.dispatch('libraryFilter', 'query|another search');
  expect(linked.saved()).toEqual({ ...kept, filters: { favorite: true } });
  linked.dispatch('libraryFilter', 'played|false');
  expect(linked.saved()).toEqual({ ...kept, filters: { genre: 'Drama', played: false } });
});

test('read-ahead uses remembered filters in its first query and skips fields outside the declaration', async () => {
  const { store, reads } = opener({ [key]: { view: 'library', filters: {
    favorite: true, played: false, kind: 'show', year: 2020, facets: { studios: ['removed-studio'], removed: ['value'] },
  } } }, { libraries: [destination({ browse: { ...destination().browse!, filters: {
    favorite: true, kind: ['movie'], year: true, facets: [{ id: 'studios', label: 'Studios', type: 'strings', multi: true }],
  } } })] });
  const params = libraryOpenParams(store, 'movies');
  const { query, remembered } = libraryRouteQuery(store.getState(), 'movies', params);
  expect(remembered).toBe(true);
  expect(query).toMatchObject({ favorite: true, year: 2020, facets: { studios: ['removed-studio'] }, played: undefined, kind: undefined });
  await prefetchLibrary(store, 'movies');
  expect(reads).toEqual([query]);
});

test('fallback is limited to a rejected query without a cached result', () => {
  expect(rejectedSavedFilters({ load: 'failed', error: 'Bad filter', status: 400 })).toBe(true);
  expect(rejectedSavedFilters({ load: 'failed', error: 'Invalid filter', status: 422 })).toBe(true);
  expect(rejectedSavedFilters({ load: 'failed', error: 'Network unavailable' })).toBe(false);
  expect(rejectedSavedFilters({ load: 'failed', error: 'Try again later', failure: 'temporary', status: 400 })).toBe(false);
  expect(rejectedSavedFilters({ load: 'failed', error: 'Unavailable', status: 503 })).toBe(false);
});
