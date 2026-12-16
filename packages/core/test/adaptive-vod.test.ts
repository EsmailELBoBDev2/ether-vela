import { expect, test } from 'bun:test';
import { adaptiveVod, fastUpgradeBudget, freshThroughput, openingRendition, probeCanSwitch } from '../src/adaptive-vod';

const ladder = [
  { height: 1080, bandwidth: 5e6 },
  { height: 240, bandwidth: 4e5 },
  { height: 2160, bandwidth: 18e6 },
  { height: 720, bandwidth: 2e6 },
];

test('chooses a cold rung by network class and applies headroom to fresh history', () => {
  expect(openingRendition(ladder, null, true)?.height).toBe(720);
  expect(openingRendition(ladder, null, false)?.height).toBe(240);
  expect(openingRendition(ladder, 9e6, true)?.height).toBe(1080);
  expect(openingRendition(ladder, 1e6, true)?.height).toBe(240);
  expect(openingRendition(ladder, null, true)).toEqual(ladder[3]);
  expect(freshThroughput(9e6, adaptiveVod.historyMaxAgeMs - 1)).toBe(9e6);
  expect(freshThroughput(9e6, adaptiveVod.historyMaxAgeMs)).toBeNull();
  expect(freshThroughput(9e6, -1)).toBeNull();
});

test('a fast upgrade must fit the weaker of two body samples with extra headroom', () => {
  expect(fastUpgradeBudget(0, 30e6)).toBe(0);
  expect(fastUpgradeBudget(6e6, 30e6)).toBeLessThan(5e6);
  expect(fastUpgradeBudget(13e6, 30e6)).toBeGreaterThan(5e6);
});

test('a target rung must beat real time including startup and leave a buffer margin', () => {
  expect(probeCanSwitch(4000, 3000, 4000)).toBe(true);
  expect(probeCanSwitch(4000, 3000, 3999)).toBe(false);
  expect(probeCanSwitch(4000, 3200, 6000)).toBe(false);
  expect(probeCanSwitch(4000, 0, 6000)).toBe(false);
});
