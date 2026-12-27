import { expect, test } from 'bun:test';
import { sheetScale } from '../src/tv-scale';
import { tvPixelScale } from '../src/tv-pixel-scale';
import { tvCanvasScale } from '../src/tv-scale';

test('settings geometry occupies the same share of each TV canvas', () => {
  for (const height of [360, 540, 720, 1080]) {
    expect(44 * tvCanvasScale(height) / height).toBeCloseTo(44 / 1080);
  }
});

test('Android TV fixed lengths occupy the same screen fraction across logical densities', () => {
  for (const [width, height] of [[960, 540], [1280, 720], [1920, 1080], [3840, 2160]]) {
    expect(100 * tvPixelScale(width, height) / width).toBeCloseTo(125 / 1920);
  }
});
test('TV scale fits both axes and tolerates an unavailable initial measurement', () => {
  expect(tvPixelScale(1920, 540)).toBe(0.625);
  expect(tvPixelScale(0, 0)).toBe(1.25);
  expect(tvPixelScale(Number.NaN, 1080)).toBe(1.25);
});

test('each interface size scales both TV canvases, keeping Small at the shipped scale', () => {
  const expected = {
    small: [1.25, 0.625],
    normal: [1.5, 0.75],
    large: [1.75, 0.875],
  } as const;
  for (const size of ['small', 'normal', 'large'] as const) {
    expect(tvPixelScale(1920, 1080, size)).toBe(expected[size][0]);
    expect(tvPixelScale(960, 540, size)).toBe(expected[size][1]);
  }
  expect(tvPixelScale(1920, 1080)).toBe(tvPixelScale(1920, 1080, 'small'));
  expect(tvPixelScale(960, 540)).toBe(tvPixelScale(960, 540, 'small'));
});

test('a page in phone points takes the same share of an Android TV and an Apple TV screen', () => {
  for (const size of ['small', 'normal', 'large'] as const)
    expect(sheetScale(540, size) / 540).toBeCloseTo(sheetScale(1080, size) / 1080);
  expect(sheetScale(1080, 'large')).toBeGreaterThan(sheetScale(1080, 'normal'));
  expect(sheetScale(844)).toBe(1);
});
