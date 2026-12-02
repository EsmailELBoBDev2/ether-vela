import { expect, test } from 'bun:test';
import { discReachedEnd } from '../src/disc/playback-end';

const generations = { sourceGeneration: 5, seekGeneration: 2 };
const plan = { ...generations, durationSeconds: 300 };

test('a disc rendition ending early cannot finish the title', () => {
  expect(discReachedEnd(plan, generations, 42)).toBe(false);
  expect(discReachedEnd(plan, generations, 300_000)).toBe(false);
  expect(discReachedEnd(plan, generations, Number.NaN)).toBe(false);
  expect(discReachedEnd(plan, generations, 299.5)).toBe(true);
});

test('EOF must belong to the current source and seek', () => {
  expect(discReachedEnd(plan, { ...generations, sourceGeneration: 4 }, 300)).toBe(false);
  expect(discReachedEnd(plan, { ...generations, seekGeneration: 1 }, 300)).toBe(false);
  expect(discReachedEnd({ ...plan, durationSeconds: undefined }, generations, 42)).toBe(true);
});
