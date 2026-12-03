// Home on a Jellyfin server: the library each title is in, as the server's lookups name it, reaches
// the Home on screen for the viewer who asked, and only for them.
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createVela } from '../src/store';
import { libraryOrderKey, withoutHiddenLibraries } from '../src/library-order';
import { homeHiddenLibraries } from '../src/store/library-orders';
import { MemoryStore, restoreFetch, routeFetch, tokens, type Seen } from './helpers';

afterEach(restoreFetch);

const origin = 'https://media.example';
const view = (Id: string) => ({ Id, Name: Id, Type: 'CollectionFolder', CollectionType: 'movies' });
const film = { Id: 'm1', Name: 'Film', Type: 'Movie' };
const routes = (more: Record<string, unknown>) => routeFetch({
  'GET /jf/System/Info/Public': { Id: 'jf', ServerName: 'Jellyfin', ProductName: 'Jellyfin', Version: '10.9' },
  'GET /jf/QuickConnect/Enabled': false,
  'GET /jf/LiveTv/Info': {},
  'GET /jf/Users/Me': {},
  'GET /jf/DisplayPreferences/usersettings': { CustomPrefs: { homesection0: 'resume' } },
  'GET /jf/Users/A/Items/Resume': { Items: [film], TotalRecordCount: 1 },
  'GET /jf/Users/B/Items/Resume': { Items: [film], TotalRecordCount: 1 },
  'POST /jf/Sessions/Capabilities/Full': new Response(null, { status: 204 }),
  'POST /jf/Sessions/Logout': new Response(null, { status: 204 }),
  ...more,
} as never);
const vela = () => {
  const secrets = new MemoryStore();
  const id = '00000000-0000-4000-8000-000000000001';
  secrets.set('vela.servers', JSON.stringify({ selectedId: id, servers: [{ id, name: 'Home', kind: 'jellyfin', origin, basePath: '/jf' }] }));
  secrets.set('vela.server-sessions', JSON.stringify({ [id]: tokens('token-A', 'A') }));
  return createVela({
    secrets, device: { name: 'Test', platform: 'web' }, appVersion: 'test', rendererVersion: 20, artWidth: 640,
    media: { containers: [], videoCodecs: [], audioCodecs: [], subtitleFormats: [], hdr: [], maxWidth: 1920, maxHeight: 1080, hls: false, mse: false },
  });
};
const until = async (done: () => boolean) => {
  const deadline = performance.now() + 1_000;
  while (!done()) {
    if (performance.now() > deadline) throw new Error('Timed out waiting for state');
    await new Promise(resolve => setTimeout(resolve, 2));
  }
};

const server = '00000000-0000-4000-8000-000000000001';
/** Viewer A's hidden libraries, as stored on the device. */
const hide = (store: ReturnType<typeof vela>, ...hidden: string[]) =>
  store.libraryOrders.load({ [libraryOrderKey(server, 'A')]: { order: [], hidden } });
/** The server as the restored sign-in reads it: Users/Me names viewer A. */
const signedInRoutes = (more: Record<string, unknown>) => routes({ 'GET /jf/Users/Me': { Id: 'A', Name: 'A' }, ...more });
/** Signed in again from the stored session, as the app is before it reads Home. */
const signedIn = async () => {
  const store = vela();
  await store.auth.start();
  await until(() => store.getState().auth.phase === 'signed-in');
  return store;
};

test('a lookup one viewer started that answers after the next viewer signed in changes neither their Home nor what is kept', async () => {
  const pending = Promise.withResolvers<void>();
  const seen = routes({
    'GET /jf/Users/A/Views': { Items: [view('library-A')] },
    'GET /jf/Users/B/Views': { Items: [view('library-B')] },
    'GET /jf/Items/m1/Ancestors': async ({ url }: Seen) => {
      if (url.searchParams.get('UserId') === 'A') { await pending.promise; return [view('library-A')]; }
      return [view('library-B')];
    },
    'POST /jf/Users/AuthenticateByName': { AccessToken: 'token-B', User: { Id: 'B', Name: 'B' } },
  });
  const store = vela();
  const shown = () => store.getState().home.value?.rows[0]?.items[0];
  try {
    // A's lookup outlasts Home's wait.
    await store.home.load();
    expect(shown()?.libraryId).toBeUndefined();
    await store.auth.signOut();
    await until(() => store.getState().auth.phase === 'signed-out');
    expect(await store.auth.signIn('B', '')).toBe(true);
    await until(() => store.getState().auth.viewerId === 'B');
    await store.home.load();
    // Nothing is hidden: B's Home does not wait for its lookup, which names the library soon after.
    await until(() => shown()?.libraryId === 'library-B');
    pending.resolve();
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(store.getState().home.value?.viewer).toBe('B');
    expect(shown()?.libraryId).toBe('library-B');
    // (Lookups an earlier test left waiting may still reach this server as another viewer.)
    const ancestors = () => seen.filter(({ url }) => url.pathname.endsWith('/Ancestors') && url.searchParams.get('UserId') !== 'viewer-1');
    expect(ancestors().map(({ url, headers }) => [url.searchParams.get('UserId'), headers.get('X-Emby-Token')])).toEqual([['A', 'token-A'], ['B', 'token-B']]);
    // B's next read asks nothing: A's answer was not kept for B (checked once its lookups, which
    // run behind the read, have read B's views again and settled).
    const views = () => seen.filter(({ url }) => url.pathname === '/jf/Users/B/Views').length;
    const viewsBefore = views();
    await store.home.load();
    await until(() => views() > viewsBefore);
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(ancestors()).toHaveLength(2);
    expect(shown()?.libraryId).toBe('library-B');
  } finally {
    pending.resolve();
  }
});

test('a library a See all read learns reaches the Home on screen', async () => {
  let parent = 'outside-views';
  let parentReads = 0;
  routes({
    'GET /jf/Users/A/Views': { Items: [view('hidden')] },
    'GET /jf/Items/m1/Ancestors': [],
    'GET /jf/Users/A/Items/m1': () => { parentReads++; return { ...film, ParentId: parent }; },
  });
  const store = vela();
  await store.home.load();
  await until(() => parentReads === 1);
  expect(store.getState().home.value!.rows[0]!.items[0]!.libraryId).toBeUndefined();
  // Five minutes on, the server names the library, and the viewer opens the shelf's See all.
  const realNow = Date.now;
  const later = realNow() + 5 * 60_000 + 1;
  parent = 'hidden';
  try {
    Date.now = () => later;
    await store.rows.load('resume');
    // Nothing is hidden: the read does not wait for the lookup, which names the library soon after.
    await until(() => store.getState().rows.resume?.value?.items[0]?.libraryId === 'hidden');
  } finally {
    Date.now = realNow;
  }
  expect(parentReads).toBe(2);
  expect(store.getState().home.value!.rows[0]!.items[0]!.libraryId).toBe('hidden');
  expect(withoutHiddenLibraries(store.getState().home.value!.rows[0]!.items, ['hidden'])).toEqual([]);
});

test('a library named after Home stopped waiting for it still reaches the Home on screen', async () => {
  const views = Promise.withResolvers<void>();
  let ancestors = 0;
  routes({
    // Ether's shape: the row's ParentId is the view.
    'GET /jf/Users/A/Items/Resume': { Items: [{ ...film, ParentId: 'hidden' }], TotalRecordCount: 1 },
    'GET /jf/Users/A/Views': async () => { await views.promise; return { Items: [view('hidden')] }; },
    'GET /jf/Items/m1/Ancestors': () => { ancestors++; return []; },
  });
  const store = vela();
  const card = () => store.getState().home.value!.rows[0]!.items[0]!;
  try {
    await store.home.load();
    expect(card().libraryId).toBeUndefined();
    views.resolve();
    await until(() => card().libraryId === 'hidden');
    expect(ancestors).toBe(0);
  } finally { views.resolve(); }
});

test('while a library is hidden, a title whose lookup failed stays off Home and is looked up again at the next Home read', async () => {
  let ancestors = 0;
  const seen = signedInRoutes({
    'GET /jf/Users/A/Views': { Items: [view('movies'), view('shows')] },
    'GET /jf/Items/m1/Ancestors': () => ++ancestors === 1 ? new Response('down', { status: 500 }) : [view('shows')],
  });
  const store = await signedIn();
  // The viewer hid Movies.
  hide(store, 'movies');
  const shown = () => withoutHiddenLibraries(store.getState().home.value!.rows[0]!.items, homeHiddenLibraries(store.getState())).map(card => card.id);
  await store.home.load();
  expect(ancestors).toBe(1);
  expect(store.getState().home.value!.rows[0]!.items[0]!.libraryId).toBeUndefined();
  expect(shown()).toEqual([]);
  // The failure was not kept as an answer: the next read asks again and places it in a shown library.
  await store.home.load();
  await until(() => store.getState().home.value!.rows[0]!.items[0]!.libraryId === 'shows');
  expect(ancestors).toBe(2);
  expect(shown()).toEqual(['m1']);
  expect(seen.filter(({ url }) => url.pathname.endsWith('/Items/Resume'))).toHaveLength(2);
});

test('with nothing hidden, a title whose lookup failed shows on Home, and Home reads nothing more for it', async () => {
  const seen = routes({
    'GET /jf/Users/A/Views': { Items: [view('movies')] },
    'GET /jf/Items/m1/Ancestors': new Response('down', { status: 500 }),
  });
  const store = vela();
  await store.home.load();
  await new Promise(resolve => setTimeout(resolve, 20));
  const card = store.getState().home.value!.rows[0]!.items[0]!;
  expect(card.libraryId).toBeUndefined();
  expect(withoutHiddenLibraries([card], [])).toEqual([card]);
  expect(seen.filter(({ url }) => /Ancestors|Items\/Resume|\/Views/.test(url.pathname)).map(({ url }) => url.pathname.replace(/^\/jf/, ''))).toEqual(['/Users/A/Items/Resume', '/Users/A/Views', '/Items/m1/Ancestors']);
});

describe('Home with nothing hidden does not wait for the library lookups', () => {
  const films = { Items: [film, { ...film, Id: 'm2', Name: 'Other' }], TotalRecordCount: 2 };
  const shown = (store: ReturnType<typeof vela>) =>
    withoutHiddenLibraries(store.getState().home.value!.rows[0]!.items, homeHiddenLibraries(store.getState())).map(card => card.id);
  const libraries = (store: ReturnType<typeof vela>) => store.getState().home.value!.rows[0]!.items.map(card => card.libraryId);
  const rejections: unknown[] = [];
  const rejected = (reason: unknown) => { rejections.push(reason); };
  beforeEach(() => { rejections.length = 0; process.on('unhandledRejection', rejected); });
  afterEach(() => { process.off('unhandledRejection', rejected); });

  test('Home opens before any Ancestors reply, and the libraries found later reach it', async () => {
    const held = Promise.withResolvers<void>();
    signedInRoutes({
      'GET /jf/Users/A/Items/Resume': films,
      'GET /jf/Users/A/Views': { Items: [view('movies'), view('shows')] },
      'GET /jf/Items/m1/Ancestors': async () => { await held.promise; return [view('movies')]; },
      'GET /jf/Items/m2/Ancestors': async () => { await held.promise; return [view('shows')]; },
    });
    const store = await signedIn();
    try {
      await store.home.load();
      expect(store.getState().home.load).toBe('ready');
      expect(libraries(store)).toEqual([undefined, undefined]);
      expect(shown(store)).toEqual(['m1', 'm2']);
      held.resolve();
      await until(() => libraries(store).every(Boolean));
      expect(libraries(store)).toEqual(['movies', 'shows']);
      expect(rejections).toEqual([]);
    } finally { held.resolve(); }
  }, 1_000);

  test('a library hidden after Home opened, while its lookups still run, shows none of its titles', async () => {
    const held = Promise.withResolvers<void>();
    let asked = 0;
    signedInRoutes({
      'GET /jf/Users/A/Items/Resume': films,
      'GET /jf/Users/A/Views': { Items: [view('movies'), view('shows')] },
      'GET /jf/Items/m1/Ancestors': async () => { asked++; await held.promise; return [view('movies')]; },
      'GET /jf/Items/m2/Ancestors': async () => { asked++; await held.promise; return [view('shows')]; },
    });
    const store = await signedIn();
    try {
      await store.home.load();
      expect(shown(store)).toEqual(['m1', 'm2']);
      // The viewer hides Movies at once: titles not yet placed are left out until they are.
      hide(store, 'movies');
      expect(shown(store)).toEqual([]);
      held.resolve();
      await until(() => libraries(store).every(Boolean));
      expect(shown(store)).toEqual(['m2']);
      // Placed by the lookups Home started: nothing is read again for them.
      expect(asked).toBe(2);
      expect(rejections).toEqual([]);
    } finally { held.resolve(); }
  }, 1_000);

  test('with a library hidden at load, Home waits for the lookups as before', async () => {
    const held = Promise.withResolvers<void>();
    let asked = false;
    signedInRoutes({
      'GET /jf/Users/A/Views': { Items: [view('movies'), view('shows')] },
      'GET /jf/Items/m1/Ancestors': async () => { asked = true; await held.promise; return [view('shows')]; },
    });
    const store = await signedIn();
    hide(store, 'movies');
    let opened = false;
    const load = store.home.load().then(() => { opened = true; });
    try {
      await until(() => asked);
      await new Promise(resolve => setTimeout(resolve, 5));
      expect(opened).toBe(false);
      held.resolve();
      await load;
      expect(libraries(store)).toEqual(['shows']);
      expect(shown(store)).toEqual(['m1']);
    } finally { held.resolve(); }
  });

  test('a lookup that fails in the background is no Home error and is asked again at the next Home read', async () => {
    let ancestors = 0;
    signedInRoutes({
      'GET /jf/Users/A/Views': { Items: [view('movies')] },
      'GET /jf/Items/m1/Ancestors': () => ++ancestors === 1 ? new Response('down', { status: 500 }) : [view('movies')],
    });
    const store = await signedIn();
    await store.home.load();
    await until(() => ancestors === 1);
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(store.getState().home.load).toBe('ready');
    expect(store.getState().home.failure).toBeUndefined();
    expect(libraries(store)).toEqual([undefined]);
    await store.home.load();
    await until(() => libraries(store)[0] === 'movies');
    expect(ancestors).toBe(2);
    expect(rejections).toEqual([]);
  });
});

test('a library the server moved a title to replaces the one an earlier read named, once this read has its views', async () => {
  // Nothing hidden: Home names Film under library A, from its row's ParentId.
  let views: string[] = ['library-A'];
  let parent = 'library-A';
  let held: ReturnType<typeof Promise.withResolvers<void>> | undefined;
  signedInRoutes({
    'GET /jf/Users/A/Items/Resume': () => ({ Items: [{ ...film, ParentId: parent }], TotalRecordCount: 1 }),
    'GET /jf/Users/A/Views': async () => { await held?.promise; return { Items: views.map(view) }; },
    'GET /jf/Items/m1/Ancestors': [],
  });
  const store = await signedIn();
  const library = () => store.getState().home.value!.rows[0]!.items[0]!.libraryId;
  await store.home.load();
  await until(() => library() === 'library-A');
  // The server replaces A with B and lists the film under B; its views answer late.
  views = ['library-B'];
  parent = 'library-B';
  held = Promise.withResolvers<void>();
  try {
    await store.home.load();
    // Not yet confirmed by this read's views: A is not taken from the last read's answer.
    expect(library()).not.toBe('library-A');
    held.resolve();
    await until(() => library() === 'library-B');
    hide(store, 'library-B');
    expect(withoutHiddenLibraries(store.getState().home.value!.rows[0]!.items, homeHiddenLibraries(store.getState()))).toEqual([]);
  } finally { held.resolve(); }
});

describe('a title placed by a read of its own, never by a stale or contradicted answer', () => {
  const shownOnHome = (store: Awaited<ReturnType<typeof signedIn>>) => {
    const hidden = homeHiddenLibraries(store.getState());
    return store.getState().home.value!.rows.flatMap(row => withoutHiddenLibraries(row.items, hidden).map(card => card.id));
  };
  const settle = () => new Promise(resolve => setTimeout(resolve, 20));

  test('a title a library\'s own row lists stays in that library, whatever a late lookup of another copy answers', async () => {
    const held = Promise.withResolvers<void>();
    signedInRoutes({
      'GET /jf/Users/Me': { Id: 'A', Name: 'A', Configuration: { LatestItemsExcludes: ['excluded'] } },
      'GET /jf/DisplayPreferences/usersettings': { CustomPrefs: { homesection0: 'resume', homesection1: 'latestmedia' } },
      'GET /jf/Users/A/Views': { Items: [view('films'), view('other')] },
      // Films' own Latest row lists the film; Continue Watching lists it too, with no library.
      'GET /jf/Users/A/Items': ({ url }: Seen) => url.searchParams.get('ParentId') === 'films' ? { Items: [film], TotalRecordCount: 1 } : { Items: [], TotalRecordCount: 0 },
      'GET /jf/Items/m1/Ancestors': async () => { await held.promise; return [view('other')]; },
    });
    const store = await signedIn();
    try {
      await store.home.load();
      hide(store, 'films');
      expect(shownOnHome(store)).toEqual([]);
      held.resolve();
      await settle();
      await settle();
      expect(shownOnHome(store)).toEqual([]);
      expect(store.getState().home.value!.rows.flatMap(row => row.items.map(card => `${card.id}@${card.libraryId}`))).toEqual(['m1@films', 'm1@films']);
    } finally { held.resolve(); }
  });

  test('a read\'s own ParentId for a title wins over the library the last read named for it', async () => {
    let parent = 'library-A';
    const seen = signedInRoutes({
      'GET /jf/Users/A/Items/Resume': () => ({ Items: [{ ...film, ParentId: parent }], TotalRecordCount: 1 }),
      'GET /jf/Users/A/Views': { Items: [view('library-A'), view('library-B')] },
      'GET /jf/Items/m1/Ancestors': [],
    });
    const store = await signedIn();
    const library = () => store.getState().home.value!.rows[0]!.items[0]!.libraryId;
    await store.home.load();
    await until(() => library() === 'library-A');
    // The server moves the film to B; the views stay the same.
    parent = 'library-B';
    const views = () => seen.filter(({ url }) => url.pathname === '/jf/Users/A/Views').length;
    const before = views();
    await store.home.load();
    await until(() => views() > before);
    await settle();
    expect(library()).toBe('library-B');
    hide(store, 'library-B');
    expect(shownOnHome(store)).toEqual([]);
  });

  test('a See all read that stops waiting before its views answer names nothing from the last views', async () => {
    let views = ['library-A'];
    let parent = 'library-A';
    let held: ReturnType<typeof Promise.withResolvers<void>> | undefined;
    signedInRoutes({
      'GET /jf/Users/A/Items/Resume': () => ({ Items: [{ ...film, ParentId: parent }], TotalRecordCount: 1 }),
      'GET /jf/Users/A/Views': async () => { await held?.promise; return { Items: views.map(view) }; },
      'GET /jf/Items/m1/Ancestors': [],
    });
    const store = await signedIn();
    await store.home.load();
    await until(() => store.getState().home.value!.rows[0]!.items[0]!.libraryId === 'library-A');
    // The server replaces A with B; its views answer only after the See all read gave up waiting.
    views = ['library-B'];
    parent = 'library-B';
    held = Promise.withResolvers<void>();
    try {
      await store.home.load();
      hide(store, 'library-B');
      await store.rows.load('resume');
      const hidden = homeHiddenLibraries(store.getState());
      expect(withoutHiddenLibraries(store.getState().rows.resume!.value!.items, hidden)).toEqual([]);
      expect(shownOnHome(store)).toEqual([]);
      held.resolve();
      await until(() => store.getState().rows.resume!.value!.items[0]!.libraryId === 'library-B');
      expect(withoutHiddenLibraries(store.getState().rows.resume!.value!.items, homeHiddenLibraries(store.getState()))).toEqual([]);
      expect(shownOnHome(store)).toEqual([]);
    } finally { held.resolve(); }
  }, 5_000);
});
