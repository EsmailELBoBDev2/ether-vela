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
    const views = new LibraryViews(box, {
      onForget: (listener: (serverId: string) => void) => { forget = listener; },
    } as never);
    const store = { getState: box.get, subscribe: box.subscribe, libraryViews: views, catalogue: { libraryRecommendationsAvailable: true } } as unknown as Vela;
    const stop = keepLibraryViews(store, storage, target);
    const deliver = () => { for (; held > 0; held--) for (const listener of listeners) listener(); };
    // A press on the library page, as the page hands it over: only the field it changed.
    const press = (id: string, change: LibraryViewChoice) => libraryRemember(store, id, library(id))!(change);
    const pressTab = (id: string, view: string) => press(id, { view });
    return {
      views, stop, deliver, press, pressTab, box,
      signIn: (serverId: string, viewerId: string) => box.update('auth', auth => ({ ...auth, serverId, viewerId })),
      // As Forget server does once the server's registry row is gone. A removal that fails before
      // (its credentials clear or registry write) runs nothing here.
      forget: (serverId: string) => forget(serverId),
      showLibraries: (value: Destination[]) => box.update('libraries', current => ({ ...current, value })),
      inGap: (save: () => void) => { between = save; },
      all: () => box.get().libraryViews, saved: (key: string) => box.get().libraryViews[key], viewer: (id: string) => viewerLibraryView(box.get(), id),
    };
  };
  // The entries stored under their own keys, by library key; a cleared entry is an empty value. An
  // entry of a generation its server no longer has is `retired:<key>`; one without a generation, of a
  // server that has one, `ignored:<key>`.
  const stored = () => Object.fromEntries([...values].filter(([key, value]) => key.startsWith(`${V3}.`) && value)
    .map(([key, value]) => {
      const parts = JSON.parse(key.slice(V3.length + 1)) as string[];
      const own = JSON.stringify(parts.slice(-3));
      const generation = values.get(`${V3}-gen.${parts.at(-3)}`);
      const name = parts.length === 4 ? (generation === parts[0] ? own : `retired:${own}`) : generation ? `ignored:${own}` : own;
      return [name, JSON.parse(value)];
    }));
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
  const stored = { [movies]: { view: 'library', sort: 'year', direction: 'desc' }, [shows]: { sort: 'title', direction: 'asc' } } as const;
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


const secondViewer = libraryViewKey('srv-1', 'viewer-b', 'movies');
const secondShows = libraryViewKey('srv-1', 'viewer-b', 'shows');
const otherServer = libraryViewKey('srv-2', 'viewer-a', 'movies');
const choice = { view: 'library', sort: 'year', direction: 'desc' } as const;
// Entries under their own keys without a generation, as this build writes for a server never
// forgotten and as earlier builds wrote.
const untagged = (choices: Record<string, LibraryViewChoice>) =>
  Object.fromEntries(Object.entries(choices).map(([key, value]) => [`${V3}.${key}`, JSON.stringify(value)]));
const generation = (page: ReturnType<typeof browser>, serverId = 'srv-1') => page.values.get(`${V3}-gen.${serverId}`);
// The page's storage, which lists its keys, and a native store, which cannot.
const stores = [{ lists: true }, { lists: false }];

test('forgetting a server clears the entries this tab holds', () => {
  for (const options of stores) {
    const page = browser(untagged({ [movies]: { view: 'library' }, [shows]: { view: 'library' } }), options);
    const tab = page.tab();
    tab.forget('srv-1');
    expect(page.stored()).toEqual({});
    expect(tab.all()).toEqual({});
    expect(page.tab().all()).toEqual({});
  }
});

test('after a forget, no viewer gets an older entry back: another viewer\'s, an earlier build\'s or an older map\'s, and one read is emptied', () => {
  for (const options of stores) {
    const v2 = JSON.stringify({ [libraryViewKey('srv-1', 'viewer-c', 'shows')]: { view: 'library' }, [otherServer]: { view: 'library' } });
    const v1 = JSON.stringify({ [libraryViewKey('srv-1', 'viewer-d', 'shows')]: { view: 'library' } });
    const page = browser({ ...untagged({ [secondViewer]: choice, [otherServer]: { view: 'collections' } }), [V2]: v2, [V1]: v1 }, options);
    // The first viewer forgets the server, never having loaded the second viewer's entry.
    const tab = page.tab();
    expect(tab.all()).toEqual({});
    tab.forget('srv-1');
    for (const viewerId of ['viewer-b', 'viewer-c', 'viewer-d', 'viewer-a']) {
      const next = page.tab();
      next.signIn('srv-1', viewerId);
      expect(next.all()).toEqual({});
    }
    // Read once, the second viewer's old entry is no longer on disk; the older maps are left as they are.
    expect(page.values.get(`${V3}.${secondViewer}`)).toBe('');
    expect(page.values.get(V2)).toBe(v2);
    expect(page.values.get(V1)).toBe(v1);
    const other = page.tab();
    other.signIn('srv-2', 'viewer-a');
    expect(other.viewer('movies')).toEqual({ view: 'collections' });
  }
});

test('a server never forgotten keeps its entries without a generation and the older maps\'', () => {
  for (const options of stores) {
    const page = browser({
      ...untagged({ [secondViewer]: choice }),
      [V2]: JSON.stringify({ [libraryViewKey('srv-1', 'viewer-c', 'shows')]: { view: 'library' } }),
    }, options);
    const tab = page.tab();
    tab.pressTab('shows', 'library');
    tab.forget('srv-2');
    expect(generation(page)).toBeUndefined();
    const read = (viewerId: string, id: string) => { const next = page.tab(); next.signIn('srv-1', viewerId); return next.viewer(id); };
    expect(read('viewer-b', 'movies')).toEqual(choice);
    expect(read('viewer-c', 'shows')).toEqual({ view: 'library' });
    expect(read('viewer-a', 'shows')).toEqual({ view: 'library' });
    // With no v2 map, the v1 map's.
    const older = browser({ [V1]: JSON.stringify({ [libraryViewKey('srv-1', 'viewer-d', 'shows')]: { view: 'collections' } }) }, options);
    older.tab().forget('srv-2');
    const next = older.tab();
    next.signIn('srv-1', 'viewer-d');
    expect(next.viewer('shows')).toEqual({ view: 'collections' });
  }
});

test('forgetting a server never touches another whose id starts the same', () => {
  for (const options of stores) {
    const tenth = libraryViewKey('srv-10', 'viewer-a', 'movies');
    const page = browser(untagged({ [tenth]: { view: 'library' } }), options);
    // srv-10 is forgotten and saved again under its new generation; then srv-1 is forgotten.
    const tab = page.tab();
    tab.forget('srv-10');
    tab.signIn('srv-10', 'viewer-a');
    tab.pressTab('movies', 'collections');
    const saved = generation(page, 'srv-10');
    page.tab().forget('srv-1');
    expect(generation(page, 'srv-10')).toBe(saved);
    expect(page.stored()).toEqual({ [tenth]: { view: 'collections' } });
    const next = page.tab();
    next.signIn('srv-10', 'viewer-a');
    expect(next.viewer('movies')).toEqual({ view: 'collections' });
  }
});

test('the server added again with the same id starts clean, saves work, and a second forget retires them', () => {
  for (const options of stores) {
    const page = browser(untagged({ [movies]: choice }), options);
    page.tab().forget('srv-1');
    const first = generation(page);
    expect(first).toBeDefined();
    const tab = page.tab();
    expect(tab.all()).toEqual({});
    tab.pressTab('movies', 'collections');
    expect(page.stored()).toEqual({ [movies]: { view: 'collections' } });
    expect(page.tab().viewer('movies')).toEqual({ view: 'collections' });
    // Forgotten again from a tab that never loaded it: the web finds the entry; a native store
    // cannot list it, so it stays on disk under the retired generation, which nothing reads.
    page.tab('now', undefined, null).forget('srv-1');
    expect(generation(page)).not.toBe(first);
    expect(page.stored()).toEqual(options.lists ? {} : { [`retired:${movies}`]: { view: 'collections' } });
    expect(page.tab().all()).toEqual({});
  }
});

test('a forget whose generation read throws still retires the server', () => {
  for (const options of stores) {
    const page = browser({}, options);
    page.tab().forget('srv-1');
    const earlier = page.tab();
    earlier.signIn('srv-1', 'viewer-b');
    earlier.pressTab('movies', 'library');
    earlier.stop();
    const key = `${V3}-gen.srv-1`;
    let throws = true;
    const tab = page.tab('now', name => {
      if (name === key && throws) { throws = false; throw new Error('storage unavailable'); }
      return page.values.get(name) ?? null;
    }, null);
    tab.forget('srv-1');
    const next = page.tab();
    next.signIn('srv-1', 'viewer-b');
    expect(next.all()).toEqual({});
  }
});

test('a window opened before the forget writes nothing after it, so never over a choice made after the server was added again', () => {
  // The old window saved under no generation, or under the one an earlier forget gave the server.
  for (const [options, earlier] of stores.flatMap(options => [[options, false], [options, true]] as const)) {
    const page = browser({}, options);
    if (earlier) page.tab('none').forget('srv-1');
    const old = page.tab('none');
    old.signIn('srv-1', 'viewer-b');
    old.press('movies', choice);
    expect(page.stored()).toEqual({ [secondViewer]: choice });
    page.tab('none').forget('srv-1');
    const fresh = () => { const next = page.tab('none'); next.signIn('srv-1', 'viewer-b'); return next; };
    expect(fresh().all()).toEqual({});
    // The viewer, in a window opened after the forget, saves Movies; then the old window saves it too.
    fresh().pressTab('movies', 'library');
    page.writes.length = 0;
    old.press('movies', { sort: 'title', direction: 'asc' });
    old.pressTab('movies', 'collections');
    expect(page.writes).toEqual([]);
    expect(fresh().viewer('movies')).toEqual({ view: 'library' });
    expect(page.stored()[secondViewer]).toEqual({ view: 'library' });
  }
});

test('a generation that cannot be read or is malformed loads nothing, saves nothing and overwrites nothing for that server', () => {
  for (const options of stores) {
    const page = browser({}, options);
    page.tab().forget('srv-1');
    page.tab().pressTab('movies', 'library');
    const saved = generation(page)!;
    for (const broken of ['{"truncated', '', 'not a generation!']) {
      page.values.set(`${V3}-gen.srv-1`, broken);
      const tab = page.tab();
      expect(tab.all()).toEqual({});
      page.writes.length = 0;
      tab.pressTab('movies', 'collections');
      tab.pressTab('shows', 'library');
      expect(page.writes).toEqual([]);
    }
    const unreadable = page.tab('now', name => { if (name === `${V3}-gen.srv-1`) throw new Error('storage unavailable'); return page.values.get(name) ?? null; });
    expect(unreadable.all()).toEqual({});
    page.writes.length = 0;
    unreadable.pressTab('movies', 'collections');
    expect(page.writes).toEqual([]);
    page.values.set(`${V3}-gen.srv-1`, saved);
    expect(page.tab().viewer('movies')).toEqual({ view: 'library' });
  }
});

test('a clean-up that fails leaves nothing that counts, after a restart too, and an older entry read then is emptied', () => {
  for (const options of stores) {
    const page = browser(untagged({ [secondViewer]: choice, [movies]: { view: 'library' } }), options);
    const tab = page.tab();
    page.failWrites(key => key.startsWith(`${V3}.`));
    tab.forget('srv-1');
    expect(generation(page)).toBeDefined();
    page.failWrites(false);
    for (const viewerId of ['viewer-a', 'viewer-b']) {
      const next = page.tab();
      next.signIn('srv-1', viewerId);
      expect(next.all()).toEqual({});
    }
    expect(page.stored()).toEqual({});
  }
});

test('a forget whose new generation cannot be written, twice, stops with the error and changes nothing: every choice counts, the window keeps saving, and a retry clears them', () => {
  // A viewer this window never loaded, with an entry only in the older map.
  const unloaded = libraryViewKey('srv-1', 'viewer-c', 'shows');
  const twoMovies = libraryViewKey('srv-2', 'viewer-a', 'movies');
  for (const [options, older] of stores.flatMap(options => [[options, V2], [options, V1]] as const)) {
    const page = browser({ ...untagged({ [movies]: { view: 'library' }, [secondViewer]: choice }), [older]: JSON.stringify({ [unloaded]: { view: 'collections' } }) }, options);
    // srv-1 was never forgotten (entries without a generation, and the older map's); srv-2 was, and
    // saved under its generation.
    page.tab().forget('srv-2');
    const saving = page.tab();
    saving.signIn('srv-2', 'viewer-a');
    saving.pressTab('movies', 'collections');
    const expected: Record<string, [string, string, LibraryViewChoice][]> = {
      'srv-1': [['viewer-a', 'movies', { view: 'library' }], ['viewer-b', 'movies', choice], ['viewer-c', 'shows', { view: 'collections' }]],
      'srv-2': [['viewer-a', 'movies', { view: 'collections' }]],
    };
    const counts = (serverId: string) => {
      for (const [viewerId, id, value] of expected[serverId]!) {
        const next = page.tab();
        next.signIn(serverId, viewerId);
        expect(next.viewer(id)).toEqual(value);
      }
    };
    for (const serverId of ['srv-1', 'srv-2']) {
      const tab = page.tab();
      tab.signIn(serverId, 'viewer-a');
      const before = generation(page, serverId);
      const held = tab.saved(serverId === 'srv-1' ? movies : twoMovies);
      page.failWrites(key => key.startsWith(`${V3}-gen.`));
      expect(() => tab.forget(serverId)).toThrow('Library views could not be reset for this server');
      page.failWrites(false);
      expect(generation(page, serverId)).toBe(before);
      expect(tab.saved(serverId === 'srv-1' ? movies : twoMovies)).toEqual(held);
      counts(serverId);
      // The window was not left stale: its saves still land.
      tab.pressTab('documentaries', 'library');
      const after = page.tab();
      after.signIn(serverId, 'viewer-a');
      expect(after.viewer('documentaries')).toEqual({ view: 'library' });
      tab.pressTab('documentaries', 'recommended');
    }
    expect(page.values.get(older)).toBe(JSON.stringify({ [unloaded]: { view: 'collections' } }));
    // A retry with a working store removes it; added again with the same id, nothing old counts.
    for (const serverId of ['srv-1', 'srv-2']) {
      const tab = page.tab();
      tab.signIn(serverId, 'viewer-a');
      tab.forget(serverId);
      for (const viewerId of ['viewer-a', 'viewer-b', 'viewer-c']) {
        const next = page.tab();
        next.signIn(serverId, viewerId);
        expect(next.all()).toEqual({});
      }
    }
  }
});

test('after a forget, two tabs saving different libraries at once both survive', () => {
  for (const options of stores) {
    const page = browser({}, options);
    page.tab().forget('srv-1');
    const first = page.tab('later');
    const other = page.tab('later');
    first.inGap(() => other.press('shows', { view: 'library' }));
    first.press('movies', { sort: 'year', direction: 'desc' });
    const next = page.tab();
    expect(next.viewer('movies')).toEqual({ sort: 'year', direction: 'desc' });
    expect(next.viewer('shows')).toEqual({ view: 'library' });
  }
});

test('a window whose viewer signed in before its libraries were listed keeps the generation it signed in with', () => {
  for (const options of stores) {
    const page = browser({}, options);
    // The window signs in; its libraries are not listed yet.
    const pending = page.tab('none', undefined, null);
    // Another window forgets the server, adds it again with the same id and saves Movies.
    page.tab('none').forget('srv-1');
    page.tab('none').pressTab('movies', 'library');
    // The list arrives: the old window loads nothing, and its pick writes over nothing.
    pending.showLibraries(libraries);
    expect(pending.all()).toEqual({});
    pending.pressTab('movies', 'collections');
    expect(page.stored()).toEqual({ [movies]: { view: 'library' } });
    expect(page.tab().viewer('movies')).toEqual({ view: 'library' });
  }
});

test('a window loaded before another forgets the server drops what it holds, the older maps\' choices too, and writes nothing until its viewer loads again', () => {
  for (const options of stores) {
    const page = browser({ [V2]: JSON.stringify({ [movies]: { view: 'library', sort: 'year', direction: 'desc' } }) }, options);
    const old = page.tab(options.lists ? 'now' : 'none');
    expect(old.viewer('movies')).toEqual({ view: 'library', sort: 'year', direction: 'desc' });
    page.tab('none').forget('srv-1');
    page.writes.length = 0;
    // The web tab has the storage event; the native window finds out at its next press.
    old.pressTab('shows', 'library');
    expect(old.viewer('movies')).toBeUndefined();
    expect(page.writes).toEqual([]);
    expect(page.tab().all()).toEqual({});
    // Its viewer loaded again: it saves under the new generation.
    old.signIn('srv-1', 'viewer-b');
    old.signIn('srv-1', 'viewer-a');
    old.pressTab('shows', 'library');
    expect(page.tab().viewer('shows')).toEqual({ view: 'library' });
  }
});

test('a generation that cannot be read for a while loads and writes nothing meanwhile, and the window recovers without loading its viewer again', () => {
  for (const options of stores) {
    const page = browser({}, options);
    page.tab().forget('srv-1');
    let broken: 'throws' | 'malformed' | undefined;
    const reading = (name: string) => {
      if (name === `${V3}-gen.srv-1` && broken === 'throws') throw new Error('storage unavailable');
      if (name === `${V3}-gen.srv-1` && broken === 'malformed') return '{"truncated';
      return page.values.get(name) ?? null;
    };
    const tab = page.tab('none', reading);
    tab.pressTab('movies', 'library');
    for (const failure of ['throws', 'malformed'] as const) {
      broken = failure;
      page.writes.length = 0;
      tab.pressTab('shows', 'collections');
      expect(page.writes).toEqual([]);
      broken = undefined;
      tab.pressTab('documentaries', 'library');
      expect(page.tab().viewer('documentaries')).toEqual({ view: 'library' });
      tab.pressTab('documentaries', 'recommended');
    }
    // A server never forgotten, whose generation could not be read when the viewer loaded: its
    // absence is taken once it can be read.
    const never = browser(untagged({ [movies]: { view: 'library' } }), options);
    let throws = true;
    const late = never.tab('none', name => {
      if (name === `${V3}-gen.srv-1` && throws) throw new Error('storage unavailable');
      return never.values.get(name) ?? null;
    });
    expect(late.all()).toEqual({});
    throws = false;
    late.pressTab('shows', 'library');
    expect(never.tab().viewer('shows')).toEqual({ view: 'library' });
    expect(never.tab().viewer('movies')).toEqual({ view: 'library' });
  }
});

test('a window whose generation could not be read when its viewer loaded does not take one a forget gave the server meanwhile', () => {
  for (const options of stores) {
    const page = browser({}, options);
    // B signs in with its libraries pending, and its generation read throws.
    let throws = true;
    const b = page.tab('none', name => {
      if (name === `${V3}-gen.srv-1` && throws) throw new Error('storage unavailable');
      return page.values.get(name) ?? null;
    }, null);
    throws = false;
    // A forgets the server, adds it again with the same id and saves Movies as Library.
    page.tab('none').forget('srv-1');
    page.tab('none').pressTab('movies', 'library');
    // B's list arrives and B picks Collections: A's choice survives, and B wrote nothing.
    b.showLibraries(libraries);
    expect(b.all()).toEqual({});
    page.writes.length = 0;
    b.pressTab('movies', 'collections');
    expect(page.writes).toEqual([]);
    expect(page.tab().viewer('movies')).toEqual({ view: 'library' });
    // Its viewer loaded again, B saves normally.
    b.signIn('srv-1', 'viewer-b');
    b.signIn('srv-1', 'viewer-a');
    expect(b.viewer('movies')).toEqual({ view: 'library' });
    b.pressTab('movies', 'collections');
    expect(page.tab().viewer('movies')).toEqual({ view: 'collections' });
  }
});

test('a forget landing between two libraries\' reads leaves none of the server\'s choices in memory', () => {
  for (const options of stores) {
    const page = browser(untagged({ [movies]: { view: 'library' }, [shows]: { view: 'collections' } }), options);
    // Another window forgets the server just after this window read Movies at launch.
    let armed = true;
    const tab = page.tab('none', name => {
      const value = page.values.get(name) ?? null;
      if (name === `${V3}.${movies}` && armed) { armed = false; page.values.set(`${V3}-gen.srv-1`, 'rotated00'); }
      return value;
    });
    expect(armed).toBe(false);
    expect(tab.all()).toEqual({});
  }
});

test('saves made while a server is being removed do not count once it is added again with the same id', () => {
  for (const options of stores) {
    const page = browser({ ...untagged({ [movies]: { view: 'library' } }), [V2]: JSON.stringify({ [shows]: { view: 'collections' } }) }, options);
    const removing = page.tab();
    const early = page.tab();
    // Another window starts removing the server. A window open before saves during the removal.
    early.pressTab('documentaries', 'library');
    // A window loading during the removal, while the server is still listed, saves too.
    const late = page.tab();
    expect(late.viewer('movies')).toEqual({ view: 'library' });
    late.pressTab('shows', 'library');
    late.press('movies', { sort: 'year', direction: 'desc' });
    // The registry row is gone; a window loading now saves before the removal ends.
    const between = page.tab();
    between.pressTab('documentaries', 'collections');
    removing.forget('srv-1');
    // Those windows write nothing after it.
    page.writes.length = 0;
    for (const tab of [early, late, between]) tab.pressTab('movies', 'collections');
    expect(page.writes).toEqual([]);
    // Added again with the same id: none of those saves counts, for any viewer or window.
    for (const tab of [page.tab(), early, late, between]) {
      tab.signIn('srv-1', 'viewer-b');
      tab.signIn('srv-1', 'viewer-a');
      expect(tab.all()).toEqual({});
    }
    page.tab().pressTab('shows', 'library');
    expect(page.tab().all()).toEqual({ [shows]: { view: 'library' } });
  }
});

test('a removal that fails with the server still listed changes nothing: every choice counts, saves work, and a retry clears them', () => {
  for (const [options, older] of stores.flatMap(options => [[options, V2], [options, V1]] as const)) {
    const twoShows = libraryViewKey('srv-2', 'viewer-a', 'shows');
    const page = browser({ ...untagged({ [otherServer]: choice }), [older]: JSON.stringify({ [twoShows]: { view: 'collections' } }) }, options);
    // srv-1 was forgotten once and saved under its generation; srv-2 never was.
    page.tab().forget('srv-1');
    page.tab().press('movies', { view: 'library', sort: 'year', direction: 'desc' });
    const tagged = generation(page);
    const expected: Record<string, Record<string, LibraryViewChoice>> = {
      'srv-1': { [movies]: { view: 'library', sort: 'year', direction: 'desc' } },
      'srv-2': { [otherServer]: choice, [twoShows]: { view: 'collections' } },
    };
    const held = (tab: { all(): Record<string, LibraryViewChoice> }, serverId: string) =>
      Object.fromEntries(Object.entries(tab.all()).filter(([key]) => (JSON.parse(key) as string[])[0] === serverId));
    for (const serverId of ['srv-1', 'srv-2']) {
      const tab = page.tab();
      tab.signIn(serverId, 'viewer-a');
      const other = page.tab(options.lists ? 'now' : 'none');
      other.signIn(serverId, 'viewer-a');
      // Removing it from this window stops at its credentials clear or registry write: the row stays listed.
      expect(held(tab, serverId)).toEqual(expected[serverId]!);
      const next = page.tab();
      next.signIn(serverId, 'viewer-a');
      expect(held(next, serverId)).toEqual(expected[serverId]!);
      // Saves work, in every window; a tab picked keeps the saved sort.
      other.pressTab('documentaries', 'collections');
      tab.pressTab('shows', 'library');
      const after = page.tab();
      after.signIn(serverId, 'viewer-a');
      expect(after.viewer('documentaries')).toEqual({ view: 'collections' });
      expect(after.viewer('shows')).toEqual({ view: 'library' });
      if (serverId === 'srv-1') {
        other.pressTab('movies', 'collections');
        expect(page.tab().viewer('movies')).toEqual({ view: 'collections', sort: 'year', direction: 'desc' });
        other.pressTab('movies', 'library');
      }
      tab.pressTab('shows', serverId === 'srv-2' ? 'collections' : 'recommended');
      other.pressTab('documentaries', 'recommended');
    }
    expect(generation(page)).toBe(tagged);
    expect(generation(page, 'srv-2')).toBeUndefined();
    // A retry succeeds and clears them.
    for (const serverId of ['srv-1', 'srv-2']) {
      const tab = page.tab();
      tab.signIn(serverId, 'viewer-a');
      tab.forget(serverId);
      const next = page.tab();
      next.signIn(serverId, 'viewer-a');
      expect(held(next, serverId)).toEqual({});
    }
  }
});

test('a removal that found the row already gone changes nothing, so a choice saved after the server was added again survives', () => {
  for (const options of stores) {
    const page = browser(untagged({ [movies]: { view: 'library' } }), options);
    // A window starts removing the server; another window removes it first, the server is added
    // again with the same id, and a choice is saved. The first window's registry write then finds no
    // row, so its forget never runs.
    page.tab().forget('srv-1');
    const saved = generation(page);
    page.tab().pressTab('movies', 'collections');
    expect(generation(page)).toBe(saved);
    expect(page.tab().viewer('movies')).toEqual({ view: 'collections' });
  }
});

test('a window loading during a removal pins the generation being retired, and writes nothing once the removal ends', () => {
  for (const options of stores) {
    const page = browser({ [V2]: JSON.stringify({ [movies]: { view: 'library' } }) }, options);
    const removing = page.tab();
    // Loaded while another window is removing the server.
    const late = page.tab(options.lists ? 'now' : 'none');
    expect(late.viewer('movies')).toEqual({ view: 'library' });
    removing.forget('srv-1');
    page.writes.length = 0;
    late.pressTab('shows', 'library');
    expect(page.writes).toEqual([]);
    for (const viewerId of ['viewer-a', 'viewer-b']) {
      const next = page.tab();
      next.signIn('srv-1', viewerId);
      expect(next.all()).toEqual({});
    }
  }
});

test('a window that loads after the registry write, before the forget, goes stale with it, and even a choice it saved then is discarded', () => {
  for (const options of stores) {
    const page = browser(untagged({ [movies]: { view: 'library' } }), options);
    const removing = page.tab();
    // The row is gone; before this window's forget runs, another window loads the same id (added
    // again) and saves a fresh choice under the generation it found.
    const late = page.tab(options.lists ? 'now' : 'none');
    late.pressTab('shows', 'collections');
    expect(page.tab().viewer('shows')).toEqual({ view: 'collections' });
    removing.forget('srv-1');
    page.writes.length = 0;
    late.pressTab('documentaries', 'library');
    expect(page.writes).toEqual([]);
    expect(late.viewer('shows')).toBeUndefined();
    const next = page.tab();
    expect(next.all()).toEqual({});
  }
});

test('a new generation whose first write fails is written again at once; one whose second write fails too stops the forget before anything is emptied', () => {
  for (const options of stores) {
    for (const failures of [1, 2]) {
      const page = browser(untagged({ [movies]: { view: 'library' }, [secondViewer]: choice }), options);
      const tab = page.tab();
      let left = failures;
      page.failWrites(key => key.startsWith(`${V3}-gen.`) && left-- > 0);
      if (failures === 1) expect(() => tab.forget('srv-1')).not.toThrow();
      else expect(() => tab.forget('srv-1')).toThrow('Library views could not be reset for this server');
      page.failWrites(false);
      const next = page.tab();
      next.signIn('srv-1', 'viewer-b');
      if (failures === 1) {
        expect(generation(page)).toBeDefined();
        expect(next.all()).toEqual({});
      } else {
        // The old generation stays, and nothing was emptied, in storage or in this window.
        expect(generation(page)).toBeUndefined();
        expect(next.viewer('movies')).toEqual(choice);
        expect(tab.viewer('movies')).toEqual({ view: 'library' });
      }
    }
  }
});

test('forgetting a server empties its entries this window still holds from a viewer it showed before, on a native store too', () => {
  for (const options of stores) {
    const page = browser(untagged({ [movies]: { view: 'library' } }), options);
    const tab = page.tab();
    expect(tab.viewer('movies')).toEqual({ view: 'library' });
    tab.signIn('srv-2', 'viewer-a');
    tab.forget('srv-1');
    expect(page.values.get(`${V3}.${movies}`)).toBe('');
  }
});

test('a forget whose storage throws on every read and write stops only with the error that it could not be reset', () => {
  for (const options of stores) {
    const page = browser(untagged({ [movies]: { view: 'library' } }), options);
    const tab = page.tab('now', () => { throw new Error('storage unavailable'); });
    page.failWrites(true);
    expect(() => tab.forget('srv-1')).toThrow('Library views could not be reset for this server');
  }
});

test('two windows removing the same server at once: the one whose registry write removed the row clears it', () => {
  for (const options of stores) {
    const page = browser(untagged({ [movies]: { view: 'library' }, [secondViewer]: choice }), options);
    const first = page.tab();
    const second = page.tab();
    second.signIn('srv-1', 'viewer-b');
    // Both start removing it; the first window's registry write removes the row.
    first.forget('srv-1');
    // The second window's registry write finds no row: its forget never runs.
    for (const viewerId of ['viewer-a', 'viewer-b']) {
      const next = page.tab();
      next.signIn('srv-1', viewerId);
      expect(next.all()).toEqual({});
    }
    page.tab().pressTab('shows', 'library');
    expect(page.tab().all()).toEqual({ [shows]: { view: 'library' } });
  }
});
