import { expect, test } from 'bun:test';
import { heldGuideDirection } from '../src/widgets/guide/held-direction';

test('ordinary taps do not change rendering, while repeated input extends reduced rendering', async () => {
  const held = heldGuideDirection(40);
  const states: boolean[] = [];
  const unsubscribe = held.subscribe(() => states.push(held.snapshot()));
  held.input(false);
  expect(states).toEqual([]);
  held.input(true);
  await Bun.sleep(15);
  held.input(true);
  await Bun.sleep(15);
  expect(states).toEqual([true]);
  await Bun.sleep(40);
  expect(states).toEqual([true, false]);
  unsubscribe();
});

test('sequenced input rejects stale quiet and remains reduced until the last repeat settles', async () => {
  const held = heldGuideDirection(30);
  held.input(true, 10);
  held.quiet(10);
  held.input(true, 11);
  held.quiet(10);
  await Bun.sleep(45);
  expect(held.snapshot()).toBe(true);
  held.quiet(11);
  await Bun.sleep(10);
  expect(held.snapshot()).toBe(false);
});

test('leaving the guide clears the reduced state and invalidates an outstanding quiet signal', async () => {
  const held = heldGuideDirection(30);
  held.input(true, 1);
  held.quiet(1);
  held.clear();
  held.input(true, 2);
  await Bun.sleep(45);
  expect(held.snapshot()).toBe(true);
  held.clear();
  expect(held.snapshot()).toBe(false);
});
