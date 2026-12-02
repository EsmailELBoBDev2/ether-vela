import { expect, test } from 'bun:test';
import { latestFocusAfterPause, latestFocusFrame } from '../src/focus-frame';

test('focus applies the latest destination once for a burst', () => {
  const frames: (() => void)[] = [];
  const seen: number[] = [];
  const focus = latestFocusFrame<number>(run => frames.push(run), target => seen.push(target));
  for (let i = 1; i <= 20; i++) focus.request(i);
  expect(frames).toHaveLength(1);
  frames.shift()?.();
  expect(seen).toEqual([20]);
  focus.request(21);
  focus.clear();
  frames.shift()?.();
  expect(seen).toEqual([20]);
});

test('a guide burst publishes the final destination and clearing discards pending input', async () => {
  const seen: number[] = [];
  const focus = latestFocusAfterPause<number>(10, target => seen.push(target));
  for (let step = 1; step <= 20; step++) focus.request(step);
  expect(seen).toEqual([]);
  await Bun.sleep(25);
  expect(seen).toEqual([20]);
  focus.request(21);
  focus.clear();
  await Bun.sleep(25);
  expect(seen).toEqual([20]);
});
