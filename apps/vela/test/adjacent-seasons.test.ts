import { expect, test } from 'bun:test';
import type { Card } from '@vela/core';
import { adjacentSeasonIds, openingSeasonName, warmSeasons } from '../src/detail-season';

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

test('the opening heading is available before the season detail has loaded', () => {
  const season = { ...seasons[1]!, name: 'Season 2' };
  expect(openingSeasonName([season], 'two', undefined)).toBe('Season 2');
  expect(openingSeasonName(undefined, 'two', season)).toBe('Season 2');
  expect(openingSeasonName([season], 'unknown', undefined)).toBeUndefined();
});
