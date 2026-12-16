import { expect, test } from 'bun:test';
import { upcomingPosterPaths } from '../src/lazy-items';

test('prefetch looks two unmounted shelves ahead and bounds the number of posters per shelf', () => {
  const rows = [
    ['already-mounted'],
    ['a', '', 'b', 'c', 'd', 'e', 'outside-initial-window'],
    ['a', 'f'],
    ['too-far-away'],
  ].map(posters => ({ items: posters.map(poster => ({ poster })) }));

  expect(upcomingPosterPaths(rows, 1)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  expect(upcomingPosterPaths(rows, 3)).toEqual(['too-far-away']);
  expect(upcomingPosterPaths(rows, 4)).toEqual([]);
});
