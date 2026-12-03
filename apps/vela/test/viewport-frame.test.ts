import { expect, test } from 'bun:test';
import { frameCoalescer } from '../src/viewport-frame';

test('only publishes the latest complete viewport sample in a frame', () => {
  const callbacks = new Map<number, () => void>();
  let id = 0;
  const samples: { width: number; left: number }[] = [];
  const frame = frameCoalescer(callback => {
    callbacks.set(++id, callback);
    return id;
  }, handle => { callbacks.delete(handle); }, sample => samples.push(sample));

  frame.offer({ width: 806, left: 0 });
  frame.offer({ width: 806, left: 48 });
  expect(callbacks.size).toBe(1);
  expect(samples).toEqual([]);
  callbacks.get(1)!();
  expect(samples).toEqual([{ width: 806, left: 48 }]);

  frame.offer({ width: 360, left: 0 });
  frame.dispose();
  expect(callbacks.has(2)).toBe(false);
  expect(samples).toHaveLength(1);
});
