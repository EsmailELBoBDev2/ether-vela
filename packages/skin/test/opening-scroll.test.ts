import { expect, test } from 'bun:test';
import { libraryAnswerKey, libraryStatusShown, librarySettled, libraryTop, opensAtTop, opensWithFocus, pinOpeningScroll, viewerScrollIntent } from '../src/opening-scroll';

test('title and plugin-screen details open at the top', () => {
  expect(opensAtTop('title')).toBe(true);
  expect(opensAtTop('screen')).toBe(true);
  // A person opens on a film below their name: the name stays in view, and a browser takes no focus for it.
  expect(opensAtTop('person')).toBe(true);
  expect(opensWithFocus('person', false, 'web')).toBe(false);
  expect(opensAtTop('home')).toBe(false);
  expect(opensAtTop('collection')).toBe(false);
});

test('a route opens with focus on a TV and on a web detail page, never on native touch', () => {
  for (const route of ['home', 'title', 'screen', 'library']) expect(opensWithFocus(route, true, 'android')).toBe(true);
  expect(opensWithFocus('title', false, 'web')).toBe(true);
  expect(opensWithFocus('screen', false, 'web')).toBe(true);
  expect(opensWithFocus('home', false, 'web')).toBe(false);
  for (const os of ['android', 'ios']) for (const route of ['title', 'screen', 'home']) expect(opensWithFocus(route, false, os)).toBe(false);
});

test('opening scroll stays pinned only through focus settlement and before viewer input', () => {
  expect(pinOpeningScroll(1_000, 2_400, false)).toBe(true);
  expect(pinOpeningScroll(1_000, 2_401, false)).toBe(false);
  expect(pinOpeningScroll(1_000, 1_100, true)).toBe(false);
});

test('a wheel, trackpad, touch, scrollbar press or scrolling key is the viewer moving, never pinned back', () => {
  for (const type of ['wheel', 'touchstart', 'touchmove', 'pointerdown', 'mousedown']) expect(viewerScrollIntent({ type })).toBe(true);
  for (const key of ['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Tab', 'Home', 'End', ' ']) expect(viewerScrollIntent({ type: 'keydown', key })).toBe(true);
  expect(viewerScrollIntent({ type: 'keydown', key: 'a' })).toBe(false);
  // The scroll event itself says nothing about who moved the page: focus scrolls too.
  expect(viewerScrollIntent({ type: 'scroll' })).toBe(false);
  expect(viewerScrollIntent({ type: 'focus' })).toBe(false);
  // Within the settle, viewer input ends the pin at once.
  expect(pinOpeningScroll(1_000, 1_200, viewerScrollIntent({ type: 'wheel' }))).toBe(false);
});

test('a library route shows its status only once the empty or failed answer has settled', () => {
  const items = (count: number) => ({ items: Array.from({ length: count }, (_, i) => ({ id: `t${i}` })) });
  const page = (count: number, more: object = {}) => ({ loading: false, view: 'library' as const, viewLoad: 'ready' as const, model: items(count), ...more });
  const shown = (env: object) => libraryStatusShown({ route: 'library', load: 'ready', ...env } as never);
  // Settled on nothing, or failed: the status shows (the route then starts it at the top).
  expect(shown({ library: page(0) })).toBe(true);
  expect(shown({ load: 'failed', library: page(0, { viewLoad: 'failed' }) })).toBe(true);
  expect(shown({ load: 'failed' })).toBe(true);
  // A populated grid, and the earlier answer shown while the new one is read, keep their place.
  expect(shown({ library: page(24) })).toBe(false);
  expect(shown({ library: page(24, { viewLoad: 'loading' }) })).toBe(false);
  expect(shown({ library: page(0, { viewLoad: 'loading' }) })).toBe(false);
  expect(shown({ library: page(0, { loading: true }) })).toBe(false);
  expect(shown({ load: 'loading' })).toBe(false);
  // Other views have their own rows and states; other routes are not libraries.
  expect(shown({ library: page(0, { view: 'collections' }) })).toBe(false);
  expect(libraryStatusShown({ route: 'home', load: 'failed' } as never)).toBe(false);
});

/** A library route over a sequence of moments; for each, whether the route starts its results at the top. */
function tops(...moments: object[]): boolean[] {
  const env = (moment: object) => ({ route: 'library', load: 'ready', ...moment }) as never;
  let state = librarySettled(env(moments[0]!));
  return moments.slice(1).map(moment => {
    const step = libraryTop(state, librarySettled(env(moment)));
    state = step.next;
    return step.top;
  });
}

function grid(count: number, more: Record<string, unknown> = {}, model: Record<string, unknown> = {}) {
  return { library: {
    loading: false, moreLoading: false, view: 'library', viewLoad: 'ready', tabId: 'library', tabQuery: '', liveFilter: '',
    model: { id: 'movies', sort: 'recommended', direction: 'asc', kindFilter: '', genreFilter: '', playedFilter: '', favoriteFilter: false,
      yearFilter: 0, pages: 1, items: Array.from({ length: count }, (_, i) => ({ id: `t${i}` })), ...model },
    ...more,
  } };
}

/** The earlier answer on show under the new query's controls while it is read (library-page's asQueried). */
const reading = (model: Record<string, unknown>, more: Record<string, unknown> = {}) => grid(24, { loading: true, viewLoad: 'loading', ...more }, model);

test('a library starts its results at the top once, when the answer to a changed query settles', () => {
  const changes: [string, Record<string, unknown>, Record<string, unknown>][] = [
    ['filters (a link or the Filters panel)', {}, { playedFilter: 'false', favoriteFilter: true }],
    ['a year', {}, { yearFilter: 2012 }],
    ['a kind', {}, { kindFilter: 'movie' }],
    ['a genre', {}, { genreFilter: 'drama' }],
    ['a facet', {}, { facetFilters: { studio: ['North'] } }],
    ['the sort', {}, { sort: 'title' }],
    ['the direction', {}, { direction: 'desc' }],
    ['the search text', { tabQuery: 'night' }, { query: 'night' }],
    ['the view', { view: 'collections', tabId: 'collections' }, {}],
    ['a Smart View tab', { view: 'view', tabId: 'smart-timeline' }, {}],
    ['a live filter', { view: 'live', tabId: 'live', liveFilter: 'news' }, {}],
  ];
  for (const [name, page, model] of changes) {
    // Settled grid, the new query read under the old answer, then its answer: one reset, on the settle.
    expect([name, tops(grid(24), reading(model, page), grid(1, page, model))]).toEqual([name, [false, true]]);
    // Settled at once (held in state), and then refreshed: one reset only.
    expect([name, tops(grid(24), grid(3, page, model), grid(3, page, model), reading(model, page), grid(4, page, model))]).toEqual([name, [true, false, false, false]]);
  }
  // A query that settles on nothing resets once, though both the change and the empty state call for it.
  expect(tops(grid(24), reading({ playedFilter: 'true', favoriteFilter: true }), grid(0, {}, { playedFilter: 'true', favoriteFilter: true }))).toEqual([false, true]);
});

test('a library keeps its offset through focus, Back to the tab and Down, paging, a letter jump and a refresh', () => {
  // Focus moves, Back to the selected tab and Down to the same card change nothing the route reads.
  expect(tops(grid(24), grid(24), grid(24), grid(24))).toEqual([false, false, false]);
  // The next page: read under the same query, then more titles.
  expect(tops(grid(100), grid(100, { moreLoading: true, viewLoad: 'loading' }), grid(200, {}, { pages: 2 }))).toEqual([false, false]);
  // A letter jump reads a window from another start under the same query.
  expect(tops(grid(100, {}, { sort: 'title' }), reading({ sort: 'title' }, { jumpStart: 40 }), grid(100, { jumpStart: 40 }, { sort: 'title', startOffset: 40 }))).toEqual([false, false]);
  // A refresh of the same query (feedback, a session change, a return): new titles, same query.
  expect(tops(grid(24), grid(24, { viewLoad: 'loading' }), grid(23), grid(25))).toEqual([false, false, false]);
  // The first answer on opening, and a page that was left unsettled, only record the query.
  expect(tops({ load: 'loading' }, grid(24, { loading: true, viewLoad: 'loading' }), grid(24))).toEqual([false, false]);
  // A change taken back before its answer settled leaves the settled query as it was.
  expect(tops(grid(24), reading({ sort: 'title' }), reading({}), grid(24))).toEqual([false, false, false]);
  // A refresh that answers more, fewer or reordered titles for the same query.
  const reordered = grid(24); reordered.library.model.items.reverse();
  expect(tops(grid(24), grid(24, { viewLoad: 'loading' }), reordered, grid(30), grid(12))).toEqual([false, false, false, false]);
  // A letter jump, then Back to the tab and Down to the same card, then a refresh of that window.
  const jumped = grid(100, { jumpStart: 40 }, { sort: 'title', startOffset: 40 });
  expect(tops(grid(100, {}, { sort: 'title' }), reading({ sort: 'title' }, { jumpStart: 40 }), jumped, jumped, jumped,
    grid(100, { jumpStart: 40, viewLoad: 'loading' }, { sort: 'title', startOffset: 40 }), jumped)).toEqual([false, false, false, false, false, false]);
  // Not a library.
  expect(tops({ route: 'home' }, { route: 'home', ...grid(0) }, { route: 'home', ...grid(3, {}, { sort: 'title' }) })).toEqual([false, false]);
});

test('a library still shows a failed or emptied answer for the same query from the top', () => {
  // A refresh of the same query that comes back empty, a failure, and recovering from it.
  expect(tops(grid(24), grid(24, { viewLoad: 'loading' }), grid(0))).toEqual([false, true]);
  expect(tops(grid(24), { load: 'failed', library: grid(24, { viewLoad: 'failed' }).library }, grid(24))).toEqual([true, false]);
});

test('the same query settled twice is the same query, however its answer spells it', () => {
  const key = (page: Record<string, unknown>, model: Record<string, unknown>) => libraryAnswerKey({ route: 'library', load: 'ready', ...grid(3, page, model) } as never);
  const base = key({}, {});
  // Missing against empty or default values, and the order an answer lists its fields in.
  expect(key({ tabId: undefined, tabQuery: undefined, liveFilter: undefined }, { query: '', facetFilters: undefined })).toBe(key({ tabId: '' }, { query: undefined, facetFilters: {} }));
  expect(key({}, { favoriteFilter: undefined, yearFilter: undefined, kindFilter: undefined })).toBe(base);
  expect(key({}, { facetFilters: { studio: [] } })).toBe(base);
  const reordered = grid(3).library.model as Record<string, unknown>;
  expect(libraryAnswerKey({ route: 'library', load: 'ready', library: { ...grid(3).library, model: Object.fromEntries(Object.entries(reordered).reverse()) } } as never)).toBe(base);
  // Facets in another order, or a value listed twice.
  expect(key({}, { facetFilters: { studio: ['North', 'East'], genre: ['Drama'] } })).toBe(key({}, { facetFilters: { genre: ['Drama'], studio: ['East', 'North', 'North'] } }));
  // Paging, a jump window and the titles themselves are not the query.
  expect(key({ jumpStart: 40, moreLoading: false }, { pages: 3, startOffset: 40, total: 400, more: true })).toBe(base);
  // A real change is still a change.
  expect(key({}, { playedFilter: 'false' })).not.toBe(base);
});

const asked = (key: string, page: Record<string, unknown> = {}, model: Record<string, unknown> = {}) => grid(12, { queryKey: key, ...page }, model);

test('another collection, or leaving one in place, starts at the top', () => {
  // Two populated collections with the same library, tab, sort and filters.
  expect(tops(asked('["movies","c1"]'), asked('["movies","c2"]', { viewLoad: 'loading' }), asked('["movies","c2"]'))).toEqual([false, true]);
  // A collection opened under a library tab, left by pressing that tab: the same view, no collection.
  expect(tops(asked('["movies","c1"]'), asked('["movies"]'))).toEqual([true]);
});

test('the same request answered with another sort or direction keeps the offset', () => {
  // A server default or echo that changed between two answers to the same request.
  expect(tops(asked('["movies"]'), asked('["movies"]', { viewLoad: 'loading' }), asked('["movies"]', {}, { sort: 'title', direction: 'desc' }))).toEqual([false, false]);
});

test('the request on show chosen again starts at the top once, after its answer has settled', () => {
  // Title, ascending, picked again: the same key, asked once more.
  expect(tops(asked('["movies"]'), asked('["movies"]', { topRequest: 1 }), asked('["movies"]', { topRequest: 1 }))).toEqual([true, false]);
  // Asked while an answer is read: it starts at the top when that answer settles, once.
  expect(tops(asked('["movies"]'), asked('["movies"]', { viewLoad: 'loading', topRequest: 1 }), asked('["movies"]', { topRequest: 1 }), asked('["movies"]', { topRequest: 1 }))).toEqual([false, true, false]);
  // Asked while an answer is read that then fails: the failed state starts at the top and spends
  // the request, so the retry's answer does not start at the top a second time.
  const failed = { load: 'failed', library: { ...asked('["movies"]').library, viewLoad: 'failed', topRequest: 1 } };
  expect(tops(asked('["movies"]'), asked('["movies"]', { viewLoad: 'loading', topRequest: 1 }), failed, asked('["movies"]', { viewLoad: 'loading', topRequest: 1 }), asked('["movies"]', { topRequest: 1 }))).toEqual([false, true, false, false]);
  // A route drawn first with an earlier count keeps its offset.
  expect(tops(asked('["movies"]', { topRequest: 3 }), asked('["movies"]', { topRequest: 3 }))).toEqual([false]);
});

test('a search typed with spaces around it is the same search', () => {
  expect(tops(asked('["movies"]', { tabQuery: 'night' }), asked('["movies"]', { tabQuery: 'night ' }))).toEqual([false]);
  expect(tops(grid(12, {}, { query: 'night' }), grid(12, {}, { query: ' night ' }))).toEqual([false]);
});

test('a Live filter resets once its own answer has come, not on the earlier answer shown as ready', () => {
  const live = (filter: string, answered: boolean) => asked('["movies"]', { view: 'live', tabId: 'live', liveFilter: filter, liveAnswered: answered });
  expect(tops(live('', true), live('news', false), live('news', false), live('news', true))).toEqual([false, false, true]);
  // A filter changed and taken back before its answer came keeps the offset.
  expect(tops(live('', true), live('news', false), live('', true))).toEqual([false, false]);
});
