import { describe, expect, test } from 'bun:test';
import {
  LibraryViews,
  libraryViewChoice,
  libraryViewKey,
  removeServerLibraryViews,
  storedLibraryViews,
  viewerLibraryView,
} from '../src/store/library-views';
import { StateBox } from '../src/store/state';
import { createVela, type VelaState } from '../src';
import { ServerRegistry } from '../src/session/servers';
import { MemoryStore, restoreFetch, routeFetch, tokens } from './helpers';

const defaults = { view: 'recommended', sort: 'server', direction: 'asc' } as const;

describe('library view choice', () => {
  test('only what differs from the library opening is kept, and the opening itself keeps nothing', () => {
    expect(libraryViewChoice({ view: 'library', sort: 'year', direction: 'desc' }, defaults)).toEqual({ view: 'library', sort: 'year', direction: 'desc' });
    expect(libraryViewChoice({ view: 'recommended', sort: 'year', direction: 'desc' }, defaults)).toEqual({ sort: 'year', direction: 'desc' });
    expect(libraryViewChoice({ view: 'library', sort: 'server', direction: 'asc' }, defaults)).toEqual({ view: 'library' });
    // The default sort the other way round is a choice of its own.
    expect(libraryViewChoice({ view: 'recommended', sort: 'server', direction: 'desc' }, defaults)).toEqual({ sort: 'server', direction: 'desc' });
    expect(libraryViewChoice({ view: 'recommended', sort: 'server', direction: 'asc' }, defaults)).toBeUndefined();
    expect(libraryViewChoice({ view: 'recommended' }, defaults)).toBeUndefined();
    // Without a known default sort, a sort the viewer picked is kept.
    expect(libraryViewChoice({ view: 'recommended', sort: 'server', direction: 'asc' }, { view: 'recommended' })).toEqual({ sort: 'server', direction: 'asc' });
  });

  test('stored data is read defensively', () => {
    const key = libraryViewKey('srv-1', 'viewer-a', 'movies');
    expect(storedLibraryViews(null)).toEqual({});
    expect(storedLibraryViews([key])).toEqual({});
    expect(storedLibraryViews({
      'not-a-key': { view: 'library' },
      [JSON.stringify(['srv-1', 'viewer-a'])]: { view: 'library' },
      [libraryViewKey('srv-1', '', 'movies')]: { view: 'library' },
      [libraryViewKey('srv-1', 'viewer-a', 'shows')]: { view: 7, sort: null, direction: 'sideways' },
      [key]: { view: 'library', sort: 'year', direction: 'desc', extra: true },
      [libraryViewKey('srv-1', 'viewer-a', 'empty')]: { extra: true },
    })).toEqual({ [key]: { view: 'library', sort: 'year', direction: 'desc' } });
  });

  test('removing a server drops only its entries', () => {
    const map = {
      [libraryViewKey('srv-1', 'viewer-a', 'movies')]: { view: 'library' },
      [libraryViewKey('srv-2', 'viewer-a', 'movies')]: { view: 'collections' },
    };
    expect(Object.keys(removeServerLibraryViews(map, 'srv-1'))).toEqual([libraryViewKey('srv-2', 'viewer-a', 'movies')]);
    expect(removeServerLibraryViews(map, 'srv-3')).toBe(map);
  });
});

describe('library views store', () => {
  const setup = (serverId: string, viewerId: string, libraryViews = {}) => {
    const box = new StateBox({ auth: { serverId, viewerId }, libraryViews } as unknown as VelaState);
    let forget: (id: string) => void = () => {};
    const store = new LibraryViews(box, { onForget: (listener: (id: string) => void) => { forget = listener; } } as never);
    return { box, store, forget: (id: string) => forget(id) };
  };

  test('two viewers and two servers with the same library ids keep their own choice', () => {
    const a = setup('srv-1', 'viewer-a');
    a.store.remember('movies', { view: 'library', sort: 'year', direction: 'desc' }, defaults);
    expect(viewerLibraryView(a.box.get(), 'movies')).toEqual({ view: 'library', sort: 'year', direction: 'desc' });
    expect(viewerLibraryView(a.box.get(), 'shows')).toBeUndefined();

    const b = setup('srv-1', 'viewer-b', a.box.get().libraryViews);
    expect(viewerLibraryView(b.box.get(), 'movies')).toBeUndefined();
    b.store.remember('movies', { view: 'collections' }, defaults);
    const other = setup('srv-2', 'viewer-a', b.box.get().libraryViews);
    expect(viewerLibraryView(other.box.get(), 'movies')).toBeUndefined();

    const all = other.box.get().libraryViews;
    expect(all[libraryViewKey('srv-1', 'viewer-a', 'movies')]).toEqual({ view: 'library', sort: 'year', direction: 'desc' });
    expect(all[libraryViewKey('srv-1', 'viewer-b', 'movies')]).toEqual({ view: 'collections' });
  });

  test('picking the library opening again clears its entry, for that viewer and library only', () => {
    const a = setup('srv-1', 'viewer-a');
    a.store.remember('movies', { view: 'library', sort: 'year', direction: 'desc' }, defaults);
    a.store.remember('shows', { view: 'library' }, defaults);
    const b = setup('srv-1', 'viewer-b', a.box.get().libraryViews);
    b.store.remember('movies', { view: 'collections' }, defaults);

    const back = setup('srv-1', 'viewer-a', b.box.get().libraryViews);
    // The default tab alone keeps the sort.
    back.store.remember('movies', { view: 'recommended', sort: 'year', direction: 'desc' }, defaults);
    expect(viewerLibraryView(back.box.get(), 'movies')).toEqual({ sort: 'year', direction: 'desc' });
    back.store.remember('movies', { view: 'recommended', sort: 'server', direction: 'asc' }, defaults);
    expect(viewerLibraryView(back.box.get(), 'movies')).toBeUndefined();
    expect(Object.keys(back.box.get().libraryViews)).toEqual([libraryViewKey('srv-1', 'viewer-a', 'shows'), libraryViewKey('srv-1', 'viewer-b', 'movies')]);
  });

  test('a press that changes nothing stores nothing; no viewer, nothing is kept', () => {
    const { box, store } = setup('srv-1', 'viewer-a');
    const before = box.get().libraryViews;
    store.remember('movies', { view: 'recommended', sort: 'server', direction: 'asc' }, defaults);
    expect(box.get().libraryViews).toBe(before);
    store.remember('movies', { view: 'library' }, defaults);
    const held = box.get().libraryViews;
    store.remember('movies', { view: 'library' }, defaults);
    expect(box.get().libraryViews).toBe(held);
    const anonymous = setup('srv-1', '');
    anonymous.store.remember('movies', { view: 'library' }, defaults);
    expect(anonymous.box.get().libraryViews).toEqual({});
  });

  test('loads stored entries under changes made first, and forgets a removed server', () => {
    const { box, store, forget } = setup('srv-1', 'viewer-a');
    store.remember('movies', { view: 'collections' }, defaults);
    store.load({
      [libraryViewKey('srv-1', 'viewer-a', 'movies')]: { view: 'library' },
      [libraryViewKey('srv-1', 'viewer-a', 'shows')]: { sort: 'title', direction: 'desc' },
      [libraryViewKey('srv-2', 'viewer-a', 'movies')]: { view: 'library' },
    });
    expect(viewerLibraryView(box.get(), 'movies')).toEqual({ view: 'collections' });
    expect(viewerLibraryView(box.get(), 'shows')).toEqual({ sort: 'title', direction: 'desc' });
    forget('srv-2');
    expect(Object.keys(box.get().libraryViews).sort()).toEqual([libraryViewKey('srv-1', 'viewer-a', 'movies'), libraryViewKey('srv-1', 'viewer-a', 'shows')].sort());
  });

  test('a change keeps the fields it does not name as stored, even one that has since become the default', () => {
    const { box, store } = setup('srv-1', 'viewer-a');
    store.remember('movies', { view: 'library', sort: 'year', direction: 'desc' }, defaults);
    // The server's default sort is now Year, descending; only the tab is pressed.
    const now = { view: 'recommended', sort: 'year', direction: 'desc' } as const;
    store.remember('movies', { view: 'collections' }, now);
    expect(viewerLibraryView(box.get(), 'movies')).toEqual({ view: 'collections', sort: 'year', direction: 'desc' });
    // Picking that default explicitly clears it.
    store.remember('movies', { sort: 'year', direction: 'desc' }, now);
    expect(viewerLibraryView(box.get(), 'movies')).toEqual({ view: 'collections' });
  });
});

describe('forgetting a server', () => {
  const ONE = '00000000-0000-4000-8000-000000000001';
  const TWO = '00000000-0000-4000-8000-000000000002';
  /** A store with two listed servers whose writes to `failing` keys throw; `events` has each
   * removed server with the servers listed when its library views heard of it. */
  const removal = (extra: Record<string, string> = {}) => {
    const failing = new Set<string>();
    const secrets = new class extends MemoryStore {
      override set(key: string, value: string) {
        if (failing.has(key)) throw new Error('storage full');
        super.set(key, value);
      }
    }();
    secrets.set('vela.servers', JSON.stringify({ selectedId: ONE, servers: [
      { id: ONE, kind: 'plex', name: 'One', origin: 'http://one.test', basePath: '/' },
      { id: TWO, kind: 'plex', name: 'Two', origin: 'http://two.test', basePath: '/' },
    ] }));
    for (const [key, value] of Object.entries(extra)) secrets.set(key, value);
    const vela = createVela({ secrets, device: { name: 'Web', platform: 'web' }, appVersion: '0.1.0', artWidth: 640, rendererVersion: 1, media: {} as never });
    const listed = () => (JSON.parse(secrets.get('vela.servers') ?? '{"servers":[]}') as { servers: { id: string }[] }).servers.map(record => record.id);
    const events: string[] = [];
    vela.libraryViews.serverRemoved = id => { events.push(`removed ${id} ${listed().join(',')}`); };
    return { secrets, vela, listed, events, failing };
  };

  test('its library views hear of it only once its registry row is gone', async () => {
    routeFetch({});
    try {
      const { vela, listed, events } = removal();
      expect(await vela.servers.remove(TWO)).toEqual({ id: TWO, error: '' });
      expect(listed()).toEqual([ONE]);
      expect(events).toEqual([`removed ${TWO} ${ONE}`]);
    } finally {
      restoreFetch();
    }
  });

  for (const [what, key] of [['registry write', 'vela.servers'], ['credentials clear', 'vela.server-sessions']] as const) {
    test(`a removal whose ${what} fails leaves the server listed and its library views untouched, and a retry removes it`, async () => {
      routeFetch({});
      try {
        const { vela, listed, events, failing } = removal({ 'vela.server-sessions': JSON.stringify({ [TWO]: tokens() }) });
        failing.add(key);
        expect((await vela.servers.remove(TWO)).error).toBe('storage full');
        expect(listed()).toEqual([ONE, TWO]);
        expect(events).toEqual([]);
        failing.clear();
        expect(await vela.servers.remove(TWO)).toEqual({ id: TWO, error: '' });
        expect(events).toEqual([`removed ${TWO} ${ONE}`]);
      } finally {
        restoreFetch();
      }
    });
  }

  test('a removal whose registry write finds the row already gone tells its library views nothing', async () => {
    routeFetch({});
    try {
      const { secrets, vela, listed, events } = removal({ 'vela.server-sessions': JSON.stringify({ [TWO]: tokens() }) });
      // Another window removes the row while this one clears the credentials.
      const set = secrets.set.bind(secrets);
      secrets.set = (key: string, value: string) => {
        set(key, value);
        if (key === 'vela.server-sessions') new ServerRegistry(secrets).remove(TWO);
      };
      expect((await vela.servers.remove(TWO)).error).toBe('Server not found');
      expect(listed()).toEqual([ONE]);
      expect(events).toEqual([]);
    } finally {
      restoreFetch();
    }
  });

  /** Records, in order, each forget listener that heard of a removed server; library views throw
   * the reset error while `resetFails` holds. */
  const listeners = (vela: ReturnType<typeof removal>['vela'], events: string[], resetFails: () => boolean) => {
    vela.libraryViews.serverRemoved = id => {
      if (resetFails()) throw new Error('Library views could not be reset for this server');
      events.push(`views ${id}`);
    };
    vela.seriesTracks.removeServer = id => { events.push(`series ${id}`); };
    vela.libraryOrders.removeServer = id => { events.push(`orders ${id}`); };
  };

  test('library views hear of a removal first, then every other forget listener in turn', async () => {
    routeFetch({});
    try {
      const { vela } = removal();
      const events: string[] = [];
      listeners(vela, events, () => false);
      expect(await vela.servers.remove(TWO)).toEqual({ id: TWO, error: '' });
      expect(events).toEqual([`views ${TWO}`, `series ${TWO}`, `orders ${TWO}`]);
    } finally {
      restoreFetch();
    }
  });

  test('a removal whose library views cannot be reset stops with that error before any other forget listener, with the server listed as it was, and a retry removes it', async () => {
    routeFetch({});
    try {
      const { secrets, vela, listed } = removal({ 'vela.server-sessions': JSON.stringify({ [TWO]: tokens() }) });
      await vela.servers.refresh();
      const registry = new ServerRegistry(secrets).read();
      const events: string[] = [];
      let fails = true;
      listeners(vela, events, () => fails);
      expect(await vela.servers.remove(TWO)).toEqual({ id: '', error: 'Library views could not be reset for this server' });
      expect(new ServerRegistry(secrets).read()).toEqual(registry);
      expect(listed()).toEqual([ONE, TWO]);
      expect(events).toEqual([]);
      // Listed for a retry, signed out, as after a failed registry write.
      expect(vela.getState().servers.list.map(row => row.id)).toEqual([ONE, TWO]);
      await vela.servers.refresh();
      expect(vela.getState().servers.list.map(row => row.id)).toEqual([ONE, TWO]);
      expect(JSON.parse(secrets.get('vela.server-sessions') ?? '{}')[TWO]).toBeUndefined();
      fails = false;
      expect(await vela.servers.remove(TWO)).toEqual({ id: TWO, error: '' });
      expect(listed()).toEqual([ONE]);
      expect(events).toEqual([`views ${TWO}`, `series ${TWO}`, `orders ${TWO}`]);
    } finally {
      restoreFetch();
    }
  });

  test('a removal whose library views cannot be reset and whose registry cannot be put back still returns the error, with the row gone', async () => {
    routeFetch({});
    try {
      const { vela, listed, failing } = removal();
      const events: string[] = [];
      listeners(vela, events, () => { failing.add('vela.servers'); return true; });
      expect(await vela.servers.remove(TWO)).toEqual({ id: '', error: 'Library views could not be reset for this server' });
      // The stated limit: the row is gone and the old generation stays.
      expect(listed()).toEqual([ONE]);
      expect(events).toEqual([]);
    } finally {
      restoreFetch();
    }
  });

  test('a registry put back after a failed removal keeps what another window changed meanwhile', async () => {
    routeFetch({});
    try {
      const { secrets, vela, listed } = removal();
      let three = '';
      vela.libraryViews.serverRemoved = () => {
        // Another window renames a server and adds one between this removal and its restore.
        const other = new ServerRegistry(secrets);
        other.relocate(ONE, 'One renamed', 'http://one.test');
        three = other.add('jellyfin', 'Three', 'http://three.test').id;
        throw new Error('Library views could not be reset for this server');
      };
      expect(await vela.servers.remove(TWO)).toEqual({ id: '', error: 'Library views could not be reset for this server' });
      expect(listed()).toEqual([ONE, TWO, three]);
      const registry = new ServerRegistry(secrets).read();
      expect(registry.servers.map(record => record.name)).toEqual(['One renamed', 'Two', 'Three']);
      expect(registry.selectedId).toBe(ONE);
    } finally {
      restoreFetch();
    }
  });

  test('the registry put back restores only the removed row, its Ether identity and a selection the removal changed', () => {
    const secrets = new MemoryStore();
    const registry = new ServerRegistry(secrets);
    const a = registry.add('ether', 'A', 'https://a.example');
    const b = registry.add('ether', 'B', 'https://b.example');
    const c = registry.add('jellyfin', 'C', 'https://c.example');
    registry.rememberEtherIdentity(a, 'ether-a');
    registry.rememberEtherIdentity(b, 'ether-b');
    registry.select(a.id);
    const other = new ServerRegistry(secrets);
    const ids = () => registry.read().servers.map(record => record.id);
    // The selected row: its selection comes back while the fallback is still selected.
    let restore = registry.remove(a.id);
    expect(registry.read().selectedId).toBe(b.id);
    other.relocate(c.id, 'C renamed', 'https://c.example');
    restore();
    expect(registry.read()).toMatchObject({ selectedId: a.id, etherIds: { [a.id]: 'ether-a', [b.id]: 'ether-b' } });
    expect(ids()).toEqual([a.id, b.id, c.id]);
    expect(registry.read().servers[2]!.name).toBe('C renamed');
    // Another window selected another server meanwhile: that selection stays.
    restore = registry.remove(a.id);
    other.select(c.id);
    restore();
    expect(registry.read().selectedId).toBe(c.id);
    expect(ids()).toEqual([a.id, b.id, c.id]);
    // A row removed from a shorter list goes back at the end; one there again is left as it is.
    other.select(a.id);
    restore = registry.remove(c.id);
    other.remove(b.id);
    restore();
    expect(ids()).toEqual([a.id, c.id]);
    restore = registry.remove(c.id);
    const again = JSON.parse(secrets.get('vela.servers')!);
    secrets.set('vela.servers', JSON.stringify({ ...again, servers: [...again.servers, { ...c, name: 'C again' }] }));
    const before = secrets.get('vela.servers');
    restore();
    expect(secrets.get('vela.servers')).toBe(before);
  });

  test('Forget joining a Plex duplicate drop still pending stops with the reset error, keeps the row listed, and a retry removes it', async () => {
    routeFetch({});
    try {
      const { secrets, vela, listed } = removal();
      secrets.set('vela.servers', JSON.stringify({ selectedId: ONE, servers: [
        { id: ONE, kind: 'plex', name: 'One', origin: 'http://one.test', basePath: '/', machineIdentifier: 'machine-1' },
        { id: TWO, kind: 'plex', name: 'One', origin: 'http://two.test', basePath: '/', machineIdentifier: 'machine-1' },
      ] }));
      let fails = true;
      vela.libraryViews.serverRemoved = () => { if (fails) throw new Error('Library views could not be reset for this server'); };
      // The duplicate drop pauses while its downloads are removed.
      let release = () => {};
      let paused = () => {};
      const reached = new Promise<void>(resolve => { paused = resolve; });
      const gate = new Promise<void>(resolve => { release = resolve; });
      const removeDownloads = vela.downloads.removeServer.bind(vela.downloads);
      vela.downloads.removeServer = async (id: string) => {
        if (id === TWO && fails) { paused(); await gate; }
        return removeDownloads(id);
      };
      const refreshing = vela.servers.refresh();
      await reached;
      const forgetting = vela.servers.remove(TWO);
      release();
      expect(await forgetting).toEqual({ id: '', error: 'Library views could not be reset for this server' });
      await refreshing;
      expect(listed()).toEqual([ONE, TWO]);
      fails = false;
      expect(await vela.servers.remove(TWO)).toEqual({ id: TWO, error: '' });
      expect(listed()).toEqual([ONE]);
    } finally {
      restoreFetch();
    }
  });

  /** The two Plex rows of one server, ONE selected, so TWO is dropped as a duplicate; TWO's download
   * removal waits until `release()`. */
  const duplicates = (setup: ReturnType<typeof removal>) => {
    setup.secrets.set('vela.servers', JSON.stringify({ selectedId: ONE, servers: [
      { id: ONE, kind: 'plex', name: 'One', origin: 'http://one.test', basePath: '/', machineIdentifier: 'machine-1' },
      { id: TWO, kind: 'plex', name: 'One', origin: 'http://two.test', basePath: '/', machineIdentifier: 'machine-1' },
    ] }));
    let release = () => {};
    let paused = () => {};
    const reached = new Promise<void>(resolve => { paused = resolve; });
    const gate = new Promise<void>(resolve => { release = resolve; });
    const removeDownloads = setup.vela.downloads.removeServer.bind(setup.vela.downloads);
    let once = true;
    setup.vela.downloads.removeServer = async (id: string) => {
      if (id === TWO && once) { once = false; paused(); await gate; }
      return removeDownloads(id);
    };
    return { reached, release: () => release() };
  };
  const RESET = 'Library views could not be reset for this server';

  test('a Plex duplicate drop joining a Forget whose library views cannot be reset ends without an error, and Forget returns it', async () => {
    routeFetch({});
    try {
      const setup = removal();
      const { reached, release } = duplicates(setup);
      setup.vela.libraryViews.serverRemoved = () => { throw new Error(RESET); };
      const forgetting = setup.vela.servers.remove(TWO);
      await reached;
      const refreshing = setup.vela.servers.refresh();
      release();
      expect(await forgetting).toEqual({ id: '', error: RESET });
      await expect(refreshing).resolves.toBeUndefined();
      expect(setup.listed()).toContain(TWO);
    } finally {
      restoreFetch();
    }
  });

  test('two Forgets joining one failed duplicate drop both return the error, and the row is put back once', async () => {
    routeFetch({});
    try {
      const setup = removal();
      const { secrets, vela, listed } = setup;
      const { reached, release } = duplicates(setup);
      vela.libraryViews.serverRemoved = () => { throw new Error(RESET); };
      const refreshing = vela.servers.refresh();
      await reached;
      const first = vela.servers.remove(TWO);
      const second = vela.servers.remove(TWO);
      // Once the row is put back, another window removes it on purpose.
      let removedAgain = false;
      const set = secrets.set.bind(secrets);
      secrets.set = (key: string, value: string) => {
        set(key, value);
        if (key === 'vela.servers' && value.includes(TWO) && !removedAgain && listed().includes(TWO)) {
          removedAgain = true;
          new ServerRegistry(secrets).remove(TWO);
        }
      };
      release();
      expect(await first).toEqual({ id: '', error: RESET });
      expect(await second).toEqual({ id: '', error: RESET });
      await refreshing;
      expect(removedAgain).toBe(true);
      expect(listed()).toEqual([ONE]);
    } finally {
      restoreFetch();
    }
  });

  test('a registry put back after a failed removal adds no second row for an address added again meanwhile', async () => {
    routeFetch({});
    try {
      const { secrets, vela, listed } = removal();
      let again = '';
      vela.libraryViews.serverRemoved = () => {
        again = new ServerRegistry(secrets).add('plex', 'Two', 'http://two.test').id;
        throw new Error(RESET);
      };
      expect(await vela.servers.remove(TWO)).toEqual({ id: '', error: RESET });
      expect(listed()).toEqual([ONE, again]);
    } finally {
      restoreFetch();
    }
  });

  test('a registry put back where the host\'s own server is hidden keeps it hidden, with the removed row selected again', () => {
    const host = 'https://host.example';
    for (const hidden of [true, false]) {
      const secrets = new MemoryStore();
      const registry = new ServerRegistry(secrets, host);
      const added = registry.add('jellyfin', 'Added', 'https://added.example');
      registry.select(added.id);
      if (hidden) registry.remove('ether');
      const before = registry.read();
      const restore = registry.remove(added.id);
      restore();
      expect(registry.read()).toEqual(before);
      expect(registry.read().servers.map(record => record.id)).toEqual(hidden ? [added.id] : ['ether', added.id]);
    }
  });

  test('a dropped Plex duplicate ends as removed even when its library views cannot be reset', async () => {
    routeFetch({});
    try {
      const { secrets, vela, listed } = removal();
      secrets.set('vela.servers', JSON.stringify({ selectedId: ONE, servers: [
        { id: ONE, kind: 'plex', name: 'One', origin: 'http://one.test', basePath: '/', machineIdentifier: 'machine-1' },
        { id: TWO, kind: 'plex', name: 'One', origin: 'http://two.test', basePath: '/', machineIdentifier: 'machine-1' },
      ] }));
      const events: string[] = [];
      listeners(vela, events, () => true);
      await vela.servers.refresh();
      expect(listed()).toEqual([ONE]);
      expect(events).toEqual([`series ${TWO}`, `orders ${TWO}`]);
    } finally {
      restoreFetch();
    }
  });

  test('a dropped Plex duplicate ends as removed', async () => {
    routeFetch({});
    try {
      const { secrets, vela, listed, events } = removal();
      secrets.set('vela.servers', JSON.stringify({ selectedId: ONE, servers: [
        { id: ONE, kind: 'plex', name: 'One', origin: 'http://one.test', basePath: '/', machineIdentifier: 'machine-1' },
        { id: TWO, kind: 'plex', name: 'One', origin: 'http://two.test', basePath: '/', machineIdentifier: 'machine-1' },
      ] }));
      await vela.servers.refresh();
      expect(listed()).toEqual([ONE]);
      expect(events).toEqual([`removed ${TWO} ${ONE}`]);
    } finally {
      restoreFetch();
    }
  });
});
