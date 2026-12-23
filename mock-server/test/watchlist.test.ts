import { afterAll, beforeAll, expect, test } from 'bun:test';
import type * as V from '@vela/protocol/types';
import { launchMock, type RunningMock } from './launch';

let mock: RunningMock;
let keys = 0;
const key = () => `watchlist-${++keys}`;
const device: V.Device = { id: 'watchlist-device', name: 'Test', platform: 'web', appVersion: '0.1.0' };
beforeAll(async () => { mock = await launchMock({}); });
afterAll(async () => { await mock?.stop(); });
const call = (path: string, init: RequestInit = {}) => fetch(`${mock.url}/vela/v0${path}`, init);
const post = (path: string, body: object, headers: Record<string, string> = {}) =>
  call(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('watchlist endpoint: feature, bootstrap count, sort, filter and paging', async () => {
  const tokens = await (await post('/auth/sign-in', { username: 'demo', password: 'vela', device, idempotencyKey: key() })).json() as V.Tokens;
  const headers = { Authorization: `Bearer ${tokens.accessToken}`, 'X-Vela-Device-Id': device.id };
  const capabilities = await (await call('/capabilities')).json() as V.ServerCapabilities;
  expect(capabilities.features.watchlist).toEqual({ available: true });

  const contents = await (await call('/libraries/movies/items?limit=3', { headers })).json() as V.LibraryContents;
  const ids = contents.items.flatMap(item => item.kind === 'title' ? [item.title.id] : []).slice(0, 2);
  expect(ids).toHaveLength(2);
  for (const id of ids) {
    const response = await post(`/titles/${id}/watch`, { idempotencyKey: key(), watchlisted: true }, headers);
    expect(response.status).toBe(200);
  }
  const bootstrap = await (await call('/bootstrap', { headers })).json() as V.Bootstrap;
  expect(bootstrap.watchlist).toEqual({ count: 2 });

  const first = await (await call('/watchlist?limit=1&sort=added&direction=desc', { headers })).json() as V.WatchlistContents;
  expect(first.total).toBe(2);
  expect(first.items[0]?.availability).toBe('available');
  expect(first.continuation).toBe('more');
  const second = await (await call(`/watchlist?limit=1&sort=added&direction=desc&cursor=${encodeURIComponent(first.nextCursor!)}`, { headers })).json() as V.WatchlistContents;
  expect(second.items.map(item => item.id)).not.toEqual(first.items.map(item => item.id));

  const byTitle = await (await call('/watchlist?sort=title&direction=asc', { headers })).json() as V.WatchlistContents;
  const names = byTitle.items.flatMap(item => item.kind === 'title' ? [item.title.name] : []);
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  const shows = await (await call('/watchlist?kind=show', { headers })).json() as V.WatchlistContents;
  expect(shows.items.every(item => item.kind === 'title' && item.title.kind === 'show')).toBe(true);
  const bad = await call('/watchlist?sort=year', { headers });
  expect(bad.status).toBe(400);

  for (const id of ids) await post(`/titles/${id}/watch`, { idempotencyKey: key(), watchlisted: false }, headers);
  const empty = await (await call('/watchlist', { headers })).json() as V.WatchlistContents;
  expect(empty).toMatchObject({ items: [], total: 0, continuation: 'exhausted' });
});
