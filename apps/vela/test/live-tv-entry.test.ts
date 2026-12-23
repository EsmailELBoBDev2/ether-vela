import { expect, mock, test } from 'bun:test';

const events: string[] = [];
mock.module('../src/router', () => ({
  router: { push: (target: unknown) => { events.push(`push:${typeof target === 'string' ? target : (target as { pathname: string }).pathname}`); } },
}));
mock.module('../src/data/preferences', () => ({ preferences: { get: () => null, set: () => {} } }));
const { openLiveTv } = await import('../src/live-tv-entry');
type Live = Parameters<typeof openLiveTv>[0];

const home = () => '/';
const fakeLive = (destination: { kind: string; id?: string }) => ({
  liveTvDestination: async () => destination,
  watchOverGuide: (id: string) => { events.push(`watch:${id}`); },
}) as unknown as Live;

test('the guide choice opens the guide at once without deciding a channel', () => {
  events.length = 0;
  openLiveTv(fakeLive({ kind: 'channel', id: 'second' }), 'guide', home);
  expect(events).toEqual(['push:/live']);
});

test('the last-channel choice opens the channel full screen with the guide underneath it', async () => {
  events.length = 0;
  openLiveTv(fakeLive({ kind: 'channel', id: 'second' }), 'last-channel', home);
  await Bun.sleep(0);
  // The guide is pushed first so Back from the channel lands on it; watch opens through the controller.
  expect(events).toEqual(['push:/live', 'watch:second']);
});

test('no usable channel, and no Live TV, both open the guide as today', async () => {
  events.length = 0;
  openLiveTv(fakeLive({ kind: 'guide' }), 'last-channel', home);
  await Bun.sleep(0);
  openLiveTv(null, 'last-channel', home);
  expect(events).toEqual(['push:/live', 'push:/live']);
});

test('going elsewhere while the channel is decided leaves the viewer there', async () => {
  events.length = 0;
  let path = '/';
  openLiveTv(fakeLive({ kind: 'channel', id: 'second' }), 'last-channel', () => path);
  path = '/library/movies';
  await Bun.sleep(0);
  expect(events).toEqual([]);
});

test('choosing Live TV twice opens the channel once', async () => {
  events.length = 0;
  openLiveTv(fakeLive({ kind: 'channel', id: 'second' }), 'last-channel', home);
  openLiveTv(fakeLive({ kind: 'channel', id: 'second' }), 'last-channel', home);
  await Bun.sleep(0);
  expect(events).toEqual(['push:/live', 'watch:second']);
});
