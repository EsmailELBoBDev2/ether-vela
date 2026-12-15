import { afterEach, expect, test } from 'bun:test';
import { EtherAdapter } from '../src/adapter/ether';
import type { ServerAdapter } from '../src/adapter';
import { Catalogue } from '../src/store/catalogue';
import type { Session } from '../src/store/session';
import { StateBox } from '../src/store/state';
import type { VelaState } from '../src/store';
import type { CollectionPage } from '../src/wire';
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
