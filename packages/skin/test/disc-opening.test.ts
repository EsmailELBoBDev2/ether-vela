import { expect, test } from 'bun:test';
import { filledPillFocus, pill } from '../src/resolve/vela-base/look';
import { openingLayout, openingMessage, openingProgress } from '../src/widgets/disc/opening-state';

test('first-time copy and determinate progress follow preparation state', () => {
  expect(openingProgress()).toEqual({ firstTime: false, progress: undefined });
  expect(openingProgress({ preparing: false, progressHint: 'indexing_disc', progress: 0.9 }))
    .toEqual({ firstTime: false, progress: undefined });
  expect(openingProgress({ preparing: true, progressHint: 'opening_disc' }))
    .toEqual({ firstTime: false, progress: undefined });
  expect(openingProgress({ preparing: true, progressHint: 'indexing_disc', progress: 0 }))
    .toEqual({ firstTime: true, progress: 0 });
  expect(openingProgress({ preparing: true, progressHint: 'indexing_disc', progress: NaN }))
    .toEqual({ firstTime: true, progress: undefined });
});

test('progress clamps to the visual track and ignores non-finite updates', () => {
  expect(openingProgress({ preparing: true, progress: -0.1 }).progress).toBe(0);
  expect(openingProgress({ preparing: true, progress: 1.1 }).progress).toBe(1);
  expect(openingProgress({ preparing: true, progress: Infinity }).progress).toBeUndefined();
  expect(openingProgress({ preparing: true, progress: 0.45 }).progress).toBe(0.45);
});

test('a short viewport tightens the stack and a wide viewport enlarges the display type', () => {
  const portrait = openingLayout(390, 844);
  const landscape = openingLayout(844, 390);
  const full = openingLayout(1920, 1080);
  expect(landscape.gap).toBeLessThan(portrait.gap);
  expect(landscape.paddingY).toBeLessThan(portrait.paddingY);
  expect(full.titleSize).toBeGreaterThan(landscape.titleSize);
  expect(full.gutter).toBeGreaterThan(portrait.gutter);
});

test('disc failure and unavailable states use the same viewer-facing copy', () => {
  expect(openingMessage(true, true, true)).toBe('ui.discMenuCantOpen');
  expect(openingMessage(false, false, false)).toBe('ui.discMenuCantOpen');
  expect(openingMessage(true, false, true)).toBe('ui.discIndexing');
  expect(openingMessage(true, false, false)).toBe('ui.discOpening');
});


test('filled recovery actions keep the primary pill contrast under reduced motion', () => {
  const primary = pill(true);
  const focused = filledPillFocus(false);
  const still = filledPillFocus(true);
  for (const style of [focused, still]) {
    expect(style['background-color']).toBe(primary['background-color']);
    expect(style.color).toBe(primary.color);
    expect(style['backdrop-filter']).toBe('none');
  }
  expect(focused.scale).toBe('1.05');
  expect(still.scale).toBeUndefined();
});
