import { expect, test } from 'bun:test';
import type { Card } from '@vela/core';
import { adjacentSeasonIds, openSeasonFrom, openingSeasonName, presentSeasonOpening, warmSeasons, type SeasonOpenings } from '../src/detail-season';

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

test('a mounted show can paint the next season before handing off navigation', () => {
  const openings: SeasonOpenings = new Map();
  const seen: string[] = [];
  const navigate = () => { seen.push('navigation'); };
  let resume: (() => void) | undefined;
  const close = presentSeasonOpening(openings, 'show', (title, handoff) => {
    seen.push(title);
    resume = handoff;
  });
  openSeasonFrom(openings, 'show', 'Season 2', navigate);
  expect(seen).toEqual(['Season 2']);
  resume?.();
  expect(seen).toEqual(['Season 2', 'navigation']);
  close();
  openSeasonFrom(openings, 'show', 'Season 3', navigate);
  expect(seen).toEqual(['Season 2', 'navigation', 'navigation']);
});

test('an older frame cannot remove a replacement season presenter', () => {
  const openings: SeasonOpenings = new Map();
  const removeCovered = presentSeasonOpening(openings, 'show', () => { throw new Error('stale presenter'); });
  let title: string | undefined;
  presentSeasonOpening(openings, 'show', name => { title = name; });
  removeCovered();
  openSeasonFrom(openings, 'show', 'Season 2', () => { throw new Error('expected a presenter'); });
  expect(title).toBe('Season 2');
});
