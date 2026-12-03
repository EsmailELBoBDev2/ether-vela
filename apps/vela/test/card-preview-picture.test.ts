import { expect, test } from 'bun:test';
import { cardPreviewPicture } from '../src/card-preview-picture';

test.each([
  { video: { width: 1920, height: 1080 }, width: 320 },
  { video: { width: 1440, height: 1080 }, width: 240 },
])('an uncapped $video frame fills the card at its natural aspect', ({ video, width }) => {
  const picture = cardPreviewPicture(video, 180, 600);
  expect(picture.cardAspect).toBe(video.width / video.height);
  expect(picture.viewport).toEqual({ width, height: 180 });
  expect(picture.frame).toEqual({ width, height: 180, left: 0, top: -0 });
});

test('an unmarked 2.39:1 trailer fills the 16:9 card with a centered crop', () => {
  const picture = cardPreviewPicture({ width: 2390, height: 1000 }, 180, 600);
  expect(picture.cardAspect).toBe(16 / 9);
  expect(picture.viewport).toEqual({ width: 320, height: 180 });
  expect(picture.frame.width).toBeCloseTo(430.2);
  expect(picture.frame.height).toBe(180);
  expect(picture.frame.left).toBeCloseTo(-55.1);
  expect(picture.frame.top).toBe(-0);
});

test('a reported 2.39:1 picture fills the card and centers within its own bounds at the width limit', () => {
  const video = { width: 2560, height: 1440 };
  const rect = { x: 40 / 2560, y: 180 / 1440, width: 2390 / 2560, height: 1000 / 1440 };
  const full = cardPreviewPicture(video, 180, 600, rect);
  expect(full.cardAspect).toBeCloseTo(2.39);
  expect(full.viewport.width).toBeCloseTo(430.2);
  expect(full.viewport.height).toBe(180);
  expect(full.frame.left).toBeCloseTo(-7.2);
  expect(full.frame.top).toBeCloseTo(-32.4);
  expect(full.frame.width / full.frame.height).toBeCloseTo(16 / 9);

  const capped = cardPreviewPicture(video, 180, 320, rect);
  expect(capped.viewport).toEqual({ width: 320, height: 180 });
  expect(capped.frame.width).toBe(full.frame.width);
  expect(capped.frame.height).toBe(full.frame.height);
  expect(capped.frame.left).toBeCloseTo(-62.3);
  expect(capped.frame.top).toBe(full.frame.top);
});
