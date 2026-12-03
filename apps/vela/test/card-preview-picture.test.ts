import { expect, test } from 'bun:test';
import { cardPreviewPicture } from '../src/card-preview-picture';

test('an unmarked trailer shows the full frame at its natural aspect up to 16:9', () => {
  const regular = cardPreviewPicture({ width: 1920, height: 1080 }, 180, 600);
  expect(regular.cardAspect).toBe(16 / 9);
  expect(regular.viewport).toEqual({ width: 320, height: 180 });
  expect(regular.frame).toEqual({ width: 320, height: 180, left: -0, top: -0 });
  const wide = cardPreviewPicture({ width: 1920, height: 800 }, 180, 600);
  expect(wide.cardAspect).toBe(16 / 9);
  expect(wide.viewport).toEqual({ width: 320, height: 320 / 2.4 });
  expect(wide.frame).toEqual({ ...wide.viewport, left: -0, top: -0 });
  expect(cardPreviewPicture({ width: 900, height: 900 }, 180, 600).cardAspect).toBe(1);
});

test('the clipped viewport uses the reported picture aspect and an asymmetric frame offset', () => {
  const rect = { x: 0.05, y: 0.1, width: 0.9, height: 0.75 };
  const fitted = cardPreviewPicture({ width: 1600, height: 900 }, 180, 600, rect);
  expect(fitted.cardAspect).toBeCloseTo(1440 / 675);
  expect(fitted.viewport.width).toBeCloseTo(384);
  expect(fitted.viewport.height).toBeCloseTo(180);
  expect(fitted.frame.left).toBeCloseTo(-21.3333);
  expect(fitted.frame.top).toBeCloseTo(-24);
  expect(fitted.frame.width / fitted.frame.height).toBeCloseTo(16 / 9);
  const narrow = cardPreviewPicture({ width: 1600, height: 900 }, 180, 320, rect);
  expect(narrow.viewport.width).toBe(320);
  expect(narrow.viewport.height).toBeCloseTo(150);
});
