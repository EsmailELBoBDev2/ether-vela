import { expect, test } from 'bun:test';
import type { Card } from '@vela/core';
import { adjacentSeasonIds, warmSeasons } from '../src/detail-season';

const seasons = ['one', 'two', 'three', 'four'].map(id => ({ id, kind: 'season' }) as Card);

test('warms the selected season and its immediate neighbours without wrapping', () => {
  expect(adjacentSeasonIds(seasons)).toEqual(['one', 'two']);
  expect(adjacentSeasonIds(seasons, 'two')).toEqual(['two', 'three', 'one']);
  expect(adjacentSeasonIds(seasons, 'four')).toEqual(['four', 'three']);
  expect(adjacentSeasonIds(seasons, 'missing')).toEqual([]);
});

test('superseding a focus stops the remaining season reads', async () => {
  const controller = new AbortController();
  const reads: string[] = [];
  await warmSeasons(['two', 'three', 'one'], async id => {
    reads.push(id);
    controller.abort();
  }, controller.signal);
  expect(reads).toEqual(['two']);
});
