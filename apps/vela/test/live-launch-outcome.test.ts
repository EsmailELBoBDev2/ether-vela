import { expect, test } from 'bun:test';
import { liveLaunchOutcome } from '../src/live-launch-outcome';

const pending = { fullscreen: true, presented: false, failure: null };
const decoderFailure = { kind: 'decoder', message: 'Media could not be played', recoverable: false } as const;

test('a terminal player failure before the first frame falls back to the guide after a successful tune request', () => {
  expect(liveLaunchOutcome(pending, decoderFailure)).toBe('guide');
});

test('startup waits for engine recovery and ignores failures after presentation', () => {
  expect(liveLaunchOutcome(pending, { ...decoderFailure, recoverable: true })).toBe('waiting');
  expect(liveLaunchOutcome({ ...pending, presented: true }, decoderFailure)).toBe('playing');
});

test('only the full-screen tune can trigger the fallback', () => {
  expect(liveLaunchOutcome({ ...pending, failure: { code: 'not_available' } }, null)).toBe('guide');
  expect(liveLaunchOutcome({ ...pending, fullscreen: false }, decoderFailure)).toBe('waiting');
});
