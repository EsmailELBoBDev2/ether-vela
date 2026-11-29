import { expect, test } from 'bun:test';
import { isLateVideoFrame } from '../web/engine/core/scheduler';

test('resync drops expired video and retains frames near the media clock', () => {
  const clockUs = 10_000_000;
  expect(isLateVideoFrame({ timestampUs: 0, durationUs: 41_667 }, clockUs)).toBe(true);
  expect(isLateVideoFrame({ timestampUs: 9_900_000, durationUs: 40_000 }, clockUs)).toBe(true);
  expect(isLateVideoFrame({ timestampUs: 9_910_000, durationUs: 40_000 }, clockUs)).toBe(false);
  expect(isLateVideoFrame({ timestampUs: 9_970_000, durationUs: 40_000 }, clockUs)).toBe(false);
  expect(isLateVideoFrame({ timestampUs: 10_010_000, durationUs: 40_000 }, clockUs)).toBe(false);
});
