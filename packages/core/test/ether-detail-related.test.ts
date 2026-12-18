import { afterEach, expect, test } from 'bun:test';
import { EtherAdapter } from '../src/adapter/ether';
import { Catalogue } from '../src/store/catalogue';
import { StateBox } from '../src/store/state';
import type { VelaState } from '../src/store';
import type { Session } from '../src/store/session';
import type { Row, Title, TitleDetail } from '../src/wire';
import { FakeCredentials, restoreFetch, routeFetch, tokens, type Seen } from './helpers';

afterEach(restoreFetch);

const id = '000000000000000100038d7ea4c70ecd';
const title: Title = {
  id, kind: 'movie', name: 'Casino Royale', summary: '', artwork: [], genres: [],
  year: 2006, rating: 'PG-13', ratingCountry: 'US',
};
const detail: TitleDetail = { title, extras: [], chapters: [], cast: [] };
const related = [
  ['movie.collection', 'James Bond Collection', 27],
  ['movie.similar', 'Similar Movies', 20],
  ['movie.recommendations', 'Recommendations', 20],
  ['movie.morelikethis', 'More Like This', 23],
  ['movie.postplay', 'Recommended For You', 50],
] as const;
const rows: Row[] = related.map(([key, name, count], index) => ({
  id: `detail-row-${index}`, key, name, purpose: index === 0 ? 'collection' : 'recommendation',
  receiptToken: '', continuation: 'exhausted',
  items: Array.from({ length: count }, (_, itemIndex) => {
    const itemId = `0000000000000001${(itemIndex + 42).toString(16).padStart(16, '0')}`;
    return { id: itemId, kind: 'title', title: { ...title, id: itemId }, receiptToken: '' };
  }),
}));
const emptyRow: Row = { ...rows[1]!, id: 'empty', key: 'movie.empty', items: [] };

const fallback = { items: [rows[1], emptyRow], continuation: 'exhausted' };

function setup(answer: TitleDetail, readRows: (request: Seen) => unknown = () => fallback) {
  const origin = 'https://ether.example';
  const requests = routeFetch({
    [`GET /vela/v0/titles/${id}`]: answer,
    'GET /vela/v0/capabilities': { features: {} },
    'GET /vela/v0/rows': readRows,
    'POST /vela/v0/auth/refresh': tokens('refreshed'),
  });
  const adapter = new EtherAdapter(origin, new FakeCredentials(), 'web-1');
  const box = new StateBox({ titles: {}, related: {} } as VelaState);
  const session = { epoch: 0, onReset() {}, ready: async () => ({ adapter, images: async () => ({ origin }) }) };
  const catalogue = new Catalogue(box, session as unknown as Session, () => 640);
  return { catalogue, box, requests, model: () => box.get().titles[id]?.value };
}

test('Ether title detail keeps all five embedded shelves in server order on first and repeat reads', async () => {
  const fixture = setup({ ...detail, related: [rows[0]!, emptyRow, ...rows.slice(1)] });
  for (const refresh of [false, true]) {
    await fixture.catalogue.title(id, refresh);
    const model = fixture.model();
    expect(model?.relatedFromTitle).toBe(true);
    expect(model?.related.map(row => [row.key, row.name, row.items.length])).toEqual(related.map(row => [...row]));
    expect(model?.related[0]?.items[0]).toMatchObject({ year: 2006, yearLabel: '2006' });
    expect(model?.related[0]?.items[0]?.rating).toMatch(/(^| )PG-13$/);
  }
  expect(fixture.requests.filter(request => request.url.pathname.endsWith('/rows'))).toHaveLength(0);
});

test('an explicitly empty embedded list is authoritative', async () => {
  const fixture = setup({ ...detail, related: [] });
  await fixture.catalogue.title(id);
  expect(fixture.model()).toMatchObject({ relatedFromTitle: true, related: [] });
});

test('older Ether detail can load fallback shelves using the same item GUID', async () => {
  const fixture = setup(detail);
  await fixture.catalogue.title(id);
  expect(fixture.model()?.relatedFromTitle).toBeUndefined();
  await fixture.catalogue.related(id);
  const request = fixture.requests.find(request => request.url.pathname === '/vela/v0/rows');
  expect(request?.url.searchParams.get('placement')).toBe('detail');
  expect(request?.url.searchParams.get('titleId')).toBe(id);
  expect(fixture.box.get().related[id]?.value?.map(row => row.key)).toEqual(['movie.similar']);
});

test('a fallback 401 refreshes credentials and resends the detail rows request', async () => {
  const fixture = setup(detail, request => request.headers.get('Authorization') === 'Bearer refreshed'
    ? fallback
    : new Response(null, { status: 401 }));
  await fixture.catalogue.related(id);
  expect(fixture.requests.map(request => request.url.pathname)).toEqual([
    '/vela/v0/rows', '/vela/v0/auth/refresh', '/vela/v0/rows',
  ]);
  expect(fixture.box.get().related[id]?.value?.map(row => row.key)).toEqual(['movie.similar']);
});

test('a failed detail rows load is not cached as an empty result and the next read retries', async () => {
  let calls = 0;
  const fixture = setup(detail, () => ++calls === 1
    ? new Response(null, { status: 404 })
    : fallback);
  await fixture.catalogue.related(id);
  expect(fixture.box.get().related[id]?.load).toBe('failed');
  expect(fixture.box.get().related[id]?.value).toBeUndefined();
  await fixture.catalogue.related(id);
  await fixture.catalogue.related(id);
  expect(calls).toBe(2);
  expect(fixture.box.get().related[id]?.value?.map(row => row.key)).toEqual(['movie.similar']);
});
