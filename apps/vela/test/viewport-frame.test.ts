import { expect, jest, test } from 'bun:test';
import { frameCoalescer } from '../src/viewport-frame';

test('only publishes the latest complete viewport sample in a frame', () => {
  const callbacks = new Map<number, () => void>();
  let id = 0;
  const samples: { width: number; left: number }[] = [];
  const frame = frameCoalescer<{ width: number; left: number }>(callback => {
    callbacks.set(++id, callback);
    return id;
  }, handle => { callbacks.delete(handle); }, sample => samples.push(sample));

  frame.offer({ width: 806, left: 0 });
  frame.offer({ width: 806, left: 48 });
  frame.offer({ width: 805, left: 48 });
  expect(callbacks.size).toBe(1);
  expect(samples).toEqual([{ width: 806, left: 0 }]);
  callbacks.get(1)!();
  expect(samples).toEqual([{ width: 806, left: 0 }, { width: 805, left: 48 }]);

  frame.offer({ width: 360, left: 0 });
  frame.dispose();
  expect(callbacks.has(2)).toBe(false);
  expect(samples).toHaveLength(2);
});

test('publishes the latest queued sample when the animation frame stalls', () => {
  jest.useFakeTimers();
  const callbacks: (() => void)[] = [];
  const samples: number[] = [];
  const cancel = jest.fn();
  const frame = frameCoalescer<number>(callback => callbacks.push(callback), cancel, sample => samples.push(sample));

  try {
    frame.offer(1440);
    frame.offer(820);
    frame.offer(390);
    expect(samples).toEqual([1440]);

    jest.advanceTimersByTime(100);
    expect(samples).toEqual([1440, 390]);
    expect(cancel).toHaveBeenCalledWith(1);

    frame.offer(391);
    callbacks[0]!();
    expect(samples).toEqual([1440, 390]);
    callbacks[1]!();
    expect(samples).toEqual([1440, 390, 391]);

    frame.offer(392);
    frame.dispose();
    jest.advanceTimersByTime(100);
    expect(samples).toEqual([1440, 390, 391]);
  } finally {
    frame.dispose();
    jest.useRealTimers();
  }
});
