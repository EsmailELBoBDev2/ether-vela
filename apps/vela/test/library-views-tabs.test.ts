// Two tabs of the web app share one stored map of library views: each writes only the entries it
// changed, over what is stored at that moment, and takes the other's writes from the page's
// `storage` event. An earlier map (v1) is read once, while no v2 map is stored.
import { expect, mock, test } from 'bun:test';
import type { Destination, LibraryViewChoice, SecretStore, Vela, VelaState } from '@vela/core';
import { LibraryViews, libraryViewKey, viewerLibraryView } from '../../../packages/core/src/store/library-views';
import { StateBox } from '../../../packages/core/src/store/state';

mock.module('../src/data/preferences', () => ({ preferences: { get: () => null, set: () => {} } }));
const { keepLibraryViews } = await import('../src/library-views');
const { libraryRemember } = await import('../src/browse/library-query');

const V2 = 'library-views.v2';
const defaults = { view: 'recommended', sort: 'server', direction: 'asc' } as const;
const movies = libraryViewKey('srv-1', 'viewer-a', 'movies');
const shows = libraryViewKey('srv-1', 'viewer-a', 'shows');
const library = (id: string): Destination => ({
  id, name: id, kind: 'movies', experience: 'watch', dateDisplay: 'year', backdrop: '',
  tabs: [{ id: 'recommended', label: 'Recommendations', kind: 'recommended' }, { id: 'library', label: 'Library', kind: 'library' }, { id: 'collections', label: 'Collections', kind: 'collections' }],
  browse: { sorts: [{ id: 'server', directions: ['asc'] }, { id: 'title', directions: ['asc', 'desc'] }, { id: 'year', directions: ['asc', 'desc'] }], defaultSort: 'server', defaultDirection: 'asc' },
} as Destination);

/** One browser's storage, with a `storage` event for every tab but the writer, as browsers do: at
 * once, or held until `deliver()` (a tab that has not had its event yet), or never. Storage reads
 * and writes are synchronous, as `SecretStore` (localStorage on the web) is. */
function browser(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  const pages = new Set<{ notify: () => void }>();
  const tab = (events: 'now' | 'later' | 'none' = 'now', reads: (key: string) => string | null = key => values.get(key) ?? null) => {
    const listeners = new Set<() => void>();
    let held = 0;
    const page = { notify: () => { if (events === 'later') held++; else for (const listener of listeners) listener(); } };
    if (events !== 'none') pages.add(page);
    const storage: SecretStore = {
      get: reads,
      set: (key, value) => {
        values.set(key, value);
        for (const other of pages) if (other !== page) other.notify();
      },
    };
    const target = {
      addEventListener: (type: string, listener: () => void) => { if (type === 'storage') listeners.add(listener); },
      removeEventListener: (type: string, listener: () => void) => { if (type === 'storage') listeners.delete(listener); },
    };
    const box = new StateBox({ auth: { serverId: 'srv-1', viewerId: 'viewer-a' }, libraries: { value: [library('movies'), library('shows')] }, libraryViews: {} } as unknown as VelaState);
    const views = new LibraryViews(box, { onForget: () => {} } as never);
    const store = { getState: box.get, subscribe: box.subscribe, libraryViews: views, catalogue: { libraryRecommendationsAvailable: true } } as unknown as Vela;
    const stop = keepLibraryViews(store, storage, target);
    const deliver = () => { for (; held > 0; held--) for (const listener of listeners) listener(); };
    // A press on the library page, as the page hands it over: only the field it changed.
    const press = (id: string, change: LibraryViewChoice) => libraryRemember(store, id, library(id))!(change);
    const pressTab = (id: string, view: string) => press(id, { view });
    return { views, stop, deliver, press, pressTab, all: () => box.get().libraryViews, saved: (key: string) => box.get().libraryViews[key], viewer: (id: string) => viewerLibraryView(box.get(), id) };
  };
  return { tab, stored: () => JSON.parse(values.get(V2) ?? 'null') as Record<string, unknown> | null, values };
}

test('a write in one tab keeps an entry another tab saved for an unrelated library', () => {
  const page = browser();
  const tv = page.tab();
  const first = page.tab();
  first.views.remember('movies', { view: 'library', sort: 'year', direction: 'desc' }, defaults);
  tv.views.remember('shows', { view: 'library' }, defaults);
  expect(page.stored()).toEqual({ [movies]: { view: 'library', sort: 'year', direction: 'desc' }, [shows]: { view: 'library' } });
  // Each tab is current with the other's write.
  expect(tv.viewer('movies')).toEqual({ view: 'library', sort: 'year', direction: 'desc' });
  expect(first.viewer('shows')).toEqual({ view: 'library' });
});

test('an entry cleared in one tab stays cleared when another tab writes', () => {
  const page = browser({ [V2]: JSON.stringify({ [movies]: { view: 'library' } }) });
  const tv = page.tab();
  const first = page.tab();
  first.views.remember('movies', defaults, defaults);
  expect(page.stored()).toEqual({});
  expect(tv.saved(movies)).toBeUndefined();
  tv.views.remember('shows', { sort: 'title', direction: 'desc' }, defaults);
  expect(page.stored()).toEqual({ [shows]: { sort: 'title', direction: 'desc' } });
  // A tab that missed the event, still holding the cleared entry, writes only its own change.
  const stale = page.tab('none');
  first.views.remember('shows', defaults, defaults);
  first.views.remember('movies', { view: 'library' }, defaults);
  expect(stale.saved(shows)).toEqual({ sort: 'title', direction: 'desc' });
  first.views.remember('movies', defaults, defaults);
  stale.views.remember('documentaries', { view: 'library' }, defaults);
  expect(page.stored()).toEqual({ [libraryViewKey('srv-1', 'viewer-a', 'documentaries')]: { view: 'library' } });
  tv.stop();
  first.stop();
});

test('a v1 map is read once into v2 while no v2 map is stored; launching otherwise writes nothing', () => {
  const v1 = JSON.stringify({ [movies]: { view: 'library', sort: 'year', direction: 'desc' } });
  const page = browser({ 'library-views': v1 });
  const tab = page.tab();
  expect(tab.viewer('movies')).toEqual({ view: 'library', sort: 'year', direction: 'desc' });
  expect(page.stored()).toEqual({ [movies]: { view: 'library', sort: 'year', direction: 'desc' } });
  // v1 is left as it was; once v2 is stored, v1 is not read again.
  tab.views.remember('movies', defaults, defaults);
  expect(page.values.get('library-views')).toBe(v1);
  const writes: string[] = [];
  const later = browser({ 'library-views': v1, [V2]: '{}' });
  const set = later.values.set.bind(later.values);
  later.values.set = (key, value) => { writes.push(key); return set(key, value); };
  expect(later.tab().viewer('movies')).toBeUndefined();
  expect(writes).toEqual([]);
});

test('changes from two tabs interleaved one at a time, each before the other has its event, all survive', () => {
  const documentaries = libraryViewKey('srv-1', 'viewer-a', 'documentaries');
  const page = browser({ [V2]: JSON.stringify({ [documentaries]: { view: 'library' } }) });
  const a = page.tab('later');
  const b = page.tab('later');
  a.views.remember('movies', { view: 'library' }, defaults);
  b.views.remember('shows', { sort: 'title', direction: 'desc' }, defaults);
  a.views.remember('documentaries', defaults, defaults);
  b.views.remember('movies', { view: 'library', sort: 'year', direction: 'desc' }, defaults);
  a.views.remember('shows', { sort: 'title', direction: 'asc' }, defaults);
  const stored = { [movies]: { view: 'library', sort: 'year', direction: 'desc' }, [shows]: { sort: 'title', direction: 'asc' } };
  expect(page.stored()).toEqual(stored);
  a.deliver();
  b.deliver();
  expect(a.all()).toEqual(stored);
  expect(b.all()).toEqual(stored);
});

test('a tab that writes before it has another tab\'s event takes that tab\'s clear too, so a later tab press brings back nothing', () => {
  const page = browser({ [V2]: JSON.stringify({ [movies]: { view: 'library', sort: 'year', direction: 'desc' } }) });
  const a = page.tab();
  const b = page.tab('later');
  a.views.remember('movies', defaults, defaults);
  b.views.remember('shows', { view: 'library' }, defaults);
  expect(b.saved(movies)).toBeUndefined();
  b.pressTab('movies', 'collections');
  expect(page.stored()).toEqual({ [movies]: { view: 'collections' }, [shows]: { view: 'library' } });
  b.deliver();
  expect(b.all()).toEqual(page.stored()!);
});

test('the move to v2 is recorded even from an empty v1, so a later v1 write by an older build is not read', () => {
  const page = browser({ 'library-views': '{}' });
  page.tab();
  expect(page.stored()).toEqual({});
  page.values.set('library-views', JSON.stringify({ [movies]: { view: 'library' } }));
  expect(page.tab().viewer('movies')).toBeUndefined();
  // No stored map at all: the same.
  const fresh = browser();
  fresh.tab();
  expect(fresh.stored()).toEqual({});
});

test('a storage read that throws neither stops the launch nor escapes a change or the storage event', () => {
  const page = browser({ [V2]: JSON.stringify({ [shows]: { view: 'library' } }) });
  const fails = () => { throw new Error('storage unavailable'); };
  const tab = page.tab('later', fails);
  expect(tab.all()).toEqual({});
  expect(() => tab.views.remember('movies', { view: 'library' }, defaults)).not.toThrow();
  expect(tab.viewer('movies')).toEqual({ view: 'library' });
  // Nothing is written over entries it could not read.
  expect(page.stored()).toEqual({ [shows]: { view: 'library' } });
  page.tab().views.remember('shows', { view: 'collections' }, defaults);
  expect(() => tab.deliver()).not.toThrow();
});

test('a press applies only its field to the entry as stored now, even before the tab has the event for another tab\'s change', () => {
  const page = browser({ [V2]: JSON.stringify({ [movies]: { view: 'library', sort: 'year', direction: 'desc' } }) });
  const a = page.tab();
  const b = page.tab('later');
  a.press('movies', { sort: 'server', direction: 'asc' });
  expect(page.stored()).toEqual({ [movies]: { view: 'library' } });
  expect(b.saved(movies)).toEqual({ view: 'library', sort: 'year', direction: 'desc' });
  b.pressTab('movies', 'collections');
  expect(page.stored()).toEqual({ [movies]: { view: 'collections' } });
  expect(b.saved(movies)).toEqual({ view: 'collections' });
});

test('with no v2 map, a v1 read that throws records nothing, so the next launch still reads v1', () => {
  const v1 = JSON.stringify({ [movies]: { view: 'library' } });
  const page = browser({ 'library-views': v1 });
  const tab = page.tab('now', key => { if (key === 'library-views') throw new Error('storage unavailable'); return page.values.get(key) ?? null; });
  expect(tab.all()).toEqual({});
  expect(page.stored()).toBeNull();
  expect(page.tab().viewer('movies')).toEqual({ view: 'library' });
});
