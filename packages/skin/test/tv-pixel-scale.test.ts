import { expect, test } from 'bun:test';
import { scaleStyleSheet, sheetScale, sheetViewport, tvCanvasScale } from '../src/tv-scale';
import { tvPixelScale } from '../src/tv-pixel-scale';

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

test('fixed host CSS scales from the sheet design without replacing document measurements', () => {
  const document = { width: 960, height: 540, pxScale: 0.625, tvInterfaceSize: 'small' } as const;
  expect(sheetViewport(document).pxScale).toBeCloseTo(0.7);
  expect(document.pxScale).toBe(0.625);

  const desktop = { width: 1920, height: 1080, pxScale: 1, tvInterfaceSize: undefined };
  expect(sheetViewport(desktop)).toBe(desktop);
  for (const size of ['small', 'normal', 'large'] as const) {
    expect(sheetScale(720, size) / 720).toBeCloseTo(sheetScale(540, size) / 540);
  }
});

test('fixed styles scale point lengths and keep ratios, enums, percentages and layering', () => {
  const styles = {
    panel: { maxWidth: '90%', paddingHorizontal: 24, rowGap: 10, flex: 1, flexBasis: 100, zIndex: 3, opacity: 0.5, aspectRatio: 1.5 },
    title: { fontSize: 20, lineHeight: 24, fontWeight: '700', marginTop: -4, borderTopLeftRadius: 12 },
  };
  const scaled = scaleStyleSheet(styles, sheetScale(1080, 'small'));
  expect(scaled.panel).toEqual({
    ...styles.panel, paddingHorizontal: 24 * 1.4, rowGap: 14, flexBasis: 140,
  });
  expect(scaled.title.fontSize).toBe(28);
  expect(scaled.title.lineHeight).toBeCloseTo(33.6);
  expect(scaled.title.marginTop).toBeCloseTo(-5.6);
  expect(scaled.title.borderTopLeftRadius).toBeCloseTo(16.8);
  expect(scaled.title.fontWeight).toBe('700');
  expect(styles.title.fontSize).toBe(20);
  expect(scaleStyleSheet(styles, sheetScale(1080))).toBe(styles);

  const layout = scaleStyleSheet({ row: { height: 44 }, poster: { width: 70 } }, sheetScale(540, 'large'));
  const apple = scaleStyleSheet({ row: { height: 44 }, poster: { width: 70 } }, sheetScale(1080, 'large'));
  expect(layout.row.height * 2).toBeCloseTo(apple.row.height);
  expect(layout.poster.width * 2).toBeCloseTo(apple.poster.width);
});
