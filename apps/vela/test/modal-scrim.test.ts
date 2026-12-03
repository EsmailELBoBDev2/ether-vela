import { expect, test } from 'bun:test';
import { detailFrames } from '../src/modal-scrim';

test('consecutive detail frames keep one scrim until the stack is dismissed', () => {
  const frames = detailFrames();
  const unmountPage = frames.mount('plugin-page');
  const unmountTitle = frames.mount('title');
  expect(frames.needsScrim('library')).toBe(true);
  expect(frames.needsScrim('plugin-page')).toBe(false);
  expect(frames.needsScrim('title')).toBe(false);
  expect(frames.needsScrim('player')).toBe(true);
  unmountTitle();
  expect(frames.needsScrim('plugin-page')).toBe(false);
  unmountPage();
  expect(frames.needsScrim('plugin-page')).toBe(true);
});
