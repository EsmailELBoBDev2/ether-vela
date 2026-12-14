import { expect, test } from 'bun:test';
import { ImpressionDwell, intersection, inViewport } from '../src/widgets/common/impression-dwell';

test('offscreen preloaded cards cannot accrue dwell through a clipped scroll viewport', () => {
  const window = { x: 0, y: 0, width: 1000, height: 600 };
  const rail = { x: 100, y: 180, width: 800, height: 160 };
  const target = { x: 915, y: 180, width: 140, height: 160 };
  const viewport = intersection(window, rail);
  const dwell = new ImpressionDwell();
  expect(dwell.sample(inViewport(target, viewport), 0)).toBe(false);
  expect(dwell.sample(inViewport(target, viewport), 900)).toBe(false);
  expect(inViewport({ ...target, x: 840 }, viewport)).toBe(false);
  const visible = inViewport({ ...target, x: 830 }, viewport);
  expect(visible).toBe(true);
  expect(dwell.sample(visible, 1000)).toBe(false);
  expect(dwell.sample(visible, 1599)).toBe(false);
  expect(dwell.sample(visible, 1600)).toBe(true);
});

test('leaving the viewport or foreground resets the dwell', () => {
  const dwell = new ImpressionDwell();
  expect(dwell.sample(true, 0)).toBe(false);
  expect(dwell.sample(false, 599)).toBe(false);
  expect(dwell.sample(true, 2000)).toBe(false);
  expect(dwell.sample(true, 2600)).toBe(true);
});
