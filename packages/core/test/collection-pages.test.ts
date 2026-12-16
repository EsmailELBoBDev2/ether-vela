import { afterEach, expect, test } from 'bun:test';
import { EtherAdapter } from '../src/adapter/ether';
import type { ServerAdapter } from '../src/adapter';
import { Catalogue } from '../src/store/catalogue';
import type { Session } from '../src/store/session';
import { StateBox } from '../src/store/state';
import type { VelaState } from '../src/store';
import type { CollectionContents, CollectionPage } from '../src/wire';
import { FakeCredentials, restoreFetch, routeFetch } from './helpers';

afterEach(restoreFetch);

const origin = 'https://ether.example';
const id = 'set/1';
const rowId = 'home/row?1';
const endpoint = '/vela/v0/collections/set%2F1';
const fixture: CollectionPage = {
  collection: { id, kind: 'collection', name: 'A collection', summary: 'A shared layout' },
  rows: [
    { id: 'ranked', name: 'First', receiptToken: '', continuation: 'exhausted',
      presentation: 'ranked', layout: 'wide', card: 'landscape', role: 'show', personal: true, experience: 'watch',
      items: [{ id: 'entry', kind: 'title', receiptToken: '', title: { id: 'the-show', kind: 'show', name: 'A show', summary: '', genres: [], artwork: [] } }] },
    { id: 'squares', name: 'Second', receiptToken: '', continuation: 'exhausted',
      layout: 'tiles', card: 'square', items: [] },
  ],
  seeAll: { href: endpoint },
};

function setup(adapter: ServerAdapter = new EtherAdapter(origin, new FakeCredentials(), 'web')) {
  const box = new StateBox({ collections: {} } as VelaState);
  const session = {
    epoch: 0,
    onReset() {},
    async ready() { return { adapter, images: async () => ({ origin }) }; },
  } as unknown as Session;
  return { box, catalogue: new Catalogue(box, session, () => 640) };
}

test('Ether reads the page with viewer credentials and maps shelves as Home does', async () => {
  const seen = routeFetch({ [`GET ${endpoint}/page`]: fixture });
  const adapter = new EtherAdapter(origin, new FakeCredentials(), 'web');
  expect(await adapter.collectionPage(id, rowId)).toEqual(fixture);
  const { catalogue } = setup(adapter);
  const page = await catalogue.openCollection(id, rowId);
  expect(page?.collection).toEqual({ name: 'A collection', summary: 'A shared layout', gridId: id });
  expect(catalogue.collectionRows(id, rowId)?.value).toBe(page);
  expect(page?.rows.map(row => row.id)).toEqual(['ranked', 'squares']);
  expect(page?.rows[0]).toMatchObject({
    presentation: 'ranked', layout: 'wide', card: 'landscape', role: 'show', personal: true,
    experience: 'watch', purpose: 'collection', items: [{ id: 'the-show', kind: 'show' }],
  });
  expect(seen.map(call => call.url.pathname)).toEqual([`${endpoint}/page`, `${endpoint}/page`]);
  expect(seen.map(call => call.url.searchParams.get('row'))).toEqual([rowId, rowId]);
  expect(seen[0]!.headers.get('authorization')).toBe('Bearer token-1');
  expect(seen[0]!.headers.get('x-vela-device-id')).toBe('device-test');
});

test('404 opens the existing paginated grid and a different failure stays visible', async () => {
  let status = 404;
  const seen = routeFetch({
    [`GET ${endpoint}/page`]: () => new Response(null, { status }),
    [`GET ${endpoint}`]: ({ url }: { url: URL }) => ({
      collection: { ...fixture.collection, artwork: [] }, items: [],
      ...(url.searchParams.has('cursor') ? { continuation: 'exhausted' } : { continuation: 'more', nextCursor: 'page-2' }),
    }),
  });
  const { box, catalogue } = setup();
  expect(await catalogue.openCollection(id, rowId)).toBeNull();
  expect(box.get().collections[id]?.value?.more).toBe(true);
  await catalogue.collection(id, true);
  expect(box.get().collections[id]?.value?.complete).toBe(true);
  expect(seen.map(call => [call.url.pathname, call.url.searchParams.get('cursor')])).toEqual([
    [`${endpoint}/page`, null], [endpoint, null], [endpoint, 'page-2'],
  ]);
  status = 403;
  await expect(catalogue.openCollection(id, rowId)).rejects.toMatchObject({ status: 403 });
  expect(seen.map(call => call.url.pathname)).toEqual([`${endpoint}/page`, endpoint, endpoint, `${endpoint}/page`]);
});

test('a collection from outside Home reads the grid directly', async () => {
  const seen = routeFetch({
    [`GET ${endpoint}`]: { collection: { ...fixture.collection, artwork: [] }, items: [], continuation: 'exhausted' },
  });
  const { box, catalogue } = setup();
  expect(await catalogue.openCollection(id)).toBeNull();
  expect(seen.map(call => call.url.pathname)).toEqual([endpoint]);
  expect(box.get().collections[id]?.value?.complete).toBe(true);
});

test('reopening revalidates the private page, with independent ETags per Home row', async () => {
  const otherRow = 'another-row';
  const seen = routeFetch({
    [`GET ${endpoint}/page`]: ({ headers, url }: { headers: Headers; url: URL }) => {
      const row = url.searchParams.get('row');
      const etag = row === rowId ? '"collection-1"' : '"collection-2"';
      if (headers.get('if-none-match') === etag) return new Response(null, { status: 304 });
      const rows = row === rowId ? fixture.rows : fixture.rows.slice(1);
      return Response.json({ ...fixture, rows }, { headers: { ETag: etag, 'Cache-Control': 'private, no-cache' } });
    },
  });
  const { catalogue } = setup();
  const first = await catalogue.openCollection(id, rowId);
  expect(first?.rows).toHaveLength(2);
  expect((await catalogue.openCollection(id, otherRow))?.rows.map(row => row.id)).toEqual(['squares']);
  const reopened = await catalogue.openCollection(id, rowId);
  expect(reopened).toEqual(first);
  expect(reopened?.rows).toBe(first?.rows);
  expect(seen.map(call => [call.url.searchParams.get('row'), call.headers.get('if-none-match')]))
    .toEqual([[rowId, null], [otherRow, null], [rowId, '"collection-1"']]);
});

test('network layout keeps the signed collection logo and ranked ordering', async () => {
  const networkId = '000000000000000100185609e8b62000';
  const endpoint = `/vela/v0/collections/${networkId}`;
  const logoPath = '/vela/v0/artwork/harbor?grant=fixture';
  routeFetch({ [`GET ${endpoint}/page`]: {
    ...fixture,
    collection: { id: networkId, kind: 'collection', name: 'Harbor TV', summary: '',
      artwork: [{ id: 'harbor', tag: 'fixture', kind: 'logo', sizes: [{ width: 640, height: 240, url: logoPath }] }] },
    rows: [{ ...fixture.rows[0]!, id: 'network-trending' }],
    seeAll: { href: endpoint },
  } satisfies CollectionPage });
  const { catalogue } = setup();
  const page = await catalogue.openCollection(networkId, rowId);
  expect(page?.collection?.network).toEqual({ logo: origin + logoPath });
  expect(page?.rows[0]).toMatchObject({ id: 'network-trending', presentation: 'ranked', items: [{ id: 'the-show' }] });
});

const sortable = {
  sorts: [{ id: 'server', directions: ['asc'] }, { id: 'title', directions: ['asc', 'desc'] }],
  defaultSort: 'server', defaultDirection: 'asc',
} satisfies NonNullable<CollectionContents['browse']>;

test('Ether passes collection ordering with the opaque cursor and reads first-page browse options', async () => {
  const answer: CollectionContents = { collection: { ...fixture.collection, artwork: [] }, browse: sortable, items: [], continuation: 'exhausted' };
  const seen = routeFetch({ [`GET ${endpoint}`]: answer });
  const adapter = new EtherAdapter(origin, new FakeCredentials(), 'web');
  expect(await adapter.collection(id, 'opaque/?cursor', 12, { sort: 'title', direction: 'desc' })).toEqual(answer);
  expect(Object.fromEntries(seen[0]!.url.searchParams)).toEqual({
    cursor: 'opaque/?cursor', limit: '12', sort: 'title', direction: 'desc',
  });
});

test('sort changes restart paging, discard a late page and keep the choice when the collection reopens', async () => {
  const item = fixture.rows[0]!.items[0]!;
  const contents = (entryId: string, nextCursor?: string) => ({
    collection: { ...fixture.collection, artwork: [] },
    items: [{ ...item, id: entryId, title: { id: entryId, kind: 'show' as const, name: entryId, summary: '', genres: [], artwork: [] } }],
    continuation: nextCursor ? 'more' as const : 'exhausted' as const,
    nextCursor,
  });
  const oldPage = Promise.withResolvers<ReturnType<typeof contents>>();
  const oldPageStarted = Promise.withResolvers<void>();
  const read: ServerAdapter['collection'] = (collection, cursor, limit, order) => {
    calls.push([collection, cursor, limit, order]);
    if (collection !== id) return Promise.resolve(contents('legacy'));
    if (cursor === 'server-next') {
      oldPageStarted.resolve();
      return oldPage.promise;
    }
    if (cursor === 'title-next') return Promise.resolve(contents('title-second'));
    if (order?.direction === 'desc') return Promise.resolve({ ...contents('title-descending'), browse: sortable });
    return Promise.resolve({ ...contents(order ? 'title-first' : 'server-first', order ? 'title-next' : 'server-next'), browse: sortable });
  };
  const calls: unknown[][] = [];
  const { box, catalogue } = setup({ collection: read } as unknown as ServerAdapter);
  const model = () => box.get().collections[id]?.value;
  await catalogue.collection(id);
  expect(model()?.browse).toMatchObject({ sort: 'server', direction: 'asc' });
  const paging = catalogue.collection(id, true);
  await oldPageStarted.promise;
  await catalogue.sortCollection(id, 'title');
  oldPage.resolve(contents('stale'));
  await paging;
  expect(model()?.items.map(card => card.id)).toEqual(['title-first']);
  await catalogue.collection(id, true);
  expect(model()?.items.map(card => card.id)).toEqual(['title-first', 'title-second']);
  expect(model()?.browse).toMatchObject({ sort: 'title', direction: 'asc' });
  await catalogue.sortCollection(id, 'title', 'desc');
  await catalogue.openCollection('legacy');
  expect(box.get().collections.legacy?.value?.browse).toBeUndefined();
  expect(catalogue.sortCollection('legacy', 'title')).toBeUndefined();
  await catalogue.openCollection(id);
  expect(model()?.items.map(card => card.id)).toEqual(['title-descending']);
  expect(model()?.browse).toMatchObject({ sort: 'title', direction: 'desc' });
  expect(calls).toEqual([
    [id, undefined, 100, undefined],
    [id, 'server-next', 100, undefined],
    [id, undefined, 100, { sort: 'title', direction: 'asc' }],
    [id, 'title-next', 100, { sort: 'title', direction: 'asc' }],
    [id, undefined, 100, { sort: 'title', direction: 'desc' }],
    ['legacy', undefined, 100, undefined],
  ]);
});
