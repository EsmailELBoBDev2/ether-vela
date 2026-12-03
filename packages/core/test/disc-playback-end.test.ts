import { expect, test } from 'bun:test';
import { discReachedEnd, discTerminalReport, discTitleDuration } from '../src/disc/playback-end';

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

test('disc chrome keeps the full title duration when a loading rendition only reports its origin', () => {
  expect(discTitleDuration({ durationSeconds: 8308 }, 3225.958)).toBe(8308);
  expect(discTitleDuration({ durationSeconds: undefined }, 8)).toBe(8);
});

test('a terminal report sends what was asked, and only a retry after a failure says the player already ended', () => {
  const stop = { sessionId: 'feature', event: 'stopped' as const, position: 299 };
  const at = (state: 'playing' | 'ended', position: number, sessionId = 'feature') => ({ sessionId, state, position });
  // Stop at 299, end of file at 300 while the first request waits: it is still a Stop at 299.
  expect(discTerminalReport(stop, false, at('ended', 300))).toEqual({ event: 'stopped', position: 299 });
  // That Stop failed and is pressed again after the end: the feature ended.
  expect(discTerminalReport(stop, true, at('ended', 300))).toEqual({ event: 'ended', position: 300 });
  expect(discTerminalReport(stop, true, at('playing', 299))).toEqual({ event: 'stopped', position: 299 });
  expect(discTerminalReport(stop, true, at('ended', 300, 'previous'))).toEqual({ event: 'stopped', position: 299 });
  expect(discTerminalReport(stop, true, null)).toEqual({ event: 'stopped', position: 299 });
});
