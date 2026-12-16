import { expect, test } from 'bun:test';
import { shouldReflowLibraryToolbar, tabOverflow, toolbarFrame } from '../src/widgets/library/toolbar-layout';
import { tenFootUnit } from '../src/widgets/library/jump-model';
import { toolbarLayout, toolbarPresentation, toolbarTabLabel, toolbarTabMode } from '../src/widgets/library/toolbar-model';

test('desktop widths keep tabs, search, Filters, Sort and the count on one row', () => {
  for (const width of [900, 1000, 1199, 1200, 1440]) expect(toolbarLayout(width, false)).toBe('row');
});

test('tablets stack the tabs over the controls; phones draw Filters and Sort as icons', () => {
  expect(toolbarLayout(899, false)).toBe('stacked');
  expect(toolbarLayout(600, false)).toBe('stacked');
  expect(toolbarLayout(599, false)).toBe('phone');
  expect(toolbarLayout(390, false)).toBe('phone');
});

test('TV keeps one row even at low logical resolutions', () => {
  expect(toolbarLayout(800, true)).toBe('row');
});

test('compact library widths use full-width segments, count in search and Jump inside Sort', () => {
  const recommended = { id: 'curated', kind: 'recommended', label: 'Recommendations' };
  const collections = { id: 'collections', kind: 'collections', label: 'Collections' };
  for (const width of [320, 375, 430, 599]) {
    const presentation = toolbarPresentation(width, false);
    expect(presentation).toEqual({ layout: 'phone', compact: true, count: 'search', jump: 'sort' });
    expect(toolbarTabLabel(recommended, presentation.compact)).toBe('For You');
    expect(toolbarTabLabel(collections, presentation.compact)).toBe('Collections');
  }
  for (const [width, tv] of [[600, false], [1024, false], [430, true]] as const) {
    const presentation = toolbarPresentation(width, tv);
    expect(presentation).toMatchObject({ compact: false, count: 'label', jump: 'toolbar' });
    expect(toolbarTabLabel(recommended, presentation.compact)).toBe('Recommendations');
  }
});

test('a compact strip segments only if every measured label fits one equal-width slot', () => {
  for (const width of [320, 375, 430]) {
    const row = width - 32;
    expect(toolbarTabMode(true, row, [54, 51, 74])).toBe('segmented');
    expect(toolbarTabMode(true, row, [48, 66, 170, 102, 198, 165, 137, 135, 171, 153])).toBe('scroll');
  }
  expect(toolbarTabMode(true, 288, [54, 51, 105])).toBe('scroll');
  expect(toolbarTabMode(true, 288, [54, undefined, 74])).toBe('scroll');
  expect(toolbarTabMode(false, 1300, [54, 51, 74])).toBe('scroll');
});

test('library toolbar reflows at the accessibility text threshold', () => {
  expect(shouldReflowLibraryToolbar(1)).toBe(false);
  expect(shouldReflowLibraryToolbar(1.49)).toBe(false);
  expect(shouldReflowLibraryToolbar(1.5)).toBe(true);
  expect(shouldReflowLibraryToolbar(3.2)).toBe(true);
});

test('tab overflow is based on measured clipping', () => {
  expect(tabOverflow(0, 600, 400)).toEqual({ before: false, after: false });
  expect(tabOverflow(0, 400, 600)).toEqual({ before: false, after: true });
  expect(tabOverflow(100, 400, 600)).toEqual({ before: true, after: true });
  expect(tabOverflow(200, 400, 600)).toEqual({ before: true, after: false });
});

test('a ten-foot toolbar frame takes the same share of the screen on tvOS and on Android TV', () => {
  const tvOS = toolbarFrame(tenFootUnit(1920, 1080));
  const androidTV = toolbarFrame(tenFootUnit(960, 540));
  // tvOS draws on a 1080-line canvas in points; Android TV's 540 dp are twice as tall each.
  expect(tvOS).toEqual({ paddingVertical: 8, gap: 6, minWidth: 0 });
  expect(androidTV.paddingVertical * 2).toBe(tvOS.paddingVertical);
  expect(androidTV.gap * 2).toBe(tvOS.gap);
  // A 720-line canvas (1280 by 720 dp) too.
  expect(toolbarFrame(tenFootUnit(1280, 720)).paddingVertical * 1.5).toBeCloseTo(8, 6);
  // Phones, tablets and desktop keep their sizes.
  expect(toolbarFrame(1)).toEqual({ paddingVertical: 8, gap: 6, minWidth: 0 });
});
