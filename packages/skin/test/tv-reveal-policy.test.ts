import { expect, test } from 'bun:test';
import { revealOffset, revealScrollDeduplicator } from '../src/tv-reveal-policy';

test('a restored search card is fully visible with room for its focus ring', () => {
  expect(revealOffset(490, 190, 0, 540, 35, true)).toBe(156);
  expect(revealOffset(490, 190, 156, 540, 35, true)).toBeUndefined();
  expect(revealOffset(490, 190, 0, 540, 35, false)).toBeUndefined();
});

test('a focused control above the top bar scrolls down into view', () => {
  expect(revealOffset(90, 36, 70, 540, 35, false)).toBe(39);
  expect(revealOffset(10, 36, 70, 540, 35, true)).toBe(0);
});

test('focusing the first section reveals the page top even when its control is already visible', () => {
  expect(revealOffset(300, 36, 240, 540, 35, false)).toBeUndefined();
  expect(revealOffset(300, 36, 240, 540, 35, 'page-top')).toBe(0);
  expect(revealOffset(300, 36, 280, 540, 35, 'page-top')).toBe(0);
});

test('focus stops requesting the same offset share one in-flight native scroll', () => {
  const scroll = revealScrollDeduplicator<object>();
  const view = {};
  const otherView = {};
  expect(scroll(view, 100, 210, true, 0)).toBe(100);
  expect(scroll(view, 100, 160, true, 25)).toBeUndefined();
  expect(scroll(view, 240, 160, true, 30)).toBe(240);
  expect(scroll(view, 240, 225, false, 50)).toBe(240);
  expect(scroll(view, 100, 240, true, 65)).toBe(100);
  expect(scroll(otherView, 100, 220, true, 80)).toBe(100);
  expect(scroll(otherView, 100, 215, true, 450)).toBe(100);
  expect(scroll(otherView, undefined, 100, true, 470)).toBeUndefined();
  expect(scroll(otherView, 100, 180, true, 480)).toBe(100);
});
