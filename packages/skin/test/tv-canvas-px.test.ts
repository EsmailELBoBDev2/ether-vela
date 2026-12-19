import { expect, test } from 'bun:test';
import { tvCanvasPx } from '../src/tv-scale';

test('a canvas length keeps its size on Apple TV (1080-point canvas)', () => {
  expect(tvCanvasPx(720, 1080, true)).toBe(720);
  expect(tvCanvasPx(44, 1080, true)).toBe(44);
});

test('a canvas length halves on Android TV (540-dp canvas)', () => {
  expect(tvCanvasPx(720, 540, true)).toBe(360);
  expect(tvCanvasPx(52, 540, true)).toBe(26);
});

test('a canvas length is unchanged off TV, whatever the height', () => {
  expect(tvCanvasPx(720, 540, false)).toBe(720);
  expect(tvCanvasPx(720, 1080, false)).toBe(720);
  expect(tvCanvasPx(44, 800, false)).toBe(44);
});

test('a taller TV canvas never grows a canvas length', () => {
  expect(tvCanvasPx(720, 2160, true)).toBe(720);
});
