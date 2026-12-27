import lateNight from '@vela/protocol/fixtures/skins/latenight/document';
import { expect, test } from 'bun:test';
import { pickerCardWidth, pickerPreviewSource, pickerPreviewVisible, pickerRevealOffset } from '../src/picker-scroll';

test('cards share the whole row', () => {
  expect(pickerCardWidth(760, 235, 20)).toBe(240);
  expect(pickerCardWidth(700, 235, 20)).toBe(340);
  expect(pickerCardWidth(200, 235, 20)).toBe(200);
});

test('keeps the scroll position when the focused card and its padding fit', () => {
  expect(pickerRevealOffset({ y: 140, height: 100 }, { y: 120, height: 140 }, 10)).toBe(120);
});

test('reveals a focused card above or below the viewport with room around the outline', () => {
  expect(pickerRevealOffset({ y: 10, height: 100 }, { y: 50, height: 150 }, 10)).toBe(0);
  expect(pickerRevealOffset({ y: 200, height: 100 }, { y: 120, height: 180 }, 10)).toBe(130);
});

test('shows the start of a focused card that is taller than the viewport', () => {
  expect(pickerRevealOffset({ y: 160, height: 200 }, { y: 120, height: 180 }, 10)).toBe(150);
  expect(pickerRevealOffset({ y: 160, height: 200 }, { y: 150, height: 180 }, 10)).toBe(150);
});

test('picker artwork only mounts once a card intersects the measured viewport', () => {
  const card = { y: 100, height: 200 };
  expect(pickerPreviewVisible(undefined, { y: 0, height: 500 })).toBe(false);
  expect(pickerPreviewVisible(card, { y: 150, height: 0 })).toBe(false);
  expect(pickerPreviewVisible(card, { y: 0, height: 100 })).toBe(false);
  expect(pickerPreviewVisible(card, { y: 0, height: 101 })).toBe(true);
  expect(pickerPreviewVisible(card, { y: 299, height: 100 })).toBe(true);
  expect(pickerPreviewVisible(card, { y: 300, height: 100 })).toBe(false);
});

test('preview requests leave the decode dimensions to the laid-out image view', () => {
  const request = { uri: 'https://skins.test/preview.jpg', cacheKey: 'preview', headers: { Accept: 'image/jpeg' } };
  expect(pickerPreviewSource({ ...request, width: 720, height: 450, scale: 2 })).toEqual(request);
  expect(pickerPreviewSource(request)).toEqual(request);
  expect(pickerPreviewSource(undefined)).toBeUndefined();
});

test('Late Night uses a bundled raster preview in the picker', async () => {
  const name = lateNight.preview.split('/').at(-1);
  expect(name).toBe('preview.jpg');
  const file = Bun.file(new URL(`../../../packages/protocol/fixtures/skins/latenight/assets/${name}`, import.meta.url));
  expect([...new Uint8Array(await file.slice(0, 3).arrayBuffer())]).toEqual([0xff, 0xd8, 0xff]);
});
