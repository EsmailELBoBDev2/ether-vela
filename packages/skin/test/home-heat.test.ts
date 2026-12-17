import { expect, test } from 'bun:test';
import { homeArtworkQueue, homePageWarmup, homeWarmArtwork } from '../src/home-heat';

const poster = (id: string) => ({ poster: id, backdrop: id + '-wide' });
const row = (ids: string, presentation = '') => ({ presentation, items: [...ids].map(poster) });

test('warms each shelf’s visible prefix once, including launch cards before shelves mount', () => {
  expect(homeWarmArtwork([
    row('ABCDEFGH'), row('ABC'), row('HIJKLM', 'ranked'), row('MNOPQRST'),
  ], 1280)).toEqual([...'ABCDEFGHIJKLMNOPQRST']);
});

test('uses the poster URL the Home template paints, then backdrop, skipping title-only cards', () => {
  expect(homeWarmArtwork([row(''), { presentation: '', items: [
    poster('A'), { poster: '', backdrop: 'B-wide' }, { poster: '', backdrop: '' },
  ] }], 1280)).toEqual(['A', 'B-wide']);
});

test('limits concurrent requests across updates, replaces stale work and stops on exit', async () => {
  const started: string[] = [];
  const requests: ReturnType<typeof Promise.withResolvers<void>>[] = [];
  const queue = homeArtworkQueue(url => {
    started.push(url);
    const request = Promise.withResolvers<void>();
    requests.push(request);
    return request.promise;
  });
  queue.update(['a', 'a', 'b', 'old']);
  queue.update(['b', 'a', 'new', 'later']);
  expect(started).toEqual(['a', 'b']);
  requests[0]!.reject(new Error('missing'));
  await Bun.sleep(0);
  expect(started).toEqual(['a', 'b', 'new']);
  queue.stop();
  requests[1]!.resolve();
  requests[2]!.resolve();
  await Bun.sleep(0);
  expect(started).toEqual(['a', 'b', 'new']);
});

test('plans the partial last tile across all rows and accounts for rank spacing', () => {
  expect(homeWarmArtwork([row('ABCDEFGHI'), row('JKLMNOPQ', 'ranked')], 1280))
    .toEqual([...'ABCDEFGHJKLMN']);
  expect(homeWarmArtwork([row('ABCDEFGHIJK')], 1024)).toEqual([...'ABCDEFG']);
  expect(homeWarmArtwork([row('ABCDEFGHIJK')], 2400)).toEqual([...'ABCDEFGHIJ']);
});

test('pages ahead once per cursor, stopping on cycles and the end of Home', () => {
  const advance = homePageWarmup();
  expect([undefined, 'a', 'a', 'b', 'a', ''].map(advance))
    .toEqual([false, true, false, true, false, false]);
});
