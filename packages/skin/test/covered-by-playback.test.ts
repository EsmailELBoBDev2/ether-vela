import { expect, test } from 'bun:test';
import { coveredByPlayback } from '../../../apps/vela/src/covered-by-playback';

test('fullscreen playback suspends the browse routes beneath it', () => {
  expect(coveredByPlayback('(sections)', ['watch', '[id]'])).toBe(true);
  expect(coveredByPlayback('title/[id]', ['play', 'app', '[id]'])).toBe(true);
  expect(coveredByPlayback('(sections)', ['multiview'])).toBe(true);
  expect(coveredByPlayback('watch/[id]', ['watch', '[id]'])).toBe(false);
});

test('transparent routes keep the browse backdrop and returning restores it', () => {
  expect(coveredByPlayback('(sections)', ['title', '[id]'])).toBe(false);
  expect(coveredByPlayback('(sections)', ['read', '[id]'])).toBe(false);
  expect(coveredByPlayback('(sections)', ['(sections)', 'live'])).toBe(false);
});
