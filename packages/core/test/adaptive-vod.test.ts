import { expect, test } from 'bun:test';
import { adaptiveRungs, firstUpgradeBudget, probeCanSwitch, rungCanKeepUp } from '../src/adaptive-vod';

test('the first budget uses one body rate, then the weaker of two, with the shared headroom', () => {
  expect(firstUpgradeBudget(0, 0)).toBe(0);
  expect(firstUpgradeBudget(10e6, 0)).toBe(6.5e6);
  expect(firstUpgradeBudget(10e6, 8e6)).toBe(5.2e6);
});

test('a target rung must beat real time including startup and leave a buffer margin', () => {
  expect(probeCanSwitch(4000, 3000, 4000)).toBe(true);
  expect(probeCanSwitch(4000, 3000, 3999)).toBe(false);
  expect(probeCanSwitch(4000, 3200, 6000)).toBe(false);
  expect(probeCanSwitch(4000, 0, 6000)).toBe(false);
});

test('ladder facts preserve zero-based master indices and leave unknown speeds probeable', () => {
  const facts = adaptiveRungs([
    { height: 360, bandwidth: 700e3, copy: false },
    { height: -1 },
    { height: 720, bandwidth: 4e6, copy: false, speed: 1.1 },
    { height: 1080, bandwidth: 8e6, copy: true, speed: 0.1 },
    { height: 2160, bandwidth: 16e6, copy: false, speed: 1.2 },
  ]);
  expect(facts.map(fact => fact.variant)).toEqual([0, 2, 3, 4]);
  expect(facts.map(fact => rungCanKeepUp(fact.speed, fact.copy))).toEqual([true, false, true, true]);
  expect(facts[2]?.speed).toBeUndefined();
  expect(adaptiveRungs(undefined)).toEqual([]);
});
