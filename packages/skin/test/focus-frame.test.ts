import { expect, test } from 'bun:test';
import { latestFocusFrame } from '../src/focus-frame';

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
