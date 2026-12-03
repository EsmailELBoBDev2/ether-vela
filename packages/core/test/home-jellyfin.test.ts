// Home on a Jellyfin server: the library each title is in, as the server's lookups name it, reaches
// the Home on screen for the viewer who asked, and only for them.
import { afterEach, expect, test } from 'bun:test';
import { createVela } from '../src/store';
import { withoutHiddenLibraries } from '../src/library-order';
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
    expect(shown()?.libraryId).toBe('library-B');
    pending.resolve();
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(store.getState().home.value?.viewer).toBe('B');
    expect(shown()?.libraryId).toBe('library-B');
    // (Lookups an earlier test left waiting may still reach this server as another viewer.)
    const ancestors = () => seen.filter(({ url }) => url.pathname.endsWith('/Ancestors') && url.searchParams.get('UserId') !== 'viewer-1');
    expect(ancestors().map(({ url, headers }) => [url.searchParams.get('UserId'), headers.get('X-Emby-Token')])).toEqual([['A', 'token-A'], ['B', 'token-B']]);
    // B's next read asks nothing: A's answer was not kept for B.
    await store.home.load();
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
  expect(store.getState().home.value!.rows[0]!.items[0]!.libraryId).toBeUndefined();
  expect(parentReads).toBe(1);
  // Five minutes on, the server names the library, and the viewer opens the shelf's See all.
  const realNow = Date.now;
  const later = realNow() + 5 * 60_000 + 1;
  parent = 'hidden';
  try {
    Date.now = () => later;
    await store.rows.load('resume');
  } finally {
    Date.now = realNow;
  }
  expect(parentReads).toBe(2);
  expect(store.getState().rows.resume!.value!.items[0]!.libraryId).toBe('hidden');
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
  const seen = routes({
    'GET /jf/Users/A/Views': { Items: [view('movies'), view('shows')] },
    'GET /jf/Items/m1/Ancestors': () => ++ancestors === 1 ? new Response('down', { status: 500 }) : [view('shows')],
  });
  const store = vela();
  // The viewer hid Movies.
  const shown = () => withoutHiddenLibraries(store.getState().home.value!.rows[0]!.items, ['movies']).map(card => card.id);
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
