import { expect, test } from 'bun:test';
import { captionAuthoredSize, captionTextHeightOverride, portraitCaptionMinimum } from '../src/caption-geometry';

test('plain captions keep their published picture heights in landscape Fit and Fill', () => {
  const aspect = 2.4;
  const reference = (fill: boolean) => captionTextHeightOverride(960, 600, aspect, fill)
    ?? (fill ? 600 : 400);
  expect(reference(false)).toBe(400);
  expect(reference(true)).toBe(600);
  expect(captionTextHeightOverride(960, 600, aspect, false)).toBeUndefined();
  expect(captionTextHeightOverride(960, 600, aspect, true)).toBeUndefined();
});

test('portrait Fit keeps its published reference and portrait Fill uses that same fitted height', () => {
  expect(captionTextHeightOverride(600, 960, 2.4, false)).toBeUndefined();
  expect(captionTextHeightOverride(600, 960, 2.4, true)).toBe(250);
  expect(captionTextHeightOverride(390, 844, 16 / 9, false)).toBeUndefined();
  expect(captionTextHeightOverride(390, 844, 16 / 9, true)).toBe(219.375);
  expect(captionTextHeightOverride(390, 844, 0, true)).toBeUndefined();
});

test('the authored canvas fits portrait Fill without squeezing a wide bitmap or script', () => {
  expect(captionAuthoredSize(600, 960, 2.4)).toEqual({ width: 600, height: 250 });
  expect(captionAuthoredSize(960, 600, 2.4)).toEqual({ width: 960, height: 400 });
});

test.each([
  ['landscape phone', 844, 390, true, false],
  ['portrait window on a rotated handset', 390, 844, true, true],
  ['portrait tablet', 800, 1280, true, false],
  ['TV', 1920, 1080, false, false],
  ['desktop', 390, 844, false, false],
] as const)('%s keeps its previous caption sizes', (_, width, height, touch, handsetLandscape) => {
  const minimum = portraitCaptionMinimum(width, height, touch, handsetLandscape);
  expect(minimum).toBeUndefined();
  for (const fill of [false, true]) {
    const fitted = captionAuthoredSize(width, height, 2.4).height;
    const reference = captionTextHeightOverride(width, height, 2.4, fill) ?? (fill ? height : fitted);
    for (const sizeFactor of [0.75, 1, 1.25, 1.6]) {
      const before = Math.max(12, reference * 0.058) * sizeFactor;
      const after = Math.max(12, reference * 0.058, minimum ?? 0) * sizeFactor;
      expect(after).toBe(before);
    }
  }
});

test('compact portrait dialogue starts at 16 points and scales with the viewer setting', () => {
  const minimum = portraitCaptionMinimum(390, 844, true);
  expect(minimum).toBe(16);
  const authored = captionAuthoredSize(390, 844, 16 / 9);
  const reference = captionTextHeightOverride(390, 844, 16 / 9, true);
  expect(reference).toBe(authored.height);
  expect(authored).toEqual({ width: 390, height: 219.375 });
  expect(Math.max(12, authored.height * 0.058, minimum ?? 0) * 1.25).toBe(20);
});
