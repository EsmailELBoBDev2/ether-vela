// Each library's saved view is stored under its own key, so a tab's save writes only that entry and
// can never erase another library's, even when two tabs save at once; tabs take each other's writes
// from the page's `storage` event. An entry with no key of its own yet is read from the v2 map (else
// the v1 map), which is never written.
import { expect, mock, test } from 'bun:test';
import type { Destination, LibraryViewChoice, SecretStore, Vela, VelaState } from '@vela/core';
import { LibraryViews, libraryViewKey, viewerLibraryView } from '../../../packages/core/src/store/library-views';
import { StateBox } from '../../../packages/core/src/store/state';

mock.module('../src/data/preferences', () => ({ preferences: { get: () => null, set: () => {} } }));
const { keepLibraryViews } = await import('../src/library-views');
const { libraryRemember } = await import('../src/browse/library-query');

const V1 = 'library-views';
const V2 = 'library-views.v2';
const V3 = 'library-views.v3';
const defaults = { view: 'recommended', sort: 'server', direction: 'asc' } as const;
const movies = libraryViewKey('srv-1', 'viewer-a', 'movies');
const shows = libraryViewKey('srv-1', 'viewer-a', 'shows');
const documentaries = libraryViewKey('srv-1', 'viewer-a', 'documentaries');
const library = (id: string): Destination => ({
  id, name: id, kind: 'movies', experience: 'watch', dateDisplay: 'year', backdrop: '',
  tabs: [{ id: 'recommended', label: 'Recommendations', kind: 'recommended' }, { id: 'library', label: 'Library', kind: 'library' }, { id: 'collections', label: 'Collections', kind: 'collections' }],
  browse: { sorts: [{ id: 'server', directions: ['asc'] }, { id: 'title', directions: ['asc', 'desc'] }, { id: 'year', directions: ['asc', 'desc'] }], defaultSort: 'server', defaultDirection: 'asc' },
} as Destination);
const libraries = ['movies', 'shows', 'documentaries'].map(library);

/** One browser's storage, with a `storage` event for every tab but the writer, as browsers do: at
 * once, or held until `deliver()` (a tab that has not had its event yet), or never. Storage reads
 * and writes are synchronous, as `SecretStore` (localStorage on the web) is. The page's storage lists
 * its keys; with `lists: false` it is a native store, which cannot. */
function browser(initial: Record<string, string> = {}, { lists = true } = {}) {
  const values = new Map(Object.entries(initial));
  const writes: string[] = [];
  const reads: string[] = [];
  let failWrites: boolean | ((key: string) => boolean) = false;
  const pages = new Set<{ notify: () => void }>();
  const tab = (events: 'now' | 'later' | 'none' = 'now', get: (key: string) => string | null = key => values.get(key) ?? null, shown: Destination[] | null = libraries, gap?: () => void) => {
    const listeners = new Set<() => void>();
    let held = 0;
    // `between` runs once, as this tab's next storage write is made: after everything the tab read
    // for it and before the write lands, as another tab's save landing in that gap would.
    let between = gap;
    const page = { notify: () => { if (events === 'later') held++; else for (const listener of listeners) listener(); } };
    if (events !== 'none') pages.add(page);
    const storage: SecretStore & { keys?(): string[] } = {
      ...(lists ? { keys: () => [...values.keys()] } : {}),
      get: key => { reads.push(key); return get(key); },
      set: (key, value) => {
        const run = between;
        between = undefined;
        run?.();
        if (failWrites === true || (failWrites && failWrites(key))) throw new Error('storage full');
        values.set(key, value);
        writes.push(key);
        for (const other of pages) if (other !== page) other.notify();
      },
    };
    const target = {
      addEventListener: (type: string, listener: () => void) => { if (type === 'storage') listeners.add(listener); },
      removeEventListener: (type: string, listener: () => void) => { if (type === 'storage') listeners.delete(listener); },
    };
    let forget: (serverId: string) => void = () => {};
    const box = new StateBox({ auth: { serverId: 'srv-1', viewerId: 'viewer-a' }, libraries: { value: shown ?? undefined }, libraryViews: {} } as unknown as VelaState);
    const views = new LibraryViews(box, { onForget: (listener: (serverId: string) => void) => { forget = listener; } } as never);
    const store = { getState: box.get, subscribe: box.subscribe, libraryViews: views, catalogue: { libraryRecommendationsAvailable: true } } as unknown as Vela;
    const stop = keepLibraryViews(store, storage, target);
    const deliver = () => { for (; held > 0; held--) for (const listener of listeners) listener(); };
    // A press on the library page, as the page hands it over: only the field it changed.
    const press = (id: string, change: LibraryViewChoice) => libraryRemember(store, id, library(id))!(change);
    const pressTab = (id: string, view: string) => press(id, { view });
    return {
      views, stop, deliver, press, pressTab, box,
      signIn: (serverId: string, viewerId: string) => box.update('auth', auth => ({ ...auth, serverId, viewerId })),
      forget: (serverId: string) => forget(serverId),
      showLibraries: (value: Destination[]) => box.update('libraries', current => ({ ...current, value })),
      inGap: (save: () => void) => { between = save; },
      all: () => box.get().libraryViews, saved: (key: string) => box.get().libraryViews[key], viewer: (id: string) => viewerLibraryView(box.get(), id),
    };
  };
  // The entries stored under their own keys, by library key; a cleared entry is an empty value.
  const stored = () => Object.fromEntries([...values].filter(([key, value]) => key.startsWith(`${V3}.`) && value)
    .map(([key, value]) => [key.slice(V3.length + 1), JSON.parse(value)]));
  return { tab, stored, values, writes, reads, failWrites: (fail: boolean | ((key: string) => boolean)) => { failWrites = fail; } };
}

test('a TV Shows save between a Movies save\'s read and its write: both survive', () => {
  const page = browser();
  const first = page.tab('later');
  const tv = page.tab('later');
  first.inGap(() => tv.press('shows', { view: 'library' }));
  first.press('movies', { sort: 'year', direction: 'desc' });
  // A tab opened afterwards reads both.
  const third = page.tab();
  expect(third.viewer('movies')).toEqual({ sort: 'year', direction: 'desc' });
  expect(third.viewer('shows')).toEqual({ view: 'library' });
  expect(page.stored()).toEqual({ [movies]: { sort: 'year', direction: 'desc' }, [shows]: { view: 'library' } });
  // The other way round too.
  tv.inGap(() => first.pressTab('movies', 'collections'));
  tv.press('shows', { sort: 'title', direction: 'desc' });
  expect(page.stored()).toEqual({ [movies]: { view: 'collections', sort: 'year', direction: 'desc' }, [shows]: { view: 'library', sort: 'title', direction: 'desc' } });
});

test('a save writes only its own library\'s key', () => {
  const page = browser();
  const tab = page.tab();
  page.writes.length = 0;
  tab.press('movies', { sort: 'year', direction: 'desc' });
  tab.pressTab('shows', 'library');
  tab.press('movies', { sort: 'server', direction: 'asc' });
  expect(page.values.get(`${V3}.${movies}`)).toBe('');
  expect(page.writes).toEqual([`${V3}.${movies}`, `${V3}.${shows}`, `${V3}.${movies}`]);
});

test('two tabs saving the same library at once: the later write wins that one entry, as it read it', () => {
  const page = browser({ [`${V3}.${movies}`]: JSON.stringify({ view: 'library' }) });
  const first = page.tab('later');
  const other = page.tab('later');
  // The other tab's Collections lands after the first tab read Movies for its sort press, before its write.
  first.inGap(() => other.pressTab('movies', 'collections'));
  first.press('movies', { sort: 'year', direction: 'desc' });
  expect(page.stored()).toEqual({ [movies]: { view: 'library', sort: 'year', direction: 'desc' } });
  // Every other library is untouched, and both tabs agree once they have their events.
  first.deliver();
  other.deliver();
  expect(first.all()).toEqual(page.stored());
  expect(other.all()).toEqual(page.stored());
});

test('choosing the opening clears the entry\'s key, in every tab', () => {
  const page = browser({ [`${V3}.${movies}`]: JSON.stringify({ view: 'library', sort: 'year', direction: 'desc' }), [`${V3}.${shows}`]: JSON.stringify({ view: 'library' }) });
  const first = page.tab();
  const tv = page.tab();
  first.press('movies', { sort: 'server', direction: 'asc' });
  expect(page.stored()).toEqual({ [movies]: { view: 'library' }, [shows]: { view: 'library' } });
  first.pressTab('movies', 'recommended');
  expect(page.values.get(`${V3}.${movies}`)).toBe('');
  expect(page.stored()).toEqual({ [shows]: { view: 'library' } });
  expect(tv.saved(movies)).toBeUndefined();
  expect(first.viewer('movies')).toBeUndefined();
});

test('another tab\'s save reaches this tab with its storage event, and a press applies its field to the entry as stored now, before that event', () => {
  const page = browser({ [`${V3}.${movies}`]: JSON.stringify({ view: 'library', sort: 'year', direction: 'desc' }) });
  const a = page.tab();
  const b = page.tab('later');
  const now = page.tab();
  a.press('movies', { sort: 'server', direction: 'asc' });
  expect(now.viewer('movies')).toEqual({ view: 'library' });
  expect(b.saved(movies)).toEqual({ view: 'library', sort: 'year', direction: 'desc' });
  b.pressTab('movies', 'collections');
  expect(page.stored()).toEqual({ [movies]: { view: 'collections' } });
  expect(now.viewer('movies')).toEqual({ view: 'collections' });
  expect(a.viewer('movies')).toEqual({ view: 'collections' });
  a.stop();
  b.pressTab('movies', 'library');
  expect(a.viewer('movies')).toEqual({ view: 'collections' });
});

test('changes from two tabs interleaved one at a time, each before the other has its event, all survive', () => {
  const page = browser({ [`${V3}.${documentaries}`]: JSON.stringify({ view: 'library' }) });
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

test('a library listed after launch reads its entry then', () => {
  const page = browser({ [`${V3}.${shows}`]: JSON.stringify({ view: 'library' }) });
  const tab = page.tab('now', undefined, null);
  expect(tab.viewer('shows')).toBeUndefined();
  tab.showLibraries(libraries);
  expect(tab.viewer('shows')).toEqual({ view: 'library' });
});

test('a press reads only its own library\'s key', () => {
  const page = browser();
  const tab = page.tab();
  page.reads.length = 0;
  tab.pressTab('movies', 'library');
  expect(page.reads.filter(key => key.startsWith(`${V3}.`))).toEqual([`${V3}.${movies}`]);
});

test('an older map\'s entry is used, never copied, until the library is saved or cleared under its own key; v2 and v1 are left as they are', () => {
  const v2 = JSON.stringify({ [movies]: { view: 'library', sort: 'year', direction: 'desc' }, [shows]: { view: 'library' } });
  const v1 = JSON.stringify({ [documentaries]: { view: 'library' } });
  const page = browser({ [V2]: v2, [V1]: v1 });
  const tab = page.tab();
  expect(tab.viewer('movies')).toEqual({ view: 'library', sort: 'year', direction: 'desc' });
  expect(tab.viewer('documentaries')).toBeUndefined();
  expect(page.writes).toEqual([]);
  tab.press('movies', { sort: 'server', direction: 'asc' });
  tab.pressTab('shows', 'recommended');
  expect(page.writes).toEqual([`${V3}.${movies}`, `${V3}.${shows}`]);
  expect(page.values.get(`${V3}.${shows}`)).toBe('');
  expect(page.values.get(V2)).toBe(v2);
  expect(page.values.get(V1)).toBe(v1);
  const next = page.tab();
  expect(next.viewer('movies')).toEqual({ view: 'library' });
  expect(next.viewer('shows')).toBeUndefined();
  // With no v2 map, the v1 map's.
  const old = browser({ [V1]: JSON.stringify({ [movies]: { view: 'collections' } }) });
  expect(old.tab().viewer('movies')).toEqual({ view: 'collections' });
  expect(old.writes).toEqual([]);
});

test('an empty own key is a cleared entry: the older map is not read for it', () => {
  const page = browser({ [V2]: JSON.stringify({ [movies]: { view: 'library' } }), [`${V3}.${movies}`]: '' });
  expect(page.tab().viewer('movies')).toBeUndefined();
});

test('a clear made in another tab while this tab launches survives, and the next launch keeps it', () => {
  const page = browser({ [V2]: JSON.stringify({ [movies]: { view: 'library', sort: 'year', direction: 'desc' } }) });
  let other: ReturnType<typeof page.tab> | undefined;
  // The other tab launches and clears Movies in the gap before this tab's first write.
  const tab = page.tab('later', undefined, libraries, () => { other = page.tab('later'); other.press('movies', { sort: 'server', direction: 'asc' }); other.pressTab('movies', 'recommended'); });
  tab.pressTab('shows', 'library');
  expect(other).toBeDefined();
  expect(page.values.get(`${V3}.${movies}`)).toBe('');
  expect(page.tab().viewer('movies')).toBeUndefined();
});

test('a storage write that throws does not hide an older map\'s choice', () => {
  const page = browser({ [V2]: JSON.stringify({ [movies]: { view: 'library', sort: 'year', direction: 'desc' } }) });
  page.failWrites(true);
  const tab = page.tab();
  expect(() => tab.pressTab('shows', 'library')).not.toThrow();
  expect(tab.viewer('movies')).toEqual({ view: 'library', sort: 'year', direction: 'desc' });
  page.failWrites(false);
  const next = page.tab();
  expect(next.viewer('movies')).toEqual({ view: 'library', sort: 'year', direction: 'desc' });
});

test('an older map read that throws gives no fallback and writes nothing, not even a change to a library with no key of its own, and the next launch reads it', () => {
  for (const failing of [V2, V1]) {
    const map = JSON.stringify({ [movies]: { view: 'library', sort: 'year', direction: 'desc' } });
    const page = browser(failing === V2 ? { [V2]: map } : { [V1]: map });
    // The older map's read throws once, then storage recovers.
    let throws = true;
    const tab = page.tab('now', key => { if (key === failing && throws) { throws = false; throw new Error('storage unavailable'); } return page.values.get(key) ?? null; });
    expect(tab.all()).toEqual({});
    // Only the tab changes: kept for this run, not written over the choice that could not be read.
    tab.pressTab('movies', 'collections');
    expect(tab.viewer('movies')).toEqual({ view: 'collections' });
    expect(page.writes).toEqual([]);
    expect(page.tab().viewer('movies')).toEqual({ view: 'library', sort: 'year', direction: 'desc' });
  }
});

test('a storage read that throws neither stops the launch nor escapes a change or the storage event, and writes over nothing it could not read', () => {
  const page = browser({ [`${V3}.${shows}`]: JSON.stringify({ view: 'library' }) });
  const fails = () => { throw new Error('storage unavailable'); };
  const tab = page.tab('later', fails);
  expect(tab.all()).toEqual({});
  expect(() => tab.views.remember('movies', { view: 'library' }, defaults)).not.toThrow();
  expect(tab.viewer('movies')).toEqual({ view: 'library' });
  expect(page.stored()).toEqual({ [shows]: { view: 'library' } });
  page.tab().views.remember('shows', { view: 'collections' }, defaults);
  expect(() => tab.deliver()).not.toThrow();
});

test('forgetting a server clears the keys of its entries this tab holds', () => {
  const page = browser({ [`${V3}.${movies}`]: JSON.stringify({ view: 'library' }), [`${V3}.${shows}`]: JSON.stringify({ view: 'library' }) });
  const tab = page.tab();
  tab.forget('srv-1');
  expect(page.stored()).toEqual({});
  expect(tab.all()).toEqual({});
});

const secondViewer = libraryViewKey('srv-1', 'viewer-b', 'movies');
const otherServer = libraryViewKey('srv-2', 'viewer-a', 'movies');

test('forgetting a server clears its entries this tab never loaded: another viewer\'s, and the older maps\' under empty keys of their own', () => {
  // A v3 entry for a second viewer, never loaded in this session, and one on another server.
  const v2 = JSON.stringify({ [libraryViewKey('srv-1', 'viewer-c', 'shows')]: { view: 'library' }, [otherServer]: { view: 'library' } });
  const v1 = JSON.stringify({ [libraryViewKey('srv-1', 'viewer-d', 'shows')]: { view: 'library' } });
  const page = browser({ [`${V3}.${secondViewer}`]: JSON.stringify({ view: 'library', sort: 'year', direction: 'desc' }), [`${V3}.${otherServer}`]: JSON.stringify({ view: 'collections' }), [V2]: v2, [V1]: v1 });
  const tab = page.tab();
  expect(tab.all()).toEqual({});
  tab.forget('srv-1');
  expect(page.stored()).toEqual({ [otherServer]: { view: 'collections' } });
  // The older maps are only read: an empty key of its own stands over each of the server's entries.
  expect(page.values.get(V2)).toBe(v2);
  expect(page.values.get(V1)).toBe(v1);
  expect(page.values.get(`${V3}.${libraryViewKey('srv-1', 'viewer-c', 'shows')}`)).toBe('');
  expect(page.values.get(`${V3}.${libraryViewKey('srv-1', 'viewer-d', 'shows')}`)).toBe('');
  // The server added again: nothing of the old entries comes back, for any viewer.
  for (const viewerId of ['viewer-a', 'viewer-b', 'viewer-c', 'viewer-d']) {
    const next = page.tab();
    next.signIn('srv-1', viewerId);
    expect(next.all()).toEqual({});
  }
});

test('on a native store, which cannot list its keys, a server\'s index names every entry written for it, so forgetting the server clears entries an earlier run wrote for another viewer', () => {
  const page = browser({}, { lists: false });
  // An earlier run: the second viewer saves Movies, and Shows on another server.
  const earlier = page.tab();
  earlier.signIn('srv-1', 'viewer-b');
  earlier.press('movies', { sort: 'year', direction: 'desc' });
  earlier.signIn('srv-2', 'viewer-a');
  earlier.pressTab('movies', 'collections');
  earlier.stop();
  // This run: the first viewer forgets the server, never having loaded the second viewer's entry.
  const tab = page.tab();
  expect(tab.all()).toEqual({});
  tab.forget('srv-1');
  expect(page.stored()).toEqual({ [otherServer]: { view: 'collections' } });
  const next = page.tab();
  next.signIn('srv-1', 'viewer-b');
  expect(next.all()).toEqual({});
});

test('on a native store, an entry is written only once its server\'s index names it: an index that cannot be read keeps the change for this run', () => {
  const page = browser({}, { lists: false });
  const tab = page.tab('now', key => {
    if (key.startsWith(`${V3}-server.`)) throw new Error('storage unavailable');
    return page.values.get(key) ?? null;
  });
  tab.press('movies', { sort: 'year', direction: 'desc' });
  expect(tab.viewer('movies')).toEqual({ sort: 'year', direction: 'desc' });
  expect(page.stored()).toEqual({});
});

test('on a native store, an entry whose clear fails stays in its server\'s index, so the next forget clears it', () => {
  const page = browser({}, { lists: false });
  const earlier = page.tab();
  earlier.signIn('srv-1', 'viewer-b');
  earlier.press('movies', { sort: 'year', direction: 'desc' });
  earlier.pressTab('shows', 'library');
  earlier.stop();
  const tab = page.tab();
  page.failWrites(key => key === `${V3}.${secondViewer}`);
  tab.forget('srv-1');
  expect(page.stored()).toEqual({ [secondViewer]: { sort: 'year', direction: 'desc' } });
  expect(JSON.parse(page.values.get(`${V3}-server.srv-1`)!)).toEqual([secondViewer]);
  page.failWrites(false);
  tab.forget('srv-1');
  expect(page.stored()).toEqual({});
  expect(page.values.get(`${V3}-server.srv-1`)).toBe('');
});

test('two tabs forgetting two servers at once over the older map: both servers\' old entries stay gone', () => {
  const first = libraryViewKey('srv-1', 'viewer-c', 'shows');
  const second = libraryViewKey('srv-2', 'viewer-c', 'shows');
  const page = browser({ [V2]: JSON.stringify({ [first]: { view: 'library' }, [second]: { view: 'collections' } }) });
  const one = page.tab('later');
  const two = page.tab('later');
  // The second tab's forget lands after the first tab read the older map, before its first write.
  one.inGap(() => two.forget('srv-2'));
  one.forget('srv-1');
  for (const [serverId, viewerId] of [['srv-1', 'viewer-c'], ['srv-2', 'viewer-c']] as const) {
    const next = page.tab();
    next.signIn(serverId, viewerId);
    expect(next.all()).toEqual({});
  }
});

test('on a native store, a forget whose index read throws leaves the index as it is, so the next forget clears another viewer\'s entry', () => {
  const page = browser({}, { lists: false });
  const earlier = page.tab();
  earlier.signIn('srv-1', 'viewer-b');
  earlier.press('movies', { sort: 'year', direction: 'desc' });
  earlier.stop();
  const index = `${V3}-server.srv-1`;
  let throws = true;
  const tab = page.tab('now', key => {
    if (key === index && throws) { throws = false; throw new Error('storage unavailable'); }
    return page.values.get(key) ?? null;
  });
  tab.forget('srv-1');
  expect(page.stored()).toEqual({ [secondViewer]: { sort: 'year', direction: 'desc' } });
  expect(JSON.parse(page.values.get(index)!)).toEqual([secondViewer]);
  tab.forget('srv-1');
  expect(page.stored()).toEqual({});
  // An index that does not hold a list is left as it is too.
  page.values.set(index, '{"not":"a list"}');
  tab.forget('srv-1');
  expect(page.values.get(index)).toBe('{"not":"a list"}');
});
