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

test('quiet can flush the final destination without replaying the queued frame', () => {
  const frames: (() => void)[] = [];
  const seen: number[] = [];
  const focus = latestFocusFrame<number>(run => frames.push(run), target => seen.push(target));
  focus.request(1);
  focus.request(2);
  focus.flush();
  expect(seen).toEqual([2]);
  frames.shift()?.();
  expect(seen).toEqual([2]);
  focus.request(3);
  frames.shift()?.();
  expect(seen).toEqual([2, 3]);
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

test('a host quiet signal publishes only the matching latest input after a delayed delivery', async () => {
  const seen: number[] = [];
  const focus = latestFocusAfterPause<number>(10, target => seen.push(target));
  focus.request(10, 100);
  await Bun.sleep(25);
  expect(seen).toEqual([]);
  focus.request(11, 101);
  focus.quiet(100);
  expect(seen).toEqual([]);
  focus.retag(102); // The final key did not change the destination.
  focus.quiet(101);
  expect(seen).toEqual([]);
  focus.quiet(102);
  focus.quiet(102);
  expect(seen).toEqual([11]);
  focus.request(12, 103);
  focus.clear();
  focus.quiet(103);
  expect(seen).toEqual([11]);
});
