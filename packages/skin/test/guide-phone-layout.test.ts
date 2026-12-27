import { describe, expect, test } from 'bun:test';
import { rulerTimesOffset } from '../src/widgets/guide/geometry';
import { groupSwipeClaim, groupSwipeOpen, phonePreviewFolded, phonePreviewHeight } from '../src/widgets/guide/phone-layout';

describe('upright phone guide', () => {
  test('the preview grows with the phone and leaves one line for the actions', () => {
    expect(phonePreviewHeight(390, 16)).toBe(86);
    expect(phonePreviewHeight(360, 16)).toBe(74);
    expect(phonePreviewHeight(320, 16)).toBe(60);
  });

  test('folds after scrolling down and only returns near the top', () => {
    expect(phonePreviewFolded(false, 20)).toBe(false);
    expect(phonePreviewFolded(false, 48)).toBe(true);
    expect(phonePreviewFolded(true, 20)).toBe(true);
    expect(phonePreviewFolded(true, 2)).toBe(false);
    expect(phonePreviewFolded(false, -12)).toBe(false);
  });

  test('the programme times stand beside the clock, on the side with room', () => {
    expect(rulerTimesOffset(60, 88, 120, 306)).toBe(148);
    expect(rulerTimesOffset(214, 88, 120, 306)).toBe(94);
    expect(rulerTimesOffset(null, 88, 120, 306)).toBeNull();
  });

  test('leaves the edge, vertical drags and the wrong direction alone', () => {
    expect(groupSwipeClaim(false, 19, 35, 0)).toBe(false);
    expect(groupSwipeClaim(false, 24, 18, 20)).toBe(false);
    expect(groupSwipeClaim(false, 24, -25, 3)).toBe(false);
    expect(groupSwipeClaim(false, 24, 25, 3)).toBe(true);
    expect(groupSwipeClaim(true, 24, -25, 3)).toBe(true);
  });

  test('settles by distance or a flick in either direction', () => {
    expect(groupSwipeOpen(false, 90, 0, 240)).toBe(true);
    expect(groupSwipeOpen(false, 30, 0, 240)).toBe(false);
    expect(groupSwipeOpen(false, 30, 0.6, 240)).toBe(true);
    expect(groupSwipeOpen(true, -90, 0, 240)).toBe(false);
    expect(groupSwipeOpen(true, -30, -0.6, 240)).toBe(false);
    expect(groupSwipeOpen(true, -30, 0, 240)).toBe(true);
    expect(groupSwipeOpen(false, 90, -0.6, 240)).toBe(false);
  });
});
