import { expect, test } from 'bun:test';
import { upNextItemIndices } from '../src/widgets/media/now-playing-list';
import { NOW_PLAYING_PLAY, nowPlayingFirstFocus, nowPlayingRouteActive } from '../src/widgets/media/now-playing-focus';

test('a TV opening prefers Play immediately and requests focus after layout', () => {
  const opening = { tv: true, open: true, entered: false };
  expect(nowPlayingFirstFocus({ ...opening, laidOut: false })).toEqual({ preferPlay: true, requestTarget: undefined });
  expect(nowPlayingFirstFocus({ ...opening, laidOut: true })).toEqual({ preferPlay: true, requestTarget: NOW_PLAYING_PLAY });
});

test('closed and non-TV players do not request focus', () => {
  const ready = { laidOut: true, entered: false };
  const idle = { preferPlay: false, requestTarget: undefined };
  expect(nowPlayingFirstFocus({ ...ready, tv: true, open: false })).toEqual(idle);
  expect(nowPlayingFirstFocus({ ...ready, tv: false, open: true })).toEqual(idle);
});

test('a later layout leaves focus alone until the next opening', () => {
  const laidOut = { tv: true, laidOut: true };
  expect(nowPlayingFirstFocus({ ...laidOut, open: true, entered: true })).toEqual({ preferPlay: false, requestTarget: undefined });
  expect(nowPlayingFirstFocus({ ...laidOut, open: true, entered: false }).requestTarget).toBe(NOW_PLAYING_PLAY);
});

test.each(['system', 'guided'] as const)('the open dock excludes the covered route in %s focus mode until it closes', tvFocus => {
  expect(nowPlayingRouteActive(tvFocus, true)).toBe(false);
  expect(nowPlayingRouteActive(tvFocus, false)).toBe(true);
});

test('the dock leaves the covered route active on non-TV hosts', () => {
  expect(nowPlayingRouteActive('none', true)).toBe(true);
});

test('upcoming queue entries keep their item indices as the playing track advances', () => {
  const queue = { items: [], order: [2, 0, 3, 1], at: 0, repeat: 'off' as const, shuffle: true };
  expect(upNextItemIndices(queue)).toEqual([0, 3, 1]);
  expect(upNextItemIndices({ ...queue, at: 1 })).toEqual([3, 1]);
  expect(upNextItemIndices({ ...queue, at: 3 })).toEqual([]);
});

test('repeat-all wraps the queue without including the playing entry', () => {
  const queue = { items: [], order: [2, 0, 3, 1], at: 2, shuffle: true };
  expect(upNextItemIndices({ ...queue, repeat: 'all' })).toEqual([1, 2, 0]);
  expect(upNextItemIndices({ ...queue, repeat: 'one' })).toEqual([1]);
});
