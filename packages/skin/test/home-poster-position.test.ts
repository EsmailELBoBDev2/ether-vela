import { expect, test } from 'bun:test';
import { homePosterRingCorners, posterBitmapRadius, homePosterPosition, samePosterPosition } from '../src/home-poster-position';

test('a poster outline follows the nested shelf without moving when the whole page scrolls', () => {
  const content = { x: 10, y: -400, width: 1200, height: 2100 };
  const poster = { x: 60, y: 200, width: 150, height: 225 };
  const first = homePosterPosition(poster, content);
  expect(first).toEqual({ x: 50, y: 600, width: 150, height: 225 });
  expect(samePosterPosition(first, homePosterPosition({ ...poster, y: 100 }, { ...content, y: -500 }))).toBe(true);
  expect(homePosterPosition({ ...poster, x: 27 }, content)?.x).toBe(17);
  expect(homePosterPosition({ ...poster, width: 0 }, content)).toBeNull();
});

test('Lite Home ring and Glide use the skin radius without copying surface paint', () => {
  const surface = { borderRadius: 12, backgroundColor: 'red', overflow: 'hidden' } as const;
  const ring = homePosterRingCorners(surface);
  expect(ring.borderRadius).toBe(12);
  expect(ring).not.toHaveProperty('backgroundColor');
  expect(ring).not.toHaveProperty('overflow');
  expect(posterBitmapRadius(surface)).toBe(12);
});

test('Lite Home ring preserves individual corners and leaves asymmetric clipping to the surface', () => {
  const corners = { borderRadius: 10, borderTopLeftRadius: 6, borderTopRightRadius: 0,
    borderBottomLeftRadius: 8, borderBottomRightRadius: 12 };
  expect(homePosterRingCorners(corners)).toEqual(corners);
  expect(posterBitmapRadius(corners)).toBe(0);
  expect(posterBitmapRadius({ borderTopLeftRadius: 6 })).toBe(0);
  expect(posterBitmapRadius({ borderTopLeftRadius: 6, borderTopRightRadius: 6,
    borderBottomLeftRadius: 6, borderBottomRightRadius: 6 })).toBe(6);
});
