import { expect, test } from 'bun:test';
import { gradientPixels } from '../src/gradient-pixels';

const colours: Record<string, number> = {
  red: 0xffff0000, blue: 0xff0000ff, veil: 0x800000ff, transparent: 0,
};
const colour = (name: string) => colours[name];
const rgba = (pixels: ReturnType<typeof gradientPixels>, x: number, y: number) =>
  [...pixels.data.subarray((y * pixels.width + x) * 4, (y * pixels.width + x) * 4 + 4)];

const vertical = (from: string, to: string) => ({
  colors: [from, to], locations: [0, 1], start: { x: 0.5, y: 0 }, end: { x: 0.5, y: 1 },
});

test('axis-aligned feathers use a single texel across the invariant axis', () => {
  const pixels = gradientPixels([vertical('red', 'transparent')], colour);
  expect([pixels.width, pixels.height]).toEqual([1, 256]);
  expect(rgba(pixels, 0, 0)).toEqual([255, 0, 0, 255]);
  expect(rgba(pixels, 0, 128)).toEqual([255, 0, 0, 127]);
  expect(rgba(pixels, 0, 255)).toEqual([0, 0, 0, 0]);
});

test('composites a translucent front layer over a rear layer', () => {
  const pixels = gradientPixels([
    vertical('red', 'red'),
    vertical('veil', 'veil'),
  ], colour);
  expect(rgba(pixels, 0, 120)).toEqual([127, 0, 128, 255]);
});

test('keeps coincident stops sharp when sampling neighboring pixels', () => {
  const pixels = gradientPixels([{
    ...vertical('red', 'blue'),
    colors: ['red', 'red', 'blue', 'blue'],
    locations: [0, 0.5, 0.5, 1],
  }], colour);
  expect(rgba(pixels, 0, 127)).toEqual([255, 0, 0, 255]);
  expect(rgba(pixels, 0, 128)).toEqual([0, 0, 255, 255]);
});

test('horizontal and elliptical gradients preserve their direction and extent', () => {
  const horizontal = gradientPixels([{ ...vertical('red', 'blue'), start: { x: 1, y: 0.5 }, end: { x: 0, y: 0.5 } }], colour);
  expect([horizontal.width, horizontal.height]).toEqual([256, 1]);
  expect(rgba(horizontal, 0, 0)).toEqual([0, 0, 255, 255]);
  expect(rgba(horizontal, 255, 0)).toEqual([255, 0, 0, 255]);
  const ellipse = gradientPixels([{ colors: ['red', 'transparent'], locations: [0, 1], centre: { x: 0.5, y: 0.5 }, radius: { x: 0.5, y: 0.2 } }], colour);
  expect(rgba(ellipse, 47, 47)[3]).toBeGreaterThan(240);
  expect(rgba(ellipse, 47, 15)[3]).toBe(0);
});
